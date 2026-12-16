import { expect } from 'chai';
import { describe, it } from 'mocha';

import {
	editSingleEntityRequestSchema,
	submissionFileDeleteRequestSchema,
	uploadSingleEntitySubmissionDataRequestSchema,
	uploadSubmissionRequestSchema,
} from '../../../src/utils/schemas.js';

const bodySchema = uploadSubmissionRequestSchema.body;
const querySchema = uploadSubmissionRequestSchema.query;

describe('uploadSubmissionRequestSchema body', () => {
	/**
	 * The fileEntityMap of the uploadFiles endpoint can come formatted in multiple ways, and it is
	 * reasonable to parse all of them. We're adding tests for this schema in specific to make sure
	 * the custom preprocessor on the schema parses all cases correctly.
	 */

	it('should return undefined when body is missing', () => {
		const result = bodySchema?.safeParse(undefined);

		expect(result).to.deep.equal({ success: true, data: undefined });
	});

	it('should parse a stringified array with JSON objects', () => {
		const input = '[{"filename":"a.tsv","entity":"donor"},{"filename":"b.tsv","entity":"sample"}]';

		const result = bodySchema?.safeParse(input);

		expect(result).to.deep.equal({
			success: true,
			data: [
				{ filename: 'a.tsv', entity: 'donor' },
				{ filename: 'b.tsv', entity: 'sample' },
			],
		});
	});

	it('should parse a stringified single JSON object into a single-element array', () => {
		const input = JSON.stringify({ filename: 'a.tsv', entity: 'donor' });

		const result = bodySchema?.safeParse(input);

		expect(result).to.deep.equal({
			success: true,
			data: [{ filename: 'a.tsv', entity: 'donor' }],
		});
	});

	it('should return undefined when body is not valid JSON', () => {
		const result = bodySchema?.safeParse('not valid json {[}');

		expect(result).to.deep.equal({ success: true, data: undefined });
	});

	it('should parse a stringified array of stringified JSON objects', () => {
		const input = JSON.stringify([
			JSON.stringify({ filename: 'a.tsv', entity: 'donor' }),
			JSON.stringify({ filename: 'b.tsv', entity: 'sample' }),
		]);

		const result = bodySchema?.safeParse(input);

		expect(result).to.deep.equal({
			success: true,
			data: [
				{ filename: 'a.tsv', entity: 'donor' },
				{ filename: 'b.tsv', entity: 'sample' },
			],
		});
	});
});

describe('uploadSubmissionRequestSchema query', () => {
	it('accepts a valid organization with no sync param', () => {
		const result = querySchema?.safeParse({ organization: 'test-org' });
		expect(result?.success).to.be.true;
	});

	it('accepts sync=true', () => {
		const result = querySchema?.safeParse({ organization: 'test-org', sync: 'true' });
		expect(result?.success).to.be.true;
	});

	it('accepts sync=false', () => {
		const result = querySchema?.safeParse({ organization: 'test-org', sync: 'false' });
		expect(result?.success).to.be.true;
	});

	it('rejects sync with a value outside the allowed enum', () => {
		const result = querySchema?.safeParse({ organization: 'test-org', sync: 'yes' });
		expect(result?.success).to.be.false;
	});
});

describe('submissionFileDeleteRequestSchema', () => {
	const fileQuerySchema = submissionFileDeleteRequestSchema.query;
	const pathParamsSchema = submissionFileDeleteRequestSchema.pathParams;

	it('accepts a positive integer file ID and submission ID', () => {
		expect(fileQuerySchema?.safeParse({ fileId: '12' }).success).to.be.true;
		expect(pathParamsSchema?.safeParse({ submissionId: '3' }).success).to.be.true;
	});

	it('rejects a file ID that is not digits only', () => {
		['1e2', '12abc', '1.5', '-1', '0x10', ''].forEach(
			(fileId) => expect(fileQuerySchema?.safeParse({ fileId }).success, fileId).to.be.false,
		);
	});

	it('rejects a file ID of 0 or above the largest serial value', () => {
		expect(fileQuerySchema?.safeParse({ fileId: '0' }).success).to.be.false;
		expect(fileQuerySchema?.safeParse({ fileId: '2147483648' }).success).to.be.false;
		expect(fileQuerySchema?.safeParse({ fileId: '2147483647' }).success).to.be.true;
	});

	it('rejects a submission ID that is not digits only', () => {
		expect(pathParamsSchema?.safeParse({ submissionId: '1e2' }).success).to.be.false;
	});
});

const dataRecordBodySchemas = [
	{
		name: 'uploadSingleEntitySubmissionDataRequestSchema',
		bodySchema: uploadSingleEntitySubmissionDataRequestSchema.body,
	},
	{ name: 'editSingleEntityRequestSchema', bodySchema: editSingleEntityRequestSchema.body },
];

for (const { name, bodySchema: dataRecordBodySchema } of dataRecordBodySchemas) {
	describe(`${name} body`, () => {
		it('should accept strings, numbers and booleans, and arrays of one value type', () => {
			const input = [
				{ name: 'Alice', age: 30, active: true, label: 'null', aliases: ['a', 'b'], scores: [1, 2], empty: [] },
			];

			const result = dataRecordBodySchema?.safeParse(input);

			expect(result).to.deep.equal({ success: true, data: input });
		});

		it('should convert null to undefined', () => {
			const result = dataRecordBodySchema?.safeParse([{ name: 'Alice', notes: null }]);

			expect(result).to.deep.equal({ success: true, data: [{ name: 'Alice', notes: undefined }] });
		});

		it('should reject an array with a null element, naming the record and field', () => {
			const result = dataRecordBodySchema?.safeParse([{ name: 'Alice' }, { aliases: ['a', null] }]);

			expect(result?.success).to.equal(false);
			expect(result?.error?.errors.map((issue) => issue.path)).to.deep.equal([[1, 'aliases']]);
			expect(result?.error?.errors[0]?.message).to.include('no null elements');
		});

		it('should reject an array with mixed value types', () => {
			const result = dataRecordBodySchema?.safeParse([{ scores: ['1', 2] }]);

			expect(result?.success).to.equal(false);
		});

		it('should reject an object as a field value', () => {
			const result = dataRecordBodySchema?.safeParse([{ details: { key: 'value' } }]);

			expect(result?.success).to.equal(false);
		});

		it('should reject a nested array as a field value', () => {
			const result = dataRecordBodySchema?.safeParse([{ matrix: [['a'], ['b']] }]);

			expect(result?.success).to.equal(false);
		});
	});
}
