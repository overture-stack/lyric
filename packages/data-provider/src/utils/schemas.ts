import type { ParamsDictionary } from 'express-serve-static-core';
import type { ParsedQs } from 'qs';
import { z as zod } from 'zod';

import type { DataRecord } from '@overture-stack/lectern-client';
import type { SQON } from '@overture-stack/sqon-builder';

import { isAuditEventValid, isSubmissionActionTypeValid } from './auditUtils.js';
import { parseSQON } from './convertSqonToQuery.js';
import { SUPPORTED_FILE_EXTENSIONS, type SupportedFileExtension } from './fileUtils.js';
import { isValidCategoryAlias, isValidDateFormat, isValidIdNumber } from './formatUtils.js';
import { RequestValidation } from './requestValidation.js';
import { isSubmissionStatus, parseSubmissionSort } from './submissionListOptions.js';
import { SUBMISSION_SORT_FIELD, SUBMISSION_STATUS, VIEW_TYPE } from './types.js';

const auditEventTypeSchema = zod
	.string()
	.trim()
	.min(1)
	.refine((value) => isAuditEventValid(value), 'invalid Event Type');

const booleanSchema = zod
	.string()
	.toLowerCase()
	.refine((value) => value === 'true' || value === 'false');

const viewSchema = zod.string().toLowerCase().trim().min(1).pipe(VIEW_TYPE);

// Accepts a numeric category id or an alias for lookup; matched by equality downstream, not
// shape.
const categoryIdSchema = zod
	.string()
	.trim()
	.min(1)
	.refine((value) => isValidIdNumber(parseInt(value)) || isValidCategoryAlias(value), 'invalid category ID');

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

const entityNameSchema = zod.string().trim().min(1);

const organizationSchema = zod.string().trim().min(1);

const pageSizeSchema = zod.string().superRefine((value, ctx) => {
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

const positiveInteger = zod.string().superRefine((value, ctx) => {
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

const submissionActionTypeSchema = zod
	.string()
	.trim()
	.min(1)
	.refine((value) => isSubmissionActionTypeValid(value), 'invalid Submission Action Type');

// The largest value of a PostgreSQL `serial` column, the type of every ID column
const MAX_SERIAL_ID = 2_147_483_647;

// An ID must be digits only, so that `parseInt` and `Number` read the same value from it: `parseInt` reads '1e2' as 1
// and '12abc' as 12, while `Number` reads them as 100 and NaN
const idSchema = (description: string) =>
	zod
		.string()
		.trim()
		.refine(
			(value) => /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= MAX_SERIAL_ID,
			`invalid ${description}`,
		);

const submissionIdSchema = idSchema('submission ID');

const migrationIdSchema = idSchema('migration ID');

const fileIdSchema = idSchema('file ID');

const stringNotEmpty = zod.string().trim().min(1);

// Common Category Path Params
export interface CategoryPathParams extends ParamsDictionary {
	categoryId: string;
}

export const categoryPathParamsSchema = zod.object({
	categoryId: categoryIdSchema,
});

// Common Category and Organization Path Params
export const categoryOrganizationPathParamsSchema = zod.object({
	categoryId: categoryIdSchema,
	organization: organizationSchema,
});
export type CategoryOrganizationPathParams = zod.infer<typeof categoryOrganizationPathParamsSchema>;

// Common Category, Organization, and EntityName Path Params
export const categoryOrganizationEntityPathParamsSchema = zod.object({
	categoryId: categoryIdSchema,
	organizationId: organizationSchema,
	entityName: entityNameSchema,
});
export type CategoryOrganizationEntityPathParams = zod.infer<typeof categoryOrganizationEntityPathParamsSchema>;

// Common Submission Path Params

export interface submissionIdPathParam extends ParamsDictionary {
	submissionId: string;
}

const submissionIdPathParamSchema = zod.object({
	submissionId: submissionIdSchema,
});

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

const paginationQuerySchema = zod.object({
	page: positiveInteger.optional(),
	pageSize: pageSizeSchema.optional(),
});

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

const submissionSortSchema = zod
	.string()
	.refine(
		(value) => parseSubmissionSort(value) !== undefined,
		`invalid. Expected comma-separated, distinct field names, each optionally prefixed with '-' for descending order. Allowed fields: ${SUBMISSION_SORT_FIELD.options.join(', ')}`,
	);

const submissionStatusSchema = zod
	.string()
	.trim()
	.refine(
		(value) => isSubmissionStatus(value.toUpperCase()),
		`invalid. Allowed statuses: ${Object.values(SUBMISSION_STATUS).join(', ')}`,
	);

const submissionsByCategoryQuerySchema = zod
	.object({
		onlyActive: booleanSchema.default('false'),
		organization: zod.union([organizationSchema, organizationSchema.array()]).optional(),
		sort: submissionSortSchema.optional(),
		status: zod.union([submissionStatusSchema, submissionStatusSchema.array()]).optional(),
		username: stringNotEmpty.optional(),
	})
	.merge(paginationQuerySchema)
	.superRefine((query, context) => {
		if (query.onlyActive === 'true' && query.status !== undefined) {
			context.addIssue({
				code: zod.ZodIssueCode.custom,
				message: 'not allowed together with onlyActive=true',
				path: ['status'],
			});
		}
	});

export interface SubmissionsByCategoryQueryParams extends PaginationQueryParams {
	onlyActive?: string;
	organization?: string | string[];
	sort?: string;
	status?: string | string[];
	username?: string;
}

export const submissionsByCategoryRequestSchema: RequestValidation<
	object,
	SubmissionsByCategoryQueryParams,
	CategoryPathParams
> = {
	query: submissionsByCategoryQuerySchema,
	pathParams: categoryPathParamsSchema,
};

export const submissionByIdRequestSchema: RequestValidation<object, ParsedQs, submissionIdPathParam> = {
	pathParams: submissionIdPathParamSchema,
};
export interface SubmissionsDetailsQueryParams extends PaginationQueryParams {
	entityNames?: string | string[];
	actionTypes?: string | string[];
	fileId?: string;
}

export const submissionDetailsRequestSchema: RequestValidation<
	object,
	SubmissionsDetailsQueryParams,
	submissionIdPathParam
> = {
	query: zod
		.object({
			entityNames: zod.union([entityNameSchema, entityNameSchema.array()]).optional(),
			actionTypes: zod.union([submissionActionTypeSchema, submissionActionTypeSchema.array()]).optional(),
			fileId: fileIdSchema.optional(),
		})
		.merge(paginationQuerySchema),
	pathParams: submissionIdPathParamSchema,
};

export interface SubmissionErrorsQueryParams extends ParsedQs {
	fileId: string;
}

export const submissionErrorsRequestSchema: RequestValidation<
	object,
	SubmissionErrorsQueryParams,
	submissionIdPathParam
> = {
	query: zod.object({
		fileId: positiveInteger,
	}),
	pathParams: submissionIdPathParamSchema,
};

export interface SubmissionErrorsDownloadQueryParams extends ParsedQs {
	fileId: string;
	fileType?: SupportedFileExtension;
}

export const submissionErrorsDownloadRequestSchema: RequestValidation<
	object,
	SubmissionErrorsDownloadQueryParams,
	submissionIdPathParam
> = {
	query: zod.object({
		fileId: positiveInteger,
		fileType: SUPPORTED_FILE_EXTENSIONS.optional(),
	}),
	pathParams: submissionIdPathParamSchema,
};

export interface SubmissionErrorsDownloadAllQueryParams extends ParsedQs {
	fileType?: SupportedFileExtension;
}

export const submissionErrorsDownloadAllRequestSchema: RequestValidation<
	object,
	SubmissionErrorsDownloadAllQueryParams,
	submissionIdPathParam
> = {
	query: zod.object({
		fileType: SUPPORTED_FILE_EXTENSIONS.optional(),
	}),
	pathParams: submissionIdPathParamSchema,
};

export const submissionActiveByOrganizationRequestSchema: RequestValidation<
	object,
	ParsedQs,
	CategoryOrganizationPathParams
> = {
	pathParams: categoryOrganizationPathParamsSchema,
};

export interface submissionCommitPathParams extends ParamsDictionary {
	categoryId: string;
	submissionId: string;
}

export const submissionCommitRequestSchema: RequestValidation<object, ParsedQs, submissionCommitPathParams> = {
	pathParams: zod.object({
		categoryId: categoryIdSchema,
		submissionId: submissionIdSchema,
	}),
};

export interface SubmissionDeleteQueryParams extends ParsedQs {
	force?: string;
}

export const submissionDeleteRequestSchema: RequestValidation<
	object,
	SubmissionDeleteQueryParams,
	submissionIdPathParam
> = {
	pathParams: submissionIdPathParamSchema,
	query: zod.object({
		force: booleanSchema.default('false'),
	}),
};

export interface SubmissionFileDeleteParams extends ParamsDictionary {
	submissionId: string;
}

export interface SubmissionFileDeleteQueryParams extends ParsedQs {
	fileId: string;
}

export const submissionFileDeleteRequestSchema: RequestValidation<
	object,
	SubmissionFileDeleteQueryParams,
	SubmissionFileDeleteParams
> = {
	query: zod.object({
		fileId: fileIdSchema,
	}),
	pathParams: zod.object({
		submissionId: submissionIdSchema,
	}),
};

export interface SubmissionFileDownloadParams extends ParamsDictionary {
	submissionId: string;
}

export interface SubmissionFileDownloadQueryParams extends ParsedQs {
	fileId: string;
	fileType?: string;
}

export const submissionFileDownloadRequestSchema: RequestValidation<
	object,
	SubmissionFileDownloadQueryParams,
	SubmissionFileDownloadParams
> = {
	query: zod.object({
		fileId: positiveInteger,
		fileType: SUPPORTED_FILE_EXTENSIONS.default('csv'),
	}),
	pathParams: zod.object({
		submissionId: submissionIdSchema,
	}),
};

const uploadSubmissionQueryParams = zod.object({
	entityName: entityNameSchema,
	organization: organizationSchema,
});

export type UploadSubmissionQueryParams = zod.infer<typeof uploadSubmissionQueryParams>;

const submissionUploadFilesQueryParams = zod.object({
	organization: organizationSchema,
	sync: zod.enum(['true', 'false']).optional(),
});

export type SubmissionUploadFilesQueryParams = zod.infer<typeof submissionUploadFilesQueryParams>;

export const filenameEntityPair = zod.object({
	filename: zod.string(),
	entity: zod.string(),
});

export type FilenameEntityPair = zod.infer<typeof filenameEntityPair>;

const dataRecordValueSchema = zod.union([
	zod.string(),
	zod.number(),
	zod.boolean(),
	zod.array(zod.string()),
	zod.array(zod.number()),
	zod.array(zod.boolean()),
	zod.undefined(),
]);

const dataRecordSchema = zod.record(dataRecordValueSchema);

export const uploadSubmissionRequestSchema: RequestValidation<
	FilenameEntityPair[] | undefined,
	SubmissionUploadFilesQueryParams,
	CategoryPathParams
> = {
	pathParams: categoryPathParamsSchema,
	query: submissionUploadFilesQueryParams,
	// Multer populates req.body with string-valued form fields from multipart requests.
	// When fileEntityMap is sent as a JSON-encoded form field, req.body is { fileEntityMap: '...' }.
	// When no text fields are sent, req.body is an empty null-prototype object {}.
	// The preprocess step extracts and parses the fileEntityMap field when present,
	// and coerces all other values (empty object, non-array) to undefined.
	body: zod.preprocess((value: unknown) => {
		if (Array.isArray(value)) {
			return value;
		}
		if (typeof value !== 'string') {
			return undefined;
		}

		try {
			const parsed: unknown = JSON.parse(value);

			// The value provided by Swagger will be an array encoded as a string, where and the content
			// of that array may be either JSON objects, or stringified JSON objects. We will accomodate
			// an input of either form since the formatting is ambiguous. In particular, the swagger interface
			// will stringify each element of the array so we require the extra type check inside the map over
			// the parsed input, but a developer may want to simply build the entire array and then stringify
			// the entire thing. Both are reasonable.
			return Array.isArray(parsed)
				? parsed.map((item) => (typeof item === 'string' ? JSON.parse(item) : item))
				: [parsed];
		} catch {
			return undefined;
		}
	}, zod.array(filenameEntityPair).optional()),
};

export const uploadSingleEntitySubmissionDataRequestSchema: RequestValidation<
	Array<DataRecord>,
	UploadSubmissionQueryParams,
	CategoryPathParams
> = {
	body: dataRecordSchema.array(),
	query: uploadSubmissionQueryParams,
	pathParams: categoryPathParamsSchema,
};

// Submitted Data

export interface DataDeleteBySystemIdPathParams extends ParamsDictionary {
	systemId: string;
	categoryId: string;
}

export const dataDeleteBySystemIdRequestSchema: RequestValidation<object, ParsedQs, DataDeleteBySystemIdPathParams> = {
	pathParams: zod.object({
		systemId: stringNotEmpty,
		categoryId: categoryIdSchema,
	}),
};

export interface DataEditRequestSchemaQueryParams extends ParsedQs {
	entityName: string;
	organization: string;
}

// TODO: Need type validation for the edit request schema
export const editSingleEntityRequestSchema: RequestValidation<
	Array<Record<string, unknown>>,
	UploadSubmissionQueryParams,
	CategoryPathParams
> = {
	body: zod.record(zod.unknown()).array(),
	query: uploadSubmissionQueryParams,
	pathParams: categoryPathParamsSchema,
};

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
