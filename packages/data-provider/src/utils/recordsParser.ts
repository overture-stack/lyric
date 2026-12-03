import { type DataRecord, normalize, type Schema } from '@overture-stack/lectern-client';

import { getSchemaByName } from './dictionaryUtils.js';
import { notEmpty } from './formatUtils.js';
import type { EntityData, SchemasDictionary } from './types.js';

/**
 * Normalizes records using the given schema with Lectern's `normalize.normalizeRecordValues`, without changing value
 * types. Records left with no values are dropped.
 *
 * Values are not validated, so this does not fail: a field Lectern cannot normalize, such as an array holding an empty
 * element, keeps its original value.
 */
export const normalizeRecords = (dataRecords: DataRecord[], schema: Schema): DataRecord[] => {
	return (
		dataRecords
			// A failed result still holds the record, with the original value kept for each field that could not be
			// normalized. Those values are left for validation to report.
			.map((record) => normalize.normalizeRecordValues(record, schema).data.record)
			.filter(notEmpty)
	);
};

/**
 * Normalizes records grouped by entity name, ready for insertion. Values are normalized as described for
 * `normalizeRecords`, and are not validated.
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
