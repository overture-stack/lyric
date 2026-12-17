import { z as zod } from 'zod';

import { Dictionary } from '@overture-stack/lectern-dictionary';

import { isValidCategoryAlias } from '../utils/formatValidation.js';
import { booleanSchema, entityNameSchema, stringNotEmpty, SUPPORTED_FILE_EXTENSIONS } from './common.js';

// Request fields

// An empty string means the category gets no alias
const categoryAliasOrEmptySchema = zod
	.string()
	.trim()
	.refine(
		(value) => value === '' || isValidCategoryAlias(value),
		'alias must contain only letters, numbers, hyphens, and underscores',
	);

// Requests

/**
 * Body of `POST /dictionary/register`:
 * - `alias` is given to the category; an empty string or no value gives it none.
 * - `defaultCentricEntity` names the entity at the top of the `compound` view of submitted data; an empty string or
 *   no value sets none.
 */
export const dictionaryRegisterBodySchema = zod.object({
	alias: categoryAliasOrEmptySchema.optional(),
	categoryName: stringNotEmpty,
	defaultCentricEntity: entityNameSchema.or(zod.literal('')).optional(),
	dictionaryName: stringNotEmpty,
	dictionaryVersion: stringNotEmpty,
});
export type DictionaryRegisterBody = zod.infer<typeof dictionaryRegisterBodySchema>;

/**
 * Query parameters of `POST /dictionary/register`. `force` is `false` when absent.
 */
export const dictionaryRegisterQuerySchema = zod.object({
	force: booleanSchema.default('false'),
});
export type DictionaryRegisterQueryParams = zod.input<typeof dictionaryRegisterQuerySchema>;

/**
 * Query parameters of `GET /dictionary/category/:categoryId/templates`. `fileType` is `tsv` when absent.
 */
export const dictionaryTemplatesQuerySchema = zod.object({
	fileType: SUPPORTED_FILE_EXTENSIONS.optional(),
});
export type DictionaryTemplatesQueryParams = zod.input<typeof dictionaryTemplatesQuerySchema>;

// Responses

/**
 * Name and version identifying a dictionary.
 */
export const dictionarySummarySchema = zod.object({
	name: zod.string(),
	version: zod.string(),
});
export type DictionarySummary = zod.infer<typeof dictionarySummarySchema>;

/**
 * Response of `POST /dictionary/register`. `alias` is absent when the category has none, and `migrationId` when
 * registering started no migration of the category's submitted data.
 */
export const registerDictionaryResultSchema = zod.object({
	alias: zod.string().optional(),
	categoryId: zod.number(),
	categoryName: zod.string(),
	name: zod.string(),
	version: zod.string(),
	migrationId: zod.number().optional(),
});
export type RegisterDictionaryResult = zod.infer<typeof registerDictionaryResultSchema>;

/**
 * Response of `GET /dictionary/category/:categoryId`: the category's active dictionary, as defined by lectern.
 */
export const dictionaryResponseSchema = Dictionary;
export type DictionaryResponse = zod.infer<typeof dictionaryResponseSchema>;
