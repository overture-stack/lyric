import type { Meta, StoryObj } from '@storybook/react';

import { DisplaySubmissionViewTable } from '../DisplaySubmissionsTable';
import { DisplaySubmissionViewProvider } from '../table-provider/SubmissionViewProvider';

const meta: Meta<typeof DisplaySubmissionViewTable> = {
	title: 'Components/DisplaySubmissionTable',
	component: DisplaySubmissionViewTable,
	tags: ['autodocs'],
};

export default meta;

type Story = StoryObj<typeof DisplaySubmissionViewTable>;

export const Default: Story = {
	render: () => {
		return (
			<DisplaySubmissionViewProvider staticSubmissions={}>
				<DisplaySubmissionViewTable />;
			</DisplaySubmissionViewProvider>
		);
	},
};
