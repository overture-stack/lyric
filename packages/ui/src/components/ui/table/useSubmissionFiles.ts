import { useState } from 'react';

import { FILE_ACTION, FileActionType } from './utils/types.js';

export type UseSubmissionFilesReturn = {
	files: FileActionType[];
	addFiles: (fileList: FileList | null) => void;
	onFileActionsChange: (files: FileActionType[]) => void;
};

/**
 * Manages locally staged files for a `SubmissionTable`.
 *
 * Handles adding files from a file input or drag-and-drop, and keeps state
 * in sync when the table removes a file or updates a file's selected entity.
 *
 * @example
 * const { files, addFiles, onFileActionsChange } = useSubmissionFiles();
 *
 * return (
 *   <>
 *     <SubmissionTable
 *       fileActions={files}
 *       onFileActionsChange={onFileActionsChange}
 *       handlers={...}
 *     />
 *     <input type="file" onChange={(e) => addFiles(e.target.files)} />
 *   </>
 * );
 */
export function useSubmissionFiles(): UseSubmissionFilesReturn {
	const [files, setFiles] = useState<FileActionType[]>([]);

	const addFiles = (fileList: FileList | null) => {
		if (!fileList || fileList.length === 0) {
			return;
		}
		setFiles((prev) => [
			...prev,
			...Array.from(fileList).map((file) => ({
				id: crypto.randomUUID(),
				fileName: file.name,
				action: FILE_ACTION.UPLOAD,
				selectedEntity: '',
				file,
			})),
		]);
	};

	return { files, addFiles, onFileActionsChange: setFiles };
}
