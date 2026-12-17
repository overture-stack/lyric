import { expect } from 'chai';
import { after, afterEach, before, beforeEach, describe, it } from 'mocha';
import supertest from 'supertest';
import type { AnyZodObject } from 'zod';

import {
	commitSubmissionResultSchema,
	deleteSubmissionResultSchema,
	deleteSubmittedDataResultSchema,
	submissionDetailsResponseSchema,
	submissionErrorFieldReasonCountSchema,
	submissionErrorsSummarySchema,
	submissionsByCategoryResponseSchema,
	submissionSummaryResponseSchema,
	submitDataResultSchema,
	submitFileResultSchema,
} from '../../../../src/schemasExports.js';
import submissionProcessorFactory from '../../../../src/services/submission/submissionProcessor.js';
import { SUBMISSION_STATUS } from '../../../../src/utils/types.js';
import type { WorkerFunctions } from '../../../../src/workers/types.js';
import { createTsvFileContent } from '../../../fixtures/createTsvContent.js';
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
 * These tests check that the body of each successful response of the submission routes matches the schema published
 * for it at `@overture-stack/lyric/schemas`.
 *
 * Background work started by a request (staging, validation and commit jobs) is tracked and awaited by each test.
 */
describe('Integration - Submission Router - Response schemas', () => {
	let app: supertest.Agent;
	let lyricProvider: LyricProvider;
	let categoryId: number;

	let originalCreate: typeof submissionProcessorFactory.create;
	let originalDataValidation: WorkerFunctions['dataValidation'];
	let originalCommitSubmission: WorkerFunctions['commitSubmission'];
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

	const submitSports = async (sports: { sport_id: string; name: string }[]): Promise<supertest.Response> => {
		const response = await app
			.post(`/category/${categoryId}/data?entityName=sport&organization=${ORGANIZATION}`)
			.send(sports);
		await waitForPendingWork();
		return response;
	};

	const getSubmissionId = (response: supertest.Response): number => {
		const submissionId: unknown = response.body.submissionId;
		if (typeof submissionId !== 'number') {
			throw new Error(`Response has no submissionId: ${JSON.stringify(response.body)}`);
		}
		return submissionId;
	};

	before(async () => {
		originalCreate = submissionProcessorFactory.create;
		submissionProcessorFactory.create = (dependencies) => {
			const processor = originalCreate(dependencies);
			const originalInsertRecords = processor.processInsertRecordsAsync;
			const originalEditRecords = processor.processEditRecordsAsync;
			const originalAddFiles = processor.addFilesToSubmissionAsync;
			processor.processInsertRecordsAsync = (...args) => trackPendingWork(originalInsertRecords(...args));
			processor.processEditRecordsAsync = (...args) => trackPendingWork(originalEditRecords(...args));
			processor.addFilesToSubmissionAsync = (...args) => trackPendingWork(originalAddFiles(...args));
			return processor;
		};

		lyricProvider = await createLyricProvider(getContainers().providerConfig);
		app = createTestApp(lyricProvider.routers.submission);

		const workerPool = lyricProvider.configs.workerPool;
		originalDataValidation = workerPool.dataValidation;
		originalCommitSubmission = workerPool.commitSubmission;
		workerPool.dataValidation = (input) => trackPendingWork(originalDataValidation(input));
		workerPool.commitSubmission = (input) => trackPendingWork(originalCommitSubmission(input));
	});

	beforeEach(async () => {
		pendingWork = [];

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

		await lyricProvider.repositories.submittedData.save({
			data: { sport_id: '1', name: 'Soccer' },
			dictionaryCategoryId: categoryId,
			entityName: 'sport',
			isValid: true,
			organization: ORGANIZATION,
			originalSchemaId: dictionary.id,
			systemId: 'SPORT1',
		});
	});

	afterEach(async () => {
		await waitForPendingWork();
		await getContainers().resetDatabases();
	});

	after(async () => {
		submissionProcessorFactory.create = originalCreate;
		lyricProvider.configs.workerPool.dataValidation = originalDataValidation;
		lyricProvider.configs.workerPool.commitSubmission = originalCommitSubmission;
		await lyricProvider.shutdown();
	});

	it('POST /category/:categoryId/data responds with a SubmitDataResult', async () => {
		const response = await submitSports([{ sport_id: '2', name: 'Hockey' }]);

		expect(response.status).to.equal(200);
		expectToMatchSchema(submitDataResultSchema, response.body);
	});

	it('POST /category/:categoryId/files responds with a SubmitFileResult', async () => {
		const response = await app
			.post(`/category/${categoryId}/files?organization=${ORGANIZATION}`)
			.attach('files', createTsvFileContent(['sport_id', 'name'], [['2', 'Hockey']]), 'sport.tsv');
		await waitForPendingWork();

		expect(response.status).to.equal(200);
		expectToMatchSchema(submitFileResultSchema, response.body);
	});

	it('PUT /category/:categoryId/data responds with a SubmitDataResult', async () => {
		const response = await app
			.put(`/category/${categoryId}/data?entityName=sport&organization=${ORGANIZATION}`)
			.send([{ systemId: 'SPORT1', sport_id: '1', name: 'Football' }]);
		await waitForPendingWork();

		expect(response.status).to.equal(200);
		expectToMatchSchema(submitDataResultSchema, response.body);
	});

	it('DELETE /category/:categoryId/data/:systemId responds with a DeleteSubmittedDataResult', async () => {
		const response = await app.delete(`/category/${categoryId}/data/SPORT1`);
		await waitForPendingWork();

		expect(response.status).to.equal(200);
		expectToMatchSchema(deleteSubmittedDataResultSchema, response.body);
		expect(response.body.submissionId).to.be.a('number');
	});

	it('GET /:submissionId responds with a SubmissionSummaryResponse', async () => {
		const submissionId = getSubmissionId(await submitSports([{ sport_id: '2', name: 'Hockey' }]));

		const response = await app.get(`/${submissionId}`);

		expect(response.status).to.equal(200);
		expectToMatchSchema(submissionSummaryResponseSchema, response.body);
	});

	it('GET /category/:categoryId responds with a page of SubmissionSummaryResponse', async () => {
		await submitSports([{ sport_id: '2', name: 'Hockey' }]);

		const response = await app.get(`/category/${categoryId}`);

		expect(response.status).to.equal(200);
		expect(response.body.records).to.have.length(1);
		expectToMatchSchema(submissionsByCategoryResponseSchema, response.body);
	});

	it('GET /category/:categoryId/organization/:organization responds with a SubmissionSummaryResponse', async () => {
		await submitSports([{ sport_id: '2', name: 'Hockey' }]);

		const response = await app.get(`/category/${categoryId}/organization/${ORGANIZATION}`);

		expect(response.status).to.equal(200);
		expectToMatchSchema(submissionSummaryResponseSchema, response.body);
	});

	it('GET /:submissionId/data responds with a page of SubmissionRecordResponse', async () => {
		const submissionId = getSubmissionId(await submitSports([{ sport_id: '2', name: 'Hockey' }]));
		await app.delete(`/category/${categoryId}/data/SPORT1`);
		await waitForPendingWork();

		const response = await app.get(`/${submissionId}/data`);

		expect(response.status).to.equal(200);
		expect(response.body.records).to.have.length(2);
		expectToMatchSchema(submissionDetailsResponseSchema, response.body);
	});

	it('GET /:submissionId/errors/summary responds with a SubmissionErrorsSummary', async () => {
		const uploadResponse = await app
			.post(`/category/${categoryId}/files?organization=${ORGANIZATION}`)
			.attach('files', createTsvFileContent(['sport_id', 'name'], [['2', '']]), 'sport.tsv');
		await waitForPendingWork();
		const submissionId = getSubmissionId(uploadResponse);
		const [file] = await lyricProvider.repositories.submissionFiles.getBySubmissionId(submissionId);
		if (!file) {
			throw new Error(`Submission '${submissionId}' has no file`);
		}

		const response = await app.get(`/${submissionId}/errors/summary?fileId=${file.id}`);

		expect(response.status).to.equal(200);
		expectToMatchSchema(submissionErrorsSummarySchema, response.body);
		expect(response.body.errorsByFieldAndReason).to.not.be.empty;
		for (const errorGroup of response.body.errorsByFieldAndReason) {
			expectToMatchSchema(submissionErrorFieldReasonCountSchema, errorGroup);
		}
	});

	it('DELETE /:submissionId/data responds with a SubmitDataResult', async () => {
		const submissionId = getSubmissionId(await submitSports([{ sport_id: '2', name: 'Hockey' }]));
		const [file] = await lyricProvider.repositories.submissionFiles.getBySubmissionId(submissionId);
		if (!file) {
			throw new Error(`Submission '${submissionId}' has no file`);
		}

		const response = await app.delete(`/${submissionId}/data?fileId=${file.id}`);
		await waitForPendingWork();

		expect(response.status).to.equal(200);
		expectToMatchSchema(submitDataResultSchema, response.body);
	});

	it('DELETE /:submissionId responds with a DeleteSubmissionResult', async () => {
		const submissionId = getSubmissionId(await submitSports([{ sport_id: '2', name: 'Hockey' }]));

		const response = await app.delete(`/${submissionId}`);

		expect(response.status).to.equal(200);
		expectToMatchSchema(deleteSubmissionResultSchema, response.body);
	});

	it('POST /category/:categoryId/commit/:submissionId responds with a CommitSubmissionResult', async () => {
		const submissionId = getSubmissionId(await submitSports([{ sport_id: '2', name: 'Hockey' }]));
		const submission = await lyricProvider.repositories.submission.getSubmissionById(submissionId);
		expect(submission?.status).to.equal(SUBMISSION_STATUS.VALID);

		const response = await app.post(`/category/${categoryId}/commit/${submissionId}`);
		await waitForPendingWork();

		expect(response.status).to.equal(200);
		expectToMatchSchema(commitSubmissionResultSchema, response.body);
	});
});
