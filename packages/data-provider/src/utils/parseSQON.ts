// Imported by the request schemas published at `@overture-stack/lyric/schemas`, so this file imports at runtime only
// `zod`, `@overture-stack/sqon-builder` and files that follow the same rule.
import { ZodError } from 'zod';

import SQONBuilder, { type SQON } from '@overture-stack/sqon-builder';

import { BadRequest } from './errors.js';

/**
 * Parses any value as a SQON.
 *
 * @throws {BadRequest} When the value is not a valid SQON, with the validation issues as details.
 * @returns The SQON, or `undefined` when parsing fails with an error that is not a validation error.
 */
export const parseSQON = (input: unknown): SQON | undefined => {
	try {
		// Given any input, attempt to parse it as a SQON.
		// An error will be thrown if the provided input is invalid.
		return SQONBuilder.default.from(input);
	} catch (error: unknown) {
		if (isZodError(error)) {
			throw new BadRequest('Invalid SQON format', error.issues);
		}
	}
};

const isZodError = (error: unknown): error is ZodError => {
	if (error instanceof ZodError) {
		return true;
	}

	if (error && typeof error === 'object' && 'name' in error && error.name === 'ZodError') {
		return true;
	}
	return false;
};
