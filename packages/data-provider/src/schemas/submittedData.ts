import { z as zod } from 'zod';

import type { SQON } from '@overture-stack/sqon-builder';

import { parseSQON } from '../utils/parseSQON.js';
import {
	dataRecordNestedSchema,
	entityNameSchema,
	paginatedResponseSchema,
	paginationQuerySchema,
} from './common.js';

// Enums

/**
 * Shapes in which submitted data can be returned:
 * - `flat`: each record on its own.
 * - `compound`: each record of the dictionary's default centric entity, with its related records nested in it.
 */
export const VIEW_TYPE = zod.enum(['flat', 'compound']);
export type ViewType = zod.infer<typeof VIEW_TYPE>;

// Request fields

const viewSchema = zod.string().toLowerCase().trim().min(1).pipe(VIEW_TYPE);

const entityNamesSchema = zod.union([entityNameSchema, entityNameSchema.array()]);

// Requests

/**
 * Query parameters of `GET /data/category/:categoryId`, `GET /data/category/:categoryId/stream` and
 * `GET /data/category/:categoryId/organization/:organization`:
 * - `entityName` accepts one entity name or several.
 * - `view` is matched in any letter case, and is `flat` when absent.
 * - `entityName` is refused together with the `compound` view.
 */
export const submittedDataQuerySchema = zod
	.object({
		entityName: entityNamesSchema.optional(),
		view: viewSchema.optional(),
	})
	.merge(paginationQuerySchema)
	.superRefine((data, ctx) => {
		if (data.view === VIEW_TYPE.Values.compound && data.entityName && data.entityName?.length > 0) {
			ctx.addIssue({
				code: zod.ZodIssueCode.custom,
				message: 'is incompatible with `compound` view',
				path: ['entityName'],
			});
		}
	});
export type SubmittedDataQueryParams = zod.input<typeof submittedDataQuerySchema>;

/**
 * Query parameters of `POST /data/category/:categoryId/organization/:organization/query`. `entityName` accepts one
 * entity name or several.
 */
export const submittedDataByQueryQuerySchema = zod
	.object({
		entityName: entityNamesSchema.optional(),
	})
	.merge(paginationQuerySchema);
export type SubmittedDataByQueryQueryParams = zod.input<typeof submittedDataByQueryQuerySchema>;

/**
 * Body of `POST /data/category/:categoryId/organization/:organization/query`: a SQON filtering the records.
 */
export const sqonBodySchema = zod.custom<SQON>((value) => {
	try {
		parseSQON(value);
		return true;
	} catch (error) {
		return false;
	}
}, 'invalid SQON format');

/**
 * Query parameters of `GET /data/category/:categoryId/id/:systemId`. `view` is matched in any letter case, and is
 * `flat` when absent.
 */
export const submittedDataBySystemIdQuerySchema = zod.object({
	view: viewSchema.optional(),
});
export type SubmittedDataBySystemIdQueryParams = zod.input<typeof submittedDataBySystemIdQuerySchema>;

// Responses

/**
 * A submitted data record. In the `compound` view, `data` holds the record's related records nested in it.
 */
export const submittedDataResponseSchema = zod.object({
	data: dataRecordNestedSchema,
	entityName: zod.string(),
	isValid: zod.boolean(),
	organization: zod.string(),
	systemId: zod.string(),
});
export type SubmittedDataResponse = zod.infer<typeof submittedDataResponseSchema>;

/**
 * Response of the routes listing submitted data: `GET /data/category/:categoryId`,
 * `GET /data/category/:categoryId/organization/:organization` and
 * `POST /data/category/:categoryId/organization/:organization/query`.
 */
export const submittedDataPaginatedResponseSchema = paginatedResponseSchema(submittedDataResponseSchema);
export type SubmittedDataPaginatedResponse = zod.infer<typeof submittedDataPaginatedResponseSchema>;
