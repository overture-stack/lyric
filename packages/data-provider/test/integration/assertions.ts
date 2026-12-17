import { expect } from 'chai';
import type { AnyZodObject } from 'zod';

/**
 * Asserts that the value is not null or undefined.
 * This lets TypeScript know the value is of type T after this check.
 * @param value The value to check for existence.
 */
export function assertExists<T>(value: T | null | undefined): asserts value is T {
	expect(value).to.exist;
}

/**
 * Asserts that the value matches a zod object schema, with no fields outside it. Only the outermost object is checked
 * for fields outside the schema; nested objects are checked for their own fields only.
 */
export function assertMatchesSchema(schema: AnyZodObject, value: unknown): void {
	const result = schema.strict().safeParse(value);
	expect(result.success, JSON.stringify(result.error?.issues)).to.be.true;
}
