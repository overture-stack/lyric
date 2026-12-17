import { expect } from 'chai';
import { after, afterEach, before, beforeEach, describe, it } from 'mocha';
import supertest from 'supertest';
import type { AnyZodObject } from 'zod';

import { submittedDataPaginatedResponseSchema, submittedDataResponseSchema } from '../../../../src/schemasExports.js';
import { dictionarySportsData } from '../../../fixtures/dictionarySchemasTestData.js';
import { createLyricProvider, type LyricProvider } from '../../dependencies/lyricProvider.js';
import { createTestApp } from '../../dependencies/testServer.js';
import { getContainers } from '../../globalSetup.js';

const ORGANIZATION = 'testOrg';

const expectToMatchSchema = (schema: AnyZodObject, body: unknown): void => {
	// Strict, so that a field missing from the schema is reported as well as a field of the wrong type
	const result = schema.strict().safeParse(body);
	expect(result.success, JSON.stringify(result.error?.issues)).to.be.true;
};

/**
 * These tests check that the body of each successful JSON response of the submitted data routes matches the schema
 * published for it at `@overture-stack/lyric/schemas`.
 */
describe('Integration - Submitted Data Router - Response schemas', () => {
	let app: supertest.Agent;
	let lyricProvider: LyricProvider;
	let categoryId: number;

	before(async () => {
		lyricProvider = await createLyricProvider(getContainers().providerConfig);
		app = createTestApp(lyricProvider.routers.submittedData);
	});

	beforeEach(async () => {
		const dictionary = await lyricProvider.repositories.dictionary.save({
			name: 'sports',
			version: '1.0.0',
			dictionary: dictionarySportsData,
		});

		const category = await lyricProvider.repositories.category.save({
			name: 'sports-category',
			activeDictionaryId: dictionary.id,
			defaultCentricEntity: 'sport',
		});
		categoryId = category.id;

		await lyricProvider.repositories.submittedData.save([
			{
				data: { sport_id: '1', name: 'Soccer' },
				dictionaryCategoryId: categoryId,
				entityName: 'sport',
				isValid: true,
				organization: ORGANIZATION,
				originalSchemaId: dictionary.id,
				systemId: 'SPORT1',
			},
			{
				data: { team_id: 'T1', sport_id: '1', name: 'Lions' },
				dictionaryCategoryId: categoryId,
				entityName: 'team',
				isValid: true,
				organization: ORGANIZATION,
				originalSchemaId: dictionary.id,
				systemId: 'TEAM1',
			},
		]);
	});

	afterEach(async () => {
		await getContainers().resetDatabases();
	});

	after(async () => {
		await lyricProvider.shutdown();
	});

	it('GET /category/:categoryId responds with a page of SubmittedDataResponse', async () => {
		const response = await app.get(`/category/${categoryId}`);

		expect(response.status).to.equal(200);
		expect(response.body.records).to.have.length(2);
		expectToMatchSchema(submittedDataPaginatedResponseSchema, response.body);
	});

	it('GET /category/:categoryId with the compound view responds with records nesting their related records', async () => {
		const response = await app.get(`/category/${categoryId}?view=compound`);

		expect(response.status).to.equal(200);
		expectToMatchSchema(submittedDataPaginatedResponseSchema, response.body);
		const [sport] = response.body.records;
		expect(sport.data).to.have.property('team').that.is.an('array').with.length(1);
		expect(submittedDataResponseSchema.shape.data.safeParse(sport.data).success).to.be.true;
	});

	it('GET /category/:categoryId/organization/:organization responds with a page of SubmittedDataResponse', async () => {
		const response = await app.get(`/category/${categoryId}/organization/${ORGANIZATION}`);

		expect(response.status).to.equal(200);
		expectToMatchSchema(submittedDataPaginatedResponseSchema, response.body);
	});

	it('POST /category/:categoryId/organization/:organization/query responds with a page of SubmittedDataResponse', async () => {
		const response = await app
			.post(`/category/${categoryId}/organization/${ORGANIZATION}/query?entityName=sport`)
			.send({ op: 'and', content: [{ op: 'in', content: { fieldName: 'name', value: ['Soccer'] } }] });

		expect(response.status).to.equal(200);
		expect(response.body.records).to.have.length(1);
		expectToMatchSchema(submittedDataPaginatedResponseSchema, response.body);
	});

	it('GET /category/:categoryId/id/:systemId responds with a SubmittedDataResponse', async () => {
		const response = await app.get(`/category/${categoryId}/id/SPORT1`);

		expect(response.status).to.equal(200);
		expectToMatchSchema(submittedDataResponseSchema, response.body);
	});
});
