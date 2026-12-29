/** @import { BaseNode, Command, Visitors } from './types.js' */
/** @import { Tokens } from './tokens.js' */

export const margin = 0;
export const newline = 1;
export const indent = 2;
export const dedent = 3;
export const space = 4;
export const noop = 5;
export const margin_newline = 6;
export const indent_newline = 7;

export class Context {
	#visitors;
	#root;
	#tokens;

	/**
	 * The visitors that were used so far. Looking them up in a `Map` is faster than in a large object
	 * @type {Map<string, any>}
	 */
	#cache;
	#has_newline = false;

	/**
	 * Where the content of the current scope starts — see `_enter`
	 */
	#start = 0;

	/**
	 * A flat list of commands. A location is either a negative number, with the column
	 * in the lowest 10 bits, or `null` followed by a line and a column
	 * @internal
	 */
	_commands;

	multiline = false;

	/**
	 *
	 * @param {Visitors} visitors
	 * @param {Command[]} commands
	 * @param {Tokens | null} tokens
	 * @param {Map<string, any>} cache
	 */
	constructor(visitors, commands = [], tokens = null, cache = new Map()) {
		this.#visitors = visitors;
		this.#root = visitors._;
		this._commands = commands;
		this.#tokens = tokens;
		this.#cache = cache;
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
		const { type } = node;
		let visitor = this.#cache.get(type);

		if (!visitor) {
			visitor = this.#visitors[type];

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

			this.#cache.set(type, visitor);
		}

		const tokens = this.#tokens;
		const previous = tokens?.enter(node);

		if (this.#root) {
			// @ts-ignore
			this.#root.call(this.#visitors, node, this, (node) => visitor(node, this));
		} else {
			// @ts-ignore
			visitor(node, this);
		}

		if (previous) tokens?.exit(node, previous);
	}

	empty() {
		return measure(this._commands, this.#start, 0) === 0;
	}

	measure() {
		return measure(this._commands, this.#start);
	}

	new() {
		return new Context(this.#visitors, [], this.#tokens, this.#cache);
	}

	/**
	 * Start a scope. Until the corresponding `_exit`, this behaves like a new child context
	 * that has yet to be appended, without the cost of creating one
	 * @internal
	 * @returns {number} the state to pass to `_exit`
	 */
	_enter() {
		const state = (this.#start << 2) | (this.multiline ? 2 : 0) | (this.#has_newline ? 1 : 0);

		this.#start = this._commands.length;
		this.multiline = this.#has_newline = false;

		return state;
	}

	/**
	 * @internal
	 * @param {number} state
	 */
	_exit(state) {
		this.#start = state >> 2;
		this.#has_newline = (state & 1) > 0;
		this.multiline ||= (state & 3) > 0;
	}

	/**
	 * Reserve a place for whitespace that depends on what comes after it.
	 * The caller must replace the command at the returned index
	 * @internal
	 * @param {number} [value]
	 */
	_slot(value = noop) {
		return this._commands.push(value) - 1;
	}

	/**
	 * Like `write`, but returns a command that can replace one that was written earlier
	 * @internal
	 * @param {string} content
	 * @returns {Command}
	 */
	_token(content) {
		if (!this.#tokens) return content;

		const context = this.new();
		context.write(content);
		return context._commands;
	}
}

/**
 * The number of characters in `commands`. Stops counting once it exceeds `limit`
 * @param {Command[]} commands
 * @param {number} [from]
 * @param {number} [limit]
 */
export function measure(commands, from = 0, limit = Infinity) {
	let total = 0;

	for (let i = from; i < commands.length && total <= limit; i += 1) {
		const command = commands[i];

		if (typeof command === 'string') {
			total += command.length;
		} else if (Array.isArray(command)) {
			total += measure(command, 0, limit);
		}
	}

	return total;
}
