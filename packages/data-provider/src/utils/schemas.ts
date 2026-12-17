import type { ParamsDictionary } from 'express-serve-static-core';
import type { ParsedQs } from 'qs';

import {
	type CategoryAliasAssignBody,
	categoryAliasAssignBodySchema,
	type CategoryOrganizationPathParams,
	categoryOrganizationPathParamsSchema,
	type CategoryPathParams,
	categoryPathParamsSchema,
} from '../schemas/category.js';
import { type AuditQueryParams, auditQuerySchema } from '../schemas/audit.js';
import {
	type DictionaryRegisterBody,
	dictionaryRegisterBodySchema,
	type DictionaryRegisterQueryParams,
	dictionaryRegisterQuerySchema,
	type DictionaryTemplatesQueryParams,
	dictionaryTemplatesQuerySchema,
} from '../schemas/dictionary.js';
import {
	type MigrationIdPathParams,
	migrationIdPathParamsSchema,
	type MigrationRecordsQueryParams,
	migrationRecordsQuerySchema,
	type MigrationsByCategoryQueryParams,
	migrationsByCategoryQuerySchema,
} from '../schemas/migration.js';
import {
	type EditDataBody,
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
	type SubmitDataBody,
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
import {
	type ValidationPathParams,
	validationPathParamsSchema,
	type ValidationQueryParams,
	validationQuerySchema,
} from '../schemas/validation.js';
import { RequestValidation } from './requestValidation.js';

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

export const categoryAliasAssignRequestSchema: RequestValidation<
	CategoryAliasAssignBody,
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

export const dictionaryRegisterRequestSchema: RequestValidation<
	DictionaryRegisterBody,
	DictionaryRegisterQueryParams,
	ParamsDictionary
> = {
	body: dictionaryRegisterBodySchema,
	query: dictionaryRegisterQuerySchema,
};

export const dictionaryByCategoryRequestSchema: RequestValidation<object, ParsedQs, CategoryPathParams> = {
	pathParams: categoryPathParamsSchema,
};

export const downloadDataFileTemplatesSchema: RequestValidation<
	object,
	DictionaryTemplatesQueryParams,
	CategoryPathParams
> = {
	query: dictionaryTemplatesQuerySchema,
	pathParams: categoryPathParamsSchema,
};

// Migration Requests

export const migrationByIdRequestSchema: RequestValidation<object, ParsedQs, MigrationIdPathParams> = {
	pathParams: migrationIdPathParamsSchema,
};

export const migrationsByCategoryIdRequestSchema: RequestValidation<
	object,
	MigrationsByCategoryQueryParams,
	CategoryPathParams
> = {
	pathParams: categoryPathParamsSchema,
	query: migrationsByCategoryQuerySchema,
};

export const migrationDataRequestSchema: RequestValidation<
	object,
	MigrationRecordsQueryParams,
	MigrationIdPathParams
> = {
	pathParams: migrationIdPathParamsSchema,
	query: migrationRecordsQuerySchema,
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
	SubmitDataBody,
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
	EditDataBody,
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

// Validation Request

export const validationRequestSchema: RequestValidation<object, ValidationQueryParams, ValidationPathParams> = {
	query: validationQuerySchema,
	pathParams: validationPathParamsSchema,
};
