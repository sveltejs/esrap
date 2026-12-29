/** @typedef {[generatedColumn: number, sourceIndex: number, originalLine: number, originalColumn: number]} Segment */

const CHARS = Uint8Array.from(
	'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',
	(char) => char.charCodeAt(0)
);

/** The most bytes a segment can take up — a separator, the source, and three numbers */
export const MAX_SEGMENT_LENGTH = 23;

/**
 * @param {Uint8Array} bytes ASCII characters
 */
export function decode(bytes) {
	// not every environment has this, for example jsdom
	if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(bytes);

	let str = '';

	// there's a limit to the number of arguments
	for (let i = 0; i < bytes.length; i += 8192) {
		str += String.fromCharCode(...bytes.subarray(i, i + 8192));
	}

	return str;
}

/**
 * Write a number as a base 64 VLQ
 * @param {Uint8Array} bytes
 * @param {number} length
 * @param {number} n
 * @returns {number} the new length
 */
export function encode(bytes, length, n) {
	n = n < 0 ? (-n << 1) | 1 : n << 1;

	while (n > 31) {
		bytes[length++] = CHARS[(n & 31) | 32];
		n >>>= 5;
	}

	bytes[length++] = CHARS[n];
	return length;
}

/**
 * @template {Uint8Array | Int32Array} T
 * @param {T} array
 * @param {number} length
 * @returns {T}
 */
export function grow(array, length) {
	const larger = new /** @type {any} */ (array.constructor)(length);
	larger.set(array);
	return larger;
}
