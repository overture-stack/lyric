import { type DataRecord, normalize, type Schema } from '@overture-stack/lectern-client';

import { getSchemaByName } from './dictionaryUtils.js';
import { notEmpty } from './formatUtils.js';
import type { EntityData, SchemasDictionary } from './types.js';

/**
 * Normalizes the values of a record using the field definitions of the given schema, without changing their types:
 *
 * - String values, and each element of a string array, are trimmed.
 * - For string fields, a value matching a codeList option when compared case insensitively is replaced with the
 *   option's formatting. CodeLists inside conditional restrictions are included.
 * - An empty or whitespace only string is treated as no value: it becomes `undefined`, or `[]` for an array field.
 * - An array holding an empty, whitespace only, or `undefined` element is returned unchanged.
 * - Numbers, booleans, and arrays of them are returned unchanged.
 * - Fields not defined in the schema are returned unchanged.
 *
 * Values are not validated, so this does not fail.
 */
export const normalizeRecordValues = (record: DataRecord, schema: Schema): DataRecord => {
	// A failed result still holds the record, with the original value kept for each field that could not be normalized.
	// Those values are left for validation to report.
	return normalize.normalizeRecordValues(record, schema).data.record;
};

/**
 * Normalizes records using the given schema, as described for `normalizeRecordValues`.
 * Records left with no values are dropped.
 */
export const normalizeRecords = (dataRecords: DataRecord[], schema: Schema): DataRecord[] => {
	return dataRecords.map((record) => normalizeRecordValues(record, schema)).filter(notEmpty);
};

/**
 * Normalizes records grouped by entity name, ready for insertion. Values are normalized as described for
 * `normalizeRecordValues`, and are not validated.
 * @returns A map of entity names to their normalized records. An entity is left out when its name is not a schema in
 * the dictionary, or when none of its records have values.
 */
export const parseRecordsToInsert = (
	records: EntityData,
	schemasDictionary: SchemasDictionary,
): Record<string, DataRecord[]> => {
	return Object.fromEntries(
		Object.entries(records)
			.map(([schemaName, dataRecords]) => {
				const entitySchema = getSchemaByName(schemaName, schemasDictionary);
				if (!entitySchema) {
					// Entity name not found
					return null;
				}

				const normalizedRecords = normalizeRecords(dataRecords, entitySchema);
				if (normalizedRecords.length === 0) {
					// No records for this entity
					return null;
				}

				return [schemaName, normalizedRecords];
			})
			.filter(notEmpty),
	);
};
