import * as _ from 'lodash-es';

import type { SubmissionWithDictionaryAndCategoryRepositoryRecord } from '../repository/activeSubmissionRepository.js';
import type {
	SubmissionRecordAggregate,
	SubmissionRecordWithEntityName,
} from '../repository/submissionRecordsRepository.js';
import type {
	SubmissionDataSummaryWithTotal,
	SubmissionFileSummary,
	SubmissionRecordResponse,
	SubmissionSummaryResponse,
} from '../schemas/submission.js';

/**
 * Shortened submission data with aggregate counts for each entity type.
 */
export type SubmissionSummary = SubmissionWithDictionaryAndCategoryRepositoryRecord & {
	data: SubmissionDataSummaryWithTotal;
};

// This function accepts a raw array of submission records from the database and builds a summary response.
export const buildDataSummary = (rows: SubmissionRecordAggregate[]): SubmissionDataSummaryWithTotal => {
	const inserts: Record<string, SubmissionFileSummary[]> = {};
	const updates: Record<string, SubmissionFileSummary[]> = {};
	const deletes: Record<string, SubmissionFileSummary[]> = {};
	let totalRecords = 0;
	let errors = 0;

	for (const row of rows) {
		const {
			actionType,
			entityName,
			totalRecords: rowTotalRecords,
			batchName,
			errors: rowErrors,
			fileId,
			isSystemGenerated,
		} = row;
		const summaryItem = {
			batchName: batchName ?? '',
			errors: rowErrors,
			fileId,
			isSystemGenerated,
			recordsCount: rowTotalRecords,
		};

		totalRecords += rowTotalRecords;
		errors += rowErrors;

		switch (actionType) {
			case 'INSERT': {
				const entitySummaries = inserts[entityName] ?? [];
				entitySummaries.push(summaryItem);
				inserts[entityName] = entitySummaries;
				break;
			}
			case 'UPDATE': {
				const entitySummaries = updates[entityName] ?? [];
				entitySummaries.push(summaryItem);
				updates[entityName] = entitySummaries;
				break;
			}
			case 'DELETE': {
				const entitySummaries = deletes[entityName] ?? [];
				entitySummaries.push(summaryItem);
				deletes[entityName] = entitySummaries;
				break;
			}
		}
	}

	return {
		inserts,
		updates,
		deletes,
		totalRecords,
		errors,
	};
};

/**
 * Utility to convert a raw Submission record to a Response type
 * @param {SubmissionSummary} submission
 * @returns {SubmissionSummaryResponse}
 */
export const createSubmissionSummaryResponse = (submission: SubmissionSummary): SubmissionSummaryResponse => {
	// Nested objects are copied field by field, so that fields added to the repository records are not sent
	return {
		id: submission.id,
		data: submission.data,
		dictionary: { name: submission.dictionary.name, version: submission.dictionary.version },
		dictionaryCategory: {
			id: submission.dictionaryCategory.id,
			name: submission.dictionaryCategory.name,
			...(submission.dictionaryCategory.alias !== undefined && { alias: submission.dictionaryCategory.alias }),
		},
		organization: submission.organization,
		status: submission.status,
		createdAt: _.toString(submission.createdAt?.toISOString()),
		createdBy: _.toString(submission.createdBy),
		updatedAt: _.toString(submission.updatedAt?.toISOString()),
		updatedBy: _.toString(submission.updatedBy),
	};
};

/**
 * Converts a submission record, as read from the database, to its form in API responses. Columns holding `null` are
 * left out of the result.
 */
export const createSubmissionRecordResponse = (record: SubmissionRecordWithEntityName): SubmissionRecordResponse => {
	return {
		id: record.id,
		fileId: record.fileId,
		entityName: record.entityName,
		actionType: record.actionType,
		state: record.state,
		data: record.data,
		errors: record.errors ?? undefined,
		lineNumber: record.lineNumber ?? undefined,
		parentRecordId: record.parentRecordId ?? undefined,
		appliedByChildren: record.appliedByChildren,
	};
};
