import { expect } from 'chai';
import { after, afterEach, before, beforeEach, describe, it } from 'mocha';
import supertest from 'supertest';

import { recordExistsResponseSchema } from '../../../../src/schemasExports.js';
import { dictionarySportsData } from '../../../fixtures/dictionarySchemasTestData.js';
import { assertMatchesSchema } from '../../assertions.js';
import { createLyricProvider, type LyricProvider } from '../../dependencies/lyricProvider.js';
import { createTestApp } from '../../dependencies/testServer.js';
import { getContainers } from '../../globalSetup.js';

const CATEGORY_ALIAS = 'sports-alias';
const ORGANIZATION = 'testOrg';

/**
 * These tests check that the body of the validation route's successful response matches the schema published for it
 * at `@overture-stack/lyric/schemas`.
 */
describe('Integration - Validation Router - Response schemas', () => {
	let app: supertest.Agent;
	let lyricProvider: LyricProvider;

	before(async () => {
		lyricProvider = await createLyricProvider({
			...getContainers().providerConfig,
			validator: [{ categoryId: CATEGORY_ALIAS, entityName: 'sport', fieldName: 'sport_id' }],
		});
		app = createTestApp(lyricProvider.routers.validator);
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
			alias: CATEGORY_ALIAS,
		});
		await lyricProvider.repositories.submittedData.save({
			data: { sport_id: '1', name: 'Soccer' },
			dictionaryCategoryId: category.id,
			entityName: 'sport',
			isValid: true,
			organization: ORGANIZATION,
			originalSchemaId: dictionary.id,
			systemId: 'SPORT1',
		});
	});

	afterEach(async () => {
		await getContainers().resetDatabases();
	});

	after(async () => {
		await lyricProvider.shutdown();
	});

	it('GET /category/:categoryId/entity/:entityName/exists responds with a RecordExistsResponse', async () => {
		const response = await app.get(
			`/category/${CATEGORY_ALIAS}/entity/sport/exists?organization=${ORGANIZATION}&value=1`,
		);

		expect(response.status).to.equal(200);
		assertMatchesSchema(recordExistsResponseSchema, response.body);
	});
});
