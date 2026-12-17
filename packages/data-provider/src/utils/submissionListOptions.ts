import type { SortKey } from '../schemas/common.js';
import { isSubmissionStatus, parseSubmissionSort, type SubmissionSortField } from '../schemas/submission.js';
import { asArray } from './formatUtils.js';
import { inProcessSubmissionStatus, openSubmissionStatus } from './submissionUtils.js';
import type { SubmissionListOptions } from './types.js';

/**
 * Sort order used when a request does not ask for one: newest Submissions first.
 */
export const DEFAULT_SUBMISSION_SORT: readonly SortKey<SubmissionSortField>[] = Object.freeze([
	Object.freeze({ direction: 'desc', field: 'createdAt' } as const),
]);

/**
 * Builds the options for listing the Submissions of a category from the query parameters of the list endpoint.
 * Expects values that already passed `submissionsByCategoryRequestSchema`: an invalid `sort` falls back to
 * `DEFAULT_SUBMISSION_SORT`, unknown statuses are dropped, and `onlyActive` replaces any `status` values.
 * @param query The list endpoint's query parameters, with `onlyActive` already converted to a boolean
 * @returns Filters and sort order to pass to the Submission service
 */
export const buildSubmissionListOptions = ({
	onlyActive,
	organization,
	sort,
	status,
	username,
}: {
	onlyActive: boolean;
	organization?: string | string[];
	sort?: string;
	status?: string | string[];
	username?: string;
}): SubmissionListOptions => ({
	filters: {
		organizations: asArray(organization ?? []),
		statuses: onlyActive
			? [...openSubmissionStatus, ...inProcessSubmissionStatus]
			: asArray(status ?? [])
					.map((value) => value.trim().toUpperCase())
					.filter(isSubmissionStatus),
		username,
	},
	sort: (sort ? parseSubmissionSort(sort) : undefined) ?? [...DEFAULT_SUBMISSION_SORT],
});
