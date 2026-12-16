import { expect } from 'chai';
import { describe, it } from 'mocha';

import type {
	RecordsSummaryRepository,
	SubmissionRecordWithEntityName,
} from '../../../src/repository/submissionRecordsRepository.js';
import { submissionRecordResponseSchema } from '../../../src/schemas/submission.js';
import { buildDataSummary, createSubmissionRecordResponse } from '../../../src/utils/submissionResponseParser.js';

describe('buildDataSummary', () => {
	it('should return an empty summary when given no rows', () => {
		const result = buildDataSummary([]);

		expect(result).to.eql({
			inserts: {},
			updates: {},
			deletes: {},
			totalRecords: 0,
			errors: 0,
		});
	});

	it('should group insert and update rows by entity name and accumulate totals', () => {
		const rows: RecordsSummaryRepository[] = [
			{
				actionType: 'INSERT',
				entityName: 'sport',
				totalRecords: 3,
				batchName: 'batch1.tsv',
				errors: 0,
				fileId: 1,
				isSystemGenerated: false,
			},
			{
				actionType: 'INSERT',
				entityName: 'sport',
				totalRecords: 2,
				batchName: 'batch2.tsv',
				errors: 1,
				fileId: 2,
				isSystemGenerated: false,
			},
			{
				actionType: 'UPDATE',
				entityName: 'player',
				totalRecords: 5,
				batchName: 'batch3.tsv',
				errors: 0,
				fileId: 3,
				isSystemGenerated: true,
			},
		];

		const result = buildDataSummary(rows);

		expect(result).to.eql({
			inserts: {
				sport: [
					{ batchName: 'batch1.tsv', recordsCount: 3, errors: 0, fileId: 1, isSystemGenerated: false },
					{ batchName: 'batch2.tsv', recordsCount: 2, errors: 1, fileId: 2, isSystemGenerated: false },
				],
			},
			updates: {
				player: [{ batchName: 'batch3.tsv', recordsCount: 5, errors: 0, fileId: 3, isSystemGenerated: true }],
			},
			deletes: {},
			totalRecords: 10,
			errors: 1,
		});
	});

	it('should list delete rows per file, the same as insert and update rows', () => {
		const rows: RecordsSummaryRepository[] = [
			{
				actionType: 'DELETE',
				entityName: 'sport',
				totalRecords: 2,
				batchName: 'batch1.tsv',
				errors: 0,
				fileId: 1,
				isSystemGenerated: false,
			},
			{
				actionType: 'DELETE',
				entityName: 'sport',
				totalRecords: 1,
				batchName: 'batch2.tsv',
				errors: 1,
				fileId: 2,
				isSystemGenerated: true,
			},
		];

		const result = buildDataSummary(rows);

		expect(result.deletes).to.eql({
			sport: [
				{ batchName: 'batch1.tsv', recordsCount: 2, errors: 0, fileId: 1, isSystemGenerated: false },
				{ batchName: 'batch2.tsv', recordsCount: 1, errors: 1, fileId: 2, isSystemGenerated: true },
			],
		});
		expect(result.totalRecords).to.eq(3);
		expect(result.errors).to.eq(1);
	});

	it('should default a missing batchName to an empty string', () => {
		const rows: RecordsSummaryRepository[] = [
			{ actionType: 'INSERT', entityName: 'sport', totalRecords: 1, errors: 0, fileId: 1, isSystemGenerated: false },
		];

		const result = buildDataSummary(rows);

		expect(result.inserts).to.eql({
			sport: [{ batchName: '', recordsCount: 1, errors: 0, fileId: 1, isSystemGenerated: false }],
		});
	});
});

describe('createSubmissionRecordResponse', () => {
	const validatedChildRecord: SubmissionRecordWithEntityName = {
		id: 7,
		fileId: 3,
		entityName: 'sport',
		actionType: 'DELETE',
		state: 'INVALID',
		data: { systemId: 'SP1', data: { name: 'tennis' }, isValid: true, organization: 'oicr' },
		errors: [{ reason: 'CONFLICTING_ACTION', systemId: 'SP1', conflictingActionType: 'UPDATE', message: 'conflict' }],
		lineNumber: null,
		parentRecordId: 5,
		appliedByChildren: false,
	};

	it('should copy every field of a record whose columns all hold values', () => {
		const record: SubmissionRecordWithEntityName = { ...validatedChildRecord, lineNumber: 2 };

		const response = createSubmissionRecordResponse(record);

		expect(response).to.eql({ ...validatedChildRecord, lineNumber: 2 });
		expect(submissionRecordResponseSchema.strict().safeParse(response).success).to.be.true;
	});

	it('should leave out the columns holding null', () => {
		const record: SubmissionRecordWithEntityName = {
			...validatedChildRecord,
			actionType: 'INSERT',
			state: 'RECEIVED',
			data: { name: 'tennis' },
			errors: null,
			lineNumber: null,
			parentRecordId: null,
		};

		const response = createSubmissionRecordResponse(record);

		expect(JSON.parse(JSON.stringify(response))).to.eql({
			id: 7,
			fileId: 3,
			entityName: 'sport',
			actionType: 'INSERT',
			state: 'RECEIVED',
			data: { name: 'tennis' },
			appliedByChildren: false,
		});
		expect(submissionRecordResponseSchema.strict().safeParse(response).success).to.be.true;
	});
});
