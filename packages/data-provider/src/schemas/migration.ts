import { z as zod } from 'zod';

import {
	booleanSchema,
	dataDiffSchema,
	entityNameSchema,
	organizationSchema,
	paginatedResponseSchema,
	paginationQuerySchema,
	positiveIntegerStringSchema,
	recordValidationErrorSchema,
} from './common.js';
import { dictionarySummarySchema } from './dictionary.js';

// Enums

/**
 * Status of a dictionary migration, matching the `migration_status` enum in the database.
 */
export const MIGRATION_STATUS = zod.enum(['IN_PROGRESS', 'COMPLETED', 'FAILED']);
export type MigrationStatus = zod.infer<typeof MIGRATION_STATUS>;

// Requests

/**
 * Path parameters of a route under `/migration/:migrationId`.
 */
export const migrationIdPathParamsSchema = zod.object({
	migrationId: positiveIntegerStringSchema,
});
export type MigrationIdPathParams = zod.input<typeof migrationIdPathParamsSchema>;

/**
 * Query parameters of `GET /migration/category/:categoryId`.
 */
export const migrationsByCategoryQuerySchema = paginationQuerySchema;
export type MigrationsByCategoryQueryParams = zod.input<typeof migrationsByCategoryQuerySchema>;

/**
 * Query parameters of `GET /migration/:migrationId/records`:
 * - `entityNames` and `organizations` accept one value or several.
 * - `isInvalid` is `false` when absent.
 */
export const migrationRecordsQuerySchema = zod
	.object({
		entityNames: zod.union([entityNameSchema, entityNameSchema.array()]).optional(),
		organizations: zod.union([organizationSchema, organizationSchema.array()]).optional(),
		isInvalid: booleanSchema.default('false'),
	})
	.merge(paginationQuerySchema);
export type MigrationRecordsQueryParams = zod.input<typeof migrationRecordsQuerySchema>;

// Responses

/**
 * A migration of a category's submitted data from one dictionary to another:
 * - `invalidRecords` counts the records left invalid by the migration, and is absent while it is not known.
 * - Dates are ISO 8601 strings.
 * - A dictionary, date or user that is not recorded is absent.
 */
export const migrationSummaryResponseSchema = zod.object({
	id: zod.number(),
	category: zod.object({
		id: zod.number(),
		name: zod.string(),
	}),
	fromDictionary: dictionarySummarySchema.optional(),
	toDictionary: dictionarySummarySchema.optional(),
	submissionId: zod.number(),
	invalidRecords: zod.number().optional(),
	status: MIGRATION_STATUS,
	retries: zod.number(),
	createdAt: zod.string().optional(),
	createdBy: zod.string().optional(),
	updatedAt: zod.string().optional(),
	updatedBy: zod.string().optional(),
});
export type MigrationSummaryResponse = zod.infer<typeof migrationSummaryResponseSchema>;

/**
 * Response of `GET /migration/category/:categoryId`.
 */
export const migrationsByCategoryResponseSchema = paginatedResponseSchema(migrationSummaryResponseSchema);

/**
 * A change a migration made to one submitted data record:
 * - `dataDiff` and `errors` are absent when the audit record holds none.
 * - `createdAt` is an ISO 8601 string; it and `createdBy` are absent when not recorded.
 */
export const migrationAuditRecordSchema = zod.object({
	entityName: zod.string(),
	dataDiff: dataDiffSchema.optional(),
	errors: zod.array(recordValidationErrorSchema).optional(),
	newDataIsValid: zod.boolean(),
	oldDataIsValid: zod.boolean(),
	organization: zod.string(),
	systemId: zod.string(),
	createdAt: zod.string().optional(),
	createdBy: zod.string().optional(),
});
export type MigrationAuditRecord = zod.infer<typeof migrationAuditRecordSchema>;

/**
 * Response of `GET /migration/:migrationId/records`.
 */
export const migrationRecordsResponseSchema = paginatedResponseSchema(migrationAuditRecordSchema);
