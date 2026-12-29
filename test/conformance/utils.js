// @ts-check
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import * as acorn from 'acorn';
import { parseSync } from 'oxc-parser';
import { expect } from 'vitest';

/** @typedef {{ name: string, source: string, module: boolean }} Program */

const pass = path.join(
	path.dirname(createRequire(import.meta.url).resolve('test262-parser-tests/package.json')),
	'pass'
);

/** Every valid program in `test262-parser-tests` */
export const programs = fs
	.readdirSync(pass)
	.sort()
	.map((name) => ({
		name,
		source: fs.readFileSync(path.join(pass, name), 'utf-8'),
		module: name.endsWith('.module.js')
	}));

/**
 * @param {string} source
 * @param {boolean} module
 * @param {{ onComment?: acorn.Comment[], onToken?: acorn.Token[] }} [options]
 * @returns {any}
 */
export function parse_acorn(source, module, options) {
	return acorn.parse(source, {
		ecmaVersion: 'latest',
		sourceType: module ? 'module' : 'script',
		locations: true,
		...options
	});
}

/**
 * @param {string} source
 * @param {boolean} module
 * @returns {any}
 */
export function parse_oxc(source, module) {
	const { program, errors } = parseSync('input.js', source, {
		sourceType: module ? 'module' : 'script',
		// By default oxc keeps parentheses in the AST, which would hide the ones we fail to add
		preserveParens: false
	});

	if (errors.length > 0) throw new Error(errors[0].message);
	return program;
}

const IGNORED = new Set(['type', 'start', 'end', 'loc', 'range', 'raw', 'comments', 'tokens']);

/**
 * Reduces an AST to what has to survive printing: no locations, no original
 * spelling of literals, and none of the differences esrap introduces on purpose.
 * @param {any} node
 * @returns {any}
 */
export function normalize(node) {
	if (Array.isArray(node)) return node.map(normalize);
	if (typeof node === 'bigint' || node instanceof RegExp) return String(node);
	if (node === null || typeof node !== 'object') return node;

	/** @type {Record<string, any>} */
	const result = { type: node.type };

	for (const key of Object.keys(node).sort()) {
		if (IGNORED.has(key)) continue;

		let value = node[key];

		// Parsers disagree on whether absent things are `undefined`, `null`, `false` or missing.
		// `Literal` values are the exception, since `null` and `false` mean something there
		if (value === undefined || ((value === null || value === false) && node.type !== 'Literal')) {
			continue;
		}

		if (key === 'body' && Array.isArray(value)) {
			value = value.filter((child) => child.type !== 'EmptyStatement');
		}

		result[key] = normalize(value);
	}

	switch (node.type) {
		case 'IfStatement':
			// `if (a) if (b) c; else d` gets a block, to make clear what the `else` belongs to
			if (node.alternate && node.consequent.type === 'IfStatement') {
				result.consequent = { type: 'BlockStatement', body: [result.consequent] };
			}
			break;

		case 'Property':
			// `{ a: a }` becomes `{ a }`, and `{ a: function () {} }` becomes `{ a() {} }`
			delete result.shorthand;
			delete result.method;
			break;

		case 'TSUnionType':
		case 'TSIntersectionType':
			// `(A | B) | C` and `A | B | C` are the same type
			result.types = result.types.flatMap((/** @type {any} */ type) =>
				type.type === node.type ? type.types : [type]
			);
			break;
	}

	return result;
}

/**
 * Whether two normalized ASTs are the same. Much faster than `toEqual`,
 * which matters when comparing tens of thousands of them
 * @param {any} a
 * @param {any} b
 * @returns {boolean}
 */
export function same(a, b) {
	if (Object.is(a, b)) return true;
	if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;

	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => same(a[key], b[key]));
}

/**
 * Checks that `code` means the same as the AST it was printed from
 * @param {any} expected normalized AST
 * @param {() => any} reparse
 * @returns {{ ast: any, failure: string | null }}
 */
export function check(expected, reparse) {
	let ast;

	try {
		ast = reparse();
	} catch {
		return { ast: null, failure: 'invalid syntax' };
	}

	return { ast, failure: same(expected, normalize(ast)) ? null : 'different AST' };
}

/**
 * Compares the failures with the ones we already know about, in `known-failures`.
 * This fails when something breaks, and also when something was fixed but is still
 * listed. In both cases `pnpm test -u` updates the list.
 *
 * The number of checks is part of the file so that we notice if they stop running.
 * @param {string} name
 * @param {number} checked
 * @param {string[]} failures
 */
export async function expect_known_failures(name, checked, failures) {
	const content = [`${checked} checked, ${failures.length} failed`, '', ...failures, ''].join('\n');
	const file = path.join(import.meta.dirname, 'known-failures', `${name}.txt`);
	await expect(content).toMatchFileSnapshot(file);
}
