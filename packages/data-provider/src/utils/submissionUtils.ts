import { stringify } from 'csv-stringify/sync';
import { pluralize } from 'inflection';
import * as _ from 'lodash-es';

import {
	type DataRecord,
	Dictionary as SchemasDictionary,
	DictionaryValidationError,
	parse,
	type ParseSchemaError,
	Schema,
	TestResult,
	validate,
} from '@overture-stack/lectern-client';
import {
	type SubmissionRecordError,
	type SubmissionUpdateData,
	type SubmittedData,
} from '@overture-stack/lyric-data-model/models';

import type { SubmissionRecordWithEntityName } from '../repository/submissionRecordsRepository.js';
import { getSubmittedFileEntity } from '../services/submission/submissionFile.js';
import { isSubmissionActionTypeValid } from './auditUtils.js';
import type { SchemaChildNode } from './dictionarySchemaRelations.js';
import { getSchemaFieldNames } from './dictionaryUtils.js';
import { type ParsedRecordWithLineNumber, readHeaders, readTextFile } from './fileUtils.js';
import { asArray } from './formatUtils.js';
import type { FilenameEntityPair } from './schemas.js';
import {
	createSubmissionInsertRecords,
	createSubmissionUpdateRecords,
	isDeleteSubmissionRecord,
	type SubmissionErrors,
} from './submissionRecordUtils.js';
import {
	SUBMISSION_RECORD_ACTION_TYPE,
	type SubmissionErrorFieldReasonCount,
	type SubmissionInsertRecordWithEntityName,
	type SubmissionRecordActionType,
	type SubmissionRecordFieldError,
} from './submissionTypes.js';
import { groupErrorsByIndex, mapAndMergeSubmittedDataToRecordReferences } from './submittedDataUtils.js';
import {
	BATCH_ERROR_TYPE,
	type BatchError,
	type DataRecordReference,
	type EditSubmittedDataReference,
	type FileSchemaMap as FileSchemaMap,
	MERGE_REFERENCE_TYPE,
	type NewSubmittedDataReference,
	SUBMISSION_STATUS,
	type SubmissionStatus,
	SubmittedDataReference,
} from './types.js';

export const inProcessSubmissionStatus = [SUBMISSION_STATUS.VALIDATING, SUBMISSION_STATUS.COMMITTING] as const;
export type InProcessSubmissionStatus = typeof inProcessSubmissionStatus;

/**
 * Statuses of an Active Submission that can accept changes (staging new records, or removing staged ones).
 * - `OPEN`: newly created, or records were staged or removed since the last validation, and not yet validated
 * - `VALID` / `INVALID`: the result of the last validation
 */
export const openSubmissionStatus = [
	SUBMISSION_STATUS.OPEN,
	SUBMISSION_STATUS.VALID,
	SUBMISSION_STATUS.INVALID,
] as const;
export type OpenSubmissionStatus = typeof openSubmissionStatus;

/**
 * Statuses a Submission must have for a validation to start: only `OPEN`, the status of a Submission whose current
 * records have not been validated.
 */
export const validationStartSubmissionStatus = [SUBMISSION_STATUS.OPEN] as const;

/** Determines if a Submission status is considered active based on its status
 * @param {SubmissionStatus} status Status of a Submission
 * @returns {boolean}
 */
export const isSubmissionActive = (status: SubmissionStatus): status is OpenSubmissionStatus[number] => {
	const openStatuses: SubmissionStatus[] = [...openSubmissionStatus];
	return openStatuses.includes(status);
};

/**
 * Checks if each file contains all required fields defined by its schema
 * @param {FileSchemaMap} entityFileMap Files mapped to their resolved entity name and schema
 * @returns a list of valid files and a list of errors
 */
export const checkEntityFieldNames = async (
	entityFileMap: FileSchemaMap,
): Promise<{
	checkedEntities: FileSchemaMap;
	fieldNameErrors: BatchError[];
}> => {
	const checkedEntities: FileSchemaMap = {};
	const fieldNameErrors: BatchError[] = [];

	for (const [entityName, { files, schema }] of Object.entries(entityFileMap)) {
		const checkedRecord: (typeof checkedEntities)[number] = { files: [], schema };
		for (const file of files) {
			try {
				const fileHeaders = await readHeaders(file);
				const schemaFieldNames = getSchemaFieldNames(schema);

				const missingRequiredFields = schemaFieldNames.required.filter(
					(requiredField) => !fileHeaders.includes(requiredField),
				);
				if (missingRequiredFields.length > 0) {
					fieldNameErrors.push({
						type: BATCH_ERROR_TYPE.MISSING_REQUIRED_HEADER,
						message: `Missing required fields '${JSON.stringify(missingRequiredFields)}'`,
						batchName: file.originalname,
					});
				} else {
					checkedRecord.files.push(file);
				}
			} catch (error) {
				fieldNameErrors.push({
					type: BATCH_ERROR_TYPE.FILE_READ_ERROR,
					message: `Error reading file '${file.originalname}'`,
					batchName: file.originalname,
				});
			}
		}
		if (checkedRecord.files.length > 0) {
			checkedEntities[entityName] = checkedRecord;
		}
	}
	return {
		checkedEntities,
		fieldNameErrors,
	};
};

/**
 * For each file, determine the schema that will be used to validate it, or create an error record
 * describing why it cannot be mapped to a Schema.
 * @param {Express.Multer.File[]} files An array of files
 * @param {Schema[]} schemas Schemas in the dictionary
 * @param {FilenameEntityPair[]} fileEntityMap Optional mapping of filenames to entity names
 * @returns A list of valid files mapped by schema/entity names
 */
export const resolveFileEntities = async (
	files: Express.Multer.File[],
	schemas: Schema[],
	fileEntityMap?: FilenameEntityPair[],
): Promise<{
	validFileEntity: FileSchemaMap;
	batchErrors: BatchError[];
}> => {
	const validFileEntity: FileSchemaMap = {};
	const batchErrors: BatchError[] = [];

	for (const file of files) {
		const entityResult = getSubmittedFileEntity({ file, schemas, fileEntityMap });
		if (entityResult.success) {
			const mapValue = validFileEntity[entityResult.data.name] ?? { files: [], schema: entityResult.data };
			mapValue.files.push(file);
			validFileEntity[entityResult.data.name] = mapValue;
		} else {
			batchErrors.push({
				type: BATCH_ERROR_TYPE.INVALID_FILE_NAME,
				message: entityResult.data.message,
				batchName: file.originalname,
			});
		}
	}

	return {
		validFileEntity,
		batchErrors,
	};
};

/**
 * Checks if object is a Submission or a SubmittedData
 * @param {SubmittedDataReference | NewSubmittedDataReference | EditSubmittedDataReference} toBeDetermined
 * @returns {boolean}
 */
export const determineIfIsSubmission = (
	reference: SubmittedDataReference | NewSubmittedDataReference | EditSubmittedDataReference,
) =>
	reference.type === MERGE_REFERENCE_TYPE.NEW_SUBMITTED_DATA ||
	reference.type === MERGE_REFERENCE_TYPE.EDIT_SUBMITTED_DATA;

/**
 * Creates a Record type of DataRecord[] grouped by Entity names
 * @param {Record<string, DataRecordReference[]>} mergeDataRecordsByEntityName
 * @returns {Record<string, DataRecord[]>}
 */
export const extractSchemaDataFromMergedDataRecords = (
	mergeDataRecordsByEntityName: Record<string, DataRecordReference[]>,
): Record<string, DataRecord[]> => {
	return _.mapValues(mergeDataRecordsByEntityName, (mappingArray) => mappingArray.map((o) => o.dataRecord));
};

/**
 * Checks whether a record exists within a collection of submitted data records marked for update.
 * The lookup is performed by matching the given 'entityName' and 'systemId'.
 *
 * @Returns true if found, false otherwise
 */
export const findEditSubmittedData = (
	entityName: string,
	systemId: string,
	dataByEntityName: Record<string, DataRecordReference[]>,
) => {
	return (
		dataByEntityName[entityName]?.some(
			(data) =>
				data.reference.type === MERGE_REFERENCE_TYPE.EDIT_SUBMITTED_DATA && data.reference.systemId === systemId,
		) ?? false
	);
};
/**
 * Finds and returns a list of invalid records based on a provided schema name.
 *
 * This function checks if the validation results are marked as invalid, and if so,
 * filters the validation errors to return those related to a specific schema name.
 *
 * @param results - The validation results containing details of validation errors.
 * @param entityName - The name of the schema to filter the invalid records by.
 *
 * @returns An array of invalid records for the specified schema, or an empty array if none are found.
 */
export const findInvalidRecordErrorsBySchemaName = (
	results: TestResult<DictionaryValidationError[]>,
	entityName: string,
) => {
	return results.valid === false
		? results.details
				.filter((err) => err.reason === 'INVALID_RECORDS')
				.filter((r) => r.schemaName == entityName)
				.flatMap((e) => e.invalidRecords)
		: [];
};

/**
 * Returns a filter to query the database used to find dependents records when the update record involves changes of an primary ID field
 *
 * Each filter names the child entity and its field (`dataField`) holding the parent's old value (`dataValue`), and
 * the parent's field (`parentDataField`) that field references. The child's and the parent's fields can have
 * different names.
 *
 * @param schemaRelations An array of `SchemaChildNode` representing the schema relations for the entity. Each node contains information about parent-child relationships.
 * @param updateRecord The update record containing old and new data. The function checks the `old` data to identify fields involved in the relationship.
 * @returns
 */
export const filterRelationsForPrimaryIdUpdate = (
	schemaRelations: SchemaChildNode[],
	updateRecord: SubmissionUpdateData,
): {
	entityName: string;
	dataField: string;
	dataValue: string | undefined;
	parentDataField: string;
}[] => {
	return (
		schemaRelations
			.filter((childNode) => childNode.parent?.fieldName)
			// To identify if the update involves an ID field. The update record belongs to the parent entity, so it is
			// read by the parent's field name
			.filter((childNode) => updateRecord.old && updateRecord.old[childNode.parent.fieldName])
			.map((childNode) => {
				return {
					entityName: childNode.schemaName,
					dataField: childNode.fieldName,
					dataValue: updateRecord.old[childNode.parent.fieldName]?.toString(),
					parentDataField: childNode.parent.fieldName,
				};
			})
	);
};
/**
 * Returns only the schema errors corresponding to the Active Submission.
 * Schema errors are grouped by Entity name.
 * @param {object} input
 * @param {TestResult<DictionaryValidationError[]>} input.resultValidation
 * @param {Record<string, DataRecordReference[]>} input.dataValidated
 * @returns {SubmissionErrors}
 */
export const groupSchemaErrorsByEntity = (input: {
	resultValidation: TestResult<DictionaryValidationError[]>;
	dataValidated: Record<string, DataRecordReference[]>;
}): SubmissionErrors => {
	const { resultValidation, dataValidated } = input;

	if (resultValidation.valid) {
		return {};
	}

	const submissionSchemaErrors: SubmissionErrors = {};
	resultValidation.details.forEach((dictionaryValidationError) => {
		const entityName = dictionaryValidationError.schemaName;
		if (dictionaryValidationError.reason !== 'INVALID_RECORDS') {
			return;
		}

		const groupedErrorsByIndex = groupErrorsByIndex(dictionaryValidationError.invalidRecords);

		if (!groupedErrorsByIndex || Object.keys(groupedErrorsByIndex).length === 0) {
			return;
		}

		Object.entries(groupedErrorsByIndex).forEach(([indexBasedOnCrossSchemas, schemaValidationErrors]) => {
			const mapping = dataValidated[entityName]?.[Number(indexBasedOnCrossSchemas)];
			if (!mapping || !determineIfIsSubmission(mapping.reference)) {
				return;
			}

			const submissionRecordId = mapping.reference.recordId;
			const actionType = mapping.reference.type === MERGE_REFERENCE_TYPE.NEW_SUBMITTED_DATA ? 'inserts' : 'updates';

			if (!submissionSchemaErrors[actionType]) {
				submissionSchemaErrors[actionType] = {};
			}

			if (!submissionSchemaErrors[actionType][entityName]) {
				submissionSchemaErrors[actionType][entityName] = [];
			}

			submissionSchemaErrors[actionType][entityName].push({
				recordId: submissionRecordId,
				errors: schemaValidationErrors,
			});
		});
	});
	return submissionSchemaErrors;
};

/**
 * This function extracts the Schema Data from the Active Submission
 * and maps it to it's original reference Id
 * The result mapping is used to perform the cross schema validation
 * @param {number} activeSubmissionId
 * @param {SubmissionInsertRecordWithEntityName[]} activeSubmissionInsertDataEntities
 * @returns {Record<string, DataRecordReference[]>}
 */
export const mapInsertDataToRecordReferences = (
	activeSubmissionId: number,
	activeSubmissionInsertDataEntities: SubmissionInsertRecordWithEntityName[],
): Record<string, DataRecordReference[]> => {
	return activeSubmissionInsertDataEntities.reduce<Record<string, DataRecordReference[]>>(
		(acc, submissionInsertData) => {
			const entityName = submissionInsertData.entityName;
			let entityRecords = acc[entityName];
			if (!entityRecords) {
				entityRecords = [];
				acc[entityName] = entityRecords;
			}
			entityRecords.push({
				dataRecord: submissionInsertData.data,
				reference: {
					submissionId: activeSubmissionId,
					type: MERGE_REFERENCE_TYPE.NEW_SUBMITTED_DATA,
					recordId: submissionInsertData.recordId,
				},
			});
			return acc;
		},
		{},
	);
};

/**
 * This function takes a collection of dependent data grouped by entity name, applies a filter to each entity,
 * and creates a mapping of `SubmissionUpdateData` based on the specified filter and new data values.
 *
 * @param params
 * @param param.dependentData A record where each key is an entity name and each value is an array of `SubmittedData` objects.
 * @param param.filterEntity An array of filter criteria where each entry contains an `entityName`, `dataField`, and `dataValue` to filter,
 * and the `parentDataField` in `newDataRecord` that holds the new value for `dataField`.
 * @param param.newDataRecord A record containing new data values to be applied to the filtered entities.
 * @returns The updates grouped by entity name. A dependent of an entity with no entry in `filterEntity` has nothing to
 * change, so it gets no update, and an entity left with no updates is omitted.
 */
export const mapGroupedUpdateSubmissionData = ({
	dependentData,
	filterEntity,
	newDataRecord,
}: {
	dependentData: Record<string, SubmittedData[]>;
	filterEntity: {
		entityName: string;
		dataField: string;
		dataValue: string | undefined;
		parentDataField: string;
	}[];
	newDataRecord: DataRecord;
}): Record<string, SubmissionUpdateData[]> => {
	return Object.entries(dependentData).reduce<Record<string, SubmissionUpdateData[]>>(
		(acc, [entityName, dependentRecords]) => {
			const entityUpdates = dependentRecords
				.map((item) => {
					const filter = filterEntity.find((filter) => filter.entityName === item.entityName);
					const oldValue = filter ? { [filter.dataField]: filter.dataValue } : {};
					const newValue = filter ? { [filter.dataField]: newDataRecord[filter.parentDataField] } : {};
					return { systemId: item.systemId, old: oldValue, new: newValue };
				})
				// A dependent found only through another dependent, such as a grandchild of the updated record, has no
				// filter of its own, so its update would change nothing
				.filter((update) => !(_.isEmpty(update.old) && _.isEmpty(update.new)));
			if (entityUpdates.length > 0) {
				acc[entityName] = entityUpdates;
			}
			return acc;
		},
		{},
	);
};

/**
 * Combines **Active Submission** and the **Submitted Data** recevied as arguments.
 * Then, the Schema Data is extracted and mapped with its internal reference ID.
 * The returned Object is a collection of the raw Schema Data with it's reference ID grouped by entity name.
 * @param {number} submissionId ID of the Active Submission
 * @param {SubmissionRecordWithEntityName[]} submissionData The Active Submission data
 * @param {SubmittedData[]} submittedData An array of Submitted Data
 * @returns {Record<string, DataRecordReference[]>}
 */
export const mergeAndReferenceEntityData = ({
	submissionId,
	submissionData,
	submittedData,
}: {
	submissionId: number;
	submissionData: SubmissionRecordWithEntityName[];
	submittedData: SubmittedData[];
}): Record<string, DataRecordReference[]> => {
	const systemsIdsToRemove = submissionData.filter(isDeleteSubmissionRecord).map((item) => item.data.systemId);

	// Exclude items that are marked for deletion
	const submittedDataFiltered =
		systemsIdsToRemove.length > 0
			? submittedData.filter(({ systemId }) => !systemsIdsToRemove.includes(systemId))
			: submittedData;

	const dataToUpdate = createSubmissionUpdateRecords(submissionData);

	const submittedDataWithRef = mapAndMergeSubmittedDataToRecordReferences({
		submittedData: submittedDataFiltered,
		editSubmittedData: dataToUpdate,
		submissionId,
	});

	const dataToInsert = createSubmissionInsertRecords(submissionData);

	const insertDataWithRef = dataToInsert.length > 0 ? mapInsertDataToRecordReferences(submissionId, dataToInsert) : {};

	// This object will merge existing data + new data for validation (Submitted data + active Submission)
	return _.mergeWith(submittedDataWithRef, insertDataWithRef, (objValue, srcValue) => {
		if (Array.isArray(objValue)) {
			// If both values are arrays, concatenate them
			return objValue.concat(srcValue);
		}
	});
};

/**
 * Merge Active Submission data with incoming TSV file data processed
 *
 * @param objects
 * @returns An arbitrary number of arrays of Record<string, SubmissionUpdateData[]>
 */
export const mergeUpdatesBySystemId = (
	...objects: Record<string, SubmissionUpdateData[]>[]
): Record<string, SubmissionUpdateData[]> => {
	const result: Record<string, SubmissionUpdateData[]> = {};

	// Iterate over all objects
	objects.forEach((obj) => {
		// Iterate over each key in the current object
		Object.entries(obj).forEach(([key, value]) => {
			// Initialize a map to track unique systemIds for this key
			if (!result[key]) {
				result[key] = [];
			}

			const existingIds = new Map<string, SubmissionUpdateData>(result[key].map((item) => [item.systemId, item]));

			// Add or update entries based on systemId uniqueness
			value.forEach((item) => {
				existingIds.set(item.systemId, item);
			});

			// Convert the map back to an array and store it in the result
			result[key] = Array.from(existingIds.values());
		});
	});

	return result;
};

export const pluralizeSchemaName = (schemaName: string) => {
	return pluralize(schemaName);
};

/**
 * Processes the `foundDependentUpdates` array and segregates the updates based on
 * whether they involve ID fields (dependent fields) or non-ID fields.
 *
 * @param foundDependentUpdates - Array of updates to be processed.
 * @param filesDataProcessed - Record where the key is a string (representing an entity name) and
 * each value is an array of `SubmissionUpdateData`. These are the processed data files to match against.
 * @returns An object containing two records:
 * - `idFieldChangeRecord`: A record of updates involving ID fields.
 * - `nonIdFieldChangeRecord`: A record of updates involving non-ID fields.
 */
export const segregateFieldChangeRecords = (
	submissionUpdateRecords: Record<string, SubmissionUpdateData[]>,
	dictionaryRelations: Record<string, SchemaChildNode[]>,
): {
	idFieldChangeRecord: Record<string, SubmissionUpdateData[]>;
	nonIdFieldChangeRecord: Record<string, SubmissionUpdateData[]>;
} => {
	// Main reduce function
	return Object.entries(submissionUpdateRecords).reduce<{
		idFieldChangeRecord: Record<string, SubmissionUpdateData[]>;
		nonIdFieldChangeRecord: Record<string, SubmissionUpdateData[]>;
	}>(
		(acc, [entityName, submissionUpdateDataArray]) => {
			const schemaRelations = dictionaryRelations[entityName];
			if (schemaRelations) {
				submissionUpdateDataArray.map((submissionUpdateData) => {
					const foundIdFieldUpdated = filterRelationsForPrimaryIdUpdate(schemaRelations, submissionUpdateData);
					const recordKey =
						foundIdFieldUpdated && foundIdFieldUpdated.length > 0 ? 'idFieldChangeRecord' : 'nonIdFieldChangeRecord';

					if (!acc[recordKey][entityName]) {
						acc[recordKey][entityName] = [];
					}
					acc[recordKey][entityName].push(submissionUpdateData);
				});
			}

			return acc;
		},
		{ idFieldChangeRecord: {}, nonIdFieldChangeRecord: {} },
	);
};

/** Per-file outcome from `submissionInsertDataFromFiles`. */
export type FileParseResult = { fileName: string; entityName: string; fileSize: number } & (
	| { status: 'ok' }
	| { status: 'invalid'; parseErrors: ParseSchemaError[] }
	| { status: 'error'; streamError: string }
);

/** Return type of `submissionInsertDataFromFiles`. */
export type FileInsertResult = {
	data: ParsedRecordWithLineNumber[];
	fileResult: FileParseResult;
};

/**
 * Parses all files in the schema map into insertion records.
 *
 * Each file is processed independently: a stream or parse failure on one file is captured and
 * reported without interrupting processing of the remaining files.
 */
export const submissionInsertDataFromFiles = async (fileSchemaMap: FileSchemaMap): Promise<FileInsertResult[]> => {
	const result: FileInsertResult[] = [];

	for (const [entityName, { files, schema }] of Object.entries(fileSchemaMap)) {
		for (const file of files) {
			try {
				const parsedFileData = await readTextFile(file, schema);
				result.push({
					data: parsedFileData.records,
					fileResult: {
						entityName,
						fileName: file.originalname,
						fileSize: file.size,
						...(parsedFileData.errors.length > 0
							? { status: 'invalid', parseErrors: parsedFileData.errors }
							: { status: 'ok' }),
					},
				});
			} catch (err) {
				result.push({
					data: [],
					fileResult: {
						status: 'error',
						fileName: file.originalname,
						fileSize: file.size,
						entityName,
						streamError: err instanceof Error ? err.message : String(err),
					},
				});
			}
		}
	}

	return result;
};

/**
 * Validate a full set of Schema Data using a Dictionary
 * @param {SchemasDictionary & {id: number }} dictionary
 * @param {Record<string, DataRecord[]>} schemasData
 * @returns  A TestResult object representing the outcome of a test applied to some data.
 * If a test is valid, no additional data is added to the result. If it is invalid, then the
 * reason (or array of reasons) for why the test failed should be given.
 */
export const validateSchemas = (
	dictionary: SchemasDictionary & {
		id: number;
	},
	schemasData: Record<string, DataRecord[]>,
) => {
	const schemasDictionary: SchemasDictionary = {
		name: dictionary.name,
		version: dictionary.version,
		schemas: dictionary.schemas,
	};

	return validate.validateDictionary(schemasData, schemasDictionary);
};

export const parseToSchema = (schema: Schema) => (record: Record<string, string>) => {
	const parsedRecord = parse.parseRecordValues(record, schema);
	return parsedRecord.data.record;
};

export const parseSubmissionActionTypes = (values: unknown): SubmissionRecordActionType[] => {
	return asArray(values || [])
		.map((value) => value.toString().toUpperCase())
		.filter(isSubmissionActionTypeValid)
		.map((value) => SUBMISSION_RECORD_ACTION_TYPE.parse(value));
};

/**
 * Normalizes one `SubmissionRecordError` into one or more flat, field-level errors. Most reasons map to a
 * single entry; `INVALID_BY_RESTRICTION` carries its own array of per-restriction failures and is expanded
 * into one entry per failed restriction, each keeping that restriction's own message.
 */
type FieldErrorWithoutRowNumber = Omit<SubmissionRecordFieldError, 'rowNumber'>;

const toFieldErrors = (error: SubmissionRecordError): FieldErrorWithoutRowNumber[] => {
	switch (error.reason) {
		case 'UNRECOGNIZED_FIELD':
			return [
				{
					fieldName: error.fieldName,
					fieldValue: error.fieldValue,
					message: `Field '${error.fieldName}' is not recognized in the schema`,
					reason: error.reason,
				},
			];
		case 'UNRECOGNIZED_VALUE':
			return [
				{
					fieldName: error.fieldName,
					fieldValue: error.fieldValue,
					message: `Value '${error.fieldValue}' for field '${error.fieldName}' is not recognized`,
					reason: error.reason,
				},
			];
		case 'INVALID_VALUE_TYPE':
			return [
				{
					fieldName: error.fieldName,
					fieldValue: error.fieldValue,
					message: `Field '${error.fieldName}' expected a value of type '${error.valueType}'${error.isArray ? ' (array)' : ''}, but got '${error.fieldValue}'`,
					reason: error.reason,
				},
			];
		case 'INVALID_BY_UNIQUE':
			return [
				{
					fieldName: error.fieldName,
					fieldValue: error.fieldValue,
					message: `Field '${error.fieldName}' value '${error.fieldValue}' must be unique; conflicts with record(s) '${error.matchingRecords.join(', ')}'`,
					reason: error.reason,
				},
			];
		case 'INVALID_BY_UNIQUE_KEY':
			return [
				{
					message: `Unique key '${JSON.stringify(error.uniqueKey)}' conflicts with record(s) '${error.matchingRecords.join(', ')}'`,
					reason: error.reason,
				},
			];
		case 'INVALID_BY_FOREIGNKEY':
			return [
				{
					fieldName: error.fieldName,
					fieldValue: error.fieldValue,
					message: `Field '${error.fieldName}' value '${error.fieldValue}' does not match any record in schema '${error.foreignSchema.schemaName}' field '${error.foreignSchema.fieldName}'`,
					reason: error.reason,
				},
			];
		case 'INVALID_BY_RESTRICTION':
			return error.errors.map((restrictionError) => ({
				fieldName: error.fieldName,
				fieldValue: error.fieldValue,
				message: restrictionError.message,
				reason: error.reason,
				restrictionType: restrictionError.restriction.type,
			}));
		case 'CONFLICTING_ACTION':
			return [{ message: error.message, reason: error.reason }];
		default: {
			// `error` is `never` here (all variants handled above), so this block is only reachable if that JSON doesn't match the type.
			const unknownError: Partial<Omit<SubmissionRecordFieldError, 'reason'>> & { reason?: string } = error;
			return [
				{
					fieldName: unknownError.fieldName,
					fieldValue: unknownError.fieldValue,
					message: unknownError.message ?? `Unrecognized error reason '${unknownError.reason}'`,
					reason: 'UNKNOWN',
				},
			];
		}
	}
};

/**
 * Flattens a Submission Record's `errors` column into a flat array of field-level errors, each carrying
 * back the record's `rowNumber` (its line number in the file it was uploaded from, or `undefined` when
 * the record has none, e.g. it was added via a JSON edit rather than a file upload).
 */
export const mapSubmissionRecordErrorsToFieldErrors = (
	errors: SubmissionRecordError[] | null | undefined,
	rowNumber: number | null,
): SubmissionRecordFieldError[] =>
	(errors ?? []).flatMap(toFieldErrors).map((fieldError) => ({ ...fieldError, rowNumber: rowNumber ?? undefined }));

type FieldErrorGroupAccumulator = Omit<SubmissionErrorFieldReasonCount, 'rowNumbers'> & { rowNumbers: Set<number> };

/**
 * Aggregates field-level errors into a count per distinct `fieldName`/`reason`/`restrictionType`, for a
 * dashboard-style summary rather than the full per-record error list. `restrictionType` further splits
 * `INVALID_BY_RESTRICTION` errors by which specific restriction failed (e.g. `required` vs. `range`)
 * instead of lumping every restriction violation on a field into one bucket; it has no effect on grouping
 * for any other reason, since only `INVALID_BY_RESTRICTION` errors carry it. `rowNumbers` collects the
 * distinct file line numbers contributing to each group, deduped in case one record fails the same check
 * twice; a contributing record with no line number (see `mapSubmissionRecordErrorsToFieldErrors`) still
 * counts toward `count` but contributes no entry to `rowNumbers`.
 */
export const groupFieldErrorsByFieldAndReason = (
	fieldErrors: SubmissionRecordFieldError[],
): SubmissionErrorFieldReasonCount[] => {
	const groupsByKey = fieldErrors.reduce((groups, fieldError) => {
		const key = JSON.stringify([fieldError.fieldName ?? null, fieldError.reason, fieldError.restrictionType ?? null]);
		const existing = groups.get(key);
		const rowNumbers = existing?.rowNumbers ?? new Set<number>();
		if (fieldError.rowNumber !== undefined) {
			rowNumbers.add(fieldError.rowNumber);
		}
		groups.set(key, {
			fieldName: fieldError.fieldName,
			reason: fieldError.reason,
			restrictionType: fieldError.restrictionType,
			message: existing?.message ?? fieldError.message,
			count: (existing?.count ?? 0) + 1,
			rowNumbers,
		});
		return groups;
	}, new Map<string, FieldErrorGroupAccumulator>());

	return [...groupsByKey.values()].map(({ rowNumbers, ...group }) => ({
		...group,
		rowNumbers: [...rowNumbers].sort((a, b) => a - b),
	}));
};

const FIELD_ERROR_DELIMITED_COLUMNS = ['rowNumber', 'fieldName', 'reason', 'fieldValue', 'message'] as const;

/**
 * Serializes field-level errors as CSV/TSV text (header row included), for the errors-by-fileId download.
 * A multi-value `fieldValue` is joined with `; ` since neither format supports a nested array cell.
 * `rowNumber` is blank for a record with no line number (see `mapSubmissionRecordErrorsToFieldErrors`).
 */
export const formatFieldErrorsAsDelimitedText = (
	fieldErrors: SubmissionRecordFieldError[],
	delimiter: ',' | '\t',
): string =>
	stringify(
		fieldErrors.map((fieldError) => ({
			rowNumber: fieldError.rowNumber ?? '',
			fieldName: fieldError.fieldName ?? '',
			reason: fieldError.reason,
			fieldValue: Array.isArray(fieldError.fieldValue)
				? fieldError.fieldValue.join('; ')
				: (fieldError.fieldValue ?? ''),
			message: fieldError.message,
		})),
		{ header: true, columns: [...FIELD_ERROR_DELIMITED_COLUMNS], delimiter },
	);
