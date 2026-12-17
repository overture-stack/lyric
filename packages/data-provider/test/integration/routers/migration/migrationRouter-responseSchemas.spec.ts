import { expect } from 'chai';
import { after, afterEach, before, beforeEach, describe, it } from 'mocha';
import supertest from 'supertest';

import {
	migrationAuditRecordSchema,
	migrationRecordsResponseSchema,
	migrationsByCategoryResponseSchema,
	migrationSummaryResponseSchema,
} from '../../../../src/schemasExports.js';
import { dictionarySportsData, updatedSportSchema } from '../../../fixtures/dictionarySchemasTestData.js';
import { assertExists, assertMatchesSchema } from '../../assertions.js';
import { createLyricProvider, type LyricProvider } from '../../dependencies/lyricProvider.js';
import { createTestApp } from '../../dependencies/testServer.js';
import { getContainers } from '../../globalSetup.js';
import { delay } from '../../utils.js';
import {
	NEW_DICTIONARY_VERSION,
	ORGANIZATION,
	VALID_CATEGORY_NAME,
	VALID_DICTIONARY_NAME,
	VALID_DICTIONARY_VERSION,
} from '../dictionary/fixtures.js';

/**
 * These tests check that the body of each successful response of the migration routes matches the schema published
 * for it at `@overture-stack/lyric/schemas`. Each test runs a migration that leaves one submitted record invalid, so
 * the migration has an audit record.
 */
describe('Integration - Migration Router - Response schemas', () => {
	let appDictionary: supertest.Agent;
	let appMigration: supertest.Agent;
	let lyricProvider: LyricProvider;
	let categoryId: number;
	let migrationId: number;

	const seedDictionaryInSchemaService = async (version: string, schemas: typeof dictionarySportsData) => {
		const response = await fetch(`${getContainers().providerConfig.schemaService.url}/dictionaries`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ name: VALID_DICTIONARY_NAME, version, schemas }),
		});
		expect(response.status).to.equal(200);
	};

	const registerDictionary = (dictionaryVersion: string) =>
		appDictionary.post('/register').send({
			categoryName: VALID_CATEGORY_NAME,
			dictionaryName: VALID_DICTIONARY_NAME,
			dictionaryVersion,
		});

	before(async () => {
		lyricProvider = await createLyricProvider({
			...getContainers().providerConfig,
			features: { audit: { enabled: true }, recordHierarchy: { pluralizeSchemasName: false } },
		});
		appDictionary = createTestApp(lyricProvider.routers.dictionary);
		appMigration = createTestApp(lyricProvider.routers.migration);
	});

	beforeEach(async () => {
		await seedDictionaryInSchemaService(VALID_DICTIONARY_VERSION, dictionarySportsData);
		await seedDictionaryInSchemaService(NEW_DICTIONARY_VERSION, updatedSportSchema);

		expect((await registerDictionary(VALID_DICTIONARY_VERSION)).status).to.equal(200);
		const category = await lyricProvider.repositories.category.getCategoryByName(VALID_CATEGORY_NAME);
		assertExists(category);
		categoryId = category.id;
		const sourceDictionary = await lyricProvider.repositories.dictionary.getDictionary(
			VALID_DICTIONARY_NAME,
			VALID_DICTIONARY_VERSION,
		);
		assertExists(sourceDictionary);

		// Missing the field the new dictionary requires, so the migration leaves it invalid
		await lyricProvider.repositories.submittedData.save({
			data: { sport_id: '1', name: 'Soccer' },
			dictionaryCategoryId: categoryId,
			entityName: 'sport',
			isValid: true,
			lastValidSchemaId: sourceDictionary.id,
			organization: ORGANIZATION,
			originalSchemaId: sourceDictionary.id,
			systemId: 'SPORT-1',
			createdBy: 'test',
			updatedBy: 'test',
		});

		const migrationTrigger = await registerDictionary(NEW_DICTIONARY_VERSION);
		expect(migrationTrigger.status).to.equal(200);
		migrationId = migrationTrigger.body.migrationId;

		let migration = await appMigration.get(`/${migrationId}`);
		for (let attempt = 0; migration.body.status === 'IN_PROGRESS' && attempt < 20; attempt += 1) {
			await delay(300);
			migration = await appMigration.get(`/${migrationId}`);
		}
		expect(migration.body.status).to.equal('COMPLETED');
	});

	afterEach(async () => {
		await getContainers().resetDatabases();
	});

	after(async () => {
		await lyricProvider.shutdown();
	});

	it('GET /:migrationId responds with a MigrationSummaryResponse', async () => {
		const response = await appMigration.get(`/${migrationId}`);

		expect(response.status).to.equal(200);
		assertMatchesSchema(migrationSummaryResponseSchema, response.body);
	});

	it('GET /category/:categoryId responds with a page of MigrationSummaryResponse', async () => {
		const response = await appMigration.get(`/category/${categoryId}`);

		expect(response.status).to.equal(200);
		assertMatchesSchema(migrationsByCategoryResponseSchema, response.body);
		for (const migration of response.body.records) {
			assertMatchesSchema(migrationSummaryResponseSchema, migration);
		}
	});

	it('GET /:migrationId/records responds with a page of MigrationAuditRecord', async () => {
		const response = await appMigration.get(`/${migrationId}/records`);

		expect(response.status).to.equal(200);
		expect(response.body.records).to.not.be.empty;
		assertMatchesSchema(migrationRecordsResponseSchema, response.body);
		for (const record of response.body.records) {
			assertMatchesSchema(migrationAuditRecordSchema, record);
		}
	});
});
