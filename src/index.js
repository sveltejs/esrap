/** @import { BaseNode, Visitors, PrintOptions } from './types.js' */
import { Context, Printer, is_built_in } from './context.js';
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
 * @template {BaseNode} [T=BaseNode]
 * @param {T} node
 * @param {Visitors<T>} visitors
 * @param {PrintOptions} opts
 * @returns {{ code: string, map: any }} // TODO
 */
export function print(node, visitors, opts = {}) {
	const printer = new Printer(/** @type {Visitors} */ (visitors), opts.indent ?? '\t');

	if (!opts.tokens && is_built_in(visitors)) {
		printer.visit(node);
	} else {
		const context = new Context(
			/** @type {Visitors} */ (visitors),
			opts.tokens ? new Tokens(opts.tokens) : null
		);

		context.visit(node);
		printer.run(context._commands);
	}

	/** @type {SourceMap} */
	let map;

	return {
		code: printer.code,
		// create sourcemap lazily in case we don't need it
		get map() {
			if (!map) {
				const mappings = new Mappings(opts.sourceMapEncodeMappings !== false);
				printer.map(mappings);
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
