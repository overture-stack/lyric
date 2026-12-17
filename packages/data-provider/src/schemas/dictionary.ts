import { z as zod } from 'zod';

// Responses

/**
 * Name and version identifying a dictionary.
 */
export const dictionarySummarySchema = zod.object({
	name: zod.string(),
	version: zod.string(),
});
export type DictionarySummary = zod.infer<typeof dictionarySummarySchema>;
