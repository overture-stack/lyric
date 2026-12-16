import type { ParamsDictionary } from 'express-serve-static-core';
import type { ParsedQs } from 'qs';
import { z as zod } from 'zod';

import type { SQON } from '@overture-stack/sqon-builder';

import {
	booleanSchema,
	categoryIdSchema,
	type CategoryOrganizationPathParams,
	categoryOrganizationPathParamsSchema,
	type CategoryPathParams,
	categoryPathParamsSchema,
	entityNameSchema,
	idSchema,
	organizationSchema,
	paginationQuerySchema,
	positiveIntegerSchema,
	stringNotEmpty,
	SUPPORTED_FILE_EXTENSIONS,
	type SupportedFileExtension,
} from '../schemas/common.js';
import {
	editDataBodySchema,
	type EntityDataQueryParams,
	entityDataQuerySchema,
	type FilenameEntityPair,
	type SubmissionCommitPathParams,
	submissionCommitPathParamsSchema,
	type SubmissionDeleteQueryParams,
	submissionDeleteQuerySchema,
	type SubmissionDetailsQueryParams,
	submissionDetailsQuerySchema,
	type SubmissionFileDeleteQueryParams,
	submissionFileDeleteQuerySchema,
	type SubmissionFileDownloadQueryParams,
	submissionFileDownloadQuerySchema,
	type SubmissionIdPathParams,
	submissionIdPathParamsSchema,
	type SubmissionsByCategoryQueryParams,
	submissionsByCategoryQuerySchema,
	submitDataBodySchema,
	submitFilesBodySchema,
	type SubmitFilesQueryParams,
	submitFilesQuerySchema,
	type SystemIdPathParams,
	systemIdPathParamsSchema,
} from '../schemas/submission.js';
import { isAuditEventValid } from './auditUtils.js';
import { parseSQON } from './convertSqonToQuery.js';
import { isValidCategoryAlias, isValidDateFormat } from './formatValidation.js';
import { RequestValidation } from './requestValidation.js';
import { VIEW_TYPE } from './types.js';

const auditEventTypeSchema = zod
	.string()
	.trim()
	.min(1)
	.refine((value) => isAuditEventValid(value), 'invalid Event Type');

const viewSchema = zod.string().toLowerCase().trim().min(1).pipe(VIEW_TYPE);

const categoryAliasSchema = zod
	.string()
	.trim()
	.refine(
		(value) => value === '' || isValidCategoryAlias(value),
		'alias must contain only letters, numbers, hyphens, and underscores',
	);

const endDateSchema = zod
	.string()
	.trim()
	.min(1)
	.refine((value) => isValidDateFormat(value), 'invalid `endDate` parameter');

const sqonSchema = zod.custom<SQON>((value) => {
	try {
		parseSQON(value);
		return true;
	} catch (error) {
		return false;
	}
}, 'invalid SQON format');

const startDateSchema = zod
	.string()
	.trim()
	.min(1)
	.refine((value) => isValidDateFormat(value), 'invalid `startDate` parameter');

const migrationIdSchema = idSchema('migration ID');

// Common Category, Organization, and EntityName Path Params
export const categoryOrganizationEntityPathParamsSchema = zod.object({
	categoryId: categoryIdSchema,
	organizationId: organizationSchema,
	entityName: entityNameSchema,
});
export type CategoryOrganizationEntityPathParams = zod.infer<typeof categoryOrganizationEntityPathParamsSchema>;

// Common Migration Path Params
export interface migrationIdPathParam extends ParamsDictionary {
	migrationId: string;
}

const migrationIdPathParamSchema = zod.object({
	migrationId: migrationIdSchema,
});

// Common Pagination Query Params

export interface PaginationQueryParams extends ParsedQs {
	page?: string;
	pageSize?: string;
}

// Audit Request

export interface AuditQueryParams extends ParsedQs {
	entityName?: string;
	eventType?: string;
	systemId?: string;
	startDate?: string;
	endDate?: string;
}

const auditQuerySchema = zod
	.object({
		entityName: entityNameSchema.optional(),
		eventType: auditEventTypeSchema.optional(),
		systemId: stringNotEmpty.optional(),
		startDate: startDateSchema.optional(),
		endDate: endDateSchema.optional(),
	})
	.merge(paginationQuerySchema);

export const auditByCatAndOrgRequestSchema: RequestValidation<
	object,
	PaginationQueryParams & AuditQueryParams,
	CategoryOrganizationPathParams
> = {
	query: auditQuerySchema,
	pathParams: categoryOrganizationPathParamsSchema,
};

// Category Request

export const categoryDetailsRequestSchema: RequestValidation<object, ParsedQs, CategoryPathParams> = {
	pathParams: categoryPathParamsSchema,
};

// Unlike categoryAliasSchema (dictionary registration, where empty string means no alias),
// assigning one here always requires a real value.
const categoryAliasAssignmentSchema = zod
	.string()
	.trim()
	.min(1, 'alias is required')
	.refine((value) => isValidCategoryAlias(value), 'alias must contain only letters, numbers, hyphens, and underscores');

const categoryAliasAssignBodySchema = zod.object({
	alias: categoryAliasAssignmentSchema,
});

export type CategoryAliasAssignBodyParams = zod.infer<typeof categoryAliasAssignBodySchema>;

export const categoryAliasAssignRequestSchema: RequestValidation<
	CategoryAliasAssignBodyParams,
	ParsedQs,
	CategoryPathParams
> = {
	body: categoryAliasAssignBodySchema,
	pathParams: categoryPathParamsSchema,
};

export const categoryAliasUnassignRequestSchema: RequestValidation<object, ParsedQs, CategoryPathParams> = {
	pathParams: categoryPathParamsSchema,
};

// Dictionary Request

export interface DictionaryRegisterBodyParams {
	alias?: string;
	categoryName: string;
	defaultCentricEntity?: string;
	dictionaryName: string;
	dictionaryVersion: string;
}

export interface DictionaryRegisterQueryParams extends ParsedQs {
	force?: string;
}

export const dictionaryRegisterRequestSchema: RequestValidation<
	DictionaryRegisterBodyParams,
	DictionaryRegisterQueryParams,
	ParamsDictionary
> = {
	body: zod.object({
		alias: categoryAliasSchema.optional(),
		categoryName: stringNotEmpty,
		defaultCentricEntity: entityNameSchema.or(zod.literal('')).optional(),
		dictionaryName: stringNotEmpty,
		dictionaryVersion: stringNotEmpty,
	}),
	query: zod.object({
		force: booleanSchema.default('false'),
	}),
};

// Migration Requests
export const migrationByIdRequestSchema: RequestValidation<object, ParsedQs, migrationIdPathParam> = {
	pathParams: migrationIdPathParamSchema,
};

export const migrationsByCategoryIdRequestSchema: RequestValidation<object, PaginationQueryParams, CategoryPathParams> =
	{
		pathParams: categoryPathParamsSchema,
		query: paginationQuerySchema,
	};

export interface MigrationDataQueryParams extends PaginationQueryParams {
	entityNames?: string | string[];
	organizations?: string | string[];
	isInvalid?: string;
}

export const migrationDataRequestSchema: RequestValidation<object, MigrationDataQueryParams, migrationIdPathParam> = {
	pathParams: migrationIdPathParamSchema,
	query: zod
		.object({
			entityNames: zod.union([entityNameSchema, entityNameSchema.array()]).optional(),
			organizations: zod.union([organizationSchema, organizationSchema.array()]).optional(),
			isInvalid: booleanSchema.default('false'),
		})
		.merge(paginationQuerySchema),
};

// Submission Requests

export const submissionsByCategoryRequestSchema: RequestValidation<
	object,
	SubmissionsByCategoryQueryParams,
	CategoryPathParams
> = {
	query: submissionsByCategoryQuerySchema,
	pathParams: categoryPathParamsSchema,
};

export const submissionByIdRequestSchema: RequestValidation<object, ParsedQs, SubmissionIdPathParams> = {
	pathParams: submissionIdPathParamsSchema,
};

export const submissionDetailsRequestSchema: RequestValidation<
	object,
	SubmissionDetailsQueryParams,
	SubmissionIdPathParams
> = {
	query: submissionDetailsQuerySchema,
	pathParams: submissionIdPathParamsSchema,
};

export interface SubmissionErrorsQueryParams extends ParsedQs {
	fileId: string;
}

export const submissionErrorsRequestSchema: RequestValidation<
	object,
	SubmissionErrorsQueryParams,
	SubmissionIdPathParams
> = {
	query: zod.object({
		fileId: positiveIntegerSchema,
	}),
	pathParams: submissionIdPathParamsSchema,
};

export interface SubmissionErrorsDownloadQueryParams extends ParsedQs {
	fileId: string;
	fileType?: SupportedFileExtension;
}

export const submissionErrorsDownloadRequestSchema: RequestValidation<
	object,
	SubmissionErrorsDownloadQueryParams,
	SubmissionIdPathParams
> = {
	query: zod.object({
		fileId: positiveIntegerSchema,
		fileType: SUPPORTED_FILE_EXTENSIONS.optional(),
	}),
	pathParams: submissionIdPathParamsSchema,
};

export interface SubmissionErrorsDownloadAllQueryParams extends ParsedQs {
	fileType?: SupportedFileExtension;
}

export const submissionErrorsDownloadAllRequestSchema: RequestValidation<
	object,
	SubmissionErrorsDownloadAllQueryParams,
	SubmissionIdPathParams
> = {
	query: zod.object({
		fileType: SUPPORTED_FILE_EXTENSIONS.optional(),
	}),
	pathParams: submissionIdPathParamsSchema,
};

export const submissionActiveByOrganizationRequestSchema: RequestValidation<
	object,
	ParsedQs,
	CategoryOrganizationPathParams
> = {
	pathParams: categoryOrganizationPathParamsSchema,
};

export const submissionCommitRequestSchema: RequestValidation<object, ParsedQs, SubmissionCommitPathParams> = {
	pathParams: submissionCommitPathParamsSchema,
};

export const submissionDeleteRequestSchema: RequestValidation<
	object,
	SubmissionDeleteQueryParams,
	SubmissionIdPathParams
> = {
	pathParams: submissionIdPathParamsSchema,
	query: submissionDeleteQuerySchema,
};

export const submissionFileDeleteRequestSchema: RequestValidation<
	object,
	SubmissionFileDeleteQueryParams,
	SubmissionIdPathParams
> = {
	query: submissionFileDeleteQuerySchema,
	pathParams: submissionIdPathParamsSchema,
};

export const submissionFileDownloadRequestSchema: RequestValidation<
	object,
	SubmissionFileDownloadQueryParams,
	SubmissionIdPathParams
> = {
	query: submissionFileDownloadQuerySchema,
	pathParams: submissionIdPathParamsSchema,
};

export const uploadSubmissionRequestSchema: RequestValidation<
	FilenameEntityPair[] | undefined,
	SubmitFilesQueryParams,
	CategoryPathParams
> = {
	pathParams: categoryPathParamsSchema,
	query: submitFilesQuerySchema,
	body: submitFilesBodySchema,
};

export const uploadSingleEntitySubmissionDataRequestSchema: RequestValidation<
	zod.infer<typeof submitDataBodySchema>,
	EntityDataQueryParams,
	CategoryPathParams
> = {
	body: submitDataBodySchema,
	query: entityDataQuerySchema,
	pathParams: categoryPathParamsSchema,
};

export const dataDeleteBySystemIdRequestSchema: RequestValidation<object, ParsedQs, SystemIdPathParams> = {
	pathParams: systemIdPathParamsSchema,
};

// TODO: Need type validation for the edit request schema
export const editSingleEntityRequestSchema: RequestValidation<
	zod.infer<typeof editDataBodySchema>,
	EntityDataQueryParams,
	CategoryPathParams
> = {
	body: editDataBodySchema,
	query: entityDataQuerySchema,
	pathParams: categoryPathParamsSchema,
};

// Submitted Data

export interface DataQueryParams extends PaginationQueryParams {
	entityName?: string | string[];
	view?: string;
}

export interface GetDataQueryParams extends ParsedQs {
	view?: string;
}

export const dataGetByCategoryRequestSchema: RequestValidation<object, DataQueryParams, CategoryPathParams> = {
	query: zod
		.object({
			entityName: zod.union([entityNameSchema, entityNameSchema.array()]).optional(),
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
		}),
	pathParams: categoryPathParamsSchema,
};

export const dataGetByOrganizationRequestSchema: RequestValidation<
	object,
	DataQueryParams,
	CategoryOrganizationPathParams
> = {
	query: zod
		.object({
			entityName: zod.union([entityNameSchema, entityNameSchema.array()]).optional(),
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
		}),
	pathParams: categoryOrganizationPathParamsSchema,
};

export const dataGetByQueryRequestSchema: RequestValidation<object, DataQueryParams, CategoryOrganizationPathParams> = {
	body: sqonSchema,
	query: zod
		.object({
			entityName: zod.union([entityNameSchema, entityNameSchema.array()]).optional(),
		})
		.merge(paginationQuerySchema),
	pathParams: categoryOrganizationPathParamsSchema,
};

export interface DataGetBySystemIdPathParams extends ParamsDictionary {
	systemId: string;
	categoryId: string;
}

export const DataGetBySystemIdRequestSchema: RequestValidation<
	object,
	GetDataQueryParams,
	DataGetBySystemIdPathParams
> = {
	query: zod.object({
		view: viewSchema.optional(),
	}),
	pathParams: zod.object({
		systemId: stringNotEmpty,
		categoryId: categoryIdSchema,
	}),
};

export const downloadDataFileTemplatesSchema = {
	query: zod.object({
		fileType: SUPPORTED_FILE_EXTENSIONS.optional(),
	}),
	pathParams: zod.object({
		categoryId: categoryIdSchema,
	}),
};
export const validationPathParamsSchema = zod.object({
	categoryId: categoryIdSchema,
	entityName: entityNameSchema,
});

export interface ValidationPathParams extends ParamsDictionary {
	categoryId: string;
	entityName: string;
}

const validationQuerySchema = zod.object({
	organization: organizationSchema,
	value: stringNotEmpty,
});
export interface ValidationQueryParam extends ParsedQs {
	organization: string;
	value: string;
}

export const validationRequestSchema: RequestValidation<object, ValidationQueryParam, ValidationPathParams> = {
	query: validationQuerySchema,
	pathParams: validationPathParamsSchema,
};
