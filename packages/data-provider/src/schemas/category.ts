import { z as zod } from 'zod';

import { isValidCategoryAlias, isValidIdNumber } from '../utils/formatValidation.js';
import { organizationSchema } from './common.js';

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
