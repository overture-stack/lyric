import { z as zod } from 'zod';

import { categoryIdSchema } from './category.js';
import { entityNameSchema, organizationSchema, stringNotEmpty } from './common.js';

// Requests

/**
 * Path parameters of `GET /validation/category/:categoryId/entity/:entityName/exists`.
 */
export const validationPathParamsSchema = zod.object({
	categoryId: categoryIdSchema,
	entityName: entityNameSchema,
});
export type ValidationPathParams = zod.input<typeof validationPathParamsSchema>;

/**
 * Query parameters of `GET /validation/category/:categoryId/entity/:entityName/exists`. `value` is looked for in the
 * entity's field named by the validator configuration, among the records of `organization`.
 */
export const validationQuerySchema = zod.object({
	organization: organizationSchema,
	value: stringNotEmpty,
});
export type ValidationQueryParams = zod.input<typeof validationQuerySchema>;

// Responses

/**
 * Response of `GET /validation/category/:categoryId/entity/:entityName/exists` when the record exists.
 */
export const recordExistsResponseSchema = zod.object({
	message: zod.string(),
});
export type RecordExistsResponse = zod.infer<typeof recordExistsResponseSchema>;
