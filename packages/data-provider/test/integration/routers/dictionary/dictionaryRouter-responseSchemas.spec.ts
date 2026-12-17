import { expect } from 'chai';
import { after, afterEach, before, beforeEach, describe, it } from 'mocha';
import supertest from 'supertest';

import { dictionaryResponseSchema, registerDictionaryResultSchema } from '../../../../src/schemasExports.js';
import { dictionarySportsData } from '../../../fixtures/dictionarySchemasTestData.js';
import { assertMatchesSchema } from '../../assertions.js';
import { createLyricProvider, type LyricProvider } from '../../dependencies/lyricProvider.js';
import { createTestApp } from '../../dependencies/testServer.js';
import { getContainers } from '../../globalSetup.js';
import { VALID_CATEGORY_NAME, VALID_DICTIONARY_NAME, VALID_DICTIONARY_VERSION } from './fixtures.js';

/**
 * These tests check that the body of each successful JSON response of the dictionary routes matches the schema
 * published for it at `@overture-stack/lyric/schemas`.
 */
describe('Integration - Dictionary Router - Response schemas', () => {
	let app: supertest.Agent;
	let lyricProvider: LyricProvider;

	before(async () => {
		lyricProvider = await createLyricProvider(getContainers().providerConfig);
		app = createTestApp(lyricProvider.routers.dictionary);
	});

	beforeEach(async () => {
		const schemaServiceResponse = await fetch(`${getContainers().providerConfig.schemaService.url}/dictionaries`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				name: VALID_DICTIONARY_NAME,
				version: VALID_DICTIONARY_VERSION,
				schemas: dictionarySportsData,
			}),
		});
		expect(schemaServiceResponse.status).to.equal(200);
	});

	afterEach(async () => {
		await getContainers().resetDatabases();
	});

	after(async () => {
		await lyricProvider.shutdown();
	});

	const registerDictionary = () =>
		app.post('/register').send({
			categoryName: VALID_CATEGORY_NAME,
			dictionaryName: VALID_DICTIONARY_NAME,
			dictionaryVersion: VALID_DICTIONARY_VERSION,
		});

	it('POST /register responds with a RegisterDictionaryResult', async () => {
		const response = await registerDictionary();

		expect(response.status).to.equal(200);
		assertMatchesSchema(registerDictionaryResultSchema, response.body);
	});

	it('GET /category/:categoryId responds with the dictionary as lectern defines it', async () => {
		const { body } = await registerDictionary();

		const response = await app.get(`/category/${body.categoryId}`);

		expect(response.status).to.equal(200);
		const result = dictionaryResponseSchema.safeParse(response.body);
		expect(result.success, JSON.stringify(result.error?.issues)).to.be.true;
	});

	it('GET /category/:categoryId refuses a category ID that is neither a number nor an alias', async () => {
		const response = await app.get('/category/a%20b');

		expect(response.status).to.equal(400);
	});
});
