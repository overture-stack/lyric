import { expect } from 'chai';
import { after, afterEach, before, beforeEach, describe, it } from 'mocha';
import supertest from 'supertest';

import { auditDataResponseSchema, auditPaginatedResponseSchema } from '../../../../src/schemasExports.js';
import { dictionarySportsData } from '../../../fixtures/dictionarySchemasTestData.js';
import { createLyricProvider, type LyricProvider } from '../../dependencies/lyricProvider.js';
import { createTestApp } from '../../dependencies/testServer.js';
import { getContainers } from '../../globalSetup.js';

const ORGANIZATION = 'testOrg';

/**
 * These tests check that the body of the audit route's response matches the schema published for it at
 * `@overture-stack/lyric/schemas`.
 */
describe('Integration - Audit Router - Response schemas', () => {
	let app: supertest.Agent;
	let lyricProvider: LyricProvider;
	let categoryId: number;

	before(async () => {
		lyricProvider = await createLyricProvider({
			...getContainers().providerConfig,
			features: { audit: { enabled: true }, recordHierarchy: { pluralizeSchemasName: false } },
		});
		app = createTestApp(lyricProvider.routers.audit);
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

		const submissionId = await lyricProvider.repositories.submission.save({
			dictionaryCategoryId: categoryId,
			dictionaryId: dictionary.id,
			organization: ORGANIZATION,
			status: 'COMMITTED',
		});

		const saved = await lyricProvider.repositories.submittedData.save({
			data: { sport_id: '1', name: 'Soccer' },
			dictionaryCategoryId: categoryId,
			entityName: 'sport',
			isValid: true,
			organization: ORGANIZATION,
			originalSchemaId: dictionary.id,
			systemId: 'SPORT1',
		});
		const submittedDataId = Array.isArray(saved) ? saved[0]?.id : saved.id;
		if (submittedDataId === undefined) {
			throw new Error('Submitted data was not saved');
		}

		// An update with validation errors, then a deletion, whose audit record holds no errors
		await lyricProvider.repositories.submittedData.update({
			submittedDataId,
			data: { data: { sport_id: '1', name: 'Football' }, isValid: false, updatedBy: 'user1' },
			audit: {
				dataDiff: { old: { name: 'Soccer' }, new: { name: 'Football' } },
				errors: [{ reason: 'UNRECOGNIZED_FIELD', fieldName: 'nickname', fieldValue: 'Lions' }],
				isMigration: false,
				oldIsValid: true,
				submissionId,
			},
		});
		await lyricProvider.repositories.submittedData.deleteBySystemId({
			diff: { old: { sport_id: '1', name: 'Football' }, new: {} },
			submissionId,
			systemId: 'SPORT1',
			username: 'user1',
		});
	});

	afterEach(async () => {
		await getContainers().resetDatabases();
	});

	after(async () => {
		await lyricProvider.shutdown();
	});

	it('GET /category/:categoryId/organization/:organization responds with a page of AuditDataResponse', async () => {
		const response = await app.get(`/category/${categoryId}/organization/${ORGANIZATION}`);

		expect(response.status).to.equal(200);
		expect(response.body.records).to.have.length(2);
		const result = auditPaginatedResponseSchema.strict().safeParse(response.body);
		expect(result.success, JSON.stringify(result.error?.issues)).to.be.true;
		for (const record of response.body.records) {
			const recordResult = auditDataResponseSchema.strict().safeParse(record);
			expect(recordResult.success, JSON.stringify(recordResult.error?.issues)).to.be.true;
		}
	});

	it('leaves out errors when the audit record holds none, rather than sending null', async () => {
		const response = await app.get(`/category/${categoryId}/organization/${ORGANIZATION}`);

		const deletion = response.body.records.find((record: { event: string }) => record.event === 'DELETE');
		const update = response.body.records.find((record: { event: string }) => record.event === 'UPDATE');
		expect(deletion).to.not.have.property('errors');
		expect(update).to.have.property('errors').that.has.length(1);
	});
});
