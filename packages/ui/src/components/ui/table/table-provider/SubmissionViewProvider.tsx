import { createContext } from 'react';

import { Submission } from '../utils/types';

export type SubmissionViewDataContextType = {
	submissions: Array<Submission>;
	loading: boolean;
	errors: string[];
};

type SubmissionViewProviderProps = {
	children: React.ReactNode;
	staticSubmissions: Array<Submission>;
};

export const SubmissionDataContext = createContext<SubmissionViewDataContextType | undefined>(undefined);

export const DisplaySubmissionViewProvider = ({ children, staticSubmissions }: SubmissionViewProviderProps) => {
	const value: SubmissionViewDataContextType = {
		submissions: staticSubmissions,
		loading: false,
		errors: [],
	};

	return <SubmissionDataContext.Provider value={value}>{children}</SubmissionDataContext.Provider>;
};
