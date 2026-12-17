import * as _ from 'lodash-es';

import type { DataRecord, DictionaryValidationRecordErrorDetails, Schema } from '@overture-stack/lectern-client';
import type {
	DataDiff,
	NewSubmissionRecord,
	NewSubmittedData,
	Submission,
	SubmissionDeleteData,
	SubmissionInsertData,
	SubmissionUpdateData,
	SubmittedData,
} from '@overture-stack/lyric-data-model/models';

import { BaseDependencies } from '../../config/config.js';
import createSubmissionRepository, {
	type SubmissionWithDictionaryAndCategoryRepositoryRecord,
} from '../../repository/activeSubmissionRepository.js';
import createCategoryRepository from '../../repository/categoryRepository.js';
import createDictionaryRepository from '../../repository/dictionaryRepository.js';
import createSubmissionFilesRepository from '../../repository/submissionFilesRepository.js';
import createSubmissionRecordsRepository from '../../repository/submissionRecordsRepository.js';
import createSubmittedDataRepository from '../../repository/submittedRepository.js';
import type { RepositoryTransaction } from '../../repository/types.js';
import { getDictionarySchemaRelations, type SchemaChildNode } from '../../utils/dictionarySchemaRelations.js';
import { BadRequest, InternalServerError, StatusConflict } from '../../utils/errors.js';
import { formatByteSize, genericSubmissionFileName, getSizeInBytes, toLineNumber } from '../../utils/fileUtils.js';
import { convertRecordToString } from '../../utils/formatUtils.js';
import { parseRecordsToInsert } from '../../utils/recordsParser.js';
import {
	describeStagedActions,
	extractRecordIdsFromSubmissionErrors,
	findDuplicateDeletes,
	findDuplicateUpdates,
	findStagedActionsForSystemIds,
	findUpdateDeleteConflicts,
	mergeSubmissionErrors,
	reportChildErrorsOnParents,
	type SubmissionErrors,
} from '../../utils/submissionRecordUtils.js';
import {
	extractSchemaDataFromMergedDataRecords,
	type FileParseResult,
	filterRelationsForPrimaryIdUpdate,
	findInvalidRecordErrorsBySchemaName,
	groupSchemaErrorsByEntity,
	mapGroupedUpdateSubmissionData,
	mergeAndReferenceEntityData,
	mergeUpdatesBySystemId,
	openSubmissionStatus,
	parseToSchema,
	segregateFieldChangeRecords,
	submissionInsertDataFromFiles,
	validateSchemas,
	validationStartSubmissionStatus,
} from '../../utils/submissionUtils.js';
import {
	computeDataDiff,
	groupByEntityName,
	groupErrorsByIndex,
	groupSchemaDataByEntityName,
	mergeSubmittedDataAndDeduplicateById,
	updateSubmittedDataArray,
} from '../../utils/submittedDataUtils.js';
import {
	type CommitSubmissionParams,
	type EntityData,
	type FileSchemaMap,
	type ResultCommit,
	type ResultOnCommit,
	type SchemasDictionary,
	SUBMISSION_STATUS,
} from '../../utils/types.js';
import createSubmittedDataRelationsSearch from '../submittedData/searchDataRelations.js';

const createSubmissionProcessor = (dependencies: BaseDependencies) => {
	const LOG_MODULE = 'SUBMISSION_PROCESSOR_SERVICE';
	const categoryRepository = createCategoryRepository(dependencies);
	const dictionaryRepository = createDictionaryRepository(dependencies);
	const submissionRepository = createSubmissionRepository(dependencies);
	const submittedDataRepository = createSubmittedDataRepository(dependencies);
	const submittedDataRelationsSearch = createSubmittedDataRelationsSearch(dependencies);
	const submissionRecordsRepository = createSubmissionRecordsRepository(dependencies);
	const submissionFilesRepository = createSubmissionFilesRepository(dependencies);
	const { logger } = dependencies;

	/**
	 * Marks the data of an Active Submission as changed. In a single conditional update on `tx`, it verifies that the
	 * Submission's status allows changes (`OPEN`, `VALID` or `INVALID`), sets its status to `OPEN` and increments its
	 * version.
	 *
	 * The update locks the Submission row until `tx` ends. The status check, the version increment and every other
	 * write in `tx` therefore take effect together, with no change to the Submission's status or version possible in
	 * between.
	 *
	 * Returns the new version of the Submission.
	 *
	 * @throws {InternalServerError} When the Submission does not exist.
	 * @throws {StatusConflict} When the Submission's status does not allow changes.
	 * @throws {ServiceUnavailable} When the update query fails.
	 */
	const markSubmissionAsChanged = async (
		submissionId: number,
		username: string,
		tx: RepositoryTransaction<Submission>,
	): Promise<number> => {
		const updatedSubmission = await submissionRepository.updateWithConditions(
			{
				submissionId,
				newData: { status: SUBMISSION_STATUS.OPEN, updatedBy: username },
				expectedStatuses: openSubmissionStatus,
				incrementVersion: true,
			},
			tx,
		);

		if (updatedSubmission) {
			return updatedSubmission.version;
		}

		const submission = await submissionRepository.getSubmissionById(submissionId);
		if (!submission) {
			throw new InternalServerError(`Submission '${submissionId}' not found while marking its data as changed`);
		}
		throw new StatusConflict(`Existing submission with status '${submission.status}' cannot be modified`);
	};

	/**
	 * Logs an error thrown while staging changes on a Submission. A `StatusConflict` is an expected outcome when the
	 * Submission started validating or committing in the meantime, or when another request staged a change for the same
	 * System ID, so it is logged at info level. Any other error is logged at error level.
	 */
	const logStagingError = (message: string, error: unknown): void => {
		if (error instanceof StatusConflict) {
			logger.info(LOG_MODULE, `${message}: ${error.message}`);
			return;
		}
		logger.error(LOG_MODULE, message, error instanceof Error ? error.message : JSON.stringify(error));
	};

	/**
	 * Processes a list of data records and compares them with previously submitted data.
	 * @param {DataRecord[]} records An array of data records to be processed
	 * @param {string} schemaName The name of the schema associated with the records
	 * @returns {Promise<SubmissionUpdateData[]>} An array of `SubmissionUpdateData` objects. Each object
	 *          contains the `systemId`, `old` data, and `new` data representing the differences
	 *          between the previously submitted data and the updated record.
	 *          Records without a `systemId`, records whose `systemId` is not found in `schemaName`, and records
	 *          that change nothing are left out.
	 */
	const compareUpdatedData = async (records: DataRecord[], schemaName: string): Promise<SubmissionUpdateData[]> => {
		const results: SubmissionUpdateData[] = [];
		const { getSubmittedDataBySystemId } = submittedDataRepository;

		const promises = records.map(async (record) => {
			const systemId = record['systemId']?.toString();
			if (!systemId) {
				return;
			}

			// System IDs are checked when the edit is requested; a record removed since then has nothing left to update
			const foundSubmittedData = await getSubmittedDataBySystemId(systemId);
			if (!foundSubmittedData?.data) {
				logger.info(LOG_MODULE, `No submitted data found for system ID '${systemId}'`);
				return;
			}
			if (foundSubmittedData.entityName !== schemaName) {
				logger.info(
					LOG_MODULE,
					`Entity name mismatch for system ID '${systemId}': expected '${schemaName}', found '${foundSubmittedData.entityName}'`,
				);
				return;
			}

			const changeData = _.omit(record, 'systemId');
			const diffData = computeDataDiff(foundSubmittedData.data, changeData);
			// A field absent from the stored record that has no value in the request isn't a change. A field the stored
			// record doesn't have yet is added, so a change can have values in `new` only
			const newData = _.omitBy(diffData.new, (value, field) => value === undefined && !(field in diffData.old));
			if (!_.isEmpty(diffData.old) || !_.isEmpty(newData)) {
				results.push({
					systemId: systemId,
					old: diffData.old,
					new: newData,
				});
			}
		});

		// Wait for all records to be processed
		await Promise.all(promises);

		return results;
	};

	/**
	 * Finds and returns the dependent updates based on the provided submission update data.
	 *
	 * This function processes submission update data to identify dependencies between entities
	 * as defined in the `dictionaryRelations`. It checks if updates in one entity impact other
	 * related entities, and retrieves those dependent updates. The result is a collection of
	 * update data, grouped by entity, that represents the cascading changes needed for the
	 * submission process.
	 *
	 * @param categoryId - The category of the submission data. Only dependents in this category are found.
	 * @param dictionaryRelations - A mapping of entity names to their schema child nodes, representing relationships between entities.
	 * @param organization - The organization identifier associated with the submission data.
	 * @param submissionUpdateData - The submission data containing updates for various entities, mapped by entity names.
	 * @returns A Promise that resolves to an object with the records that has dependents and an object where each key is an entity name,
	 * and the value is an array of `SubmissionUpdateData` representing the dependent updates for that entity.
	 */
	const findUpdateDependents = async ({
		categoryId,
		dictionaryRelations,
		organization,
		submissionUpdateData,
	}: {
		categoryId: number;
		dictionaryRelations: Record<string, SchemaChildNode[]>;
		organization: string;
		submissionUpdateData: Record<string, SubmissionUpdateData[]>;
	}): Promise<{ submissionUpdateData: SubmissionUpdateData; dependents: Record<string, SubmissionUpdateData[]> }[]> => {
		const { getSubmittedDataFiltered } = submittedDataRepository;
		const { searchDirectDependents } = submittedDataRelationsSearch;

		const dependentUpdates = Object.entries(submissionUpdateData).reduce<
			Promise<{ submissionUpdateData: SubmissionUpdateData; dependents: Record<string, SubmissionUpdateData[]> }[]>
		>(async (accPromise, [submissionUpdateEntityName, submissionUpdateRecords]) => {
			const acc = await accPromise;

			const result = await Promise.all(
				submissionUpdateRecords.map(async (submissionUpdateRecord) => {
					const entityRelations = dictionaryRelations[submissionUpdateEntityName];
					if (!entityRelations) {
						return { submissionUpdateData: submissionUpdateRecord, dependents: {} };
					}

					// Finds if updates are impacting dependant records based on it's foreign keys
					const filterDependents = filterRelationsForPrimaryIdUpdate(entityRelations, submissionUpdateRecord);

					if (filterDependents.length === 0) {
						return { submissionUpdateData: submissionUpdateRecord, dependents: {} };
					}

					const directDependents = await getSubmittedDataFiltered(categoryId, organization, filterDependents);

					const additionalDepends = (
						await Promise.all(
							directDependents.map((record) =>
								searchDirectDependents({
									categoryId,
									data: record.data,
									dictionaryRelations,
									entityName: record.entityName,
									organization: record.organization,
									systemId: record.systemId,
								}),
							),
						)
					).flat();

					const uniqueDependents = mergeSubmittedDataAndDeduplicateById(directDependents, additionalDepends);

					const groupedDependents = groupByEntityName(uniqueDependents);

					const groupedSubmissionUpdateDependents = mapGroupedUpdateSubmissionData({
						dependentData: groupedDependents,
						filterEntity: filterDependents,
						newDataRecord: submissionUpdateRecord.new,
					});

					return { submissionUpdateData: submissionUpdateRecord, dependents: groupedSubmissionUpdateDependents };
				}),
			);

			acc.push(...result);
			return acc;
		}, Promise.resolve([]));

		return dependentUpdates;
	};

	/**
	 * This function iterates over records that are changing ID fields and fetches existing submitted data by `systemId`,
	 * then generates a record to be deleted and to be inserted.
	 * The resulting inserts and deletes are organized by entity names.
	 * @param idFieldChangeRecord Records that are changing ID fields
	 * @returns
	 */
	const handleIdFieldChanges = async (idFieldChangeRecord: Record<string, SubmissionUpdateData[]>) => {
		const { getSubmittedDataBySystemId } = submittedDataRepository;

		return Object.entries(idFieldChangeRecord).reduce<
			Promise<{
				inserts: Record<string, SubmissionInsertData[]>;
				deletes: Record<string, SubmissionDeleteData[]>;
			}>
		>(
			async (accPromise, [entityName, updRecord]) => {
				const acc = await accPromise;

				// iterate each record on this entity
				const result = await updRecord.reduce<
					Promise<{
						inserts: SubmissionInsertData[];
						deletes: SubmissionDeleteData[];
					}>
				>(
					async (acc2Promise, u) => {
						const acc2 = await acc2Promise;
						const foundSubmittedData = await getSubmittedDataBySystemId(u.systemId);

						if (!foundSubmittedData) {
							return acc2;
						}

						const deleteRecord: SubmissionDeleteData = {
							systemId: foundSubmittedData.systemId,
							data: foundSubmittedData.data,
							isValid: foundSubmittedData.isValid,
							organization: foundSubmittedData.organization,
						};

						const insertDataRecord: SubmissionInsertData = { ...foundSubmittedData.data, ...u.new };

						acc2.inserts.push(insertDataRecord);
						acc2.deletes.push(deleteRecord);
						return acc2;
					},
					Promise.resolve({ inserts: [], deletes: [] }),
				);

				acc.deletes[entityName] = result.deletes;
				acc.inserts[entityName] = result.inserts;

				return acc;
			},
			Promise.resolve({ inserts: {}, deletes: {} }),
		);
	};

	/**
	 * This function validates whole data together against a dictionary,
	 * then persists the data on the database and finally updates the Submission status to 'committed'.
	 * If any step fails, the operation is aborted and the error is thrown.
	 *
	 * When `params.version` is provided, the data is only written if the Submission has status `COMMITTING` and
	 * that version. This is checked with the Submission row locked, in the same transaction that writes the data;
	 * when it does not match, a `StatusConflict` is thrown and nothing is written. When `params.version` is omitted,
	 * the Submission status is set to `COMMITTED` without checking its status or version.
	 *
	 * The response includes the data that was committed, which can be used by the caller to perform additional post commit actions,
	 * such as an 'onFinishCommit' callback.
	 * @param params
	 * @param params.dataToValidate Data to be validated, This object contains:
	 * - `inserts`: An array of new records to be committed. Optional
	 * - `submittedData`: An array of existing Submitted Data. Optional
	 * - `deletes`: An array of `systemId`s representing items that should be deleted. Optional
	 * - `updates`: An array of records to be updated. Optional
	 * @param params.dictionary A `Dictionary` object for Data Validation
	 * @param params.submissionId The ID of the Active Submission
	 * @param params.username User who performs the action
	 * @returns The data that was committed, the submissionId, category and organization.
	 */
	const performCommitSubmissionAsync = async (params: CommitSubmissionParams): Promise<ResultOnCommit> => {
		try {
			const { dictionary, dataToValidate, submissionId, username } = params;

			const submission = await submissionRepository.getSubmissionById(submissionId);

			if (!submission) {
				throw new Error(`Submission '${submissionId}' not found`);
			}

			// Merge Submitted Data with items to be inserted, updated or deleted consist on 3 steps
			// Step 1: Exclude items that are marked for deletion
			const systemIdsToDelete = new Set<string>(
				Object.values(dataToValidate.deletes).flatMap((items) => items.map((item) => item.systemId)),
			);
			logger.info(LOG_MODULE, `Found '${systemIdsToDelete.size}' Records to delete on Submission '${submission.id}'`);
			const submittedData = systemIdsToDelete.size
				? dataToValidate.submittedData?.filter((item) => !systemIdsToDelete.has(item.systemId))
				: dataToValidate.submittedData;

			// Step 2: Modify items marked for update
			const systemIdsToUpdate = new Set<string>(dataToValidate.updates ? Object.keys(dataToValidate.updates) : []);
			logger.info(LOG_MODULE, `Found '${systemIdsToUpdate.size}' Records to update on Submission '${submission.id}'`);
			const submittedDataToValidate = dataToValidate.updates
				? updateSubmittedDataArray(submittedData, Object.values(dataToValidate.updates))
				: submittedData;

			// Step 3: Add items marked for insertion
			logger.info(
				LOG_MODULE,
				`Found '${dataToValidate.inserts.length}' Records to insert on Submission '${submission.id}'`,
			);
			const schemasDataToValidate = groupSchemaDataByEntityName({
				inserts: dataToValidate.inserts,
				submittedData: submittedDataToValidate,
			});

			const resultValidation = validateSchemas(dictionary, schemasDataToValidate.schemaDataByEntityName);

			const resultCommit: ResultCommit = {
				inserts: [],
				updates: [],
				deletes: [],
			};

			type UpdateSubmittedDataParams = {
				submittedDataId: number;
				data: Partial<SubmittedData>;
				audit: {
					dataDiff: DataDiff;
					errors?: DictionaryValidationRecordErrorDetails[];
					isMigration: boolean;
					oldIsValid: boolean;
					submissionId: number;
				};
			};

			const insertsToSave: NewSubmittedData[] = [];
			const updatesToSave: UpdateSubmittedDataParams[] = [];
			const deletesToProcess: { diff: DataDiff; submissionId: number; systemId: string; username: string }[] = [];

			Object.entries(schemasDataToValidate.submittedDataByEntityName).forEach(([entityName, records]) => {
				const invalidRecordErrors = findInvalidRecordErrorsBySchemaName(resultValidation, entityName);
				const errorsByIndex = groupErrorsByIndex(invalidRecordErrors);
				logger.info(LOG_MODULE, `Found '${invalidRecordErrors.length}' invalid records in entity '${entityName}'`);
				records.forEach((record, index) => {
					const errors = errorsByIndex[index] ?? [];
					const newIsValid = errors.length === 0;

					if (record.id) {
						const oldIsValid = record.isValid;
						const inputUpdate: Partial<SubmittedData> = {};

						const submisionUpdateData = dataToValidate.updates?.[record.systemId];
						if (submisionUpdateData) {
							logger.debug(
								LOG_MODULE,
								`Updating submittedData system ID '${record.systemId}' in entity '${entityName}'`,
							);
							inputUpdate.data = record.data;
						}

						if (oldIsValid !== newIsValid) {
							inputUpdate.isValid = newIsValid;
							if (newIsValid) {
								inputUpdate.lastValidSchemaId = dictionary.id;
							}
						}

						if (Object.keys(inputUpdate).length === 0) {
							return;
						}

						inputUpdate.updatedBy = username;
						if (newIsValid) {
							inputUpdate.lastValidSchemaId = dictionary.id;
						}
						updatesToSave.push({
							submittedDataId: record.id,
							data: inputUpdate,
							audit: {
								dataDiff: { old: submisionUpdateData?.old ?? {}, new: submisionUpdateData?.new ?? {} },
								errors: errors,
								isMigration: params.isMigration || false,
								oldIsValid,
								submissionId: submission.id,
							},
						});

						// Check if either 'data' or 'isValid' keys has been updated
						if ('data' in inputUpdate || 'isValid' in inputUpdate) {
							resultCommit.updates.push({
								data: record.data,
								entityName,
								isValid: newIsValid,
								organization: record.organization,
								systemId: record.systemId,
							});
						}
					} else {
						logger.debug(
							LOG_MODULE,
							`Creating new submittedData in entity '${entityName}' with system ID '${record.systemId}'`,
						);
						record.isValid = newIsValid;
						if (newIsValid) {
							record.lastValidSchemaId = dictionary.id;
						}
						insertsToSave.push(record);

						resultCommit.inserts.push({
							data: record.data,
							entityName,
							isValid: newIsValid,
							organization: record.organization,
							systemId: record.systemId,
						});
					}
				});
			});

			// iterate if there are any record to be deleted
			Object.entries(dataToValidate?.deletes ?? {}).forEach(([entityName, items]) => {
				items.forEach((item) => {
					const { data, isValid, organization, systemId } = item;

					deletesToProcess.push({
						submissionId: submission.id,
						systemId,
						diff: computeDataDiff(data, null),
						username,
					});

					resultCommit.deletes.push({
						data,
						entityName,
						isValid,
						organization,
						systemId,
					});
				});
			});

			await dependencies.db.transaction(async (tx) => {
				const committedSubmissionData = { status: SUBMISSION_STATUS.COMMITTED, updatedBy: username };
				if (params.version !== undefined) {
					// Locks the Submission row before writing any data, and aborts unless the Submission has status
					// 'COMMITTING' and the version verified when the commit was requested
					const committedSubmission = await submissionRepository.updateWithConditions(
						{
							submissionId: submission.id,
							newData: committedSubmissionData,
							expectedStatuses: [SUBMISSION_STATUS.COMMITTING],
							expectedVersion: params.version,
						},
						tx,
					);
					if (!committedSubmission) {
						throw new StatusConflict(
							`Submission '${submission.id}' no longer has status 'COMMITTING' with version '${params.version}'`,
						);
					}
				} else {
					await submissionRepository.update(submission.id, committedSubmissionData, tx);
				}

				if (insertsToSave.length) {
					await submittedDataRepository.save(insertsToSave, tx);
				}
				if (updatesToSave.length) {
					await submittedDataRepository.update(updatesToSave, tx);
				}
				if (deletesToProcess.length) {
					await submittedDataRepository.deleteBySystemId(deletesToProcess, tx);
				}

				logger.info(
					LOG_MODULE,
					`Finished processing data changes for submission '${submission.id}', updating submission status to 'COMMITTED'.`,
				);
			});

			return {
				categoryAlias: submission.dictionaryCategory.alias ?? undefined,
				categoryId: submission.dictionaryCategory.id,
				data: resultCommit,
				organization: submission.organization,
				submissionId: submission.id,
			};
		} catch (error) {
			const message = error instanceof Error ? error.message : error;
			logger.info(
				LOG_MODULE,
				`Unable to complete performCommitSubmissionAsync for submission ${params.submissionId}, an error was thrown during execution`,
				message,
			);
			logger.error(LOG_MODULE, error);
			throw error;
		}
	};

	/**
	 * Validates an Active Submission combined with all Submitted Data.
	 * Active Submission is updated after validation is complete.
	 *
	 * Validation only starts if the Submission still has the `version` this job was queued for and a status that
	 * validation can start from (`OPEN`). Otherwise the Submission changed after this job was queued (a newer
	 * validation job is queued for it, or it was closed), and this job stops without changing anything.
	 * If validation throws, the Submission is moved back from `VALIDATING` to `OPEN`, so it is not left in a
	 * status that rejects new changes.
	 *
	 * `version` must be the version returned by the staging transaction that queued this job.
	 *
	 * Returns the ID of the updated Submission, or `undefined` when:
	 * - the validation was skipped because the Submission changed after this job was queued;
	 * - the result was discarded because the Submission changed while it was being validated.
	 *
	 * @throws {Error} When the Submission does not exist.
	 * @throws {BadRequest} When the category has no active dictionary. The status is reset to `OPEN` first.
	 * @throws {ServiceUnavailable} When a database query fails. The status is reset to `OPEN` first when validation
	 * had started.
	 */
	const performDataValidation = async (
		submissionId: number,
		username: string,
		version: number,
	): Promise<number | undefined> => {
		const { getSubmissionById, updateWithConditions } = submissionRepository;

		// Get Active Submission from database
		const activeSubmission = await getSubmissionById(submissionId);

		if (!activeSubmission) {
			throw new Error(`Submission '${submissionId}' not found`);
		}

		// Mark the Submission as 'VALIDATING' as validation starts, only if this job is for the Submission's latest
		// version. The check and the status change are a single conditional update, so no changes can be staged
		// between them.
		const startedSubmission = await updateWithConditions({
			submissionId,
			newData: { status: SUBMISSION_STATUS.VALIDATING, updatedBy: username },
			expectedStatuses: validationStartSubmissionStatus,
			expectedVersion: version,
		});

		if (!startedSubmission) {
			logger.info(
				LOG_MODULE,
				`Skipping validation of Submission '${submissionId}' for version '${version}': the Submission changed after this validation was queued`,
			);
			return undefined;
		}

		try {
			return await validateSubmissionData(activeSubmission, version);
		} catch (error) {
			const resetSubmission = await updateWithConditions({
				submissionId,
				newData: { status: SUBMISSION_STATUS.OPEN, updatedBy: username },
				expectedStatuses: [SUBMISSION_STATUS.VALIDATING],
				expectedVersion: version,
			});
			if (resetSubmission) {
				logger.info(LOG_MODULE, `Validation of Submission '${submissionId}' failed, status reset to 'OPEN'`);
			}
			throw error;
		}
	};

	/**
	 * Runs the validation of a Submission that has already been moved to `VALIDATING`, then stores the result.
	 *
	 * Returns the ID of the updated Submission, or `undefined` when the result was discarded because the Submission
	 * changed while it was being validated.
	 *
	 * @throws {BadRequest} When the category has no active dictionary.
	 * @throws {ServiceUnavailable} When a database query fails.
	 */
	const validateSubmissionData = async (
		activeSubmission: SubmissionWithDictionaryAndCategoryRepositoryRecord,
		version: number,
	): Promise<number | undefined> => {
		const { getActiveDictionaryByCategory } = categoryRepository;
		const { getSubmittedDataByCategoryIdAndOrganization } = submittedDataRepository;
		const submissionId = activeSubmission.id;

		// Get Submitted Data from database
		const submittedData = await getSubmittedDataByCategoryIdAndOrganization(
			activeSubmission.dictionaryCategory.id,
			activeSubmission.organization,
		);

		const currentDictionary = await getActiveDictionaryByCategory(activeSubmission.dictionaryCategory.id);
		if (!currentDictionary) {
			throw new BadRequest(`Dictionary in category '${activeSubmission.dictionaryCategory.id}' not found`);
		}

		const submissionRecords = await submissionRecordsRepository.getBySubmissionId(submissionId);

		// Records applied by their children are carried out by those children, which are validated in their place
		const recordsToValidate = submissionRecords.records.filter((record) => !record.appliedByChildren);

		// Detect records where the same systemId has both an UPDATE and a DELETE staged, more than one UPDATE, or more
		// than one DELETE, before running dictionary validation. Every side of a conflict is rejected explicitly instead
		// of letting one action silently win.
		const conflictErrors = mergeSubmissionErrors(
			mergeSubmissionErrors(findUpdateDeleteConflicts(recordsToValidate), findDuplicateUpdates(recordsToValidate)),
			findDuplicateDeletes(recordsToValidate),
		);
		const conflictingRecordIds = extractRecordIdsFromSubmissionErrors(conflictErrors);

		if (conflictingRecordIds.size > 0) {
			logger.info(
				LOG_MODULE,
				`Detected '${conflictingRecordIds.size}' Submission Record(s) with conflicting actions on the same systemId in Submission '${submissionId}'`,
				JSON.stringify(conflictErrors),
			);
		}

		// Exclude conflicting records from validation; neither side of a conflict should be applied
		const nonConflictingSubmissionRecords = conflictingRecordIds.size
			? recordsToValidate.filter((record) => !conflictingRecordIds.has(record.id))
			: recordsToValidate;

		// Merge Submitted Data with Active Submission keepping reference of each record ID
		const dataMergedByEntityName = mergeAndReferenceEntityData({
			submissionId,
			submissionData: nonConflictingSubmissionRecords,
			submittedData,
		});

		// Prepare data to validate. Extract schema data from merged data
		const crossSchemasDataToValidate = extractSchemaDataFromMergedDataRecords(dataMergedByEntityName);

		// Run validation using Lectern Client
		const resultValidation = validateSchemas(currentDictionary, crossSchemasDataToValidate);

		// Collect errors of the Active Submission
		const schemaValidationErrors = groupSchemaErrorsByEntity({
			resultValidation,
			dataValidated: dataMergedByEntityName,
		});

		// The children's errors are also reported on the record they carry out, so it's VALID only when they all are
		const submissionSchemaErrors = reportChildErrorsOnParents(
			submissionRecords.records,
			mergeSubmissionErrors(conflictErrors, schemaValidationErrors),
		);

		if (_.isEmpty(submissionSchemaErrors)) {
			logger.info(LOG_MODULE, `No error found on data submission`);
		} else {
			const errorMessage = Object.entries(submissionSchemaErrors).flatMap(([submissionType, entitiesError]) =>
				Object.entries(entitiesError).map(
					([entityName, errors]) =>
						` '${errors.length}' error found in the '${entityName}' entity under '${submissionType}'`,
				),
			);
			logger.info(LOG_MODULE, `Errors detected in data submission:${errorMessage}`);
		}

		// Update Active Submission
		return await updateActiveSubmission({
			idActiveSubmission: submissionId,
			schemaErrors: submissionSchemaErrors,
			dictionaryId: currentDictionary.id,
			validatedRecordIds: submissionRecords.records.map((record) => record.id),
			version,
		});
	};

	/**
	 * Void function to process and validate uploaded records on an Active Submission.
	 * Performs the schema data validation of data to be edited combined with all Submitted Data.
	 *
	 * Every changed record is staged as the user's UPDATE, in one file numbered by the line it was sent on. Although
	 * `records` belongs to a single `schema`, carrying out an edit can take more than that:
	 * - A primary ID field change is carried out as a DELETE + INSERT pair, scoped to `schema.name`. The user's
	 *   UPDATE is then marked `appliedByChildren`: validation and commit use the pair instead, and the pair's errors
	 *   are reported on the UPDATE.
	 * - A primary ID field change can also cascade to dependent entities that reference the old ID via
	 *   a foreign key; those cascading updates are scoped to the dependent's own entity name, not `schema.name`,
	 *   and are children of the DELETE of the old ID.
	 *
	 * Side effect: the records the system stages are saved in system-generated `submission_files` rows, one per
	 * entity and action type, each record pointing to its parent through `parentRecordId`. Removing the user's file
	 * removes them all.
	 * @param records Records to be processed
	 * @param params
	 * @param params.schema Schema to parse data with
	 * @param params.submission A `Submission` object representing the Active Submission
	 * @param params.username User who performs the action
	 */
	const processEditRecordsAsync = async (
		records: Record<string, unknown>[],
		{
			schema,
			submissionId,
			username,
		}: {
			schema: Schema;
			submissionId: number;
			username: string;
		},
	): Promise<void> => {
		const { getDictionary } = dictionaryRepository;
		const { getSubmissionById } = submissionRepository;

		try {
			// Parse file data
			const recordsParsed = records.map(convertRecordToString).map(parseToSchema(schema));

			const filesDataProcessed = await compareUpdatedData(recordsParsed, schema.name);

			const submission = await getSubmissionById(submissionId);
			if (!submission) {
				throw new Error(`Submission '${submissionId}' not found`);
			}

			const currentDictionary = await getDictionary(submission.dictionary.name, submission.dictionary.version);
			if (!currentDictionary) {
				throw new BadRequest(
					`Dictionary with name '${submission.dictionary.name}' and version '${submission.dictionary.version}' not found`,
				);
			}

			// get dictionary relations
			const dictionaryRelations = getDictionarySchemaRelations(currentDictionary.dictionary);

			const foundDependentUpdates = await findUpdateDependents({
				categoryId: submission.dictionaryCategory.id,
				dictionaryRelations,
				organization: submission.organization,
				submissionUpdateData: { [schema.name]: filesDataProcessed },
			});

			const systemIdsWithDependents: string[] = [];

			// Iterate through the foundDependentUpdates once
			for (const { submissionUpdateData, dependents } of foundDependentUpdates) {
				const numDependents = Object.keys(dependents).length;

				if (numDependents > 0) {
					systemIdsWithDependents.push(`System ID '${submissionUpdateData.systemId}' has ${numDependents} dependents`);
				}
			}

			if (systemIdsWithDependents.length) {
				logger.info(LOG_MODULE, `Direct dependencies found: ${systemIdsWithDependents.join(', ')}`);
			} else {
				logger.info(LOG_MODULE, 'No dependents found on any system ID.');
			}

			const totalDependants = foundDependentUpdates.reduce<Record<string, SubmissionUpdateData[]>>((acc, o) => {
				return mergeUpdatesBySystemId(acc, o.dependents);
			}, {});

			// The System ID of the user's record that caused each dependent update, keyed by entity name and the
			// dependent's System ID. When several records reach the same dependent, the last one wins, as in `totalDependants`
			const parentSystemIdByDependent = new Map<string, Map<string, string>>();
			for (const { submissionUpdateData, dependents } of foundDependentUpdates) {
				for (const [entityName, entityDependents] of Object.entries(dependents)) {
					const entityParents = parentSystemIdByDependent.get(entityName) ?? new Map<string, string>();
					entityDependents.forEach((dependent) => entityParents.set(dependent.systemId, submissionUpdateData.systemId));
					parentSystemIdByDependent.set(entityName, entityParents);
				}
			}

			// Identify what requested updates involves ID and nonID field changes
			const { idFieldChangeRecord } = segregateFieldChangeRecords(
				{ [schema.name]: filesDataProcessed },
				dictionaryRelations,
			);
			const idChangeSystemIds = new Set((idFieldChangeRecord[schema.name] ?? []).map((record) => record.systemId));

			// The system carries out an update to a primary ID field as a DELETE and an INSERT, rather than an UPDATE.
			// `handleIdFieldChanges` adds each record's DELETE and INSERT at the same index of `deletes` and `inserts`
			const additions = await handleIdFieldChanges(idFieldChangeRecord);
			const idChangeDeletes = additions.deletes[schema.name] ?? [];
			const idChangeInserts = additions.inserts[schema.name] ?? [];

			// The user's records keep the line of the request they were sent on; records the request didn't change are
			// not staged, and leave their line unused
			const lineNumberBySystemId = new Map<string, number>();
			records.forEach((record, index) => {
				const systemId = record['systemId']?.toString();
				if (systemId && !lineNumberBySystemId.has(systemId)) {
					lineNumberBySystemId.set(systemId, toLineNumber(index));
				}
			});
			const userUpdates = _.sortBy(filesDataProcessed, (record) => lineNumberBySystemId.get(record.systemId));

			// Dependent updates the user is also making directly are left to the user's update, which takes precedence
			const userSystemIds = new Set(userUpdates.map((record) => record.systemId));
			const systemUpdates = Object.fromEntries(
				Object.entries(totalDependants)
					.map(([entityName, dependents]): [string, SubmissionUpdateData[]] => [
						entityName,
						entityName === schema.name
							? dependents.filter((dependent) => !userSystemIds.has(dependent.systemId))
							: dependents,
					])
					.filter(([, dependents]) => dependents.length > 0),
			);

			if (userUpdates.length === 0) {
				logger.info(LOG_MODULE, `No changes to stage on Submission '${submission.id}'`);
				return;
			}

			const stagedVersion = await dependencies.db.transaction(async (tx) => {
				const newVersion = await markSubmissionAsChanged(submission.id, username, tx);

				// Only one UPDATE or DELETE can be staged for a system ID. The request checked this before it returned,
				// but another request may have staged a change for the same system IDs since then. The check is repeated
				// here, under the Submission's lock, where no other change can be staged until this one is committed
				const stagedSubmissionRecords = await submissionRecordsRepository.getBySubmissionId(
					submission.id,
					undefined,
					{ actionTypes: ['UPDATE', 'DELETE'] },
					tx,
				);
				const stagedActions = describeStagedActions(
					findStagedActionsForSystemIds({
						entityName: schema.name,
						existingSubmissionRecords: stagedSubmissionRecords.records,
						systemIds: userUpdates.map((record) => record.systemId),
					}),
				);
				if (stagedActions) {
					throw new StatusConflict(`Submission '${submission.id}' already has ${stagedActions}`);
				}

				/**
				 * Submission files are entity-scoped: the file's entity name identifies the schema used to
				 * validate and process its records. The user's updates are kept in one file, as sent; the records
				 * the system stages to carry them out are kept in system-generated files, one per entity and action
				 * type, so a file never mixes entities, action types or origins.
				 */
				const saveFile = async ({
					entityName,
					isSystemGenerated,
					records,
				}: {
					entityName: string;
					isSystemGenerated: boolean;
					records: (Omit<NewSubmissionRecord, 'fileId' | 'state'> & { lineNumber: number })[];
				}): Promise<number[]> => {
					// An edit without an ID field change has no system DELETE or INSERT, so no file is saved for them
					if (records.length === 0) {
						return [];
					}

					// fileSize reflects only the records attached to this file, not the full `recordsParsed`
					// input, which belongs to `schema.name` and may be unrelated to a cascading dependent entity.
					const savedFileId = await submissionFilesRepository.save(
						{
							entityName,
							fileName: genericSubmissionFileName(),
							fileSize: getSizeInBytes(JSON.stringify(records.map((record) => record.data))),
							isSystemGenerated,
							submissionId: submission.id,
						},
						tx,
					);

					// Record IDs are returned in the same order as `records`
					return submissionRecordsRepository.saveManyForFile(
						savedFileId,
						records.map((record) => ({ ...record, state: 'RECEIVED' })),
						tx,
					);
				};

				// The user's updates. An update to an ID field is applied by the system's DELETE and INSERT below, not by itself
				const userUpdateRecordIds = await saveFile({
					entityName: schema.name,
					isSystemGenerated: false,
					records: userUpdates.map((data, index) => ({
						actionType: 'UPDATE',
						appliedByChildren: idChangeSystemIds.has(data.systemId),
						data,
						lineNumber: lineNumberBySystemId.get(data.systemId) ?? toLineNumber(index),
					})),
				});
				const userUpdateRecordIdBySystemId = new Map(
					userUpdates.map((record, index) => [record.systemId, userUpdateRecordIds[index]]),
				);

				// The DELETE and INSERT carrying out each ID field update are children of the user's update
				const deleteRecordIds = await saveFile({
					entityName: schema.name,
					isSystemGenerated: true,
					records: idChangeDeletes.map((data, index) => ({
						actionType: 'DELETE',
						data,
						lineNumber: toLineNumber(index),
						parentRecordId: userUpdateRecordIdBySystemId.get(data.systemId),
					})),
				});
				await saveFile({
					entityName: schema.name,
					isSystemGenerated: true,
					records: idChangeInserts.map((data, index) => ({
						actionType: 'INSERT',
						data,
						lineNumber: toLineNumber(index),
						parentRecordId: userUpdateRecordIdBySystemId.get(idChangeDeletes[index]?.systemId ?? ''),
					})),
				});

				// Removing the old ID leaves the records that reference it to be updated: these dependent updates are
				// children of the DELETE of the old ID
				const deleteRecordIdBySystemId = new Map(
					idChangeDeletes.map((record, index) => [record.systemId, deleteRecordIds[index]]),
				);
				for (const [entityName, dependents] of Object.entries(systemUpdates)) {
					await saveFile({
						entityName,
						isSystemGenerated: true,
						records: dependents.map((data, index) => {
							const parentSystemId = parentSystemIdByDependent.get(entityName)?.get(data.systemId);
							const parentRecordId = parentSystemId ? deleteRecordIdBySystemId.get(parentSystemId) : undefined;
							if (parentRecordId === undefined) {
								logger.warn(
									LOG_MODULE,
									`No parent record staged for dependent System ID '${data.systemId}' on entity '${entityName}'`,
								);
							}
							return { actionType: 'UPDATE', data, lineNumber: toLineNumber(index), parentRecordId };
						}),
					});
				}

				return newVersion;
			});

			// Runs Schema Data validation of the staged version in a worker thread
			dependencies.workerPool.dataValidation({ submissionId: submission.id, username, version: stagedVersion });
		} catch (error) {
			logStagingError(`There was an error processing records on entity '${schema.name}'`, error);
		}
		logger.info(LOG_MODULE, `Finished validating files`);
	};

	/**
	 * Processes and validates a batch of incoming records for an active submission.
	 * This function updates the submission merging the new records with existing submission data.
	 * Performs a full schema data validation against the combined dataset
	 * @param params
	 * @param params.records A map of entity names to arrays of raw records to be processed.
	 * @param params.schemasDictionary A dictionary of schema definitions used for record validation.
	 * @param params.submissionId Submission ID
	 * @param params.username User who performs the action
	 * @returns
	 */
	const processInsertRecordsAsync = async ({
		records,
		schemasDictionary,
		submissionId,
		username,
	}: {
		records: EntityData;
		schemasDictionary: SchemasDictionary;
		submissionId: number;
		username: string;
	}): Promise<void> => {
		try {
			const insertRecords = parseRecordsToInsert(records, schemasDictionary);

			// All entities are staged in a single transaction, so they are validated together under one version
			const stagedVersion = await dependencies.db.transaction(async (tx) => {
				const newVersion = await markSubmissionAsChanged(submissionId, username, tx);

				for (const [entityName, entityRecords] of Object.entries(insertRecords)) {
					const savedFileId = await submissionFilesRepository.save(
						{
							entityName,
							fileName: genericSubmissionFileName(),
							fileSize: getSizeInBytes(JSON.stringify(entityRecords)),
							submissionId,
						},
						tx,
					);
					await submissionRecordsRepository.saveManyForFile(
						savedFileId,
						entityRecords.map((record, index) => ({
							actionType: 'INSERT',
							data: record,
							state: 'RECEIVED',
							lineNumber: toLineNumber(index),
						})),
						tx,
					);
				}

				return newVersion;
			});

			// Runs Schema Data validation of the staged version in a worker thread
			dependencies.workerPool.dataValidation({ submissionId, username, version: stagedVersion });
		} catch (error) {
			logStagingError(`There was an error processing records on submission '${submissionId}'`, error);
		}
		logger.info(LOG_MODULE, `Finished processInsertRecordsAsync for submission ${submissionId}`);
	};

	/**
	 * Stores the result of a validation, in one transaction:
	 * - the Submission status becomes `VALID` when there are no errors, otherwise `INVALID`;
	 * - records with errors become `INVALID`, and the rest of `validatedRecordIds` become `VALID`.
	 *
	 * Only records present in `validatedRecordIds`, the records that were actually validated, are touched.
	 *
	 * The result is applied only if the Submission still has status `VALIDATING` and the `version` that was
	 * validated. Otherwise the Submission changed while it was being validated (for example, it was closed), so the
	 * result is stale and is discarded without changing the Submission or its records.
	 *
	 * Returns the ID of the updated Submission, or `undefined` when the result was discarded.
	 *
	 * @throws {ServiceUnavailable} When a database query fails. Nothing is changed.
	 */
	const updateActiveSubmission = async (input: {
		dictionaryId: number;
		idActiveSubmission: number;
		schemaErrors: SubmissionErrors;
		validatedRecordIds: number[];
		version: number;
	}): Promise<number | undefined> => {
		const { dictionaryId, idActiveSubmission, schemaErrors, validatedRecordIds, version } = input;
		const newStatusSubmission =
			Object.keys(schemaErrors).length > 0 ? SUBMISSION_STATUS.INVALID : SUBMISSION_STATUS.VALID;

		return await dependencies.db.transaction(async (tx) => {
			// Update with new data, only if the validated version is still the current one
			const updatedActiveSubmission = await submissionRepository.updateWithConditions(
				{
					submissionId: idActiveSubmission,
					newData: {
						status: newStatusSubmission,
						dictionaryId: dictionaryId,
					},
					expectedStatuses: [SUBMISSION_STATUS.VALIDATING],
					expectedVersion: version,
				},
				tx,
			);

			if (!updatedActiveSubmission) {
				logger.info(
					LOG_MODULE,
					`Discarding validation result of Submission '${idActiveSubmission}' for version '${version}': the Submission changed during validation`,
				);
				return undefined;
			}
			const updatedActiveSubmissionId = updatedActiveSubmission.id;

			const invalidRecords = Object.values(schemaErrors).flatMap((entityErrors) =>
				Object.values(entityErrors).flatMap((recordErrors) =>
					recordErrors.map(({ recordId, errors }) => ({
						id: recordId,
						errors,
					})),
				),
			);

			const recordsWithoutError = validatedRecordIds.filter(
				(id) => !invalidRecords.some((invalidRecord) => invalidRecord.id === id),
			);

			// Update records with validation state, marking records with errors as 'INVALID' and records without errors as 'VALID'
			await submissionRecordsRepository.updateValidationState(
				{
					invalidRecords,
					validRecordIds: recordsWithoutError,
				},
				tx,
			);
			logger.info(
				LOG_MODULE,
				`Updated Active submission '${updatedActiveSubmissionId}' with status '${newStatusSubmission}'`,
			);

			return updatedActiveSubmissionId;
		});
	};

	const logFileResult = (result: FileParseResult) => {
		if (result.status === 'error') {
			logger.error(LOG_MODULE, `Failed to parse file`, {
				fileName: result.fileName,
				fileSize: formatByteSize(result.fileSize, 'MB', 2),
				entityName: result.entityName,
				error: result.streamError,
			});
		} else if (result.status === 'invalid') {
			// Log field names and line numbers only — not field values (OWASP A03).
			logger.warn(LOG_MODULE, `File parsed with schema validation issues`, {
				fileName: result.fileName,
				fileSize: formatByteSize(result.fileSize, 'MB', 2),
				entityName: result.entityName,
				errorCount: result.parseErrors.length,
				issues: result.parseErrors.slice(0, 10).map((e) => ({
					line: e.recordIndex,
					fields: e.recordErrors.map((re) => re.fieldName),
				})),
			});
		}
	};

	/**
	 * Void function to process and validate uploaded files on an Active Submission.
	 * Performs the schema data validation combined with all Submitted Data.
	 * @param {FileSchemaMap} fileSchemaMap Mapping the files with a schema
	 * @param {number} submissionId Submission ID
	 * @param {string} username User who performs the action
	 * @returns {void}
	 */
	const addFilesToSubmissionAsync = async (
		fileSchemaMap: FileSchemaMap,
		submissionId: number,
		username: string,
	): Promise<FileParseResult[]> => {
		const fileSummaries = Object.entries(fileSchemaMap)
			.flatMap(([_, { files, schema }]) =>
				files.map((file) => `'${file.originalname}' (${formatByteSize(file.size, 'MB', 2)}, entity: ${schema.name})`),
			)
			.join(', ');
		logger.info(LOG_MODULE, `Processing files: ${fileSummaries}`);

		const fileResult: FileParseResult[] = [];

		try {
			// Parse file data before opening the transaction, so the Submission is not locked while files are read.
			// Each file is isolated; a failure on one does not block others.
			const parsingFileDataResult = await submissionInsertDataFromFiles(fileSchemaMap);

			for (const fileProcessed of parsingFileDataResult) {
				logFileResult(fileProcessed.fileResult);
				fileResult.push(fileProcessed.fileResult);
			}

			// Files with values that could not be parsed are staged too; validation reports those values as errors on
			// their records. Only files that could not be read are left out
			const filesToStage = parsingFileDataResult.filter((fileProcessed) => fileProcessed.fileResult.status !== 'error');

			if (filesToStage.length === 0) {
				logger.info(LOG_MODULE, `No valid files to stage on Submission '${submissionId}'`);
				return fileResult;
			}

			const stagedVersion = await dependencies.db.transaction(async (tx) => {
				const newVersion = await markSubmissionAsChanged(submissionId, username, tx);

				for (const fileProcessed of filesToStage) {
					const {
						data,
						fileResult: { entityName, fileName, fileSize },
					} = fileProcessed;

					const fileId = await submissionFilesRepository.save(
						{
							entityName,
							fileName,
							fileSize,
							submissionId,
						},
						tx,
					);

					await submissionRecordsRepository.saveManyForFile(
						fileId,
						data.map(({ record, lineNumber }) => ({
							actionType: 'INSERT',
							data: record,
							state: 'RECEIVED',
							lineNumber,
						})),
						tx,
					);
				}

				return newVersion;
			});

			// Runs Schema Data validation of the staged version in a worker thread
			dependencies.workerPool.dataValidation({ submissionId, username, version: stagedVersion });
		} catch (error) {
			if (error instanceof StatusConflict) {
				logger.info(LOG_MODULE, `Submitted files were not staged on Submission '${submissionId}': ${error.message}`);
			} else {
				logger.error(LOG_MODULE, `Error processing submitted files`, {
					files: fileSummaries,
					error: error instanceof Error ? error.message : String(error),
					errorType: error instanceof Error ? error.name : 'unknown',
				});
			}
		}
		logger.info(
			LOG_MODULE,
			`Finished addFilesToSubmissionAsync on submission "${submissionId}" submitted by user "${username}"`,
		);

		return fileResult;
	};

	return {
		markSubmissionAsChanged,
		performCommitSubmissionAsync,
		performDataValidation,
		processEditRecordsAsync,
		processInsertRecordsAsync,
		updateActiveSubmission,
		addFilesToSubmissionAsync,
	};
};

export default { create: createSubmissionProcessor };
