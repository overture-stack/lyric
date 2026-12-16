import { z as zod, type ZodTypeAny } from 'zod';

import { isValidCategoryAlias, isValidIdNumber } from '../utils/formatValidation.js';

// Request fields

/**
 * A query parameter holding `true` or `false`, in any letter case.
 */
export const booleanSchema = zod
	.string()
	.toLowerCase()
	.refine((value) => value === 'true' || value === 'false');

/**
 * A category ID path parameter: a positive whole number, or a category alias.
 */
// Accepts a numeric category id or an alias for lookup; matched by equality downstream, not shape.
export const categoryIdSchema = zod
	.string()
	.trim()
	.min(1)
	.refine((value) => isValidIdNumber(parseInt(value)) || isValidCategoryAlias(value), 'invalid category ID');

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
 * A query parameter holding a whole number of at least 1.
 */
export const positiveIntegerSchema = zod.string().superRefine((value, ctx) => {
	const parsed = parseInt(value);
	if (isNaN(parsed)) {
		ctx.addIssue({
			code: zod.ZodIssueCode.invalid_type,
			expected: 'number',
			received: 'nan',
		});
	}

	if (parsed < 1) {
		ctx.addIssue({
			code: zod.ZodIssueCode.too_small,
			minimum: 1,
			inclusive: true,
			type: 'number',
		});
	}
});

// The largest value of a PostgreSQL `serial` column, the type of every ID column
const MAX_SERIAL_ID = 2_147_483_647;

/**
 * Creates a schema for a database ID sent as a string: digits only, from 1 to 2,147,483,647.
 *
 * `description` names the ID in the error message, as `invalid <description>`.
 */
// An ID must be digits only, so that `parseInt` and `Number` read the same value from it: `parseInt` reads '1e2' as 1
// and '12abc' as 12, while `Number` reads them as 100 and NaN
export const idSchema = (description: string) =>
	zod
		.string()
		.trim()
		.refine(
			(value) => /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= MAX_SERIAL_ID,
			`invalid ${description}`,
		);

/**
 * Query parameters for a page of results. Pages are 1-indexed, so the first page is `page=1`.
 */
export const paginationQuerySchema = zod.object({
	page: positiveIntegerSchema.optional(),
	pageSize: positiveIntegerSchema.optional(),
});

/**
 * Path parameters of a route under `/category/:categoryId`.
 */
export const categoryPathParamsSchema = zod.object({
	categoryId: categoryIdSchema,
});
export type CategoryPathParams = zod.input<typeof categoryPathParamsSchema>;

/**
 * Path parameters of a route under `/category/:categoryId/organization/:organization`.
 */
export const categoryOrganizationPathParamsSchema = zod.object({
	categoryId: categoryIdSchema,
	organization: organizationSchema,
});
export type CategoryOrganizationPathParams = zod.input<typeof categoryOrganizationPathParamsSchema>;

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

/**
 * Name and version identifying a dictionary.
 */
export const dictionarySummarySchema = zod.object({
	name: zod.string(),
	version: zod.string(),
});
export type DictionarySummary = zod.infer<typeof dictionarySummarySchema>;

/**
 * ID, name and alias identifying a category. `alias` is absent when the category has none.
 */
export const categorySummarySchema = zod.object({
	id: zod.number(),
	name: zod.string(),
	alias: zod.string().optional(),
});
export type CategorySummary = zod.infer<typeof categorySummarySchema>;
