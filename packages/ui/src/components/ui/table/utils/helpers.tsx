import { CircleCheck, TriangleAlert } from 'lucide-react';
import { ReactNode } from 'react';

import { SchemasDictionary, SubmissionSummaryResponse } from '@overture-stack/lyric';

import DisplayRowAction from '../components/DisplayRowAction.js';
import DisplayRowStatus from '../components/DisplayRowStatus.js';
import EntitySelectBox from '../components/EntitySelectBox.js';
import { ApiHandlers, FileActionType, UploadSubmission } from './types.js';

export type UploadTableRow = UploadSubmission & { action: string | ReactNode; expanded?: UploadTableRow[] };

/**
 * Derives a UI validation status for a locally-staged file before it is submitted.
 *
 * Rules (evaluated in order):
 * 1. The file extension must be `.tsv` or `.csv`.
 * 2. The file name stem (without extension) must case-insensitively match at least one
 *    entity name in `dictionary.schemas`, OR the developer must have explicitly picked
 *    an entity via the entity selector (`selectedEntity`).
 * Any other combination is considered invalid.
 */
export const getFileValidationStatus = (
	fileName: string,
	selectedEntity: string | undefined,
	dictionary: SchemasDictionary,
): ReactNode => {
	const extension = fileName.split('.').pop()?.toLowerCase() ?? '';

	if (extension !== 'tsv' && extension !== 'csv') {
		return (
			<div className="flex gap-2 items-center">
				<TriangleAlert size={15} className="text-red-500" />
				<p>{'Invalid file type'}</p>
			</div>
		);
	}

	const nameStem = fileName.substring(0, fileName.lastIndexOf('.'));
	const matchesEntity = dictionary.schemas.some((schema) => schema.name.toLowerCase() === nameStem.toLowerCase());

	if (matchesEntity || selectedEntity) {
		return (
			<div className="flex gap-2 items-center">
				<CircleCheck size={15} className="text-green-500" />
				<p>{'Ready for submission'}</p>
			</div>
		);
	}

	return (
		<div className="flex gap-2 items-center">
			<TriangleAlert size={15} className="text-red-500" />
			<p>{'No matching entity'}</p>
		</div>
	);
};

/**
 * Transforms incoming data into a format usable by react table.
 * Accommodates both new submissions and in-progress submissions.
 *
 * @param dictionary - Dictionary the submissionData is associated to.
 * @param fileActions - Locally staged file actions.
 * @param apiHandlers - Handlers for row-level actions.
 * @param onFileActionsChange - Called with the updated file list when a locally staged file is removed.
 * @param submissionData - Incoming submission summary from the API. NOTE: Likely to change based on new lyric API changes.
 */
export const transformDataToTableFormat = (
	dictionary: SchemasDictionary,
	fileActions: FileActionType[],
	apiHandlers: ApiHandlers,
	onFileActionsChange: (files: FileActionType[]) => void,
	submissionData?: SubmissionSummaryResponse,
): UploadTableRow[] => {
	const transformedActions = fileActions.map((currentAction) => {
		const nameStem = currentAction.fileName.substring(0, currentAction.fileName.lastIndexOf('.'));
		const autoMatchedEntity = dictionary.schemas
			.find((schema) => schema.name.toLowerCase() === nameStem.toLowerCase())
			?.name.toLowerCase();
		const resolvedEntity = currentAction.selectedEntity || autoMatchedEntity;

		return {
			file: currentAction.fileName,
			entity: EntitySelectBox({
				dictionary,
				disabled: false,
				defaultValue: resolvedEntity,
				onValueChange: (value: string) =>
					onFileActionsChange(
						fileActions.map((localFile) =>
							localFile.id === currentAction.id ? { ...localFile, selectedEntity: value } : localFile,
						),
					),
			}),
			record: 0, // TODO: need a way to read rows in UI
			status: getFileValidationStatus(currentAction.fileName, resolvedEntity, dictionary),
			action: DisplayRowAction(currentAction.fileName, 'VALIDATING', false, {
				...apiHandlers,
				deleteHandler: () => onFileActionsChange(fileActions.filter((f) => f.id !== currentAction.id)),
			}),
		};
	});

	if (submissionData === undefined) {
		return transformedActions;
	}

	const inserts = submissionData.data.inserts;
	if (!inserts) {
		return [];
	}
	const disabled = submissionData.status === 'COMMITTING' || submissionData.status === 'VALIDATING';

	const transformedSubmissionData = Object.entries(inserts).flatMap(([key, summaries]) =>
		summaries.map((summary) => ({
			file: summary.batchName,
			entity: key,
			record: summary.recordsCount,
			status: DisplayRowStatus(submissionData.status, summary.errors), //TODO: Dynamicly change this action based of commit.action. API should return the error for this row, and display here
			action: DisplayRowAction(summary.batchName, submissionData.status, disabled, apiHandlers),
		})),
	);
	// Logic to map inserts errors to status
	return [...transformedActions, ...transformedSubmissionData];
};
