import { expect } from 'chai';
import { describe, it } from 'mocha';

import type { Schema } from '@overture-stack/lectern-client';

import { normalizeRecordValues } from '../../../../src/utils/recordsParser.js';

describe('normalizeRecordValues', () => {
	const schema: Schema = {
		name: 'donor',
		fields: [
			{ name: 'donor_id', valueType: 'string' },
			{ name: 'age', valueType: 'integer' },
			{ name: 'is_smoker', valueType: 'boolean' },
			{ name: 'sex', valueType: 'string', restrictions: { codeList: ['Female', 'Male'] } },
			{ name: 'aliases', valueType: 'string', isArray: true },
			{ name: 'tissues', valueType: 'string', isArray: true, restrictions: { codeList: ['Blood', 'Bone Marrow'] } },
			{
				name: 'stage',
				valueType: 'string',
				restrictions: {
					if: { conditions: [{ fields: ['age'], match: { range: { min: 18 } } }] },
					then: { codeList: ['Adult Stage'] },
					else: [{ codeList: ['Child Stage'] }],
				},
			},
			{ name: 'scores', valueType: 'number', isArray: true },
		],
	};

	it('should trim string values', () => {
		const result = normalizeRecordValues({ donor_id: '  DO-1\t', aliases: [' a ', 'b '] }, schema);
		expect(result).to.eql({ donor_id: 'DO-1', aliases: ['a', 'b'] });
	});

	it('should match the formatting of codeList options', () => {
		const result = normalizeRecordValues({ sex: ' female ', tissues: ['BLOOD', 'bone marrow'] }, schema);
		expect(result).to.eql({ sex: 'Female', tissues: ['Blood', 'Bone Marrow'] });
	});

	it('should match codeList options inside conditional restrictions', () => {
		const result = normalizeRecordValues({ stage: 'adult stage' }, schema);
		expect(result).to.eql({ stage: 'Adult Stage' });

		const elseResult = normalizeRecordValues({ stage: 'CHILD STAGE' }, schema);
		expect(elseResult).to.eql({ stage: 'Child Stage' });
	});

	it('should keep a value that matches no codeList option, trimmed', () => {
		const result = normalizeRecordValues({ sex: ' Unknown ' }, schema);
		expect(result).to.eql({ sex: 'Unknown' });
	});

	it('should treat empty and whitespace only strings as no value', () => {
		const result = normalizeRecordValues({ donor_id: '', sex: '   ', aliases: ' ', tissues: '' }, schema);
		expect(result).to.eql({ donor_id: undefined, sex: undefined, aliases: [], tissues: [] });
	});

	it('should keep an array with an empty element unchanged', () => {
		const result = normalizeRecordValues({ donor_id: ' DO-1 ', aliases: [' a ', '  '] }, schema);
		expect(result).to.eql({ donor_id: 'DO-1', aliases: [' a ', '  '] });
	});

	it('should not convert value types', () => {
		const result = normalizeRecordValues({ age: ' 42 ', is_smoker: 'true', scores: [1.5, 2] }, schema);
		expect(result).to.eql({ age: '42', is_smoker: 'true', scores: [1.5, 2] });
	});

	it('should keep numbers, booleans and undefined values unchanged', () => {
		const result = normalizeRecordValues({ age: 42, is_smoker: false, donor_id: undefined }, schema);
		expect(result).to.eql({ age: 42, is_smoker: false, donor_id: undefined });
	});

	it('should keep fields not defined in the schema unchanged', () => {
		const result = normalizeRecordValues({ systemId: ' ABC123 ', extra: 5 }, schema);
		expect(result).to.eql({ systemId: ' ABC123 ', extra: 5 });
	});
});
