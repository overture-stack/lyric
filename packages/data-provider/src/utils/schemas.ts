import type { ParamsDictionary } from 'express-serve-static-core';
import type { ParsedQs } from 'qs';
import { z as zod } from 'zod';

import {
	categoryIdSchema,
	type CategoryOrganizationPathParams,
	categoryOrganizationPathParamsSchema,
	type CategoryPathParams,
	categoryPathParamsSchema,
} from '../schemas/category.js';
import { type AuditQueryParams, auditQuerySchema } from '../schemas/audit.js';
import {
	booleanSchema,
	entityNameSchema,
	organizationSchema,
	paginationQuerySchema,
	positiveIntegerStringSchema,
	stringNotEmpty,
	SUPPORTED_FILE_EXTENSIONS,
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
	type SubmissionErrorsDownloadAllQueryParams,
	submissionErrorsDownloadAllQuerySchema,
	type SubmissionErrorsDownloadQueryParams,
	submissionErrorsDownloadQuerySchema,
	type SubmissionErrorsQueryParams,
	submissionErrorsQuerySchema,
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
import {
	sqonBodySchema,
	type SubmittedDataByQueryQueryParams,
	submittedDataByQueryQuerySchema,
	type SubmittedDataBySystemIdQueryParams,
	submittedDataBySystemIdQuerySchema,
	type SubmittedDataQueryParams,
	submittedDataQuerySchema,
} from '../schemas/submittedData.js';
import { isValidCategoryAlias } from './formatValidation.js';
import { RequestValidation } from './requestValidation.js';

const categoryAliasSchema = zod
	.string()
	.trim()
	.refine(
		(value) => value === '' || isValidCategoryAlias(value),
		'alias must contain only letters, numbers, hyphens, and underscores',
	);

const migrationIdSchema = positiveIntegerStringSchema;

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

export const auditByCatAndOrgRequestSchema: RequestValidation<
	object,
	AuditQueryParams,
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

export const submissionErrorsRequestSchema: RequestValidation<
	object,
	SubmissionErrorsQueryParams,
	SubmissionIdPathParams
> = {
	query: submissionErrorsQuerySchema,
	pathParams: submissionIdPathParamsSchema,
};

export const submissionErrorsDownloadRequestSchema: RequestValidation<
	object,
	SubmissionErrorsDownloadQueryParams,
	SubmissionIdPathParams
> = {
	query: submissionErrorsDownloadQuerySchema,
	pathParams: submissionIdPathParamsSchema,
};

export const submissionErrorsDownloadAllRequestSchema: RequestValidation<
	object,
	SubmissionErrorsDownloadAllQueryParams,
	SubmissionIdPathParams
> = {
	query: submissionErrorsDownloadAllQuerySchema,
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

export const dataGetByCategoryRequestSchema: RequestValidation<object, SubmittedDataQueryParams, CategoryPathParams> =
	{
		query: submittedDataQuerySchema,
		pathParams: categoryPathParamsSchema,
	};

export const dataGetByOrganizationRequestSchema: RequestValidation<
	object,
	SubmittedDataQueryParams,
	CategoryOrganizationPathParams
> = {
	query: submittedDataQuerySchema,
	pathParams: categoryOrganizationPathParamsSchema,
};

export const dataGetByQueryRequestSchema: RequestValidation<
	object,
	SubmittedDataByQueryQueryParams,
	CategoryOrganizationPathParams
> = {
	body: sqonBodySchema,
	query: submittedDataByQueryQuerySchema,
	pathParams: categoryOrganizationPathParamsSchema,
};

export const dataGetBySystemIdRequestSchema: RequestValidation<
	object,
	SubmittedDataBySystemIdQueryParams,
	SystemIdPathParams
> = {
	query: submittedDataBySystemIdQuerySchema,
	pathParams: systemIdPathParamsSchema,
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
