import { SchemasDictionary, SubmissionSummaryResponse } from '@overture-stack/lyric';

export const validResponse: SubmissionSummaryResponse = {
	id: 1,
	data: {
		inserts: {
			treatment: [
				{
					batchName: 'treatment.tsv',
					errors: 0,
					fileId: 1,
					isSystemGenerated: false,
					recordsCount: 3,
				},
			],
			participant: [
				{
					batchName: 'participant.tsv',
					errors: 0,
					fileId: 2,
					isSystemGenerated: false,
					recordsCount: 5,
				},
			],
		},
		updates: {},
		deletes: {},
		totalRecords: 8,
		errors: 0,
	},
	dictionary: {
		name: 'test_pcgl_schema',
		version: '1.20',
	},
	dictionaryCategory: {
		id: 1,
		name: 'TEST_CATEGORY_1',
	},
	organization: 'TEST_CATEGORY_1',
	status: 'VALID',
	createdAt: '2026-12-14T18:17:21.527Z',
	createdBy: '',
	updatedAt: '2026-12-14T18:17:21.527Z',
	updatedBy: '',
};

export const validatingResponse: SubmissionSummaryResponse = {
	id: 1,
	data: {
		inserts: {
			treatment: [
				{
					batchName: 'treatment.tsv',
					errors: 0,
					fileId: 1,
					isSystemGenerated: false,
					recordsCount: 3,
				},
			],
			participant: [
				{
					batchName: 'participant.tsv',
					errors: 0,
					fileId: 2,
					isSystemGenerated: false,
					recordsCount: 5,
				},
			],
			sociodemographic: [
				{
					batchName: 'sociodemographic.tsv',
					errors: 0,
					fileId: 3,
					isSystemGenerated: false,
					recordsCount: 1,
				},
			],
			measurement: [
				{
					batchName: 'diagnosis.tsv',
					errors: 0,
					fileId: 4,
					isSystemGenerated: false,
					recordsCount: 1,
				},
			],
		},
		updates: {},
		deletes: {},
		totalRecords: 10,
		errors: 0,
	},
	dictionary: {
		name: 'test_pcgl_schema',
		version: '1.20',
	},
	dictionaryCategory: {
		id: 1,
		name: 'TEST_CATEGORY_1',
	},
	organization: 'TEST_CATEGORY_1',
	status: 'VALIDATING',
	createdAt: '2026-12-14T18:17:21.527Z',
	createdBy: '',
	updatedAt: '2026-12-14T18:17:21.527Z',
	updatedBy: '',
};

export const openResponse: SubmissionSummaryResponse = {
	id: 1,
	data: {
		inserts: {
			treatment: [
				{
					batchName: 'treatment.tsv',
					errors: 0,
					fileId: 1,
					isSystemGenerated: false,
					recordsCount: 3,
				},
			],
			participant: [
				{
					batchName: 'participant.tsv',
					errors: 0,
					fileId: 2,
					isSystemGenerated: false,
					recordsCount: 5,
				},
			],
		},
		updates: {},
		deletes: {},
		totalRecords: 8,
		errors: 0,
	},
	dictionary: {
		name: 'test_pcgl_schema',
		version: '1.20',
	},
	dictionaryCategory: {
		id: 1,
		name: 'TEST_CATEGORY_1',
	},
	organization: 'TEST_CATEGORY_1',
	status: 'OPEN',
	createdAt: '2026-12-14T18:17:21.527Z',
	createdBy: '',
	updatedAt: '2026-12-14T18:17:21.527Z',
	updatedBy: '',
};

export const committingResponse: SubmissionSummaryResponse = {
	id: 1,
	data: {
		inserts: {
			treatment: [
				{
					batchName: 'treatment.tsv',
					errors: 0,
					fileId: 1,
					isSystemGenerated: false,
					recordsCount: 3,
				},
			],
			participant: [
				{
					batchName: 'participant.tsv',
					errors: 0,
					fileId: 2,
					isSystemGenerated: false,
					recordsCount: 5,
				},
			],
		},
		updates: {},
		deletes: {},
		totalRecords: 8,
		errors: 0,
	},
	dictionary: {
		name: 'test_pcgl_schema',
		version: '1.20',
	},
	dictionaryCategory: {
		id: 1,
		name: 'TEST_CATEGORY_1',
	},
	organization: 'TEST_CATEGORY_1',
	status: 'COMMITTING',
	createdAt: '2026-12-14T18:17:21.527Z',
	createdBy: '',
	updatedAt: '2026-12-14T18:32:30.808Z',
	updatedBy: '',
};

export const committedResponse: SubmissionSummaryResponse = {
	id: 1,
	data: {
		inserts: {
			treatment: [
				{
					batchName: 'treatment.tsv',
					errors: 0,
					fileId: 1,
					isSystemGenerated: false,
					recordsCount: 3,
				},
			],
			participant: [
				{
					batchName: 'participant.tsv',
					errors: 0,
					fileId: 2,
					isSystemGenerated: false,
					recordsCount: 5,
				},
			],
		},
		updates: {},
		deletes: {},
		totalRecords: 8,
		errors: 0,
	},
	dictionary: {
		name: 'test_pcgl_schema',
		version: '1.20',
	},
	dictionaryCategory: {
		id: 1,
		name: 'TEST_CATEGORY_1',
	},
	organization: 'TEST_CATEGORY_1',
	status: 'COMMITTED',
	createdAt: '2026-12-14T18:17:21.527Z',
	createdBy: '',
	updatedAt: '2026-12-14T18:32:30.808Z',
	updatedBy: '',
};

export const invalidResponse: SubmissionSummaryResponse = {
	id: 1,
	data: {
		inserts: {
			treatment: [
				{
					batchName: 'treatment.tsv',
					errors: 3,
					fileId: 1,
					isSystemGenerated: false,
					recordsCount: 3,
				},
			],
			participant: [
				{
					batchName: 'participant.tsv',
					errors: 4,
					fileId: 2,
					isSystemGenerated: false,
					recordsCount: 5,
				},
			],
		},
		updates: {},
		deletes: {},
		totalRecords: 8,
		errors: 7,
	},
	dictionary: {
		name: 'test_pcgl_schema',
		version: '1.20',
	},
	dictionaryCategory: {
		id: 1,
		name: 'TEST_CATEGORY_1',
	},
	organization: 'TEST_CATEGORY_1',
	status: 'INVALID',
	createdAt: '2026-12-14T18:17:21.527Z',
	createdBy: '',
	updatedAt: '2026-12-14T18:17:21.527Z',
	updatedBy: '',
};

export const testDictionary: SchemasDictionary = {
	name: 'test_pcgl_schema',
	description: 'Base clinical schema that incorporates all PCGL base entities',
	version: '1.20',
	schemas: [
		{
			name: 'participant',
			description: '...',
			fields: [],
		},
		{
			name: 'sociodemographic',
			description: '...',
			fields: [],
		},
		{
			name: 'demographic',
			description: '...',
			fields: [],
		},
		{
			name: 'diagnosis',
			description: '...',
			fields: [],
		},
		{
			name: 'treatment',
			description: '...',
			fields: [],
		},
		{
			name: 'follow_up',
			description: '...',
			fields: [],
		},
		{
			name: 'procedure',
			description: '...',
			fields: [],
		},
		{
			name: 'medication',
			description: '...',
			fields: [],
		},
		{
			name: 'radiation',
			description: '...',
			fields: [],
		},
		{
			name: 'measurement',
			description: '...',
			fields: [],
		},
		{
			name: 'phenotype',
			description: '...',
			fields: [],
		},
		{
			name: 'comorbidity',
			description: '...',
			fields: [],
		},
		{
			name: 'exposure',
			description: '...',
			fields: [],
		},
		{
			name: 'specimen',
			description: '...',
			fields: [],
		},
		{
			name: 'sample',
			description: '...',
			fields: [],
		},
		{
			name: 'experiment',
			description: '...',
			fields: [],
		},
		{
			name: 'read_group',
			description: '...',
			fields: [],
		},
	],
};

export const errorSummaryMock = [
	{
		field: 'age_at_treatment',
		errorType: 'INVALID_BY_RANGE',
		details: 'The value must be within the range.',
		errorValue: '999',
		rowsAffected: 45,
	},
	{
		field: 'submitter_treatment_id',
		errorType: 'INVALID_BY_REGEX',
		details: 'The value must match the regular expression.',
		errorValue: 'abc*7878(99',
		rowsAffected: 1,
	},
	{
		field: 'treatment_type',
		errorType: 'INVALID_ENUM_VALUE',
		details: 'The value for this field must match an option from the list.',
		errorValue: 'Drugs',
		rowsAffected: 18,
	},
	{
		field: 'age_at_treatment',
		errorType: 'INVALID_FIELD_VALUE_TYPE',
		details: 'Value type of this field is incorrect.',
		errorValue: '"age"',
		rowsAffected: 11,
	},
	{
		field: 'treatment_type',
		errorType: 'MISSING_REQUIRED_FIELD',
		details: 'A value is required for this field and cannot be empty.',
		errorValue: '""',
		rowsAffected: 1,
	},
	{
		field: 'submitter_participant_id',
		errorType: 'INVALID_BY_FOREIGNKEY',
		details: 'Field "submitter_participant_id" does not exist in "Participant" file.',
		errorValue: 'participant-123',
		rowsAffected: 5,
	},
	{
		field: 'phone_number',
		errorType: 'UNRECOGNIZED_FIELD',
		details: 'This field is not defined in the current schema.',
		errorValue: '123456789',
		rowsAffected: 27,
	},
	{
		field: 'submitter_treatment_id',
		errorType: 'DUPLICATE_RECORD',
		details: 'This record already exists.',
		errorValue: 'treatment_123',
		rowsAffected: 18,
	},
];

export const validatedResponse: SubmissionSummaryResponse = {
	id: 1,
	data: {
		inserts: {
			participant: [
				{
					batchName: 'submission-2026-12-14T18:17:21.547Z.json',
					errors: 3,
					fileId: 1,
					isSystemGenerated: false,
					recordsCount: 3,
				},
				{
					batchName: 'submission-2026-12-14T18:17:50.897Z.json',
					errors: 3,
					fileId: 4,
					isSystemGenerated: false,
					recordsCount: 3,
				},
			],
			diagnosis: [
				{
					batchName: 'submission-2026-12-14T18:17:21.558Z.json',
					errors: 3,
					fileId: 2,
					isSystemGenerated: false,
					recordsCount: 3,
				},
				{
					batchName: 'submission-2026-12-14T18:17:50.891Z.json',
					errors: 3,
					fileId: 3,
					isSystemGenerated: false,
					recordsCount: 3,
				},
			],
			treatment: [
				{
					batchName: 'submission-2026-12-14T18:32:30.741Z.json',
					errors: 0,
					fileId: 5,
					isSystemGenerated: false,
					recordsCount: 3,
				},
			],
		},
		updates: {},
		deletes: {},
		totalRecords: 15,
		errors: 12,
	},
	dictionary: {
		name: 'prod_pcgl_schema',
		version: '1.20',
	},
	dictionaryCategory: {
		id: 1,
		name: 'PCGL_TEST_CATEGORY',
	},
	organization: 'PCGLST0001',
	status: 'INVALID',
	createdAt: '2026-12-14T18:17:21.527Z',
	createdBy: 'PCGL100086',
	updatedAt: '2026-12-14T18:32:30.808Z',
	updatedBy: 'PCGL100086',
};
