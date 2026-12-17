import { expect } from 'chai';
import { after, afterEach, before, beforeEach, describe, it } from 'mocha';
import supertest from 'supertest';

import {
	categoryDetailsResponseSchema,
	categoryListResponseSchema,
	categorySummarySchema,
} from '../../../../src/schemasExports.js';
import { dictionarySportsData } from '../../../fixtures/dictionarySchemasTestData.js';
import { assertMatchesSchema } from '../../assertions.js';
import { createLyricProvider, type LyricProvider } from '../../dependencies/lyricProvider.js';
import { createTestApp } from '../../dependencies/testServer.js';
import { getContainers } from '../../globalSetup.js';

/**
 * These tests check that the body of each successful response of the category routes matches the schema published
 * for it at `@overture-stack/lyric/schemas`.
 */
describe('Integration - Category Router - Response schemas', () => {
	let app: supertest.Agent;
	let lyricProvider: LyricProvider;
	let categoryId: number;

	before(async () => {
		lyricProvider = await createLyricProvider(getContainers().providerConfig);
		app = createTestApp(lyricProvider.routers.category);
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
		});
		categoryId = category.id;
	});

	afterEach(async () => {
		await getContainers().resetDatabases();
	});

	after(async () => {
		await lyricProvider.shutdown();
	});

	it('GET / responds with a list of CategorySummary', async () => {
		const response = await app.get('/');

		expect(response.status).to.equal(200);
		expect(categoryListResponseSchema.safeParse(response.body).success).to.be.true;
		for (const category of response.body) {
			assertMatchesSchema(categorySummarySchema, category);
		}
	});

	it('GET /:categoryId responds with a CategoryDetailsResponse', async () => {
		const response = await app.get(`/${categoryId}`);

		expect(response.status).to.equal(200);
		assertMatchesSchema(categoryDetailsResponseSchema, response.body);
	});

	it('PUT /:categoryId/alias responds with a CategorySummary', async () => {
		const response = await app.put(`/${categoryId}/alias`).send({ alias: 'sports' });

		expect(response.status).to.equal(200);
		assertMatchesSchema(categorySummarySchema, response.body);
	});

	it('DELETE /:categoryId/alias responds with a CategorySummary', async () => {
		await app.put(`/${categoryId}/alias`).send({ alias: 'sports' });

		const response = await app.delete(`/${categoryId}/alias`);

		expect(response.status).to.equal(200);
		assertMatchesSchema(categorySummarySchema, response.body);
	});
});
