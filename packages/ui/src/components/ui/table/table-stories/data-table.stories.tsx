import type { Meta, StoryObj } from '@storybook/react';

import { DataTable, DataTableColumnDef } from '../DataTable';
import { SUBMISSION_STATUS } from '../utils/types';

// Mock data
interface Submission {
	submissionId: number;
	createdAt: string;
	createdBy: string;
	updatedAt: string;
	updatedBy: string;
	studyName: string;
	status: string;
}

const mockSubmissions: Submission[] = [
	{
		submissionId: 32,
		createdAt: '2026-10-01T09:00:00Z',
		createdBy: 'alice@example.com',
		updatedAt: '2026-10-05T14:30:00Z',
		updatedBy: 'bob@example.com',
		studyName: 'PRISM Cohort A',
		status: SUBMISSION_STATUS.IN_PROGRESS,
	},
	{
		submissionId: 33,
		createdAt: '2026-10-08T11:15:00Z',
		createdBy: 'carol@example.com',
		updatedAt: '2026-10-09T08:45:00Z',
		updatedBy: 'carol@example.com',
		studyName: 'BRCA Follow-up',
		status: SUBMISSION_STATUS.COMMITED,
	},
	{
		submissionId: 34,
		createdAt: '2026-10-12T16:00:00Z',
		createdBy: 'dave@example.com',
		updatedAt: '2026-10-15T10:00:00Z',
		updatedBy: 'eve@example.com',
		studyName: 'Lung Cancer Registry',
		status: SUBMISSION_STATUS.COMMITED,
	},
];

const submissionColumns: DataTableColumnDef<Submission>[] = [
	{
		accessorKey: 'submissionId',
		header: 'Submission ID',
		enableSorting: false,
		enableMultiSort: false,
		enableColumnFilter: false,
		cell: (value) => (
			<a href={`/submissions/${value}`} className="text-[#054A74] hover:underline font-medium">
				{String(value)}
			</a>
		),
	},
	{
		accessorKey: 'createdAt',
		header: 'Created On',
	},
	{
		accessorKey: 'createdBy',
		header: 'Created By',
		enableSorting: false,
	},
	{
		accessorKey: 'updatedAt',
		header: 'Updated At',
		enableSorting: true,
	},
	{
		accessorKey: 'updatedBy',
		header: 'Updated By',
		enableSorting: false,
	},
	{
		accessorKey: 'studyName',
		header: 'Study Name',
	},
	{
		accessorKey: 'status',
		header: 'Status',
		filterOptions: [SUBMISSION_STATUS.IN_PROGRESS, SUBMISSION_STATUS.COMMITED],
	},
];

const meta: Meta = {
	title: 'Components/DataTable',
	tags: ['autodocs'],
	parameters: {
		layout: 'padded',
	},
};

export default meta;

type Story = StoryObj;

/** Same columns but with an empty dataset – useful for testing the empty state. */
export const EmptySubmissions: Story = {
	render: () => <DataTable<Submission> columns={submissionColumns} data={[]} />,
};

/**
 * Demonstrates onSortingChange / onColumnFiltersChange callbacks.
 * Open the Storybook Actions panel to see events fire.
 */
export const SubmissionView: Story = {
	render: () => (
		<DataTable<Submission>
			columns={submissionColumns}
			data={mockSubmissions}
			manualSorting
			onSortingChange={(sorting) => console.log('[DataTable] sortingChange', sorting)}
			onColumnFiltersChange={(filters) => console.log('[DataTable] columnFiltersChange', filters)}
		/>
	),
};

// Minimal example with a different data shape
interface Study {
	id: number;
	name: string;
	phase: string;
	enrolledCount: number;
}

const studyData: Study[] = [
	{ id: 1, name: 'PRISM Cohort A', phase: 'Phase II', enrolledCount: 240 },
	{ id: 2, name: 'BRCA Follow-up', phase: 'Phase III', enrolledCount: 180 },
	{ id: 3, name: 'Lung Cancer Registry', phase: 'Observational', enrolledCount: 512 },
];

const studyColumns: DataTableColumnDef<Study>[] = [
	{ accessorKey: 'id', header: 'Study ID', enableSorting: false },
	{ accessorKey: 'name', header: 'Study Name' },
	{
		accessorKey: 'phase',
		header: 'Phase',
		filterOptions: ['Phase I', 'Phase II', 'Phase III', 'Observational'],
	},
	{
		accessorKey: 'enrolledCount',
		header: 'Enrolled',
		cell: (value) => <span className="font-mono">{Number(value).toLocaleString()}</span>,
	},
];

/** Completely different TData shape – shows generic flexibility. */
export const StudyView: Story = {
	render: () => <DataTable<Study> columns={studyColumns} data={studyData} />,
};
