import { expect } from 'chai';
import { after, afterEach, before, beforeEach, describe, it } from 'mocha';
import supertest from 'supertest';

import type { DataRecord } from '@overture-stack/lectern-client';

import submissionProcessorFactory from '../../../../src/services/submission/submissionProcessor.js';
import { SUBMISSION_STATUS } from '../../../../src/utils/types.js';
import type { WorkerFunctions } from '../../../../src/workers/types.js';
import { dictionarySportsData } from '../../../fixtures/dictionarySchemasTestData.js';
import { createLyricProvider, type LyricProvider } from '../../dependencies/lyricProvider.js';
import { createTestApp } from '../../dependencies/testServer.js';
import { getContainers } from '../../globalSetup.js';

const ORGANIZATION = 'testOrg';

/**
 * These tests check that records related by a dictionary foreign key are only found in the category of the record
 * they relate to. Two categories share one dictionary and one organization, and a `team` in each category references
 * the same `sport_id` as the `sport` in the first category:
 * - deleting the sport stages a DELETE for the team in its own category only
 * - changing the sport's ID field stages an UPDATE for the team in its own category only
 * - the compound view of the sport nests the team in its own category only
 *
 * Validation jobs are not run, so the records left by staging can be inspected.
 */
describe('Integration - Foreign key relations are limited to the category', () => {
	let submissionApp: supertest.Agent;
	let submittedDataApp: supertest.Agent;
	let lyricProvider: LyricProvider;
	let workerPool: WorkerFunctions;
	let categoryId: number;
	let otherCategoryId: number;
	let dictionaryId: number;
	let submissionId: number;

	let originalCreate: typeof submissionProcessorFactory.create;
	let originalDataValidation: WorkerFunctions['dataValidation'];
	let pendingWork: Promise<unknown>[];

	const trackPendingWork = <Result>(promise: Promise<Result>): Promise<Result> => {
		pendingWork.push(promise);
		return promise;
	};

	const waitForPendingWork = async (): Promise<void> => {
		while (pendingWork.length > 0) {
			await Promise.allSettled(pendingWork.splice(0));
		}
	};

	const saveSubmittedData = (dictionaryCategoryId: number, entityName: string, systemId: string, data: DataRecord) =>
		lyricProvider.repositories.submittedData.save({
			data,
			dictionaryCategoryId,
			entityName,
			isValid: true,
			organization: ORGANIZATION,
			originalSchemaId: dictionaryId,
			systemId,
		});

	// The System IDs of the staged records, by action type and entity name
	const getStagedSystemIds = async (): Promise<string[]> =>
		(await lyricProvider.repositories.submissionRecords.getBySubmissionId(submissionId)).records
			.map(
				(record) =>
					`${record.actionType} ${record.entityName} ${'systemId' in record.data ? record.data.systemId : ''}`,
			)
			.sort();

	before(async () => {
		originalCreate = submissionProcessorFactory.create;
		submissionProcessorFactory.create = (dependencies) => {
			const processor = originalCreate(dependencies);
			// Edits are staged in the background; track them so tests can wait for them to finish
			const originalEditRecords = processor.processEditRecordsAsync;
			processor.processEditRecordsAsync = (...args) => trackPendingWork(originalEditRecords(...args));
			return processor;
		};

		lyricProvider = await createLyricProvider(getContainers().providerConfig);
		submissionApp = createTestApp(lyricProvider.routers.submission);
		submittedDataApp = createTestApp(lyricProvider.routers.submittedData);

		workerPool = lyricProvider.configs.workerPool;
		originalDataValidation = workerPool.dataValidation;
		workerPool.dataValidation = () => Promise.resolve();
	});

	beforeEach(async () => {
		pendingWork = [];

		const dictionary = await lyricProvider.repositories.dictionary.save({
			name: 'sports',
			version: '1.0.0',
			dictionary: dictionarySportsData,
		});
		dictionaryId = dictionary.id;

		const category = await lyricProvider.repositories.category.save({
			name: 'sports-category',
			activeDictionaryId: dictionary.id,
		});
		categoryId = category.id;

		const otherCategory = await lyricProvider.repositories.category.save({
			name: 'other-sports-category',
			activeDictionaryId: dictionary.id,
		});
		otherCategoryId = otherCategory.id;

		submissionId = await lyricProvider.repositories.submission.save({
			createdBy: '',
			dictionaryCategoryId: categoryId,
			dictionaryId,
			organization: ORGANIZATION,
			status: SUBMISSION_STATUS.OPEN,
		});

		await saveSubmittedData(categoryId, 'sport', 'SPORT1', { sport_id: '1', name: 'Soccer' });
		await saveSubmittedData(categoryId, 'team', 'TEAM1', { team_id: 'T1', sport_id: '1', name: 'Lions' });
		await saveSubmittedData(otherCategoryId, 'team', 'OTHERTEAM1', {
			team_id: 'T2',
			sport_id: '1',
			name: 'Tigers',
		});
	});

	afterEach(async () => {
		await waitForPendingWork();
		await getContainers().resetDatabases();
	});

	after(async () => {
		workerPool.dataValidation = originalDataValidation;
		submissionProcessorFactory.create = originalCreate;
		await lyricProvider.shutdown();
	});

	it('should stage the deletion of dependents in the same category only', async () => {
		const response = await submissionApp.delete(`/category/${categoryId}/data/SPORT1`);
		expect(response.status).to.equal(200);
		await waitForPendingWork();

		expect(await getStagedSystemIds()).to.eql(['DELETE sport SPORT1', 'DELETE team TEAM1']);
	});

	it('should stage updates of dependents in the same category only when an ID field changes', async () => {
		const response = await submissionApp
			.put(`/category/${categoryId}/data?entityName=sport&organization=${ORGANIZATION}`)
			.send([{ systemId: 'SPORT1', sport_id: '2', name: 'Soccer' }]);
		expect(response.status).to.equal(200);
		await waitForPendingWork();

		const stagedSystemIds = await getStagedSystemIds();
		expect(stagedSystemIds).to.include('UPDATE team TEAM1');
		expect(stagedSystemIds.filter((staged) => staged.endsWith('OTHERTEAM1'))).to.eql([]);
	});

	it('should nest related records in the same category only in the compound view of a record', async () => {
		const response = await submittedDataApp.get(`/category/${categoryId}/id/SPORT1?view=compound`);
		expect(response.status).to.equal(200);

		expect(response.body.data.team).to.eql([{ team_id: 'T1', sport_id: '1', name: 'Lions' }]);
	});

	it('should nest related records in the same category only in the compound view of a category', async () => {
		const response = await submittedDataApp.get(`/category/${categoryId}?view=compound`);
		expect(response.status).to.equal(200);
		const sport = response.body.records.find((record: { systemId: string }) => record.systemId === 'SPORT1');
		expect(sport.data.team).to.eql([{ team_id: 'T1', sport_id: '1', name: 'Lions' }]);

		// The other category has no sport, so its team has no parent to nest
		const otherCategoryResponse = await submittedDataApp.get(`/category/${otherCategoryId}?view=compound`);
		expect(otherCategoryResponse.status).to.equal(200);
		expect(otherCategoryResponse.body.records.map((record: { data: Record<string, unknown> }) => record.data)).to.eql([
			{ team_id: 'T2', sport_id: '1', name: 'Tigers' },
		]);
	});
});
