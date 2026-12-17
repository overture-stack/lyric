import { z as zod } from 'zod';

import { isValidDateFormat } from '../utils/formatValidation.js';
import {
	dataRecordSchema,
	entityNameSchema,
	paginatedResponseSchema,
	paginationQuerySchema,
	recordValidationErrorSchema,
	stringNotEmpty,
} from './common.js';

// Enums

/**
 * Kinds of change recorded in the audit of submitted data, matching the `audit_action` enum in the database.
 */
export const AUDIT_ACTION = zod.enum(['UPDATE', 'DELETE', 'MIGRATION']);
export type AuditAction = zod.infer<typeof AUDIT_ACTION>;

// Request fields

const auditEventTypeSchema = zod
	.string()
	.trim()
	.min(1)
	.refine((value) => AUDIT_ACTION.safeParse(value.toUpperCase()).success, 'invalid Event Type');

const startDateSchema = zod
	.string()
	.trim()
	.min(1)
	.refine((value) => isValidDateFormat(value), 'invalid `startDate` parameter');

const endDateSchema = zod
	.string()
	.trim()
	.min(1)
	.refine((value) => isValidDateFormat(value), 'invalid `endDate` parameter');

// Requests

/**
 * Query parameters of `GET /audit/category/:categoryId/organization/:organization`. `eventType` is a value of
 * `AUDIT_ACTION`, matched in any letter case. `startDate` and `endDate` accept any format `Date.parse` reads.
 */
export const auditQuerySchema = zod
	.object({
		entityName: entityNameSchema.optional(),
		eventType: auditEventTypeSchema.optional(),
		systemId: stringNotEmpty.optional(),
		startDate: startDateSchema.optional(),
		endDate: endDateSchema.optional(),
	})
	.merge(paginationQuerySchema);
export type AuditQueryParams = zod.input<typeof auditQuerySchema>;

// Responses

/**
 * The values of a record's changed fields before and after the change.
 */
export const dataDiffSchema = zod.object({
	old: dataRecordSchema,
	new: dataRecordSchema,
});

/**
 * One change to a submitted data record:
 * - `dataDiff` and `errors` are absent when the audit record holds none.
 * - `createdAt` is an ISO 8601 string, or an empty string when not recorded; `createdBy` is an empty string when not
 *   recorded.
 */
export const auditDataResponseSchema = zod.object({
	entityName: zod.string(),
	event: AUDIT_ACTION,
	dataDiff: dataDiffSchema.optional(),
	errors: zod.array(recordValidationErrorSchema).optional(),
	newIsValid: zod.boolean(),
	oldIsValid: zod.boolean(),
	organization: zod.string(),
	submissionId: zod.number(),
	systemId: zod.string(),
	createdAt: zod.string(),
	createdBy: zod.string(),
});
export type AuditDataResponse = zod.infer<typeof auditDataResponseSchema>;

/**
 * Response of `GET /audit/category/:categoryId/organization/:organization`.
 */
export const auditPaginatedResponseSchema = paginatedResponseSchema(auditDataResponseSchema);
export type AuditPaginatedResponse = zod.infer<typeof auditPaginatedResponseSchema>;
