import { TransactionRollbackError } from 'drizzle-orm';
import * as _ from 'lodash-es';

import type { Dictionary as SchemasDictionary } from '@overture-stack/lectern-client';
import type { SubmissionDeleteData } from '@overture-stack/lyric-data-model/models';
import { SQON } from '@overture-stack/sqon-builder';

import { BaseDependencies } from '../../config/config.js';
import categoryRepository from '../../repository/categoryRepository.js';
import createSubmissionFilesRepository from '../../repository/submissionFilesRepository.js';
import createSubmissionRecordsRepository from '../../repository/submissionRecordsRepository.js';
import submittedRepository from '../../repository/submittedRepository.js';
import { convertSqonToQuery } from '../../utils/convertSqonToQuery.js';
import { getDictionarySchemaRelations } from '../../utils/dictionarySchemaRelations.js';
import { InternalServerError, StatusConflict } from '../../utils/errors.js';
import { genericSubmissionFileName, getSizeInBytes, toLineNumber } from '../../utils/fileUtils.js';
import type { PaginatedResult } from '../../utils/result.js';
import {
	describeStagedActions,
	findStagedActionsForSystemIds,
	isDeleteSubmissionRecord,
	resolveDeleteStagingConflicts,
} from '../../utils/submissionRecordUtils.js';
import {
	fetchDataErrorResponse,
	getEntityNamesFromFilterOptions,
	transformmSubmittedDataToSubmissionDeleteData,
} from '../../utils/submittedDataUtils.js';
import {
	ACTIVE_SUBMISSION_STATUS,
	type ActiveSubmissionStatus,
	PaginationOptions,
	SubmittedDataResponse,
	VIEW_TYPE,
	type ViewType,
} from '../../utils/types.js';
import submissionProcessorFactory from '../submission/submissionProcessor.js';
import submissionService from '../submission/submissionService.js';
import searchDataRelations from './searchDataRelations.js';
import viewMode from './viewMode.js';

const PAGINATION_ERROR_MESSAGES = {
	INVALID_CATEGORY_ID: 'Invalid Category ID',
	NO_DATA_FOUND: 'No Submitted data found',
} as const;

const submittedData = (dependencies: BaseDependencies) => {
	const LOG_MODULE = 'SUBMITTED_DATA_SERVICE';
	const submittedDataRepo = submittedRepository(dependencies);
	const submissionProcessor = submissionProcessorFactory.create(dependencies);
	const submissionRecordsRepository = createSubmissionRecordsRepository(dependencies);
	const submissionFilesRepository = createSubmissionFilesRepository(dependencies);

	const { logger } = dependencies;
	const { convertRecordsToCompoundDocuments } = viewMode(dependencies);
	const { searchDirectDependents } = searchDataRelations(dependencies);

	const deleteSubmittedDataBySystemId = async (
		categoryId: number,
		systemId: string,
		username: string,
	): Promise<{
		description: string;
		inProcessEntities: string[];
		status: ActiveSubmissionStatus;
		submissionId?: string;
	}> => {
		const { getSubmittedDataBySystemId } = submittedDataRepo;
		const { getActiveDictionaryByCategory } = categoryRepository(dependencies);
		const { getOrCreateActiveSubmission } = submissionService(dependencies);

		// get SubmittedData by SystemId
		const foundRecordToDelete = await getSubmittedDataBySystemId(systemId);

		if (!foundRecordToDelete) {
			return {
				status: ACTIVE_SUBMISSION_STATUS.INVALID_SUBMISSION,
				description: `No Submitted data found with systemId '${systemId}'`,
				inProcessEntities: [],
			};
		}
		logger.info(LOG_MODULE, `Found Submitted Data with system ID '${systemId}'`);

		if (foundRecordToDelete.dictionaryCategoryId !== categoryId) {
			return {
				status: ACTIVE_SUBMISSION_STATUS.INVALID_SUBMISSION,
				description: `Invalid Category ID '${categoryId}' for system ID '${systemId}'`,
				inProcessEntities: [],
			};
		}

		// get current dictionary
		const currentDictionary = await getActiveDictionaryByCategory(categoryId);

		if (!currentDictionary) {
			return {
				status: ACTIVE_SUBMISSION_STATUS.INVALID_SUBMISSION,
				description: `Dictionary not found`,
				inProcessEntities: [],
			};
		}

		// get dictionary relations
		const dictionaryRelations = getDictionarySchemaRelations(currentDictionary.schemas);

		const recordDependents = await searchDirectDependents({
			categoryId: foundRecordToDelete.dictionaryCategoryId,
			data: foundRecordToDelete.data,
			dictionaryRelations,
			entityName: foundRecordToDelete.entityName,
			organization: foundRecordToDelete.organization,
			systemId: foundRecordToDelete.systemId,
		});
		logger.info(LOG_MODULE, `Found ${recordDependents.length} dependendencies on systemId '${systemId}'`);

		const submittedDataToDelete = [foundRecordToDelete, ...recordDependents];

		const recordsToDeleteMap = transformmSubmittedDataToSubmissionDeleteData(submittedDataToDelete);

		// Get Active Submission or Open a new one
		let activeSubmissionId: number;
		try {
			activeSubmissionId = await getOrCreateActiveSubmission({
				categoryId: foundRecordToDelete.dictionaryCategoryId,
				username,
				organization: foundRecordToDelete.organization,
			});
		} catch (error) {
			if (error instanceof StatusConflict || error instanceof InternalServerError) {
				return {
					status: ACTIVE_SUBMISSION_STATUS.INVALID_SUBMISSION,
					description: error.message,
					inProcessEntities: [],
				};
			}
			throw error;
		}

		let stagedVersion: number;
		let entitiesToProcess: string[];
		try {
			({ stagedVersion, entitiesToProcess } = await dependencies.db.transaction(async (tx) => {
				// Throws StatusConflict and rolls back if the Submission's status no longer allows changes
				const newVersion = await submissionProcessor.markSubmissionAsChanged(activeSubmissionId, username, tx);

				// Check what the Active Submission already has pending for these systemIds before staging anything new: a
				// pending UPDATE is a conflict (reject, consistent with how the same conflict is handled at validation
				// time), a pending DELETE is a duplicate (skip it). The check runs under the Submission's lock, so no
				// other request can stage a change for these systemIds, or remove one, until this one is committed
				const existingSubmissionRecords = await submissionRecordsRepository.getBySubmissionId(
					activeSubmissionId,
					undefined,
					{ actionTypes: ['UPDATE', 'DELETE'] },
					tx,
				);

				const { filteredRecordsToDeleteMap, conflictingSystemIds, duplicateSystemIds } = resolveDeleteStagingConflicts(
					recordsToDeleteMap,
					existingSubmissionRecords.records,
				);

				if (conflictingSystemIds.length > 0) {
					throw new StatusConflict(
						`System ID(s) '${conflictingSystemIds.join(', ')}' already have a pending update staged on Submission '${activeSubmissionId}'. Resolve the conflicting update before deleting.`,
					);
				}

				if (duplicateSystemIds.length > 0) {
					logger.info(
						LOG_MODULE,
						`System ID(s) '${duplicateSystemIds.join(', ')}' are already staged for deletion on Submission '${activeSubmissionId}', skipping duplicate`,
					);
				}

				// Nothing new to stage: rolling back keeps the Submission's status and version as they were
				if (Object.keys(filteredRecordsToDeleteMap).length === 0) {
					tx.rollback();
				}

				const saveDeleteFile = async ({
					entityName,
					isSystemGenerated,
					parentRecordId,
					records,
				}: {
					entityName: string;
					isSystemGenerated: boolean;
					parentRecordId?: number;
					records: SubmissionDeleteData[];
				}): Promise<number[]> => {
					const savedFileId = await submissionFilesRepository.save(
						{
							entityName,
							fileName: genericSubmissionFileName(),
							fileSize: getSizeInBytes(JSON.stringify(records)),
							isSystemGenerated,
							submissionId: activeSubmissionId,
						},
						tx,
					);
					return submissionRecordsRepository.saveManyForFile(
						savedFileId,
						records.map((record, index) => ({
							actionType: 'DELETE',
							data: record,
							parentRecordId,
							state: 'RECEIVED',
							lineNumber: toLineNumber(index),
						})),
						tx,
					);
				};

				// The requested record is the user's; its dependents are deleted by the system, in separate files whose
				// records point back to it
				const isRequestedRecord = (entityName: string, record: SubmissionDeleteData) =>
					entityName === foundRecordToDelete.entityName && record.systemId === foundRecordToDelete.systemId;

				const requestedRecords = (filteredRecordsToDeleteMap[foundRecordToDelete.entityName] ?? []).filter((record) =>
					isRequestedRecord(foundRecordToDelete.entityName, record),
				);

				// When the requested record was already staged for deletion, its dependents point to that staged record
				let parentRecordId = existingSubmissionRecords.records
					.filter(isDeleteSubmissionRecord)
					.find((record) => isRequestedRecord(record.entityName, record.data))?.id;

				if (requestedRecords.length > 0) {
					[parentRecordId] = await saveDeleteFile({
						entityName: foundRecordToDelete.entityName,
						isSystemGenerated: false,
						records: requestedRecords,
					});
				}

				for (const [entityName, entityRecords] of Object.entries(filteredRecordsToDeleteMap)) {
					const dependents = entityRecords.filter((record) => !isRequestedRecord(entityName, record));
					if (dependents.length > 0) {
						await saveDeleteFile({ entityName, isSystemGenerated: true, parentRecordId, records: dependents });
					}
				}

				return { stagedVersion: newVersion, entitiesToProcess: Object.keys(filteredRecordsToDeleteMap) };
			}));
		} catch (error) {
			if (error instanceof TransactionRollbackError) {
				return {
					status: ACTIVE_SUBMISSION_STATUS.PROCESSING,
					description: 'All requested records are already staged for deletion on the Active Submission',
					submissionId: activeSubmissionId.toString(),
					inProcessEntities: [],
				};
			}
			if (error instanceof StatusConflict) {
				logger.info(LOG_MODULE, `Rejected delete of system ID '${systemId}': ${error.message}`);
				return {
					status: ACTIVE_SUBMISSION_STATUS.INVALID_SUBMISSION,
					description: error.message,
					inProcessEntities: [],
				};
			}
			throw error;
		}

		// Perform Schema Data validation of the staged version in a worker thread
		dependencies.workerPool.dataValidation({ submissionId: activeSubmissionId, username, version: stagedVersion });

		logger.info(LOG_MODULE, `Added '${entitiesToProcess.length}' records to be deleted on the Active Submission`);

		return {
			status: ACTIVE_SUBMISSION_STATUS.PROCESSING,
			description: 'Submission data is being processed',
			submissionId: activeSubmissionId.toString(),
			inProcessEntities: entitiesToProcess,
		};
	};

	/**
	 * Describes every record of an edit request that doesn't identify exactly one Submitted Data record of `entityName`
	 * in this category and organization. A record is reported when:
	 * - it has no `systemId`;
	 * - its `systemId` appears more than once in `records`;
	 * - its `systemId` is not found. A System ID of another entity, category or organization is reported as not found,
	 *   the same as one that doesn't exist.
	 *
	 * @returns A description listing each kind of problem found, or `undefined` when every record is recognized.
	 * @throws {ServiceUnavailable} When the Submitted Data query fails.
	 *
	 * @example
	 * // Records on lines 3 and 4 have no systemId, 'TGR1425' is sent twice and 'BR8912' doesn't exist
	 * await describeUnrecognizedEditRecords({ categoryId: 1, entityName: 'animals', organization: 'zoo', records });
	 * // "Records on line(s) 3, 4 have no systemId. System ID(s) 'TGR1425' appear more than once in the request.
	 * //  System ID(s) 'BR8912' not found in entity 'animals' of organization 'zoo'."
	 */
	const describeUnrecognizedEditRecords = async ({
		categoryId,
		entityName,
		organization,
		records,
	}: {
		categoryId: number;
		entityName: string;
		organization: string;
		records: Record<string, unknown>[];
	}): Promise<string | undefined> => {
		const linesWithoutSystemId: number[] = [];
		const systemIdCounts = new Map<string, number>();
		records.forEach((record, index) => {
			const systemId = record['systemId'];
			if (systemId === undefined || systemId === null || systemId === '') {
				linesWithoutSystemId.push(toLineNumber(index));
				return;
			}
			systemIdCounts.set(String(systemId), (systemIdCounts.get(String(systemId)) ?? 0) + 1);
		});

		const requestedSystemIds = [...systemIdCounts.keys()];
		const repeatedSystemIds = requestedSystemIds.filter((systemId) => (systemIdCounts.get(systemId) ?? 0) > 1);

		const foundSystemIds = new Set(
			(await submittedDataRepo.getSubmittedDataBySystemIds(requestedSystemIds))
				.filter(
					(found) =>
						found.entityName === entityName &&
						found.organization === organization &&
						found.dictionaryCategoryId === categoryId,
				)
				.map((found) => found.systemId),
		);
		const notFoundSystemIds = requestedSystemIds.filter((systemId) => !foundSystemIds.has(systemId));

		const problems = [
			...(linesWithoutSystemId.length > 0
				? [`Records on line(s) ${linesWithoutSystemId.join(', ')} have no systemId`]
				: []),
			...(repeatedSystemIds.length > 0
				? [`System ID(s) '${repeatedSystemIds.join(', ')}' appear more than once in the request`]
				: []),
			...(notFoundSystemIds.length > 0
				? [
						`System ID(s) '${notFoundSystemIds.join(', ')}' not found in entity '${entityName}' of organization '${organization}'`,
					]
				: []),
		];
		if (problems.length === 0) {
			return undefined;
		}
		logger.info(LOG_MODULE, `Rejected edit on entity '${entityName}': ${problems.join('. ')}`);
		return `${problems.join('. ')}.`;
	};

	const editSubmittedData = async ({
		categoryId,
		entityName,
		organization,
		records,
		username,
	}: {
		categoryId: number;
		entityName: string;
		organization: string;
		records: Record<string, unknown>[];
		username: string;
	}): Promise<{
		description?: string;
		submissionId?: number;
		status: string;
	}> => {
		logger.info(
			LOG_MODULE,
			`Processing '${records.length}' records on category id '${categoryId}' organization '${organization}'`,
		);
		const { getActiveDictionaryByCategory } = categoryRepository(dependencies);
		const { getOrCreateActiveSubmission } = submissionService(dependencies);
		const { processEditRecordsAsync } = submissionProcessor;

		if (records.length === 0) {
			return {
				status: ACTIVE_SUBMISSION_STATUS.INVALID_SUBMISSION,
				description: 'No valid records provided.',
			};
		}

		const currentDictionary = await getActiveDictionaryByCategory(categoryId);

		if (_.isEmpty(currentDictionary)) {
			return {
				status: ACTIVE_SUBMISSION_STATUS.INVALID_SUBMISSION,
				description: `Dictionary in category '${categoryId}' not found`,
			};
		}

		const schemasDictionary: SchemasDictionary = {
			name: currentDictionary.name,
			version: currentDictionary.version,
			schemas: currentDictionary.schemas,
		};

		// Validate entity name
		const entitySchema = schemasDictionary.schemas.find((item) => item.name === entityName);
		if (!entitySchema) {
			return {
				status: ACTIVE_SUBMISSION_STATUS.INVALID_SUBMISSION,
				description: `Invalid entity name ${entityName} for submission`,
			};
		}

		const unrecognizedRecordsDescription = await describeUnrecognizedEditRecords({
			categoryId,
			entityName,
			organization,
			records,
		});
		if (unrecognizedRecordsDescription) {
			return {
				status: ACTIVE_SUBMISSION_STATUS.INVALID_SUBMISSION,
				description: unrecognizedRecordsDescription,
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

		// Only one UPDATE or DELETE can be staged for a system ID, so validation and commit always apply the same change
		const existingSubmissionRecords = await submissionRecordsRepository.getBySubmissionId(
			activeSubmissionId,
			undefined,
			{ actionTypes: ['UPDATE', 'DELETE'] },
		);
		const { updatedSystemIds, deletedSystemIds } = findStagedActionsForSystemIds({
			entityName,
			existingSubmissionRecords: existingSubmissionRecords.records,
			systemIds: records.map((record) => String(record['systemId'])),
		});
		const stagedActions = describeStagedActions({ updatedSystemIds, deletedSystemIds });
		if (stagedActions) {
			logger.info(LOG_MODULE, `Rejected edit on Submission '${activeSubmissionId}': it already has ${stagedActions}`);
			return {
				status: ACTIVE_SUBMISSION_STATUS.INVALID_SUBMISSION,
				description: `Submission '${activeSubmissionId}' already has ${stagedActions}. Remove the file that caused the staged change before editing these records again.`,
			};
		}

		// Running Schema validation in the background do not need to wait
		// Result of validations will be stored in database
		processEditRecordsAsync(records, {
			submissionId: activeSubmissionId,
			schema: entitySchema,
			username,
		});

		return {
			status: ACTIVE_SUBMISSION_STATUS.PROCESSING,
			description: 'Submission records are being processed',
			submissionId: activeSubmissionId,
		};
	};

	/**
	 * Fetches submitted data from the database based on the provided category ID, pagination options, and filter options.
	 *
	 * This function retrieves a list of submitted data associated with the specified `categoryId`.
	 * It also supports pagination, view representation and filtering based on entity names or a compound condition.
	 * The returned data includes both the retrieved records and metadata about the total number of records.
	 *
	 * @param categoryId - The ID of the category for which data is being fetched.
	 * @param paginationOptions - An object containing pagination options, such as page number and items per page.
	 * @param filterOptions - An object containing options for filtering the data.
	 * @param filterOptions.entityName - An optional array of entity names to filter the data by.
	 * @param filterOptions.view - An optional flag indicating the view type
	 * @param filterOptions.organization - An optional array of organizations to filter the data by. if not provided, no organization filter is applied.
	 * @returns A promise that resolves to an object containing:
	 * - `result`: An array of `SubmittedDataResponse` objects, representing the fetched data.
	 * - `metadata`: An object containing metadata about the fetched data, including the total number of records.
	 *   If an error occurs during data retrieval, `metadata` will include an `errorMessage` property.
	 */
	const getSubmittedDataByCategory = async (
		categoryId: number,
		paginationOptions: PaginationOptions,
		filterOptions: { entityName?: string[]; view: ViewType; organizations?: string[] },
	): Promise<PaginatedResult<SubmittedDataResponse>> => {
		const { getSubmittedDataByCategoryIdPaginated, getTotalRecordsByCategoryId } = submittedDataRepo;

		const { getCategoryById } = categoryRepository(dependencies);

		const category = await getCategoryById(categoryId);

		if (!category?.activeDictionary) {
			return fetchDataErrorResponse(PAGINATION_ERROR_MESSAGES.INVALID_CATEGORY_ID);
		}

		const defaultCentricEntity = category.defaultCentricEntity || undefined;

		let recordsPaginated = await getSubmittedDataByCategoryIdPaginated(categoryId, paginationOptions, {
			entityNames: getEntityNamesFromFilterOptions(filterOptions, defaultCentricEntity),
			organizations: filterOptions.organizations,
		});

		if (recordsPaginated.length === 0) {
			return fetchDataErrorResponse(PAGINATION_ERROR_MESSAGES.NO_DATA_FOUND);
		}

		if (filterOptions.view === VIEW_TYPE.Values.compound) {
			recordsPaginated = await convertRecordsToCompoundDocuments({
				categoryId: category.id,
				dictionary: category.activeDictionary.dictionary,
				records: recordsPaginated,
				defaultCentricEntity: defaultCentricEntity,
			});
		}

		const totalRecords = await getTotalRecordsByCategoryId(categoryId, {
			entityNames: getEntityNamesFromFilterOptions(filterOptions, defaultCentricEntity),
			organizations: filterOptions.organizations,
		});

		logger.info(LOG_MODULE, `Retrieved '${recordsPaginated.length}' Submitted data on categoryId '${categoryId}'`);

		return {
			result: recordsPaginated,
			metadata: {
				totalRecords,
			},
		};
	};

	/**
	 * Fetches submitted data from the database based on the provided category ID, organization, pagination options, and optional filter options.
	 *
	 * This function retrieves a list of submitted data associated with the specified `categoryId` and `organization`.
	 * It supports a view representation, pagination and optional filtering using a structured query (`sqon`) or entity names.
	 * The result includes both the fetched data and metadata such as the total number of records and an error message if applicable.
	 *
	 * @param categoryId - The ID of the category for which data is being fetched.
	 * @param organization - The name of the organization to filter the data by.
	 * @param paginationOptions - An object containing pagination options, such as page number and items per page.
	 * @param filterOptions - Optional filtering options.
	 * @param filterOptions.sqon - An optional Structured Query Object Notation (SQON) for advanced filtering criteria.
	 * @param filterOptions.entityName - An optional array of entity names to filter the data by. Can include undefined entries.
	 * @param filterOptions.view - An optional flag indicating the view type
	 * @returns A promise that resolves to an object containing:
	 * - `result`: An array of `SubmittedDataResponse` objects, representing the fetched data.
	 * - `metadata`: An object containing metadata about the fetched data, including the total number of records.
	 *   If an error occurs during data retrieval, `metadata` will include an `errorMessage` property.
	 */
	const getSubmittedDataByOrganization = async (
		categoryId: number,
		organization: string,
		paginationOptions: PaginationOptions,
		filterOptions: { sqon?: SQON; entityName?: string[]; view: ViewType },
	): Promise<PaginatedResult<SubmittedDataResponse>> => {
		const { getSubmittedDataByCategoryIdAndOrganizationPaginated, getTotalRecordsByCategoryIdAndOrganization } =
			submittedDataRepo;
		const { getCategoryById } = categoryRepository(dependencies);

		const category = await getCategoryById(categoryId);

		if (!category?.activeDictionary) {
			return fetchDataErrorResponse(PAGINATION_ERROR_MESSAGES.INVALID_CATEGORY_ID);
		}

		const defaultCentricEntity = category.defaultCentricEntity || undefined;

		const sqonQuery = convertSqonToQuery(filterOptions?.sqon);

		let recordsPaginated = await getSubmittedDataByCategoryIdAndOrganizationPaginated(
			categoryId,
			organization,
			paginationOptions,
			{
				sql: sqonQuery,
				entityNames: getEntityNamesFromFilterOptions(filterOptions, defaultCentricEntity),
			},
		);

		if (recordsPaginated.length === 0) {
			return fetchDataErrorResponse(PAGINATION_ERROR_MESSAGES.NO_DATA_FOUND);
		}

		if (filterOptions.view === VIEW_TYPE.Values.compound) {
			recordsPaginated = await convertRecordsToCompoundDocuments({
				categoryId: category.id,
				dictionary: category.activeDictionary.dictionary,
				records: recordsPaginated,
				defaultCentricEntity: defaultCentricEntity,
			});
		}

		const totalRecords = await getTotalRecordsByCategoryIdAndOrganization(categoryId, organization, {
			sql: sqonQuery,
			entityNames: getEntityNamesFromFilterOptions(filterOptions, defaultCentricEntity),
		});

		logger.info(
			LOG_MODULE,
			`Retrieved '${recordsPaginated.length}' Submitted data on categoryId '${categoryId}' organization '${organization}'`,
		);

		return {
			result: recordsPaginated,
			metadata: {
				totalRecords,
			},
		};
	};

	/**
	 * Fetches submitted data from the database based on the specified category ID and system ID.
	 *
	 * This function retrieves the submitted data associated with a given `categoryId` and `systemId`.
	 * It supports a view representation defined by the `filterOptions`. The result includes both the
	 * fetched data and metadata, including an error message if applicable.
	 *
	 * @param categoryId - The ID of the category for which data is being fetched.
	 * @param systemId - The unique identifier for the system associated with the submitted data.
	 * @param filterOptions - An object containing options for data representation.
	 * @param filterOptions.view - The desired view type for the data representation, such as 'flat' or 'compound'.
	 * @returns A promise that resolves to an object containing:
	 * - `result`: The fetched `SubmittedDataResponse`, or `undefined` if no data is found.
	 * - `metadata`: An object containing metadata about the fetched data, including an optional `errorMessage` property.
	 */
	const getSubmittedDataBySystemId = async (
		categoryId: number,
		systemId: string,
		filterOptions: { view: ViewType },
	): Promise<{
		result: SubmittedDataResponse | undefined;
		metadata: { errorMessage?: string };
	}> => {
		// get SubmittedData by SystemId
		const foundRecord = await submittedDataRepo.getSubmittedDataBySystemId(systemId);
		logger.info(LOG_MODULE, `Found Submitted Data with system ID '${systemId}'`);

		if (!foundRecord) {
			return { result: undefined, metadata: { errorMessage: `No Submitted data found with systemId '${systemId}'` } };
		}

		if (foundRecord.dictionaryCategoryId !== categoryId) {
			return {
				result: undefined,
				metadata: { errorMessage: `Invalid Category ID '${categoryId}' for system ID '${systemId}'` },
			};
		}

		let recordResponse: SubmittedDataResponse = {
			data: foundRecord.data,
			entityName: foundRecord.entityName,
			isValid: foundRecord.isValid,
			organization: foundRecord.organization,
			systemId: foundRecord.systemId,
		};

		if (filterOptions.view === VIEW_TYPE.Values.compound) {
			const { getCategoryById } = categoryRepository(dependencies);

			const category = await getCategoryById(foundRecord.dictionaryCategoryId);

			if (!category?.activeDictionary) {
				return { result: undefined, metadata: { errorMessage: `Invalid Category ID` } };
			}

			const defaultCentricEntity = category.defaultCentricEntity || undefined;

			// Convert to compound records if the record matches the default centric entity type.
			// If no default centric entity is defined, the record's entity type will be used
			if (!defaultCentricEntity || defaultCentricEntity === foundRecord.entityName) {
				const [convertedRecord] = await convertRecordsToCompoundDocuments({
					categoryId: category.id,
					dictionary: category.activeDictionary.dictionary,
					records: [recordResponse],
					defaultCentricEntity: defaultCentricEntity,
				});

				if (convertedRecord) {
					recordResponse = convertedRecord;
				}
			}
		}

		return {
			result: recordResponse,
			metadata: {},
		};
	};

	/**
	 * Fetches submitted data from the database based on the specified category ID
	 *
	 * This async generator function retrieves the submitted data associated with a given `categoryId` and returns submitted data records as promises.
	 *
	 * @param categoryId - The ID of the category for which data is being fetched.
	 * @param filterOptions - An object containing options for data representation.
	 * @param filterOptions.view - The desired view type for the data representation, such as 'flat' or 'compound'.
	 * @param filterOptions.entityName - An optional array of entity names to filter the data by. Can include undefined entries.
	 * @param filterOptions.organization - An optional array of organizations to filter the data by. if not provided, no organization filter is applied.
	 * @returns Promise that resolves to an object containing submitted data records
	 */
	async function* getSubmittedDataByCategoryStream(
		categoryId: number,
		filterOptions: { entityName?: string[]; view: ViewType; organizations?: string[] },
	) {
		const { getSubmittedDataByCategoryIdPaginated, getTotalRecordsByCategoryId } = submittedDataRepo;

		const { getCategoryById } = categoryRepository(dependencies);

		const category = await getCategoryById(categoryId);

		if (!category?.activeDictionary) {
			return fetchDataErrorResponse(PAGINATION_ERROR_MESSAGES.INVALID_CATEGORY_ID);
		}

		const defaultCentricEntity = category.defaultCentricEntity || undefined;

		const PAGE_SIZE = 3;

		const totalRecords = await getTotalRecordsByCategoryId(categoryId, {
			entityNames: getEntityNamesFromFilterOptions(filterOptions, defaultCentricEntity),
			organizations: filterOptions.organizations,
		});

		for (let x = 0, currentPage = 1; x < totalRecords; currentPage++) {
			let submittedDataResponse = await getSubmittedDataByCategoryIdPaginated(
				categoryId,
				{
					page: currentPage,
					pageSize: PAGE_SIZE,
				},
				{
					entityNames: getEntityNamesFromFilterOptions(filterOptions, defaultCentricEntity),
					organizations: filterOptions.organizations,
				},
			);

			if (submittedDataResponse.length === 0) {
				return;
			}

			if (filterOptions.view === VIEW_TYPE.Values.compound) {
				submittedDataResponse = await convertRecordsToCompoundDocuments({
					categoryId: category.id,
					dictionary: category.activeDictionary.dictionary,
					records: submittedDataResponse,
				});
			}

			for (const currentData of submittedDataResponse) {
				yield currentData;
			}
			x += submittedDataResponse.length;
		}

		return;
	}

	return {
		deleteSubmittedDataBySystemId,
		editSubmittedData,
		getSubmittedDataByCategory,
		getSubmittedDataByOrganization,
		getSubmittedDataBySystemId,
		getSubmittedDataByCategoryStream,
	};
};

export default submittedData;
