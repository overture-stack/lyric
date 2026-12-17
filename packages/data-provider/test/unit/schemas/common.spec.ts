import { expect } from 'chai';
import { describe, it } from 'mocha';

import { positiveIntegerStringSchema } from '../../../src/schemas/common.js';

describe('positiveIntegerStringSchema', () => {
	it('accepts a string of digits holding a whole number of at least 1', () => {
		for (const value of ['1', '42', '100']) {
			expect(positiveIntegerStringSchema.safeParse(value).success, value).to.be.true;
		}
	});

	it('keeps the value as the string it received', () => {
		expect(positiveIntegerStringSchema.parse('007')).to.equal('007');
	});

	it('rejects zero', () => {
		for (const value of ['0', '000']) {
			expect(positiveIntegerStringSchema.safeParse(value).success, value).to.be.false;
		}
	});

	it('rejects a decimal, a sign or an exponent', () => {
		for (const value of ['1.5', '1.0', '-1', '+1', '1e2']) {
			expect(positiveIntegerStringSchema.safeParse(value).success, value).to.be.false;
		}
	});

	it('rejects letters, even after leading digits', () => {
		for (const value of ['abc', '12abc', '0x10']) {
			expect(positiveIntegerStringSchema.safeParse(value).success, value).to.be.false;
		}
	});

	it('rejects an empty string and whitespace around the digits', () => {
		for (const value of ['', ' ', ' 3', '3 ']) {
			expect(positiveIntegerStringSchema.safeParse(value).success, value).to.be.false;
		}
	});

	it('rejects a value that is not a string', () => {
		expect(positiveIntegerStringSchema.safeParse(3).success).to.be.false;
	});
});
