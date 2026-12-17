import { z as zod } from 'zod';

import { isValidCategoryAlias, isValidIdNumber } from '../utils/formatValidation.js';
import { organizationSchema } from './common.js';
import { dictionarySummarySchema } from './dictionary.js';

// Request fields

/**
 * A category ID path parameter: a positive whole number, or a category alias.
 */
// Accepts a numeric category id or an alias for lookup; matched by equality downstream, not shape.
export const categoryIdSchema = zod
	.string()
	.trim()
	.min(1)
	.refine((value) => isValidIdNumber(parseInt(value)) || isValidCategoryAlias(value), 'invalid category ID');

// Requests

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
 * Body of `PUT /category/:categoryId/alias`. `alias` holds letters, numbers, hyphens, underscores and periods, and is
 * not only digits.
 */
// Unlike the alias given when registering a dictionary, assigning one always requires a real value
export const categoryAliasAssignBodySchema = zod.object({
	alias: zod
		.string()
		.trim()
		.min(1, 'alias is required')
		.refine(
			(value) => isValidCategoryAlias(value),
			'alias must contain only letters, numbers, hyphens, and underscores',
		),
});
export type CategoryAliasAssignBody = zod.infer<typeof categoryAliasAssignBodySchema>;

// Responses

/**
 * ID, name and alias identifying a category. `alias` is absent when the category has none.
 */
export const categorySummarySchema = zod.object({
	id: zod.number(),
	name: zod.string(),
	alias: zod.string().optional(),
});
export type CategorySummary = zod.infer<typeof categorySummarySchema>;

/**
 * Response of `GET /category`.
 */
export const categoryListResponseSchema = zod.array(categorySummarySchema);

/**
 * Response of `GET /category/:categoryId`:
 * - `alias` is absent when the category has none, and `dictionary` when it has no active dictionary.
 * - `organizations` lists the organizations with submitted data in the category.
 * - Dates are ISO 8601 strings; a date or user that is not recorded is an empty string.
 */
export const categoryDetailsResponseSchema = zod.object({
	alias: zod.string().optional(),
	createdAt: zod.string(),
	createdBy: zod.string(),
	dictionary: dictionarySummarySchema.optional(),
	id: zod.number(),
	name: zod.string(),
	organizations: zod.array(zod.string()),
	updatedAt: zod.string(),
	updatedBy: zod.string(),
});
export type CategoryDetailsResponse = zod.infer<typeof categoryDetailsResponseSchema>;
