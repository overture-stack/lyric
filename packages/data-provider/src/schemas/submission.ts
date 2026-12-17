import { z as zod } from 'zod';

import { SUBMISSION_RECORD_ACTION_TYPE, SUBMISSION_RECORD_STATE } from '../utils/submissionTypes.js';
import {
	categoryIdSchema,
	categorySummarySchema,
} from './category.js';
import {
	dictionarySummarySchema,
} from './dictionary.js';
import {
	booleanSchema,
	dataRecordSchema,
	entityNameSchema,
	organizationSchema,
	paginatedResponseSchema,
	paginationQuerySchema,
	positiveIntegerStringSchema,
	type SortKey,
	stringNotEmpty,
	SUPPORTED_FILE_EXTENSIONS,
} from './common.js';

// Enums

/**
 * Status of a Submission, matching the `submission_status` enum in the database.
 */
export const SUBMISSION_STATUS = {
	OPEN: 'OPEN',
	VALIDATING: 'VALIDATING',
	VALID: 'VALID',
	INVALID: 'INVALID',
	CLOSED: 'CLOSED',
	COMMITTING: 'COMMITTING',
	COMMITTED: 'COMMITTED',
} as const;

/**
 * Any value of `SUBMISSION_STATUS`.
 */
export const submissionStatusSchema = zod.nativeEnum(SUBMISSION_STATUS);
export type SubmissionStatus = zod.infer<typeof submissionStatusSchema>;

const submissionStatuses: readonly string[] = Object.values(SUBMISSION_STATUS);

/**
 * Checks whether a value is a Submission status, matching case exactly.
 */
export const isSubmissionStatus = (value: string): value is SubmissionStatus => submissionStatuses.includes(value);

/**
 * Submission fields a list of Submissions can be sorted by, named as in the `sort` query parameter.
 */
export const SUBMISSION_SORT_FIELD = zod.enum([
	'createdAt',
	'createdBy',
	'id',
	'organization',
	'status',
	'updatedAt',
	'updatedBy',
]);
export type SubmissionSortField = zod.infer<typeof SUBMISSION_SORT_FIELD>;

const SORT_KEY_SEPARATOR = ',';
const DESCENDING_PREFIX = '-';

const parseSortKey = (key: string): SortKey<SubmissionSortField> | undefined => {
	const trimmedKey = key.trim();
	const isDescending = trimmedKey.startsWith(DESCENDING_PREFIX);
	const fieldName = SUBMISSION_SORT_FIELD.safeParse(
		isDescending ? trimmedKey.slice(DESCENDING_PREFIX.length) : trimmedKey,
	);
	return fieldName.success ? { direction: isDescending ? 'desc' : 'asc', field: fieldName.data } : undefined;
};

/**
 * Parses the `sort` query parameter: comma-separated field names from `SUBMISSION_SORT_FIELD`, each sorted ascending
 * unless prefixed with `-`. Field names are case-sensitive.
 * @param value The raw query parameter value
 * @returns The sort keys in the requested order, or `undefined` when any key is empty or unknown, or a field is named
 * more than once
 */
export const parseSubmissionSort = (value: string): SortKey<SubmissionSortField>[] | undefined => {
	const keys = value.split(SORT_KEY_SEPARATOR).map(parseSortKey);
	if (keys.every((key): key is SortKey<SubmissionSortField> => key !== undefined)) {
		const fieldNames = new Set(keys.map((key) => key.field));
		return fieldNames.size === keys.length ? keys : undefined;
	}
	return undefined;
};

/**
 * Outcome of a request that stages changes on an Active Submission.
 */
export const ACTIVE_SUBMISSION_STATUS = {
	INVALID_SUBMISSION: 'INVALID_SUBMISSION',
	PARTIAL_SUBMISSION: 'PARTIAL_SUBMISSION',
	PROCESSING: 'PROCESSING',
} as const;

/**
 * Any value of `ACTIVE_SUBMISSION_STATUS`.
 */
export const activeSubmissionStatusSchema = zod.nativeEnum(ACTIVE_SUBMISSION_STATUS);
export type ActiveSubmissionStatus = zod.infer<typeof activeSubmissionStatusSchema>;

/**
 * Reasons an uploaded file is rejected before its records are read.
 */
export const BATCH_ERROR_TYPE = {
	FILE_READ_ERROR: 'FILE_READ_ERROR',
	INVALID_FILE_EXTENSION: 'INVALID_FILE_EXTENSION',
	TSV_PARSING_FAILED: 'TSV_PARSING_FAILED',
	INVALID_FILE_NAME: 'INVALID_FILE_NAME',
	MULTIPLE_TYPED_FILES: 'MULTIPLE_TYPED_FILES',
	UNRECOGNIZED_HEADER: 'UNRECOGNIZED_HEADER',
	MISSING_REQUIRED_HEADER: 'MISSING_REQUIRED_HEADER',
	INCORRECT_SECTION: 'INCORRECT_SECTION',
} as const;

/**
 * Any value of `BATCH_ERROR_TYPE`.
 */
export const batchErrorTypeSchema = zod.nativeEnum(BATCH_ERROR_TYPE);
export type BatchErrorType = zod.infer<typeof batchErrorTypeSchema>;

// Request fields

const submissionIdSchema = positiveIntegerStringSchema;

const fileIdSchema = positiveIntegerStringSchema;

const submissionActionTypeSchema = zod
	.string()
	.trim()
	.min(1)
	.refine(
		(value) => SUBMISSION_RECORD_ACTION_TYPE.safeParse(value.toUpperCase()).success,
		'invalid Submission Action Type',
	);

// Requests

/**
 * Path parameters of a route under `/submission/:submissionId`.
 */
export const submissionIdPathParamsSchema = zod.object({
	submissionId: submissionIdSchema,
});
export type SubmissionIdPathParams = zod.input<typeof submissionIdPathParamsSchema>;

const submissionSortSchema = zod
	.string()
	.refine(
		(value) => parseSubmissionSort(value) !== undefined,
		`invalid. Expected comma-separated, distinct field names, each optionally prefixed with '-' for descending order. Allowed fields: ${SUBMISSION_SORT_FIELD.options.join(', ')}`,
	);

const submissionStatusParamSchema = zod
	.string()
	.trim()
	.refine(
		(value) => isSubmissionStatus(value.toUpperCase()),
		`invalid. Allowed statuses: ${Object.values(SUBMISSION_STATUS).join(', ')}`,
	);

/**
 * Query parameters of `GET /submission/category/:categoryId`:
 * - `organization` and `status` accept one value or several; `status` values are matched in any letter case.
 * - `sort` holds comma-separated fields of `SUBMISSION_SORT_FIELD`, each prefixed with `-` for descending order.
 * - `status` is refused together with `onlyActive=true`.
 */
export const submissionsByCategoryQuerySchema = zod
	.object({
		onlyActive: booleanSchema.default('false'),
		organization: zod.union([organizationSchema, organizationSchema.array()]).optional(),
		sort: submissionSortSchema.optional(),
		status: zod.union([submissionStatusParamSchema, submissionStatusParamSchema.array()]).optional(),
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
export type SubmissionsByCategoryQueryParams = zod.input<typeof submissionsByCategoryQuerySchema>;

/**
 * Query parameters of `GET /submission/:submissionId/data`. `entityNames` and `actionTypes` accept one value or
 * several; `actionTypes` values are matched in any letter case.
 */
export const submissionDetailsQuerySchema = zod
	.object({
		entityNames: zod.union([entityNameSchema, entityNameSchema.array()]).optional(),
		actionTypes: zod.union([submissionActionTypeSchema, submissionActionTypeSchema.array()]).optional(),
		fileId: fileIdSchema.optional(),
	})
	.merge(paginationQuerySchema);
export type SubmissionDetailsQueryParams = zod.input<typeof submissionDetailsQuerySchema>;

/**
 * Query parameters of `DELETE /submission/:submissionId`.
 */
export const submissionDeleteQuerySchema = zod.object({
	force: booleanSchema.default('false'),
});
export type SubmissionDeleteQueryParams = zod.input<typeof submissionDeleteQuerySchema>;

/**
 * Query parameters of `DELETE /submission/:submissionId/data`.
 */
export const submissionFileDeleteQuerySchema = zod.object({
	fileId: fileIdSchema,
});
export type SubmissionFileDeleteQueryParams = zod.input<typeof submissionFileDeleteQuerySchema>;

/**
 * Query parameters of `GET /submission/:submissionId/download`. `fileType` is `csv` when absent.
 */
export const submissionFileDownloadQuerySchema = zod.object({
	fileId: positiveIntegerStringSchema,
	fileType: SUPPORTED_FILE_EXTENSIONS.default('csv'),
});
export type SubmissionFileDownloadQueryParams = zod.input<typeof submissionFileDownloadQuerySchema>;

/**
 * Query parameters of `GET /submission/:submissionId/errors/summary`.
 */
export const submissionErrorsQuerySchema = zod.object({
	fileId: positiveIntegerStringSchema,
});
export type SubmissionErrorsQueryParams = zod.input<typeof submissionErrorsQuerySchema>;

/**
 * Query parameters of `GET /submission/:submissionId/errors/download`. `fileType` is `csv` when absent.
 */
export const submissionErrorsDownloadQuerySchema = zod.object({
	fileId: positiveIntegerStringSchema,
	fileType: SUPPORTED_FILE_EXTENSIONS.optional(),
});
export type SubmissionErrorsDownloadQueryParams = zod.input<typeof submissionErrorsDownloadQuerySchema>;

/**
 * Query parameters of `GET /submission/:submissionId/errors/download/all`. `fileType` is `csv` when absent.
 */
export const submissionErrorsDownloadAllQuerySchema = zod.object({
	fileType: SUPPORTED_FILE_EXTENSIONS.optional(),
});
export type SubmissionErrorsDownloadAllQueryParams = zod.input<typeof submissionErrorsDownloadAllQuerySchema>;

/**
 * Path parameters of `POST /submission/category/:categoryId/commit/:submissionId`.
 */
export const submissionCommitPathParamsSchema = zod.object({
	categoryId: categoryIdSchema,
	submissionId: submissionIdSchema,
});
export type SubmissionCommitPathParams = zod.input<typeof submissionCommitPathParamsSchema>;

/**
 * Query parameters of `POST` and `PUT /submission/category/:categoryId/data`.
 */
export const entityDataQuerySchema = zod.object({
	entityName: entityNameSchema,
	organization: organizationSchema,
});
export type EntityDataQueryParams = zod.input<typeof entityDataQuerySchema>;

/**
 * Body of `POST /submission/category/:categoryId/data`: the records to insert.
 */
export const submitDataBodySchema = dataRecordSchema.array();

/**
 * Body of `PUT /submission/category/:categoryId/data`: the records to edit, each identified by its `systemId`.
 */
export const editDataBodySchema = zod.record(zod.unknown()).array();

/**
 * Query parameters of `POST /submission/category/:categoryId/files`.
 */
export const submitFilesQuerySchema = zod.object({
	organization: organizationSchema,
	sync: zod.enum(['true', 'false']).optional(),
});
export type SubmitFilesQueryParams = zod.input<typeof submitFilesQuerySchema>;

/**
 * Names the entity whose records an uploaded file holds.
 */
export const filenameEntityPairSchema = zod.object({
	filename: zod.string(),
	entity: zod.string(),
});
export type FilenameEntityPair = zod.infer<typeof filenameEntityPairSchema>;

/**
 * Body of `POST /submission/category/:categoryId/files`, sent as the multipart form field `fileEntityMap`.
 *
 * Accepts the form fields as an object, or the field's value, holding a JSON array of `FilenameEntityPair`. Each item
 * of that array may itself be a JSON string. Any other value parses to `undefined`.
 */
export const submitFilesBodySchema = zod.preprocess((value: unknown) => {
	// Multer populates req.body with string-valued form fields from multipart requests.
	// When fileEntityMap is sent as a JSON-encoded form field, req.body is { fileEntityMap: '...' }.
	// When no text fields are sent, req.body is an empty null-prototype object {}.
	// The preprocess step extracts and parses the fileEntityMap field when present,
	// and coerces all other values (empty object, non-array) to undefined.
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
}, zod.array(filenameEntityPairSchema).optional());

/**
 * Path parameters of `DELETE /submission/category/:categoryId/data/:systemId`.
 */
export const systemIdPathParamsSchema = zod.object({
	systemId: stringNotEmpty,
	categoryId: categoryIdSchema,
});
export type SystemIdPathParams = zod.input<typeof systemIdPathParamsSchema>;

// Responses

/**
 * A file rejected before its records were read.
 */
export const batchErrorSchema = zod.object({
	message: zod.string(),
	type: batchErrorTypeSchema,
	batchName: zod.string(),
});
export type BatchError = zod.infer<typeof batchErrorSchema>;

// Loosely typed until lectern publishes a schema for its parse errors
const parseSchemaErrorSchema = zod.record(zod.unknown());

const fileParseResultBaseSchema = zod.object({
	fileName: zod.string(),
	entityName: zod.string(),
	fileSize: zod.number(),
});

/**
 * Result of reading one uploaded file:
 * - `ok`: every record was read.
 * - `invalid`: some values could not be parsed to their field's type; `parseErrors` describes them.
 * - `error`: the file could not be read; `streamError` describes why.
 */
export const fileParseResultSchema = zod.discriminatedUnion('status', [
	fileParseResultBaseSchema.extend({ status: zod.literal('ok') }),
	fileParseResultBaseSchema.extend({ status: zod.literal('invalid'), parseErrors: zod.array(parseSchemaErrorSchema) }),
	fileParseResultBaseSchema.extend({ status: zod.literal('error'), streamError: zod.string() }),
]);

/**
 * Response of a request that stages changes on an Active Submission. `submissionId` is absent when the request was
 * rejected before an Active Submission was found or created.
 */
export const submitDataResultSchema = zod.object({
	submissionId: zod.number().optional(),
	status: activeSubmissionStatusSchema,
	description: zod.string(),
});
export type SubmitDataResult = zod.infer<typeof submitDataResultSchema>;

/**
 * Response of `POST /submission/category/:categoryId/files`.
 */
export const submitFileResultSchema = submitDataResultSchema.extend({
	batchErrors: zod.array(batchErrorSchema),
	fileResults: zod.array(fileParseResultSchema),
	inProcessEntities: zod.array(zod.string()),
});
export type SubmitFileResult = zod.infer<typeof submitFileResultSchema>;

/**
 * Response of `DELETE /submission/category/:categoryId/data/:systemId`. `inProcessEntities` names the entities with
 * records staged for deletion.
 */
export const deleteSubmittedDataResultSchema = submitDataResultSchema.extend({
	inProcessEntities: zod.array(zod.string()),
});
export type DeleteSubmittedDataResult = zod.infer<typeof deleteSubmittedDataResultSchema>;

/**
 * Response of `POST /submission/category/:categoryId/commit/:submissionId`.
 */
export const commitSubmissionResultSchema = zod.object({
	status: activeSubmissionStatusSchema,
	dictionary: dictionarySummarySchema,
	processedEntities: zod.array(zod.string()),
});
export type CommitSubmissionResult = zod.infer<typeof commitSubmissionResultSchema>;

/**
 * Response of `DELETE /submission/:submissionId`.
 */
export const deleteSubmissionResultSchema = zod.object({
	status: submissionStatusSchema,
	description: zod.string(),
	submissionId: zod.number(),
});
export type DeleteSubmissionResult = zod.infer<typeof deleteSubmissionResultSchema>;

/**
 * Count of the records and errors one file adds to a Submission.
 */
export const submissionFileSummarySchema = zod.object({
	batchName: zod.string(),
	errors: zod.number(),
	fileId: zod.number(),
	isSystemGenerated: zod.boolean(),
	recordsCount: zod.number(),
});
export type SubmissionFileSummary = zod.infer<typeof submissionFileSummarySchema>;

/**
 * File summaries of a Submission, grouped by action type, then by entity name.
 */
export const submissionDataSummarySchema = zod.object({
	inserts: zod.record(zod.array(submissionFileSummarySchema)).optional(),
	updates: zod.record(zod.array(submissionFileSummarySchema)).optional(),
	deletes: zod.record(zod.array(submissionFileSummarySchema)).optional(),
});
export type SubmissionDataSummary = zod.infer<typeof submissionDataSummarySchema>;

/**
 * File summaries of a Submission, with its total count of records and errors.
 */
export const submissionDataSummaryWithTotalSchema = submissionDataSummarySchema.extend({
	totalRecords: zod.number(),
	errors: zod.number(),
});
export type SubmissionDataSummaryWithTotal = zod.infer<typeof submissionDataSummaryWithTotalSchema>;

/**
 * A Submission with a summary of its data. Dates are ISO 8601 strings; a date or user that is not recorded is an
 * empty string.
 */
export const submissionSummaryResponseSchema = zod.object({
	id: zod.number(),
	data: submissionDataSummaryWithTotalSchema,
	dictionary: dictionarySummarySchema,
	dictionaryCategory: categorySummarySchema,
	organization: zod.string(),
	status: submissionStatusSchema,
	createdAt: zod.string(),
	createdBy: zod.string(),
	updatedAt: zod.string(),
	updatedBy: zod.string(),
});
export type SubmissionSummaryResponse = zod.infer<typeof submissionSummaryResponseSchema>;

/**
 * Response of `GET /submission/category/:categoryId`.
 */
export const submissionsByCategoryResponseSchema = paginatedResponseSchema(submissionSummaryResponseSchema);

const submissionUpdateDataSchema = zod.object({
	systemId: zod.string(),
	old: dataRecordSchema,
	new: dataRecordSchema,
});

const submissionDeleteDataSchema = zod.object({
	systemId: zod.string(),
	data: dataRecordSchema,
	isValid: zod.boolean(),
	organization: zod.string(),
});

// Loosely typed until lectern publishes a schema for its validation errors
const submissionRecordErrorSchema = zod.object({ reason: zod.string() }).passthrough();

/**
 * Number of a file's validation errors sharing the same `fieldName`, `reason` and `restrictionType`:
 * - `fieldName` is absent for a reason not scoped to one field, such as `CONFLICTING_ACTION`.
 * - `restrictionType` names the failed restriction, such as `required` or `regex`, and is present only when `reason`
 *   is `INVALID_BY_RESTRICTION`.
 * - `message` is the message of every error in the group when `reason` is `UNRECOGNIZED_FIELD` or
 *   `INVALID_BY_RESTRICTION`, and of one of them otherwise.
 * - `rowNumbers` lists, in ascending order, the file line of each record with an error in the group. A record not read
 *   from a file is counted but has no row number.
 */
// `reason` is loosely typed until lectern publishes a schema for its validation errors
export const submissionErrorFieldReasonCountSchema = zod.object({
	fieldName: zod.string().optional(),
	reason: zod.string(),
	restrictionType: zod.string().optional(),
	message: zod.string(),
	count: zod.number(),
	rowNumbers: zod.array(zod.number()),
});

/**
 * Response of `GET /submission/:submissionId/errors/summary`. `recordsWithErrors` counts the file's records with at
 * least one error.
 */
export const submissionErrorsSummarySchema = zod.object({
	recordsWithErrors: zod.number(),
	errorsByFieldAndReason: zod.array(submissionErrorFieldReasonCountSchema),
});
export type SubmissionErrorsSummary = zod.infer<typeof submissionErrorsSummarySchema>;

/**
 * A record staged on a Submission. `data` holds, by `actionType`:
 * - `INSERT`: the record.
 * - `UPDATE`: the `systemId` of the Submitted Data record, with the `old` and `new` values of its changed fields.
 * - `DELETE`: the `systemId`, `data`, `isValid` and `organization` of the Submitted Data record.
 *
 * `errors` is absent until the record is validated. `lineNumber` is absent for a record that was not read from a
 * file, and `parentRecordId` is absent for a record that was not staged by the system.
 */
export const submissionRecordResponseSchema = zod.object({
	id: zod.number(),
	fileId: zod.number(),
	entityName: zod.string(),
	actionType: SUBMISSION_RECORD_ACTION_TYPE,
	state: SUBMISSION_RECORD_STATE,
	data: zod.union([submissionUpdateDataSchema, submissionDeleteDataSchema, dataRecordSchema]),
	errors: zod.array(submissionRecordErrorSchema).optional(),
	lineNumber: zod.number().optional(),
	parentRecordId: zod.number().optional(),
	appliedByChildren: zod.boolean(),
});
export type SubmissionRecordResponse = zod.infer<typeof submissionRecordResponseSchema>;

/**
 * Response of `GET /submission/:submissionId/data`.
 */
export const submissionDetailsResponseSchema = paginatedResponseSchema(submissionRecordResponseSchema);
