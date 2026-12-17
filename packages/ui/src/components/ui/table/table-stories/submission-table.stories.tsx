import { Meta, StoryObj } from '@storybook/react';

import { Button } from '../../button.js';
import { Dropzone } from '../../dropzone/dropzone.js';
import { SubmissionTable } from '../SubmissionTable.js';
import { useSubmissionFiles } from '../useSubmissionFiles.js';
import { testDictionary, validatedResponse } from '../utils/mock.js';

const meta: Meta<typeof SubmissionTable> = {
	title: 'Components/SubmissionTable',
	component: SubmissionTable,
	tags: ['autodocs'],
};
export default meta;

type Story = StoryObj<typeof SubmissionTable>;

export const NewSubmissionControlled: Story = {
	render: () => {
		const { files, addFiles, onFileActionsChange } = useSubmissionFiles();

		const deleteHandler = (id: number | string) => {
			// Only called for remote files. Local file removal is handled by onFileActionsChange.
			console.log('DELETE---', id);
		};
		const downloadFileHandler = (id: number | string) => {
			console.log('DOWNLOAD---', id);
		};
		const downloadErrorFileHandler = (id: number | string) => {
			console.log('DOWNLOAD-ERROR---', id);
		};

		return (
			<div className="flex flex-col gap-4">
				<SubmissionTable
					dictionary={testDictionary}
					fileActions={files}
					onFileActionsChange={onFileActionsChange}
					handlers={{
						deleteHandler,
						downloadFileHandler,
						downloadErrorFileHandler,
					}}
				/>
				<Dropzone
					buttonText="Add Files"
					instructionsText="Drag and drop files here, or"
					accept={{
						'image/*': [],
						'application/pdf': ['.pdf'],
						'text/plain': ['.txt'],
						'text/csv': ['.csv'],
						'text/tab-separated-values': ['.tsv'],
					}}
					onDrop={(acceptedFiles) => addFiles(acceptedFiles)}
				/>
				<div className="w-30">
					<Button onClick={() => console.log('validate---', files)}>Validate</Button>
				</div>
			</div>
		);
	},
};

export const WithExistingSubmissionControlled: Story = {
	render: () => {
		const { files, addFiles, onFileActionsChange } = useSubmissionFiles();

		const deleteHandler = (id: number | string) => {
			// Only called for remote files. Local file removal is handled by onFileActionsChange.
			console.log('DELETE---', id);
		};
		const downloadFileHandler = (id: number | string) => {
			console.log('DOWNLOAD---', id);
		};
		const downloadErrorFileHandler = (id: number | string) => {
			console.log('DOWNLOAD-ERROR---', id);
		};

		return (
			<div className="flex flex-col gap-4">
				<SubmissionTable
					dictionary={testDictionary}
					submissionResponse={validatedResponse}
					fileActions={files}
					onFileActionsChange={onFileActionsChange}
					handlers={{
						deleteHandler,
						downloadFileHandler,
						downloadErrorFileHandler,
					}}
				/>
				<Dropzone
					buttonText="Add Files"
					instructionsText="Drag and drop files here, or"
					accept={{
						'image/*': [],
						'application/pdf': ['.pdf'],
						'text/plain': ['.txt'],
						'text/csv': ['.csv'],
						'text/tab-separated-values': ['.tsv'],
					}}
					onDrop={(acceptedFiles) => addFiles(acceptedFiles)}
				/>
				<div className="w-30">
					<Button onClick={() => console.log('validate---', files)}>Validate</Button>
				</div>
			</div>
		);
	},
};
