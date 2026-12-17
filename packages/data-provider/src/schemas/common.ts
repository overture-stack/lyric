import { z as zod, type ZodTypeAny } from 'zod';

// Request fields

/**
 * A query parameter holding `true` or `false`, in any letter case.
 */
export const booleanSchema = zod
	.string()
	.toLowerCase()
	.refine((value) => value === 'true' || value === 'false');

/**
 * An entity name: any string that is not blank.
 */
export const entityNameSchema = zod.string().trim().min(1);

/**
 * An organization name: any string that is not blank.
 */
export const organizationSchema = zod.string().trim().min(1);

/**
 * Any string that is not blank.
 */
export const stringNotEmpty = zod.string().trim().min(1);

/**
 * A string holding a positive whole number written in decimal digits, such as `'1'` or `'42'`. The value stays a
 * string; leading zeros are allowed. A string with a sign, decimal point, exponent, letter or whitespace is invalid,
 * as is one whose value is 0.
 */
export const positiveIntegerStringSchema = zod
	.string()
	.refine(
		(value) => /^\d+$/.test(value) && Number(value) >= 1,
		'invalid. Expected a string of digits holding a whole number of at least 1',
	);

/**
 * Query parameters for a page of results. Pages are 1-indexed, so the first page is `page=1`.
 */
export const paginationQuerySchema = zod.object({
	page: positiveIntegerStringSchema.optional(),
	pageSize: positiveIntegerStringSchema.optional(),
});

/**
 * File formats accepted for uploaded data files and produced for downloads.
 */
export const SUPPORTED_FILE_EXTENSIONS = zod.enum(['tsv', 'csv']);
export type SupportedFileExtension = zod.infer<typeof SUPPORTED_FILE_EXTENSIONS>;

/**
 * One key of a sort order. In a list of keys, each key only orders the items the keys before it consider equal.
 */
export type SortKey<Field extends string> = {
	direction: 'asc' | 'desc';
	field: Field;
};

// Data records

/**
 * The value of one field of a data record.
 */
export const dataRecordValueSchema = zod.union([
	zod.string(),
	zod.number(),
	zod.boolean(),
	zod.array(zod.string()),
	zod.array(zod.number()),
	zod.array(zod.boolean()),
	zod.undefined(),
]);

/**
 * A data record: field names mapped to their values. Field names and values are not checked against a dictionary.
 */
export const dataRecordSchema = zod.record(dataRecordValueSchema);

/**
 * The values of a record's changed fields before and after the change.
 */
export const dataDiffSchema = zod.object({
	old: dataRecordSchema,
	new: dataRecordSchema,
});

/**
 * A data record whose fields can also hold other data records, alone or in arrays.
 */
export type DataRecordNested = {
	[key: string]: zod.infer<typeof dataRecordValueSchema> | DataRecordNested | DataRecordNested[];
};

/**
 * A data record whose fields can also hold other data records, alone or in arrays, at any depth.
 */
// zod cannot infer a recursive type, so the schema is typed by `DataRecordNested`
export const dataRecordNestedSchema: zod.ZodType<DataRecordNested> = zod.lazy(() =>
	zod.record(zod.union([dataRecordValueSchema, dataRecordNestedSchema, zod.array(dataRecordNestedSchema)])),
);

/**
 * A validation error of one record. Only `reason`, naming the kind of error, is checked; other fields are kept as
 * received.
 */
// Loosely typed until lectern publishes a schema for its validation errors
export const recordValidationErrorSchema = zod.object({ reason: zod.string() }).passthrough();

// Responses

/**
 * Summary of a page of results. Pages are 1-indexed, so the first page is page 1.
 */
export const paginationMetadataSchema = zod.object({
	currentPage: zod.number(),
	pageSize: zod.number(),
	totalPages: zod.number(),
	totalRecords: zod.number(),
});
export type PaginationMetadata = zod.infer<typeof paginationMetadataSchema>;

/**
 * Creates the schema of a page of results whose records match `recordSchema`.
 */
export const paginatedResponseSchema = <TRecord extends ZodTypeAny>(recordSchema: TRecord) =>
	zod.object({
		pagination: paginationMetadataSchema,
		records: zod.array(recordSchema),
	});
export type PaginatedResponse<TRecord> = {
	pagination: PaginationMetadata;
	records: TRecord[];
};
