import type { DataRecord, DataRecordValue, Schema, SchemaField } from '@overture-stack/lectern-client';

import { getSchemaByName } from './dictionaryUtils.js';
import { notEmpty } from './formatUtils.js';
import type { EntityData, SchemasDictionary } from './types.js';

// TODO: Replace the normalization below with Lectern's once it exports value normalization separately from parsing:
// https://github.com/overture-stack/lectern/issues/473
// It applies the same trimming and codeList formatting that Lectern's parsing applies to string values.

/**
 * Collects the string options of every codeList in a field's restrictions, including codeLists inside the `then` and
 * `else` branches of conditional restrictions.
 */
const collectCodeListOptions = (restrictions: unknown): string[] => {
	if (Array.isArray(restrictions)) {
		return restrictions.flatMap(collectCodeListOptions);
	}
	if (typeof restrictions !== 'object' || restrictions === null) {
		return [];
	}
	if ('if' in restrictions) {
		const thenOptions = 'then' in restrictions ? collectCodeListOptions(restrictions.then) : [];
		const elseOptions = 'else' in restrictions ? collectCodeListOptions(restrictions.else) : [];
		return [...thenOptions, ...elseOptions];
	}
	if ('codeList' in restrictions && Array.isArray(restrictions.codeList)) {
		return restrictions.codeList.filter((option): option is string => typeof option === 'string');
	}
	return [];
};

/**
 * Trims a string, and replaces it with the codeList option it matches when compared case insensitively.
 */
const normalizeString = (value: string, codeListOptions: string[]): string => {
	const trimmed = value.trim();
	const candidate = trimmed.toLowerCase();
	return codeListOptions.find((option) => option.trim().toLowerCase() === candidate) ?? trimmed;
};

const normalizeFieldValue = (value: DataRecordValue, fieldDefinition: SchemaField): DataRecordValue => {
	// Lectern only matches codeList formatting for string fields
	const codeListOptions =
		fieldDefinition.valueType === 'string' ? collectCodeListOptions(fieldDefinition.restrictions) : [];

	if (typeof value === 'string') {
		const normalizedValue = normalizeString(value, codeListOptions);
		if (normalizedValue === '') {
			return fieldDefinition.isArray ? [] : undefined;
		}
		return normalizedValue;
	}
	if (Array.isArray(value) && value.every((element): element is string => typeof element === 'string')) {
		return value.map((element) => normalizeString(element, codeListOptions));
	}
	return value;
};

/**
 * Normalizes the values of a record using the field definitions of the given schema, without changing their types:
 *
 * - String values, and each element of a string array, are trimmed.
 * - For string fields, a value matching a codeList option when compared case insensitively is replaced with the
 *   option's formatting. CodeLists inside conditional restrictions are included.
 * - An empty or whitespace only string is treated as no value: it becomes `undefined`, or `[]` for an array field.
 *   An empty element inside an array is kept as an empty string.
 * - Numbers, booleans, and arrays of them are returned unchanged.
 * - Fields not defined in the schema are returned unchanged.
 */
export const normalizeRecordValues = (record: DataRecord, schema: Schema): DataRecord => {
	const normalizedRecord: DataRecord = {};
	for (const [fieldName, value] of Object.entries(record)) {
		const fieldDefinition = schema.fields.find((field) => field.name === fieldName);
		normalizedRecord[fieldName] = fieldDefinition ? normalizeFieldValue(value, fieldDefinition) : value;
	}
	return normalizedRecord;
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
