// @ts-check
import { decode } from '@jridgewell/sourcemap-codec';
import { expect, test } from 'vitest';
import { print } from '../src/index.js';
import ts from '../src/languages/ts/index.js';
import { acornParse } from './common.js';

/** @import { Context } from '../src/index.js' */

/** @param {string} name */
const id = (name) => ({ type: 'Identifier', name });

test.each([
	['array', { type: 'ArrayExpression', elements: [id('first'), id('probe'), id('last')] }],
	['call', { type: 'CallExpression', callee: id('f'), arguments: [id('probe'), id('last')] }],
	[
		'final argument',
		{ type: 'CallExpression', callee: id('f'), arguments: [id('a'), id('probe')] }
	],
	[
		'conditional',
		{ type: 'ConditionalExpression', test: id('a'), consequent: id('b'), alternate: id('probe') }
	]
])('a visitor only sees the content of its own context (%s)', (_, ast) => {
	/** @type {any[]} */
	const seen = [];

	/** @type {any} */
	const visitors = {
		...ts(),
		Identifier(/** @type {any} */ node, /** @type {Context} */ context) {
			if (node.name === 'probe') {
				seen.push(context.empty(), context.measure(), context.multiline);
				context.write('probe');
				seen.push(context.empty(), context.measure(), context.multiline);
			} else {
				context.write(node.name);
			}
		}
	};

	const { code } = print(ast, visitors);

	expect(code).toContain('probe');
	expect(seen).toEqual([true, 0, false, false, 5, false]);
});

test('an appended context can still be changed', () => {
	/** @type {any} */
	const ast = { type: 'ArrayExpression', elements: [id('a'), id('b')] };

	/** @type {any} */
	const visitors = {
		...ts(),
		Identifier(/** @type {any} */ node, /** @type {Context} */ context) {
			const child = context.new();
			context.append(child);
			context.write(node.name);
			child.write('<');
			child.append(child.new());
			child.write('>');
		}
	};

	const { code } = print(ast, visitors);

	expect(code).toBe('[<>a, <>b]');
});

test('an appended context can consist of anything', () => {
	for (const content of ['-1', '0', '7', '', ' ']) {
		/** @type {any} */
		const visitors = {
			Foo(/** @type {any} */ _, /** @type {Context} */ context) {
				const child = context.new();
				child.write(content);
				context.append(child);
			}
		};

		expect(print({ type: 'Foo' }, visitors).code).toBe(content);
	}
});

test('maps locations on very long lines, and lines far down', () => {
	const padding = ' '.repeat(5000);
	const { ast } = acornParse(`${padding}foo(bar);${padding}baz;\n\nqux;`, { fileExtension: 'js' });

	/** @type {any} */
	const last = ast.body[2];
	for (const node of [last, last.expression]) {
		const line = 3_000_000;
		node.loc = {
			start: { line, column: node.loc.start.column },
			end: { line, column: node.loc.end.column }
		};
	}

	const { map: encoded } = print(ast, ts());
	const { code, map: decoded } = print(ast, ts(), { sourceMapEncodeMappings: false });

	expect(code).toBe('foo(bar);\nbaz;\nqux;');
	expect(decoded.mappings).toEqual([
		[
			[0, 0, 0, 0],
			[0, 0, 0, 5000],
			[3, 0, 0, 5003],
			[4, 0, 0, 5004],
			[7, 0, 0, 5007],
			[8, 0, 0, 5008],
			[9, 0, 0, 5009]
		],
		[
			[0, 0, 0, 10009],
			[3, 0, 0, 10012],
			[4, 0, 0, 10013]
		],
		[
			[0, 0, 2_999_999, 0],
			[3, 0, 2_999_999, 3],
			[4, 0, 2_999_999, 4],
			[4, 0, 2, 4]
		]
	]);

	expect(decode(encoded.mappings)).toEqual(decoded.mappings);
});
