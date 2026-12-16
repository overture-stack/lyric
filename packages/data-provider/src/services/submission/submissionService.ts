import * as _ from 'lodash-es';

import { Dictionary as SchemasDictionary } from '@overture-stack/lectern-client';
import { type NewSubmission, type SubmissionFile } from '@overture-stack/lyric-data-model/models';

import { BaseDependencies } from '../../config/config.js';
import createSubmissionRepository from '../../repository/activeSubmissionRepository.js';
import createCategoryRepository from '../../repository/categoryRepository.js';
import createDictionaryRepository from '../../repository/dictionaryRepository.js';
import createSubmissionFilesRepository from '../../repository/submissionFilesRepository.js';
import createSubmissionRecordsRepository from '../../repository/submissionRecordsRepository.js';
import createSubmittedDataRepository from '../../repository/submittedRepository.js';
import type {
	FilenameEntityPair,
	SubmissionRecordResponse,
	SubmissionSummaryResponse,
} from '../../schemas/submission.js';
import { getSchemaByName } from '../../utils/dictionaryUtils.js';
import { BadRequest, InternalServerError, NotFound, StatusConflict } from '../../utils/errors.js';
import type { PaginatedResult } from '../../utils/result.js';
import {
	buildSubmissionFileData,
	isSubmissionUpdateData,
	type SubmissionFileData,
} from '../../utils/submissionFileDownload.js';
import {
	buildDataSummary,
	createSubmissionRecordResponse,
	createSubmissionSummaryResponse,
} from '../../utils/submissionResponseParser.js';
import type {
	SubmissionErrorsSummary,
	SubmissionFileErrorReport,
	SubmissionRecordActionType,
	SubmissionRecordFieldError,
} from '../../utils/submissionTypes.js';
import {
	checkEntityFieldNames,
	type FileParseResult,
	groupFieldErrorsByFieldAndReason,
	isSubmissionActive,
	mapSubmissionRecordErrorsToFieldErrors,
	resolveFileEntities,
} from '../../utils/submissionUtils.js';
import {
	ACTIVE_SUBMISSION_STATUS,
	CommitSubmissionResult,
	type DeleteSubmissionResult,
	type EntityData,
	PaginatedResponse,
	type PaginationOptions,
	SUBMISSION_STATUS,
	type SubmissionListOptions,
	type SubmitDataResult,
	type SubmitFileResult,
} from '../../utils/types.js';
import type { CommitWorkerInput } from '../../workers/types.js';
import migrationSvc from '../migrationService.js';
import submissionProcessorFactory from './submissionProcessor.js';

const submissionService = (dependencies: BaseDependencies) => {
	const LOG_MODULE = 'SUBMISSION_SERVICE';
	const { logger } = dependencies;

	const categoryRepository = createCategoryRepository(dependencies);
	const submissionProcessor = submissionProcessorFactory.create(dependencies);
	const submissionRepository = createSubmissionRepository(dependencies);
	const submissionRecordsRepository = createSubmissionRecordsRepository(dependencies);
	const dictionaryRepository = createDictionaryRepository(dependencies);
	const submissionFilesRepository = createSubmissionFilesRepository(dependencies);
	const submittedDataRepository = createSubmittedDataRepository(dependencies);

	/**
	 * Runs Schema validation asynchronously in a worker thread and moves the Active Submission to Submitted Data.
	 *
	 * The Submission can only be committed when its status is `VALID` and every one of its records has state `VALID`.
	 * Both conditions are checked in the same transaction that moves the Submission to `COMMITTING`, while the
	 * Submission row is locked, so no records can be staged between the check and the status change.
	 *
	 * The result only reports that the commit is being processed. The commit itself runs in a worker afterwards.
	 *
	 * @throws {BadRequest} When the Submission does not exist, does not belong to `categoryId`, or the category has
	 * no active dictionary.
	 * @throws {StatusConflict} When:
	 * - the Submission is not `VALID`, or has records that are not `VALID`;
	 * - the Submission changed while the commit was being requested;
	 * - a dictionary migration is running for the category.
	 * @throws {ServiceUnavailable} When a database query fails.
	 */
	const commitSubmission = async (
		categoryId: number,
		submissionId: number,
		username: string,
	): Promise<CommitSubmissionResult> => {
		const { getActiveDictionaryByCategory } = categoryRepository;
		const { getActiveMigrationByCategoryId } = migrationSvc(dependencies);

		const submission = await submissionRepository.getSubmissionById(submissionId);
		if (!submission) {
			throw new BadRequest(`Submission '${submissionId}' not found`);
		}

		if (submission.dictionaryCategory.id !== categoryId) {
			throw new BadRequest(`Category ID provided does not match the category for the Submission`);
		}

		if (submission.status !== SUBMISSION_STATUS.VALID) {
			throw new StatusConflict('Submission does not have status VALID and cannot be committed');
		}

		const activeMigration = await getActiveMigrationByCategoryId(categoryId);
		if (activeMigration) {
			throw new StatusConflict('This submission cannot be committed while a migration is running');
		}

		const currentDictionary = await getActiveDictionaryByCategory(categoryId);
		if (_.isEmpty(currentDictionary)) {
			throw new BadRequest(`Dictionary in category '${categoryId}' not found`);
		}

		const committingVersion = await dependencies.db.transaction(async (tx) => {
			// Locks the Submission row until this transaction ends, so no records can be staged while they are checked
			const committingSubmission = await submissionRepository.updateWithConditions(
				{
					submissionId,
					newData: { status: SUBMISSION_STATUS.COMMITTING, updatedBy: username },
					expectedStatuses: [SUBMISSION_STATUS.VALID],
					expectedVersion: submission.version,
				},
				tx,
			);
			if (!committingSubmission) {
				throw new StatusConflict('Submission changed while the commit was requested and cannot be committed');
			}

			const notValidRecordsCount = await submissionRecordsRepository.countNotValidBySubmissionId(submissionId, tx);
			if (notValidRecordsCount > 0) {
				// Throwing rolls back the status change
				throw new StatusConflict(
					`Submission has '${notValidRecordsCount}' records that are not VALID and cannot be committed`,
				);
			}

			return committingSubmission.version;
		});

		// Get entities to process
		const filesOnSubmission = await submissionFilesRepository.getBySubmissionId(submissionId);
		const entitiesToProcess = new Set(filesOnSubmission.map((file) => file.entityName));

		// Execute commit submission in worker pool
		const commitData: CommitWorkerInput = {
			submissionId,
			username,
			version: committingVersion,
		};

		// Let worker thread run async
		dependencies.workerPool.commitSubmission(commitData);

		return {
			status: ACTIVE_SUBMISSION_STATUS.PROCESSING,
			dictionary: {
				name: currentDictionary.name,
				version: currentDictionary.version,
			},
			processedEntities: Array.from(entitiesToProcess.values()),
		};
	};

	/**
	 * Updates Submission status to CLOSED
	 * This action is allowed only if current Submission Status as OPEN, VALID or INVALID
	 * Returns the resulting ID of the Submission
	 * @param {number} submissionId
	 * @param {string} username
	 * @param {boolean} force - Flag to force deletion of a submission even if it's not active
	 * @returns {Promise<DeleteSubmissionResult>}
	 */
	const deleteActiveSubmissionById = async (
		submissionId: number,
		username: string,
		force: boolean,
	): Promise<DeleteSubmissionResult> => {
		const submission = await submissionRepository.getSubmissionById(submissionId);
		if (!submission) {
			throw new BadRequest(`Submission '${submissionId}' not found`);
		}

		if (!isSubmissionActive(submission.status) && !force) {
			throw new StatusConflict('Submission is not active. Only Active Submission can be deleted');
		}

		const updatedRecordId = await submissionRepository.update(submission.id, {
			status: SUBMISSION_STATUS.CLOSED,
			updatedBy: username,
		});

		logger.info(LOG_MODULE, `Submission '${submissionId}' updated with new status '${SUBMISSION_STATUS.CLOSED}'`);

		return {
			status: SUBMISSION_STATUS.CLOSED,
			description: 'Submission closed successfully',
			submissionId: updatedRecordId,
		};
	};

	/**
	 * Removes a file and all of its records from an active submission and starts validation of the updated submission.
	 *
	 * Records can only be removed together with the file they were submitted in, never individually. To remove or
	 * change some of a file's records, remove the file and upload a corrected one. This keeps every record's
	 * `lineNumber` matching its line in the file it was submitted in.
	 *
	 * Removing the file also removes the child records the system staged because of its records (linked through
	 * `parentRecordId`), then any system-generated file left without records.
	 *
	 * The removal sets the submission status to `OPEN` and increments its version, then the updated submission is
	 * validated asynchronously against its schemas and existing submitted data. The result only reports that the
	 * submission is being processed.
	 *
	 * @throws {BadRequest} When:
	 * - the submission does not exist, or has no files;
	 * - the file is not found in the submission;
	 * - the file is system-generated, which only the system can remove.
	 * @throws {StatusConflict} When the submission's status does not allow changes, checked both before and inside
	 * the transaction that removes the data.
	 * @throws {ServiceUnavailable} When a database query fails.
	 */
	const deleteByFileId = async (submissionId: number, username: string, fileId: number): Promise<SubmitDataResult> => {
		const submission = await submissionRepository.getSubmissionById(submissionId);
		if (!submission) {
			throw new BadRequest(`Submission '${submissionId}' not found`);
		}

		if (!isSubmissionActive(submission.status)) {
			throw new StatusConflict('Submission is not active. Only Active Submission can be modified');
		}

		const filesOnSubmission = await submissionFilesRepository.getBySubmissionId(submissionId);

		if (filesOnSubmission.length === 0) {
			throw new BadRequest(`Submission '${submissionId}' has no files to delete`);
		}

		// Verify the requested FileId belongs to the Submission before deleting
		const fileToDelete = filesOnSubmission.find((file) => file.id === fileId);
		if (!fileToDelete) {
			throw new BadRequest(`File with ID '${fileId}' not found in Submission '${submissionId}'`);
		}

		// Its records were staged by the system for another record, and are removed when that record's file is removed
		if (fileToDelete.isSystemGenerated) {
			throw new BadRequest(
				`File with ID '${fileId}' was generated by the system and can't be removed. Remove the file that caused its changes instead.`,
			);
		}

		// Throws StatusConflict and rolls back if the Submission's status no longer allows changes
		const stagedVersion = await dependencies.db.transaction(async (tx) => {
			const newVersion = await submissionProcessor.markSubmissionAsChanged(submission.id, username, tx);

			// The database also removes the child records of these records, through `parent_record_id`
			await submissionRecordsRepository.deleteByFileIds([fileId], tx);
			await submissionFilesRepository.deleteById(fileId, tx);
			await submissionFilesRepository.deleteEmptySystemGeneratedBySubmissionId(submission.id, tx);

			return newVersion;
		});

		// Perform Schema Data validation of the new version in a worker thread
		dependencies.workerPool.dataValidation({ submissionId: submission.id, username, version: stagedVersion });

		logger.info(LOG_MODULE, `Submission '${submission.id}' updated after removing file with ID '${fileId}'`);

		return {
			status: ACTIVE_SUBMISSION_STATUS.PROCESSING,
			description: 'Submission records are being processed',
			submissionId: submission.id,
		};
	};

	/**
	 * Get Submissions by Category
	 * @param {number} categoryId - The ID of the category for which data is being fetched.
	 * @param {Object} paginationOptions - Pagination properties
	 * @param {number} paginationOptions.page - Page number
	 * @param {number} paginationOptions.pageSize - Items per page
	 * @param {SubmissionListOptions} listOptions - Filters and sort order
	 * @returns One page of Submissions, and the number of Submissions matching the filters
	 */

	const getSubmissionsByCategory = async (
		categoryId: number,
		paginationOptions: PaginationOptions,
		listOptions: SubmissionListOptions,
	): Promise<PaginatedResult<SubmissionSummaryResponse>> => {
		const recordsPaginated = await submissionRepository.getSubmissionsByCategory(
			categoryId,
			paginationOptions,
			listOptions,
		);
		if (!recordsPaginated || recordsPaginated.length === 0) {
			return {
				result: [],
				metadata: {
					totalRecords: 0,
				},
			};
		}

		const totalSubmissions = await submissionRepository.getTotalSubmissionsByCategory(categoryId, listOptions.filters);
		const submissionRecordsSummaries = await submissionRecordsRepository.getRecordsSummaryBySubmissionIds(
			recordsPaginated.map((submission) => submission.id),
		);
		const result: SubmissionSummaryResponse[] = recordsPaginated.map((response) => {
			const submissionRecordsSummary = submissionRecordsSummaries[response.id] ?? [];
			const formattedDataSummary = buildDataSummary(submissionRecordsSummary);

			return createSubmissionSummaryResponse({
				...response,
				data: formattedDataSummary,
			});
		});

		return {
			metadata: {
				totalRecords: totalSubmissions,
			},
			result,
		};
	};

	/**
	 * Gets a submission by ID.
	 *
	 * The result includes the submission's general information and a summary of its data and errors.
	 *
	 * @param submissionId - The submission ID.
	 * @returns The submission summary, or `undefined` if the submission does not exist.
	 */
	const getSubmissionById = async (submissionId: number): Promise<SubmissionSummaryResponse | undefined> => {
		const submission = await submissionRepository.getSubmissionById(submissionId);
		if (_.isEmpty(submission)) {
			return;
		}

		const submissionDataSummary = await submissionRecordsRepository.getRecordsSummaryBySubmissionId(submissionId);
		const formattedDataSummary = buildDataSummary(submissionDataSummary);

		return createSubmissionSummaryResponse({
			...submission,
			data: formattedDataSummary,
		});
	};

	/**
	 * Gets submission records using the provided pagination settings and filter options.
	 *
	 * @param submissionId - Submission ID.
	 * @param paginationOptions.page - Page number.
	 * @param paginationOptions.pageSize - Maximum number of records per page.
	 * @param filterOptions.entityNames - Entity names to include.
	 * @param filterOptions.actionTypes - Action types to include.
	 * @param filterOptions.fileId - Optional file ID to include.
	 * @returns The matching submission records, ordered and paginated according to the provided options.
	 * @throws {BadRequest} If the submission does not exist or any requested entity name is invalid.
	 * @throws {InternalServerError} If the dictionary associated with the submission cannot be found.
	 */
	const getSubmissionDetailsById = async ({
		submissionId,
		paginationOptions,
		filterOptions,
	}: {
		submissionId: number;
		paginationOptions: PaginationOptions;
		filterOptions: { entityNames: string[]; actionTypes: SubmissionRecordActionType[]; fileId?: number };
	}): Promise<PaginatedResponse<SubmissionRecordResponse>> => {
		const submission = await submissionRepository.getSubmissionById(submissionId);
		if (!submission) {
			throw new BadRequest(`Submission '${submissionId}' not found`);
		}

		const dictionary = await dictionaryRepository.getDictionary(
			submission.dictionary.name,
			submission.dictionary.version,
		);

		if (!dictionary) {
			throw new InternalServerError(
				`Dictionary '${submission.dictionary.name}' version '${submission.dictionary.version}' not found`,
			);
		}

		const schemasDictionary: SchemasDictionary = {
			name: dictionary.name,
			version: dictionary.version,
			schemas: dictionary.dictionary,
		};

		const missingEntityNames = filterOptions.entityNames.filter((name) => !getSchemaByName(name, schemasDictionary));

		if (filterOptions.entityNames.length > 0 && missingEntityNames.length > 0) {
			throw new BadRequest(
				`Invalid entity name(s) '${missingEntityNames.join(', ')}' for Submission '${submissionId}'`,
			);
		}

		const submissionRecords = await submissionRecordsRepository.getBySubmissionId(
			submissionId,
			paginationOptions,
			filterOptions,
		);

		return {
			pagination: submissionRecords.pagination,
			records: submissionRecords.records.map(createSubmissionRecordResponse),
		};
	};

	/**
	 * Returns the file named by `fileId`, or throws BadRequest unless it belongs to `submissionId`.
	 */
	const assertFileBelongsToSubmission = async (submissionId: number, fileId: number): Promise<SubmissionFile> => {
		const submissionFile = await submissionFilesRepository.getById(fileId);
		if (!submissionFile || submissionFile.submissionId !== submissionId) {
			throw new BadRequest(`File '${fileId}' not found in Submission '${submissionId}'`);
		}
		return submissionFile;
	};

	/**
	 * Get the field-level validation errors for a single file within a Submission
	 * @param {Object} params
	 * @param {number} params.submissionId A Submission ID
	 * @param {number} params.fileId The ID of the file within the Submission
	 * @returns The name of the entity the file was submitted for, and the file's Submission Record errors
	 * normalized to a flat field-level shape
	 */
	const getSubmissionErrorsByFileId = async ({
		submissionId,
		fileId,
	}: {
		submissionId: number;
		fileId: number;
	}): Promise<{ entityName: string; errors: SubmissionRecordFieldError[] }> => {
		const { entityName } = await assertFileBelongsToSubmission(submissionId, fileId);

		const fileErrors = await submissionRecordsRepository.getErrorsByFileId(fileId);

		return {
			entityName,
			errors: fileErrors.flatMap((record) => mapSubmissionRecordErrorsToFieldErrors(record.errors, record.lineNumber)),
		};
	};

	/**
	 * Get the validation errors of every file of a Submission that has at least one error, ordered by file ID.
	 * @param {Object} params
	 * @param {number} params.submissionId A Submission ID
	 * @returns One error report per file with errors
	 * @throws {NotFound} When the Submission does not exist, or none of its files has errors
	 */
	const getSubmissionErrorReportsBySubmissionId = async ({
		submissionId,
	}: {
		submissionId: number;
	}): Promise<SubmissionFileErrorReport[]> => {
		const submission = await submissionRepository.getSubmissionById(submissionId);
		if (!submission) {
			throw new NotFound(`Submission '${submissionId}' not found`);
		}

		const [submissionFiles, recordErrors] = await Promise.all([
			submissionFilesRepository.getBySubmissionId(submissionId),
			submissionRecordsRepository.getErrorsBySubmissionId(submissionId),
		]);

		const errorsByFileId = recordErrors.reduce((errorsByFile, record) => {
			const fieldErrors = mapSubmissionRecordErrorsToFieldErrors(record.errors, record.lineNumber);
			errorsByFile.set(record.fileId, [...(errorsByFile.get(record.fileId) ?? []), ...fieldErrors]);
			return errorsByFile;
		}, new Map<number, SubmissionRecordFieldError[]>());

		const reports = submissionFiles
			.map((file) => ({ fileId: file.id, entityName: file.entityName, errors: errorsByFileId.get(file.id) ?? [] }))
			.filter((report) => report.errors.length > 0)
			.sort((reportA, reportB) => reportA.fileId - reportB.fileId);

		if (reports.length === 0) {
			throw new NotFound(`No errors found on Submission '${submissionId}'`);
		}

		return reports;
	};

	/**
	 * Get a dashboard-style summary of a single file's validation errors within a Submission: how many
	 * records have at least one error, and error counts grouped by field name and reason.
	 * @param {Object} params
	 * @param {number} params.submissionId A Submission ID
	 * @param {number} params.fileId The ID of the file within the Submission
	 * @returns The file's error summary
	 */
	const getSubmissionErrorsSummaryByFileId = async ({
		submissionId,
		fileId,
	}: {
		submissionId: number;
		fileId: number;
	}): Promise<SubmissionErrorsSummary> => {
		await assertFileBelongsToSubmission(submissionId, fileId);

		const recordErrors = await submissionRecordsRepository.getErrorsByFileId(fileId);

		const recordsWithErrors = recordErrors.filter((record) => record.errors && record.errors.length > 0).length;
		const fieldErrors = recordErrors.flatMap((record) =>
			mapSubmissionRecordErrorsToFieldErrors(record.errors, record.lineNumber),
		);

		return {
			recordsWithErrors,
			errorsByFieldAndReason: groupFieldErrorsByFieldAndReason(fieldErrors),
		};
	};

	/**
	 * Gets the data of a Submission File to download.
	 *
	 * - The headers are the field names of the file's schema. When the file has UPDATE or DELETE records, a `systemId`
	 *   column is added at the end, empty for INSERT records.
	 * - Each row is one of the file's records, ordered by the line it was submitted on.
	 * - UPDATE rows are the record's current Submitted Data with the update applied, so fields the update removes
	 *   are empty, or only the update's new values when that Submitted Data is not found.
	 *
	 * @throws {BadRequest} If the submission does not exist, or the file is not found in the submission.
	 * @throws {InternalServerError} If the dictionary or schema associated with the file cannot be found.
	 * @throws {ServiceUnavailable} When a database query fails.
	 */
	const getSubmissionFileData = async (submissionId: number, fileId: number): Promise<SubmissionFileData> => {
		const submission = await submissionRepository.getSubmissionById(submissionId);
		if (!submission) {
			throw new BadRequest(`Submission '${submissionId}' not found`);
		}

		const file = await submissionFilesRepository.getById(fileId);
		if (!file || file.submissionId !== submissionId) {
			throw new BadRequest(`File with ID '${fileId}' not found in Submission '${submissionId}'`);
		}

		const dictionary = await dictionaryRepository.getDictionary(
			submission.dictionary.name,
			submission.dictionary.version,
		);
		if (!dictionary) {
			throw new InternalServerError(
				`Dictionary '${submission.dictionary.name}' version '${submission.dictionary.version}' not found`,
			);
		}

		const schema = getSchemaByName(file.entityName, {
			name: dictionary.name,
			version: dictionary.version,
			schemas: dictionary.dictionary,
		});
		if (!schema) {
			throw new InternalServerError(
				`Schema '${file.entityName}' not found in Dictionary '${dictionary.name}' version '${dictionary.version}'`,
			);
		}

		const { records } = await submissionRecordsRepository.getBySubmissionId(submissionId, undefined, { fileId });

		const updatedSystemIds = records.flatMap((record) =>
			record.actionType === 'UPDATE' && isSubmissionUpdateData(record.data) ? [record.data.systemId] : [],
		);
		const submittedData = await submittedDataRepository.getSubmittedDataBySystemIds(updatedSystemIds);
		const submittedDataBySystemId = new Map(submittedData.map((data) => [data.systemId, data.data]));

		return {
			submissionId,
			fileId,
			entityName: file.entityName,
			...buildSubmissionFileData({ schema, records, submittedDataBySystemId }),
		};
	};

	/**
	 * Get an active Submission by Organization
	 * @param {Object} params
	 * @param {number} params.categoryId
	 * @param {string} params.username
	 * @param {string} params.organization
	 * @returns One Active Submission
	 */
	const getActiveSubmissionByOrganization = async ({
		categoryId,
		username,
		organization,
	}: {
		categoryId: number;
		username: string;
		organization: string;
	}): Promise<SubmissionSummaryResponse | undefined> => {
		const submission = await submissionRepository.getActiveSubmission({
			organization,
			username,
			categoryId,
		});
		if (_.isEmpty(submission)) {
			return;
		}

		const submissionDataSummary = await submissionRecordsRepository.getRecordsSummaryBySubmissionId(submission.id);
		const formattedDataSummary = buildDataSummary(submissionDataSummary);

		return createSubmissionSummaryResponse({
			...submission,
			data: formattedDataSummary,
		});
	};

	/**
	 * Finds the user's Active Submission for the category and organization, or creates an `OPEN` one with no records,
	 * and returns its ID.
	 *
	 * The existing Submission's status is checked when it is looked up, without locking the Submission. The returned
	 * Submission accepted changes at that moment, but its status can change afterwards.
	 *
	 * @throws {StatusConflict} When the existing Active Submission's status does not allow changes, i.e. it is not
	 * `OPEN`, `VALID` or `INVALID`.
	 * @throws {InternalServerError} When a new Submission is needed and the category has no active dictionary.
	 * @throws {ServiceUnavailable} When a database query fails.
	 */
	const getOrCreateActiveSubmission = async (params: {
		username: string;
		categoryId: number;
		organization: string;
	}): Promise<number> => {
		const { categoryId, username, organization } = params;
		const { getActiveDictionaryByCategory } = categoryRepository;

		const activeSubmission = await submissionRepository.getActiveSubmission({
			categoryId,
			username,
			organization,
		});

		if (activeSubmission) {
			if (!isSubmissionActive(activeSubmission.status)) {
				throw new StatusConflict(`Existing submission with status '${activeSubmission.status}' cannot be modified`);
			}
			return activeSubmission.id;
		}

		const currentDictionary = await getActiveDictionaryByCategory(categoryId);

		if (!currentDictionary) {
			throw new InternalServerError(`Dictionary in category '${categoryId}' not found`);
		}

		const newSubmissionInput: NewSubmission = {
			createdBy: username,
			dictionaryCategoryId: categoryId,
			dictionaryId: currentDictionary.id,
			organization: organization,
			status: SUBMISSION_STATUS.OPEN,
		};

		return submissionRepository.save(newSubmissionInput);
	};

	type UnknownCategoryResult = { status: 'UNKNOWN_CATEGORY'; description: string };
	/**
	 * Validates and Creates the Entities Schemas of the Active Submission and stores it in the database
	 * @param {object} params
	 * @param {Record<string, unknown>[]} params.records An array of records
	 * @param {string} params.entityName Entity Name of the Records
	 * @param {number} params.categoryId Category ID of the Submission
	 * @param {string} params.organization Organization name
	 * @param {string} params.username User name creating the Submission
	 * @returns The Active Submission created or Updated
	 */
	const submit = async ({
		data,
		categoryId,
		organization,
		username,
	}: {
		data: EntityData;
		categoryId: number;
		organization: string;
		username: string;
	}): Promise<SubmitDataResult | UnknownCategoryResult> => {
		const entityNames = Object.keys(data);
		logger.info(
			LOG_MODULE,
			`Processing '${entityNames.length}' entities on category id '${categoryId}' organization '${organization}'`,
		);
		if (entityNames.length === 0) {
			return {
				status: ACTIVE_SUBMISSION_STATUS.INVALID_SUBMISSION,
				description: 'No valid data for submission',
			};
		}

		const currentDictionary = await categoryRepository.getActiveDictionaryByCategory(categoryId);

		if (_.isEmpty(currentDictionary)) {
			return {
				status: 'UNKNOWN_CATEGORY',
				description: `Category '${categoryId}' is not available: either this is an invalid ID or the category has no Dictionary registered.`,
			};
		}

		const schemasDictionary: SchemasDictionary = {
			name: currentDictionary.name,
			version: currentDictionary.version,
			schemas: currentDictionary.schemas,
		};

		// Validate entity name
		const invalidEntities = entityNames.filter((name) => !getSchemaByName(name, schemasDictionary));
		if (invalidEntities.length) {
			return {
				status: ACTIVE_SUBMISSION_STATUS.INVALID_SUBMISSION,
				description: `Invalid entity name '${invalidEntities}' for submission`,
			};
		}

		// Get Active Submission or Open a new one
		let activeSubmissionId: number;
		try {
			activeSubmissionId = await getOrCreateActiveSubmission({ categoryId, username, organization });
		} catch (error) {
			if (error instanceof StatusConflict || error instanceof InternalServerError) {
				return {
					status: ACTIVE_SUBMISSION_STATUS.INVALID_SUBMISSION,
					description: error.message,
				};
			}
			throw error;
		}

		// Schema validation runs asynchronously and does not block execution.
		// The results will be saved to the database.
		submissionProcessor.processInsertRecordsAsync({
			records: data,
			submissionId: activeSubmissionId,
			schemasDictionary,
			username,
		});

		return {
			status: ACTIVE_SUBMISSION_STATUS.PROCESSING,
			description: 'Submission records are being processed',
			submissionId: activeSubmissionId,
		};
	};

	/**
	 * Validates the uploaded files against the active submission's entity schemas and stores
	 * the parsed records in the database. When `sync` is true, awaits parsing and returns
	 * per-file results; when false (default), parsing runs in the background.
	 */
	const submitFiles = async ({
		files,
		categoryId,
		organization,
		username,
		fileEntityMap,
		sync = false,
	}: {
		files: Express.Multer.File[];
		categoryId: number;
		organization: string;
		username: string;
		fileEntityMap?: FilenameEntityPair[];
		sync?: boolean;
	}): Promise<SubmitFileResult | UnknownCategoryResult> => {
		logger.info(LOG_MODULE, `Processing '${files.length}' files on category id '${categoryId}'`);

		if (files.length === 0) {
			return {
				status: ACTIVE_SUBMISSION_STATUS.INVALID_SUBMISSION,
				description: 'No valid files for submission',
				batchErrors: [],
				fileResults: [],
				inProcessEntities: [],
			};
		}

		const currentDictionary = await categoryRepository.getActiveDictionaryByCategory(categoryId);

		if (_.isEmpty(currentDictionary)) {
			return {
				status: 'UNKNOWN_CATEGORY',
				description: `Category '${categoryId}' is not available: either this is an invalid ID or the category has no Dictionary registered.`,
			};
		}

		const schemasDictionary: SchemasDictionary = {
			name: currentDictionary.name,
			version: currentDictionary.version,
			schemas: currentDictionary.schemas,
		};

		// step 1 Validation. Validate entity type (filename matches dictionary entities, remove duplicates)
		const { validFileEntity, batchErrors: fileNamesErrors } = await resolveFileEntities(
			files,
			schemasDictionary.schemas,
			fileEntityMap,
		);

		if (_.isEmpty(validFileEntity)) {
			logger.debug(LOG_MODULE, `No valid files for submission`);
		}

		// step 2 Validation. Validate fieldNames (missing required fields based on schema)
		const { checkedEntities, fieldNameErrors } = await checkEntityFieldNames(validFileEntity);

		const batchErrors = [...fileNamesErrors, ...fieldNameErrors];
		const entitiesToProcess = Object.keys(checkedEntities);

		if (_.isEmpty(checkedEntities)) {
			logger.info(LOG_MODULE, 'Found errors on Submission files.', JSON.stringify(batchErrors));
			return {
				status: ACTIVE_SUBMISSION_STATUS.INVALID_SUBMISSION,
				description: 'No valid entities in submission',
				batchErrors,
				fileResults: [],
				inProcessEntities: entitiesToProcess,
			};
		}

		// Get Active Submission or Open a new one
		let activeSubmissionId: number;
		try {
			activeSubmissionId = await getOrCreateActiveSubmission({ categoryId, username, organization });
		} catch (error) {
			if (error instanceof StatusConflict || error instanceof InternalServerError) {
				return {
					status: ACTIVE_SUBMISSION_STATUS.INVALID_SUBMISSION,
					description: error.message,
					batchErrors: [],
					fileResults: [],
					inProcessEntities: [],
				};
			}
			throw error;
		}

		// TODO: Add files to submission, then run validation separately. Currently these processes are both
		//       done by the function that adds the files to the submission.

		// Parsing always starts immediately. When sync=true (default) the response waits for results;
		// when sync=false it runs in the background and fileResults will be empty in the response.
		// Schema validation always runs in a background worker thread regardless of this flag.
		const parsePromise = submissionProcessor.addFilesToSubmissionAsync(checkedEntities, activeSubmissionId, username);
		const fileResults: FileParseResult[] = sync ? await parsePromise : [];

		if (batchErrors.length === 0) {
			return {
				status: ACTIVE_SUBMISSION_STATUS.PROCESSING,
				description: 'Submission files are being processed',
				submissionId: activeSubmissionId,
				batchErrors,
				fileResults,
				inProcessEntities: entitiesToProcess,
			};
		}

		return {
			status: ACTIVE_SUBMISSION_STATUS.PARTIAL_SUBMISSION,
			description: 'Some Submission files are being processed while others were unable to process',
			submissionId: activeSubmissionId,
			batchErrors,
			fileResults,
			inProcessEntities: entitiesToProcess,
		};
	};

	return {
		commitSubmission,
		deleteActiveSubmissionById,
		deleteByFileId,
		getSubmissionsByCategory,
		getSubmissionById,
		getSubmissionDetailsById,
		getSubmissionErrorsByFileId,
		getSubmissionErrorReportsBySubmissionId,
		getSubmissionErrorsSummaryByFileId,
		getSubmissionFileData,
		getActiveSubmissionByOrganization,
		getOrCreateActiveSubmission,
		submit,
		submitFiles,
	};
};

export default submissionService;
