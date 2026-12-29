/** @import { BaseNode, Command, Visitors } from './types.js' */
/** @import { Segment } from './mappings.js' */
/** @import { Tokens } from './tokens.js' */
import { MAX_SEGMENT_LENGTH, decode, encode, grow } from './mappings.js';

export const margin = 0;
export const newline = 1;
export const indent = 2;
export const dedent = 3;
export const space = 4;
export const noop = 5;
export const margin_newline = 6;

/** Flags for whitespace that has yet to be written */
const NEWLINE = 1;
const MARGIN = 2;
const SPACE = 4;

/**
 * The state of a context outside a scope or, once the scope has ended, inside it
 * @typedef {{ start: number, end: number, multiline: boolean, has_newline: boolean }} Scope
 */

/**
 * Collects commands, which a `Printer` turns into code later. That way, contexts can be
 * created and appended in any order, and changed after they were appended
 */
export class Context {
	#visitors;
	#tokens;

	#has_newline = false;

	/** Where the content of the current scope starts — see `_enter` */
	#start = 0;

	/**
	 * A flat list of commands. A location is either a negative number, with the column in the lowest 10 bits,
	 * or `null` followed by a line and a column
	 * @internal
	 * @type {Command[]}
	 */
	_commands = [];

	multiline = false;

	/**
	 *
	 * @param {Visitors} visitors
	 * @param {Tokens | null} tokens
	 */
	constructor(visitors, tokens = null) {
		this.#visitors = visitors;
		this.#tokens = tokens;
	}

	indent() {
		this._commands.push(indent);
	}

	dedent() {
		this._commands.push(dedent);
	}

	margin() {
		this._commands.push(margin);
	}

	newline() {
		this.#has_newline = true;
		this._commands.push(newline);
	}

	space() {
		this._commands.push(space);
	}

	/**
	 * @param {Context} context
	 */
	append(context) {
		this._commands.push(context._commands);

		if (this.#has_newline || context.multiline) {
			this.multiline = true;
		}
	}

	/**
	 * Write `content`. If `node` is provided, `content` is mapped to its location. Otherwise, if `tokens`
	 * were passed to `print` and `content` (ignoring surrounding whitespace) is the next token
	 * in the source, it is mapped to that token's location.
	 * @param {string} content
	 * @param {BaseNode} [node]
	 */
	write(content, node) {
		const value = this.#tokens && content.trim();
		const token = value
			? this.#tokens?.consume(value, node?.loc?.start, node?.loc?.end)
			: undefined;

		if (node?.loc) {
			this.location(node.loc.start.line, node.loc.start.column);
			this._commands.push(content);
			this.location(node.loc.end.line, node.loc.end.column);
		} else if (token && value) {
			const start = content.indexOf(value);
			const end = start + value.length;

			if (start > 0) this._commands.push(content.slice(0, start));
			this.location(token.start.line, token.start.column);
			this._commands.push(value);
			this.location(token.end.line, token.end.column);
			if (end < content.length) this._commands.push(content.slice(end));
		} else {
			this._commands.push(content);
		}

		if (this.#has_newline) {
			this.multiline = true;
		}
	}

	/**
	 *
	 * @param {number} line
	 * @param {number} column
	 */
	location(line, column) {
		const commands = this._commands;

		// virtually all locations fit in a single small integer, which is much cheaper
		if (line > 0 && line < 1 << 20 && column >= 0 && column < 1 << 10) {
			const location = -((line << 10) | column);

			// a node often starts or ends in the same place as its parent
			if (commands[commands.length - 1] !== location) commands.push(location);
		} else {
			commands.push(null, line, column);
		}
	}

	/**
	 * @param {{ type: string }} node
	 */
	visit(node) {
		// custom visitors can be replaced while printing, so these must not be cached
		const visitor = find_visitor(this.#visitors, node.type);
		const root = this.#visitors._;

		const tokens = this.#tokens;
		const previous = tokens?.enter(node);

		if (root) {
			// @ts-ignore
			root.call(this.#visitors, node, this, (node) => visitor(node, this));
		} else {
			visitor(node, this);
		}

		if (previous) tokens?.exit(node, previous);
	}

	empty() {
		return measure(this._commands, this.#start, this._commands.length, 0) === 0;
	}

	measure() {
		return measure(this._commands, this.#start);
	}

	new() {
		return new Context(this.#visitors, this.#tokens);
	}

	/**
	 * Start a scope. Until the corresponding `_exit`, this behaves like a new child context.
	 * Everything inside must be written with the indentation it has if the scope ends up
	 * on multiple lines
	 * @internal
	 * @returns {Scope} to be passed to `_exit`
	 */
	_enter() {
		const scope = {
			// the first command is reserved for what `_put` adds
			start: this._commands.push(noop),
			end: this.#start,
			multiline: this.multiline,
			has_newline: this.#has_newline
		};

		this.#start = scope.start;
		this.multiline = this.#has_newline = false;

		return scope;
	}

	/**
	 * End a scope. It must be passed to `_put` before anything else is written,
	 * except for other scopes, unless its content is discarded
	 * @internal
	 * @param {Scope} scope
	 * @param {boolean} [discard]
	 */
	_exit(scope, discard) {
		const { end, multiline, has_newline } = scope;

		if (discard) {
			this._commands.length = scope.start - 1;
			this.multiline = false;
		}

		scope.end = this._commands.length;
		scope.multiline = this.multiline;
		scope.has_newline = this.#has_newline;

		this.#start = end;
		this.multiline ||= multiline || has_newline;
		this.#has_newline = has_newline;
	}

	/**
	 * Undo an `indent` that was followed by `scopes`, before they are passed to `_put`
	 * @internal
	 * @param {Scope[]} scopes
	 */
	_dedent(scopes) {
		if (scopes.length > 0) this._commands[scopes[0].start - 2] = noop;
		else this.dedent();
	}

	/**
	 * The number of characters in a scope that has ended, at least up to `limit`
	 * @internal
	 * @param {Scope} scope
	 * @param {number} limit
	 */
	_size(scope, limit) {
		return measure(this._commands, scope.start, scope.end, limit);
	}

	/**
	 * Add the content of a scope, preceded by text and/or `newline` or `margin_newline`
	 * @internal
	 * @param {Scope} scope
	 * @param {string | number} [first]
	 * @param {string | number} [second]
	 */
	_put(scope, first = noop, second = noop) {
		this._commands[scope.start - 1] =
			second === noop ? this.#token(first) : [this.#token(first), this.#token(second)];
	}

	/**
	 * Like `write`, but returns the command instead of adding it
	 * @param {string | number} content
	 * @returns {Command}
	 */
	#token(content) {
		if (!this.#tokens || typeof content === 'number') return content;

		const context = this.new();
		context.write(content);
		return context._commands;
	}
}

/**
 * Where the whitespace of a newline ends in the code, and the first location after it
 * @typedef {{ end: number, index: number }} Break
 */

/**
 * Memory for locations that can be used by the next `Printer`. Allocating it is relatively slow
 * @type {[locations: Int32Array, gaps: Int32Array] | null}
 */
let spare = null;

const MAX_SPARE_LENGTH = 1 << 20;

/**
 * @typedef {{
 *   code: string,
 *   multiline: boolean,
 *   has_newline: boolean,
 *   first: number,
 *   pending_first: number,
 *   pending: number,
 *   leading: number,
 *   leading_newline: string,
 *   started: boolean,
 *   spaces: number,
 *   breaks: Break[] | null
 * }} PrinterScope
 */

/**
 * Has the parts of a `Context` that the built-in visitors need, but writes code directly.
 *
 * What precedes a scope is only known once the scope has ended. This doesn't affect its
 * indentation, because anything that contains a newline is on multiple lines (except
 * for `#breaks`),
 * but it does affect the position of everything inside. That's why positions
 * don't include whitespace and what is passed to `_put`, which are tracked in `#gaps` instead
 */
export class Printer {
	#visitors;
	#root;

	/**
	 * The visitors that were used so far. Looking them up in a `Map` is faster than in a large object
	 * @type {Map<string, any>}
	 */
	#cache = new Map();

	#indent;
	#newline = '\n';

	/** The code of the current scope */
	code = '';

	multiline = false;
	#has_newline = false;

	/** Whitespace is only written if something follows it */
	#pending = 0;

	/** The first location that comes after the pending whitespace */
	#pending_first = 0;

	/** Whitespace before the first thing in a scope is left to `_put`, but has the indentation of that thing */
	#leading = 0;
	#leading_newline = '';
	#started = true;

	/** How many times `space` had an effect, as they don't count towards the size */
	#spaces = 0;

	/**
	 * Newlines in the current scope that don't make it multiline, because `newline` was called
	 * in a nested scope that ended before anything else was written. This is rare
	 * @type {Break[] | null}
	 */
	#breaks = null;

	/** The number of characters so far, except for those in `#gaps` */
	#position = 0;

	/**
	 * Alternating positions and locations. The latter have the column in the lowest 10 bits
	 * or, if that's not possible, are the negative index of a line and a column in `#large`.
	 * There are a lot of these, and unlike arrays, typed arrays are cheap to grow and collect
	 * @type {Int32Array}
	 */
	#locations;

	/** How much of `#locations` is in use */
	#length = 0;

	/** @type {number[]} */
	#large = [0, 0];

	/**
	 * How much further every location starting with the one at the same index has to move
	 * @type {Int32Array}
	 */
	#gaps;

	/**
	 * @param {Visitors} visitors
	 * @param {string} indent
	 */
	constructor(visitors, indent) {
		this.#visitors = visitors;
		this.#root = /** @type {any} */ (visitors)._;
		this.#indent = indent;

		[this.#locations, this.#gaps] = spare ?? [new Int32Array(2048), new Int32Array(1025)];
		spare = null;
	}

	indent() {
		this.#newline += this.#indent;
	}

	dedent() {
		// `slice(0, -0)` would return an empty string, dropping the newline
		this.#newline = this.#newline.slice(0, this.#newline.length - this.#indent.length);
	}

	margin() {
		this.#whitespace(MARGIN);
	}

	newline() {
		this.#has_newline = true;
		this.#whitespace(NEWLINE);
	}

	space() {
		this.#whitespace(SPACE);
	}

	/** @param {number} flag */
	#whitespace(flag) {
		if (this.#pending === 0) this.#pending_first = this.#length >> 1;
		this.#pending |= flag;
	}

	/** @param {string} newline */
	#flush(newline = this.#newline) {
		const pending = this.#pending;
		this.#pending = 0;

		if (!this.#started) {
			this.#started = true;
			this.#leading = pending;
			this.#leading_newline = newline;
		} else if (pending & NEWLINE) {
			const str = pending & MARGIN ? '\n' + newline : newline;
			this.code += str;
			this.#gaps[this.#pending_first] += str.length;

			if (!this.#has_newline && !this.multiline) {
				(this.#breaks ??= []).push({ end: this.code.length, index: this.#pending_first });
				this.#spaces += str.length;
			}
		} else if (pending & SPACE) {
			this.code += ' ';
			this.#spaces += 1;
			this.#gaps[this.#pending_first] += 1;
		}
	}

	/**
	 * @param {string} content
	 * @param {BaseNode} [node]
	 */
	write(content, node) {
		const loc = node?.loc;
		if (loc) this.location(loc.start.line, loc.start.column);

		if (this.#pending !== 0 || !this.#started) this.#flush();
		this.code += content;
		this.#position += content.length;

		if (loc) this.location(loc.end.line, loc.end.column);
		if (this.#has_newline) this.multiline = true;
	}

	/**
	 * @param {number} line
	 * @param {number} column
	 */
	location(line, column) {
		const locations = this.#locations;
		const position = this.#position;
		const length = this.#length;
		let location;

		if (line > 0 && line < 1 << 20 && column >= 0 && column < 1 << 10) {
			location = (line << 10) | column;

			// a node often starts or ends in the same place as its parent
			if (
				this.#pending === 0 &&
				this.#started &&
				length > 0 &&
				locations[length - 1] === location &&
				locations[length - 2] === position
			) {
				return;
			}
		} else {
			location = -this.#large.length;
			this.#large.push(line, column);
		}

		locations[length] = position;
		locations[length + 1] = location;
		this.#length += 2;

		if (this.#length === locations.length) {
			this.#locations = grow(locations, this.#length * 2);
			this.#gaps = grow(this.#gaps, this.#length + 1);
		}
	}

	/**
	 * Write a node that consists of nothing but `content`
	 * @param {string} content
	 * @param {NonNullable<BaseNode['loc']>} loc
	 */
	_leaf(content, { start, end }) {
		this.location(start.line, start.column);
		this.write(content);
		this.location(end.line, end.column);
	}

	/** @param {BaseNode} node */
	visit(node) {
		const { type } = node;
		let visitor = this.#cache.get(type);

		if (!visitor) {
			visitor = find_visitor(this.#visitors, type);
			this.#cache.set(type, visitor);
		}

		this.#root(node, this, visitor, type);
	}

	empty() {
		return this.code === '';
	}

	/** @returns {PrinterScope} */
	_enter() {
		const scope = {
			code: this.code,
			multiline: this.multiline,
			has_newline: this.#has_newline,
			first: this.#length >> 1,
			pending_first: this.#pending_first,
			pending: this.#pending,
			leading: this.#leading,
			leading_newline: this.#leading_newline,
			started: this.#started,
			spaces: this.#spaces,
			breaks: this.#breaks
		};

		this.code = '';
		this.multiline = this.#has_newline = this.#started = false;
		this.#pending = this.#leading = this.#spaces = 0;
		this.#breaks = null;

		return scope;
	}

	/**
	 * @param {PrinterScope} scope
	 * @param {boolean} [discard]
	 */
	_exit(scope, discard) {
		if (discard) this.multiline = false;

		const {
			code,
			multiline,
			has_newline,
			pending_first,
			pending,
			leading,
			leading_newline,
			started,
			spaces,
			breaks
		} = scope;

		scope.code = this.code;
		scope.multiline = this.multiline;
		scope.has_newline = this.#has_newline;
		scope.pending_first = this.#pending_first;
		scope.pending = this.#pending;
		scope.leading = this.#leading;
		scope.leading_newline = this.#leading_newline;
		scope.started = this.#started;
		scope.spaces = this.#spaces;
		scope.breaks = this.#breaks;

		this.code = code;
		this.multiline ||= multiline || has_newline;
		this.#has_newline = has_newline;
		this.#pending_first = pending_first;
		this.#pending = pending;
		this.#leading = leading;
		this.#leading_newline = leading_newline;
		this.#started = started;
		this.#spaces = spaces;
		this.#breaks = breaks;
	}

	/** @param {PrinterScope[]} scopes */
	_dedent(scopes) {
		this.dedent();

		const { length } = this.#indent;

		for (const scope of scopes) {
			scope.leading_newline = scope.leading_newline.slice(0, -length || undefined);
			if (!scope.breaks) continue;

			let removed = 0;

			for (const item of scope.breaks) {
				item.end -= removed + length;
				scope.code = scope.code.slice(0, item.end) + scope.code.slice(item.end + length);
				this.#gaps[item.index] -= length;
				removed += length;
			}

			scope.spaces -= removed;
		}
	}

	/** @param {PrinterScope} scope */
	_size(scope) {
		return scope.code.length - scope.spaces;
	}

	/**
	 * @param {PrinterScope} scope
	 * @param {string | number} [first]
	 * @param {string | number} [second]
	 */
	_put(scope, first = noop, second = noop) {
		if (first !== noop) this.#before(first, scope.first);
		if (second !== noop) this.#before(second, scope.first);

		if (this.#pending === 0 || scope.first < this.#pending_first) {
			this.#pending_first = scope.first;
		}

		if (scope.started) {
			this.#pending |= scope.leading;
			if (this.#pending !== 0 || !this.#started) this.#flush(scope.leading_newline);

			if (scope.breaks) {
				for (const item of scope.breaks) item.end += this.code.length;
				this.#breaks = [...(this.#breaks ?? []), ...scope.breaks];
			}

			this.code += scope.code;
			this.#spaces += scope.spaces;
			this.#pending = scope.pending;
			this.#pending_first = scope.pending_first;
		} else {
			this.#pending |= scope.pending;
		}
	}

	/**
	 * Write something in front of locations that were already added
	 * @param {string | number} content
	 * @param {number} index of the first location
	 */
	#before(content, index) {
		if (typeof content === 'number') {
			if (content === margin_newline) this.margin();
			this.newline();
			return;
		}

		if (this.#pending !== 0 || !this.#started) {
			if (index < this.#pending_first) this.#pending_first = index;
			this.#flush();
		}

		this.code += content;
		this.#gaps[index] += content.length;

		if (this.#has_newline) this.multiline = true;
	}

	/**
	 * Print what was collected by a `Context`
	 * @param {Command[]} commands
	 */
	run(commands) {
		for (let i = 0; i < commands.length; i += 1) {
			const command = commands[i];

			if (typeof command === 'string') this.write(command);
			else if (command === null) {
				this.location(/** @type {number} */ (commands[++i]), /** @type {number} */ (commands[++i]));
			} else if (typeof command === 'object') this.run(command);
			else if (command < 0) this.location(-command >> 10, -command & 1023);
			else if (command === newline) this.newline();
			else if (command === indent) this.indent();
			else if (command === dedent) this.dedent();
			else if (command === space) this.space();
			else if (command !== noop) {
				this.margin();
				if (command === margin_newline) this.newline();
			}
		}
	}

	/** Must be called once everything is printed, so that the memory can be used again */
	finish() {
		const locations = this.#locations;
		const gaps = this.#gaps;
		const end = (this.#length >> 1) + 1;

		this.#locations = locations.slice(0, this.#length);
		this.#gaps = gaps.slice(0, end);

		// don't hold on to a lot of memory because of a single large file
		if (locations.length <= MAX_SPARE_LENGTH) spare = [locations, gaps.fill(0, 0, end)];
	}

	/** @param {boolean} encoded whether to return a VLQ string, or an array of segments per line */
	map(encoded) {
		const { code } = this;
		const locations = this.#locations;

		/** @type {Segment[][]} */
		const lines = [[]];

		// everything is a local variable, as this is called for tens of thousands of locations
		let bytes = new Uint8Array(1024);
		let length = 0;

		let gap = 0;
		let line_start = 0;
		let line_end = code.indexOf('\n');

		// the previous segment, where -1 means that there's none on the current line
		let prev_generated = -1;
		let prev_line = 1;
		let prev_column = 0;

		for (let i = 0; i <= this.#length; i += 2) {
			const is_last = i === this.#length;
			if (!is_last) gap += this.#gaps[i >> 1];

			const position = is_last ? Infinity : locations[i] + gap;

			while (line_end !== -1 && line_end < position) {
				if (encoded) {
					if (length === bytes.length) bytes = grow(bytes, length * 2);
					bytes[length++] = 59; // ;
				} else {
					lines.push([]);
				}

				line_start = line_end + 1;
				line_end = code.indexOf('\n', line_start);
				prev_generated = -1;
			}

			if (is_last) break;

			const location = locations[i + 1];
			const line = location < 0 ? this.#large[-location] : location >> 10;
			const column = location < 0 ? this.#large[1 - location] : location & 1023;
			const generated = position - line_start;

			if (generated === prev_generated && line === prev_line && column === prev_column) continue;

			if (encoded) {
				if (length + MAX_SEGMENT_LENGTH > bytes.length) bytes = grow(bytes, length * 2);

				if (prev_generated === -1) prev_generated = 0;
				else bytes[length++] = 44; // ,

				length = encode(bytes, length, generated - prev_generated);
				length = encode(bytes, length, 0); // there's only one source
				length = encode(bytes, length, line - prev_line);
				length = encode(bytes, length, column - prev_column);
			} else {
				lines[lines.length - 1].push([generated, 0, line - 1, column]);
			}

			prev_generated = generated;
			prev_line = line;
			prev_column = column;
		}

		return encoded ? decode(bytes.subarray(0, length)) : lines;
	}
}

/**
 * @param {Visitors} visitors
 * @param {string} type
 * @returns {any}
 */
function find_visitor(visitors, type) {
	const visitor = visitors[type];

	if (!visitor) {
		let message = `Not implemented: ${type}`;

		if (type.includes('TS')) {
			message += ` (consider using 'esrap/languages/ts')`;
		}

		if (type.includes('JSX')) {
			message += ` (consider using 'esrap/languages/tsx')`;
		}

		throw new Error(message);
	}

	return visitor;
}

/**
 * The number of characters in `commands`. Stops counting once it exceeds `limit`
 * @param {Command[]} commands
 * @param {number} [start]
 * @param {number} [end]
 * @param {number} [limit]
 */
function measure(commands, start = 0, end = commands.length, limit = Infinity) {
	let total = 0;

	for (let i = start; i < end && total <= limit; i += 1) {
		const command = commands[i];

		if (typeof command === 'string') {
			total += command.length;
		} else if (Array.isArray(command)) {
			total += measure(command, 0, command.length, limit);
		}
	}

	return total;
}

/**
 * The visitors that a language came with, in order
 * @type {WeakMap<Visitors, unknown[]>}
 */
const built_in = new WeakMap();

/**
 * Declare that `visitors` work with a `Printer`, unless they are changed
 * @template {Visitors<any>} T
 * @param {T} visitors
 */
export function register(visitors) {
	built_in.set(visitors, Object.values(visitors));
	return visitors;
}

/** @param {Visitors<any>} visitors */
export function is_built_in(visitors) {
	const original = built_in.get(visitors);
	if (!original) return false;

	let i = 0;
	for (const key in visitors) {
		if (/** @type {any} */ (visitors)[key] !== original[i++]) return false;
	}

	return i === original.length;
}
