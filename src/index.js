/** @import { BaseNode, Command, Visitors, PrintOptions } from './types.js' */
import {
	Context,
	dedent,
	indent,
	indent_newline,
	margin,
	margin_newline,
	newline,
	space
} from './context.js';
import { Mappings } from './mappings.js';
import { Tokens } from './tokens.js';

/** @type {(str: string) => string} str */
let btoa = () => {
	throw new Error('Unsupported environment: `window.btoa` or `Buffer` should be supported.');
};

if (typeof window !== 'undefined' && typeof window.btoa === 'function') {
	btoa = (str) => window.btoa(unescape(encodeURIComponent(str)));
} else if (typeof Buffer === 'function') {
	btoa = (str) => Buffer.from(str, 'utf-8').toString('base64');
}

class SourceMap {
	version = 3;

	/** @type {string[]} */
	names = [];

	/**
	 * @param {ReturnType<Mappings['finish']>} mappings
	 * @param {PrintOptions} opts
	 */
	constructor(mappings, opts) {
		this.sources = [opts.sourceMapSource || null];
		this.sourcesContent = [opts.sourceMapContent || null];
		this.mappings = mappings;
	}

	/**
	 * Returns a JSON representation suitable for saving as a `*.map` file
	 */
	toString() {
		return JSON.stringify(this);
	}

	/**
	 * Returns a base64-encoded JSON representation suitable for inlining at the bottom of a file with `//# sourceMappingURL={...}`
	 */
	toUrl() {
		return 'data:application/json;charset=utf-8;base64,' + btoa(this.toString());
	}
}

/**
 * Turn commands into code — or, if `mappings` is provided, populate that instead
 * @param {Command[]} commands
 * @param {string} indent_str
 * @param {Mappings | null} mappings
 */
function render(commands, indent_str, mappings) {
	let code = '';
	let current_newline = '\n';

	let needs_newline = false;
	let needs_margin = false;
	let needs_space = false;

	/**
	 * Locations must not flush whitespace, but should follow it if more text is written
	 * @type {number[]}
	 */
	const pending_locations = [];

	/**
	 * Where to continue after the commands of an appended context
	 * @type {[commands: Command[], index: number][]}
	 */
	const stack = [];

	for (let i = 0; ; i += 1) {
		if (i >= commands.length) {
			const parent = stack.pop();
			if (!parent) break;
			[commands, i] = parent;
			continue;
		}

		const command = commands[i];

		if (typeof command === 'string') {
			let str = command;

			if (needs_newline || needs_space) {
				str = needs_newline ? current_newline : ' ';
				if (needs_newline && needs_margin) str = '\n' + str;

				// write the whitespace, then come back for the command itself
				i -= 1;
			} else if (pending_locations.length > 0) {
				mappings?.add_all(pending_locations);
				pending_locations.length = 0;
			}

			needs_newline = needs_margin = needs_space = false;

			if (mappings) {
				mappings.advance(str);
			} else {
				code += str;
			}
		} else if (command !== null && typeof command === 'object') {
			stack.push([commands, i]);
			commands = command;
			i = -1;
		} else if (command === null || command < 0) {
			let line, column;

			if (command === null) {
				line = /** @type {number} */ (commands[++i]);
				column = /** @type {number} */ (commands[++i]);
			} else {
				line = -command >> 10;
				column = -command & 1023;
			}

			if (needs_newline || needs_space) {
				if (mappings) pending_locations.push(line, column);
			} else {
				mappings?.add(line, column);
			}
		} else if (command === space) {
			needs_space = true;
		} else if (command === dedent) {
			// `slice(0, -0)` would return an empty string, dropping the newline
			current_newline = current_newline.slice(0, current_newline.length - indent_str.length);
		} else {
			if (command === indent || command === indent_newline) current_newline += indent_str;
			if (command === margin || command === margin_newline) needs_margin = true;
			if (command === newline || command >= margin_newline) needs_newline = true;
		}
	}

	// Preserve trailing mappings without emitting trailing whitespace.
	mappings?.add_all(pending_locations);

	return code;
}

/**
 * @template {BaseNode} [T=BaseNode]
 * @param {T} node
 * @param {Visitors<T>} visitors
 * @param {PrintOptions} opts
 * @returns {{ code: string, map: any }} // TODO
 */
export function print(node, visitors, opts = {}) {
	/** @type {Command[]} */
	const commands = [];

	const tokens = opts.tokens ? new Tokens(opts.tokens) : null;

	// @ts-ignore some nonsense I don't understand
	const context = new Context(visitors, commands, tokens);

	context.visit(node);

	const indent_str = opts.indent ?? '\t';

	/** @type {SourceMap} */
	let map;

	return {
		code: render(commands, indent_str, null),
		// create sourcemap lazily in case we don't need it
		get map() {
			if (!map) {
				const mappings = new Mappings(opts.sourceMapEncodeMappings !== false);
				render(commands, indent_str, mappings);
				map = new SourceMap(mappings.finish(), opts);
			}

			return map;
		}
	};
}

// it sucks that we have to export the class rather than just
// re-exporting it via public.d.ts, but otherwise TypeScript
// gets confused about private fields because it is really dumb!
export { Context };
