/** @typedef {[generatedColumn: number, sourceIndex: number, originalLine: number, originalColumn: number]} Segment */

const CHARS = Uint8Array.from(
	'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',
	(char) => char.charCodeAt(0)
);

/** The most bytes a segment can take up — a separator, the source, and three numbers */
const MAX_SEGMENT_LENGTH = 23;

/**
 * @param {Uint8Array} bytes ASCII characters
 */
function decode(bytes) {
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
 * Collects sourcemap mappings, either as a VLQ string or as an array of segments per line
 */
export class Mappings {
	/** The position in the generated code */
	#column = 0;

	/** The previous segment */
	#prev_generated = 0;
	#prev_line = 0;
	#prev_column = 0;

	/** Whether the previous segment is on the current line */
	#has_segment = false;

	/** @type {Segment[][] | null} */
	#lines;

	#bytes = new Uint8Array(1024);
	#length = 0;

	/** @param {boolean} encode */
	constructor(encode) {
		this.#lines = encode ? null : [[]];
	}

	/**
	 * Move past some generated code
	 * @param {string} code
	 */
	advance(code) {
		let start = 0;
		let end;

		while ((end = code.indexOf('\n', start)) !== -1) {
			this.#reserve();
			this.#bytes[this.#length++] = 59; // ;
			this.#lines?.push([]);

			this.#has_segment = false;
			this.#prev_generated = this.#column = 0;
			start = end + 1;
		}

		this.#column += code.length - start;
	}

	/**
	 * Map the current position to a location in the source
	 * @param {number} line one-based
	 * @param {number} column
	 */
	add(line, column) {
		line -= 1;

		if (this.#has_segment) {
			if (
				this.#prev_generated === this.#column &&
				this.#prev_line === line &&
				this.#prev_column === column
			) {
				return;
			}
		}

		if (this.#lines) {
			// source index is always zero
			this.#lines[this.#lines.length - 1].push([this.#column, 0, line, column]);
		} else {
			this.#reserve();
			if (this.#has_segment) this.#bytes[this.#length++] = 44; // ,
			this.#write(this.#column - this.#prev_generated);
			this.#write(0);
			this.#write(line - this.#prev_line);
			this.#write(column - this.#prev_column);
		}

		this.#has_segment = true;
		this.#prev_generated = this.#column;
		this.#prev_line = line;
		this.#prev_column = column;
	}

	/** @param {number[]} locations alternating lines and columns */
	add_all(locations) {
		for (let i = 0; i < locations.length; i += 2) {
			this.add(locations[i], locations[i + 1]);
		}
	}

	finish() {
		return this.#lines ?? decode(this.#bytes.subarray(0, this.#length));
	}

	#reserve() {
		if (this.#length + MAX_SEGMENT_LENGTH > this.#bytes.length) {
			const bytes = new Uint8Array(this.#bytes.length * 2);
			bytes.set(this.#bytes);
			this.#bytes = bytes;
		}
	}

	/**
	 * Write a number as a base 64 VLQ
	 * @param {number} n
	 */
	#write(n) {
		n = n < 0 ? (-n << 1) | 1 : n << 1;

		do {
			const digit = n & 31;
			n >>>= 5;
			this.#bytes[this.#length++] = CHARS[n > 0 ? digit | 32 : digit];
		} while (n > 0);
	}
}
