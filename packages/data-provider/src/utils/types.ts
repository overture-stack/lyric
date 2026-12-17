import { z as zod } from 'zod';

import {
	type DataRecord,
	type DataRecordValue,
	Dictionary as SchemasDictionary,
	type DictionaryValidationRecordErrorDetails,
	type Schema,
} from '@overture-stack/lectern-client';
import {
	type DataDiff,
	NewSubmittedData,
	type SubmissionDeleteData,
	type SubmissionUpdateData,
	type SubmittedData,
} from '@overture-stack/lyric-data-model/models';

import type { CategorySummary } from '../schemas/category.js';
import type { PaginatedResponse, SortKey } from '../schemas/common.js';
import type { DictionarySummary } from '../schemas/dictionary.js';
import type { SubmissionFileSummary, SubmissionSortField, SubmissionStatus } from '../schemas/submission.js';

export type { CategorySummary } from '../schemas/category.js';
export type { PaginatedResponse, PaginationMetadata, SortKey } from '../schemas/common.js';
export type { DictionarySummary } from '../schemas/dictionary.js';
export {
	ACTIVE_SUBMISSION_STATUS,
	type ActiveSubmissionStatus,
	BATCH_ERROR_TYPE,
	type BatchError,
	type BatchErrorType,
	type CommitSubmissionResult,
	type DeleteSubmissionResult,
	type DeleteSubmittedDataResult,
	SUBMISSION_SORT_FIELD,
	SUBMISSION_STATUS,
	type SubmissionDataSummary,
	type SubmissionRecordResponse,
	type SubmissionSortField,
	type SubmissionStatus,
	type SubmitDataResult,
	type SubmitFileResult,
} from '../schemas/submission.js';

export type ObjectValues<T> = T[keyof T];

/**
 * Filters for listing the Submissions of a category. An absent or empty filter matches every Submission.
 */
export type SubmissionListFilters = {
	organizations?: string[];
	statuses?: SubmissionStatus[];
	/** Matches the user who created the Submission */
	username?: string;
};

/**
 * Filters and sort order for listing the Submissions of a category.
 */
export type SubmissionListOptions = {
	filters: SubmissionListFilters;
	sort: SortKey<SubmissionSortField>[];
};

export const MIGRATION_STATUS = zod.enum(['IN_PROGRESS', 'COMPLETED', 'FAILED']);
export type MigrationStatus = zod.infer<typeof MIGRATION_STATUS>;

/**
 * Enum matching Audit Action in database
 */
export const AUDIT_ACTION = zod.enum(['UPDATE', 'DELETE', 'MIGRATION']);
export type AuditAction = zod.infer<typeof AUDIT_ACTION>;

/**
 * Audit Raw Data from Repository
 */
export type AuditRepositoryRecord = {
	entityName: string;
	action: AuditAction;
	dataDiff: DataDiff | null;
	errors: DictionaryValidationRecordErrorDetails[] | null;
	newDataIsValid: boolean;
	oldDataIsValid: boolean;
	organization: string;
	submissionId: number;
	systemId: string;
	createdAt: Date | null;
	createdBy: string | null;
};

/**
 * Audit Data Response formatted
 */
export type AuditDataResponse = {
	entityName: string;
	event: AuditAction;
	dataDiff: DataDiff | null;
	errors: DictionaryValidationRecordErrorDetails[] | null;
	newIsValid: boolean;
	oldIsValid: boolean;
	organization: string;
	submissionId: number;
	systemId: string;
	createdAt: string;
	createdBy: string;
};

/**
 * Include an array of the filtered records and a summary of the pagination
 * Response type used to query submitted data endpoint
 */
export type AuditPaginatedResponse = PaginatedResponse<AuditDataResponse>;

/**
 * Type that describes the options used as a filter on Audit Table
 */
export type AuditFilterOptions = PaginationOptions & {
	entityName?: string;
	eventType?: string;
	startDate?: string;
	endDate?: string;
	systemId?: string;
	organization?: string;
	submissionId?: number;
	newIsValid?: boolean;
};

/**
 * Map of entity name to the file and schema that were resolved for that entity during submission
 */
export type FileSchemaMap = Record<string, { files: Express.Multer.File[]; schema: Schema }>;

/**
 * Response type on Register new Dictionary
 */
export type RegisterDictionaryResult = {
	alias?: string;
	categoryId: number;
	categoryName: string;
	name: string;
	version: string;
	migrationId?: number;
};

export type MigrationAuditRecord = Omit<AuditRepositoryRecord, 'action' | 'submissionId'>;

export type { Schema, SchemasDictionary };

/** Action field included in each Kafka message emitted after a successful commit. */
export const KAFKA_ACTION = zod.enum(['delete', 'insert', 'update']);
export type KafkaAction = zod.infer<typeof KAFKA_ACTION>;

export type DataInsertsSubmissionSummary = SubmissionFileSummary;

export type DataUpdatesSubmissionSummary = SubmissionFileSummary;

export type DataDeletesSubmissionSummary = SubmissionFileSummary;

export interface ValidateFilesParams {
	categoryId: number;
	organization: string;
	username: string;
}

export type ResultCommit = {
	inserts: SubmittedDataResponse[];
	updates: SubmittedDataResponse[];
	deletes: SubmittedDataResponse[];
};

export interface CommitSubmissionParams {
	dataToValidate: {
		inserts: NewSubmittedData[];
		submittedData: SubmittedData[];
		deletes: Record<string, SubmissionDeleteData[]>;
		updates?: Record<string, SubmissionUpdateData>;
	};
	dictionary: SchemasDictionary & { id: number };
	submissionId: number;
	username: string;
	/**
	 * Version of the Submission when its status was set to `COMMITTING`. Undefined for a Submission that is
	 * committed without going through the `COMMITTING` status, such as the Submission of a dictionary migration.
	 */
	version?: number;
	isMigration?: boolean;
	onFinishCommit?: (resultOnCommit: ResultOnCommit) => void;
}

export type EntityData = Record<string, DataRecord[]>;

export type GroupedDataSubmission = {
	submittedDataByEntityName: Record<string, Array<NewSubmittedData | SubmittedData>>;
	schemaDataByEntityName: Record<string, DataRecord[]>;
};

/**
 * Response type for the Get Category Details endpoint.
 */
export type CategoryDetailsResponse = {
	/** Not present if the category has no alias assigned. */
	alias?: string;
	createdAt: string;
	createdBy: string;
	dictionary?: DictionarySummary;
	id: number;
	name: string;
	organizations: string[];
	updatedAt: string;
	updatedBy: string;
};

export type DeleteSubmittedData = {
	systemId: string;
	data: DataRecord;
};

export type FieldNamesByPriorityMap = { required: string[]; optional: string[] };

/**
 * Response type for the List All Categories endpoint. Kept as a distinct export for backward
 * compatibility; structurally identical to `CategorySummary`.
 */
export type ListAllCategoriesResponse = CategorySummary;

/**
 * Submitted Raw Data information
 */
export type SubmittedDataResponse = {
	data: DataRecordNested;
	entityName: string;
	isValid: boolean;
	organization: string;
	systemId: string;
};

/**
 * Result type Post-Commit Submission
 */
export type ResultOnCommit = {
	/** Not present if the category has no alias assigned. */
	categoryAlias?: string;
	categoryId: number;
	data?: {
		deletes: SubmittedDataResponse[];
		inserts: SubmittedDataResponse[];
		updates: SubmittedDataResponse[];
	};
	organization: string;
	submissionId: number;
};

/*
 * Pagination Query Params
 *
 * Pages are 1-indexed, so the first page of results is page = 1.
 */
export type PaginationOptions = {
	page: number;
	pageSize: number;
};

/**
 * Type that describes the options used as a filter on Submitted Data
 */
export type SubmittedDataFilterOptions = PaginationOptions & {
	entityName: string;
};

/**
 * Include an array of the filtered records and a summary of the pagination
 * Response type used to query submitted data endpoint
 */
export type SubmittedDataPaginatedResponse = PaginatedResponse<SubmittedDataResponse>;

/**
 * Enum used to merge SubmittedData and Submissions
 */
export const MERGE_REFERENCE_TYPE = {
	SUBMITTED_DATA: 'submittedData',
	EDIT_SUBMITTED_DATA: 'editSubmittedData',
	NEW_SUBMITTED_DATA: 'newSubmittedData',
} as const;
export type MergeReferenceType = ObjectValues<typeof MERGE_REFERENCE_TYPE>;

type Mutable<T> = {
	-readonly [P in keyof T]: T[P];
};

export type MutableDataDiff = {
	old: MutableDataRecord;
	new: MutableDataRecord;
};

export type MutableDataRecord = Mutable<DataRecord>;

export interface SubmittedDataReference {
	submittedDataId: number;
	systemId: string;
	type: typeof MERGE_REFERENCE_TYPE.SUBMITTED_DATA;
}

export interface NewSubmittedDataReference {
	recordId: number;
	submissionId: number;
	type: typeof MERGE_REFERENCE_TYPE.NEW_SUBMITTED_DATA;
}

export interface EditSubmittedDataReference {
	recordId: number;
	systemId?: string;
	submissionId: number;
	type: typeof MERGE_REFERENCE_TYPE.EDIT_SUBMITTED_DATA;
}

export type DataRecordReference = {
	dataRecord: DataRecord;
	reference: SubmittedDataReference | NewSubmittedDataReference | EditSubmittedDataReference;
};

export interface DataRecordNested {
	[key: string]: DataRecordValue | DataRecordNested | DataRecordNested[];
}

/**
 * Keys of an object type as a union
 *
 * Example:
 * ```
 * const model = { a: 'hello', b: 100};
 * type ModelKeys = Keys<typeof model>; // "a" | "b"
 * ```
 */
export type Keys<T> = T extends infer U ? keyof U : never;

/**
 * Values of an object's property types as a union.
 * If the object is readonly (ie. `as const`) the values will be read as literals
 *
 * Example:
 * ```
 * const model = { a: 'hello', b: 100};
 * type ModelValues = Values<typeof model>; // string | number
 *
 * const modelAsConst = { a: 'hello', b: 100} as const;
 * type ModelAsConstValues = Values<typeof modelAsConst>; // 'hello' | 100
 * ```
 */
export type Values<T> = T extends infer U ? U[keyof U] : never;

/**
 * Strip out aliases from the TS reported type, to one level.
 * This will display type as an object with key: value pairs instead as an alias name.
 */
export type Clean<T> = T extends infer U ? { [K in keyof U]: U[K] } : never;

/**
 * Enum matching Schema relationships types
 */
export const SCHEMA_RELATION_TYPE = zod.enum(['parent', 'children']);
export type SchemaRelationType = zod.infer<typeof SCHEMA_RELATION_TYPE>;

/**
 * Enum matching Schema relationships order types
 */
export const ORDER_TYPE = zod.enum(['asc', 'desc']);
export type OrderType = zod.infer<typeof ORDER_TYPE>;

/**
 * Enum matching Retrieve data views
 */
export const VIEW_TYPE = zod.enum(['flat', 'compound']);
export type ViewType = zod.infer<typeof VIEW_TYPE>;
