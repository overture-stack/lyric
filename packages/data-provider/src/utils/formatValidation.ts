// Imported by the request schemas published at `@overture-stack/lyric/schemas`, so this file has no imports.

/**
 * Checks if a value is of type `number`. `NaN` and `Infinity` are numbers.
 */
export function isNumber(value: unknown): value is number {
	return typeof value === 'number';
}

/**
 * Function that returns true if input is a valid number greater than zero.
 * Otherwise it returns false
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidIdNumber(value: unknown): boolean {
	return isNumber(value) && !isNaN(value) && value > 0 && value < Number.MAX_VALUE;
}

/**
 * Checks if a string is safe as a category alias: a non-empty URL-safe slug (letters, numbers,
 * hyphens, underscores, periods). A value that is *only* digits (e.g. `"5"`) is rejected, since
 * category ids are whole numbers and an alias must never be able to collide with one, now or once
 * the id sequence catches up to it. A value containing any other character, including a decimal
 * point (e.g. `"2.5"`, `"v5"`, `"5-donor"`), can never be mistaken for an id and is allowed,
 * including a data version label.
 * @param {string} value
 * @returns {boolean}
 */
export function isValidCategoryAlias(value: string): boolean {
	if (/^\d+$/.test(value)) {
		return false;
	}
	return /^[A-Za-z0-9_.-]+$/.test(value);
}

/**
 * Checks if a given string is a valid date format.
 *
 * This function attempts to parse the input string into a timestamp.
 * If the parsing is successful and the result is a valid date, it returns `true`.
 * Otherwise, it returns `false`.
 *
 * @param {string} value
 * @returns {boolean}
 */
export function isValidDateFormat(value: string): boolean {
	const timestamp = Date.parse(value);

	return !isNaN(timestamp);
}
