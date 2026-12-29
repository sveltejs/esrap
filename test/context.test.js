// @ts-check
import fs from 'node:fs';
import { decode } from '@jridgewell/sourcemap-codec';
import { expect, test, vi } from 'vitest';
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

test('omitting all members of a class does not make its parent multiline', () => {
	const { ast } = acornParse('const a = [class { declare b: string; declare c: string; }];');
	const { PropertyDefinition, ...rest } = /** @type {any} */ (ts());

	/** @type {any} */
	const visitors = {
		...rest,
		PropertyDefinition(/** @type {any} */ node, /** @type {Context} */ context) {
			if (!node.declare) PropertyDefinition(node, context);
		}
	};

	const { code } = print(ast, visitors);

	expect(code).toBe('const a = [class {}];');
});

test('maps punctuation next to replaced nodes to its token', () => {
	/**
	 * @param {string} source
	 * @param {(statement: any) => void} transform
	 */
	function columns(source, transform) {
		/** @type {any[]} */
		const tokens = [];
		const { ast } = acornParse(source, { fileExtension: 'js', tokens });
		transform(ast.body[0]);

		const { code, map } = print(ast, ts(), { tokens, sourceMapEncodeMappings: false });

		return [...code.matchAll(/[?:,]/g)].map(({ 0: char, index }) => [
			char,
			/** @type {any} */ (map.mappings)[0].findLast((/** @type {any} */ s) => s[0] === index)?.[3]
		]);
	}

	expect(
		columns('a ?  b :  c;', ({ expression }) => {
			expression.alternate = id('x');
		})
	).toEqual([
		['?', undefined],
		[':', 7]
	]);

	expect(
		columns('a  ?  b  :  c;', ({ expression }) => {
			expression.consequent = id('x');
			expression.alternate = id('y');
		})
	).toEqual([
		['?', 3],
		[':', undefined]
	]);

	expect(
		columns('let a  , b;', ({ declarations }) => {
			declarations[1] = { type: 'VariableDeclarator', id: id('x'), init: null };
		})
	).toEqual([[',', 7]]);
});

test('works without TextEncoder and TextDecoder', async () => {
	const { ast } = acornParse('foo(bar);\n'.repeat(2000), { fileExtension: 'js' });
	const expected = print(ast, ts()).map.mappings;
	expect(expected.length).toBeGreaterThan(10000);

	vi.stubGlobal('TextEncoder', undefined);
	vi.stubGlobal('TextDecoder', undefined);
	vi.resetModules();

	try {
		const { print } = await import('../src/index.js');
		expect(print(ast, ts()).map.mappings).toBe(expected);
	} finally {
		vi.unstubAllGlobals();
		vi.resetModules();
	}
});

test('visitors can be replaced while printing', () => {
	const { ast } = acornParse('value + data.value + value;', { fileExtension: 'js' });

	/** @type {any} */
	const base = ts();

	/** @type {string[]} */
	const seen = [];

	/** @type {any} */
	const visitors = {
		...base,
		_(/** @type {any} */ node, /** @type {Context} */ context, /** @type {any} */ visit) {
			if (node.type === 'Identifier') seen.push(node.name);
			base._(node, context, visit);
		},
		Identifier(/** @type {any} */ node, /** @type {Context} */ context) {
			context.write(node.name === 'value' ? 'renamed' : node.name);
		},
		MemberExpression(/** @type {any} */ node, /** @type {Context} */ context) {
			context.visit(node.object);
			context.write('.');

			const { _, Identifier } = visitors;
			visitors._ = undefined;
			visitors.Identifier = base.Identifier;
			context.visit(node.property);
			Object.assign(visitors, { _, Identifier });
		}
	};

	expect(print(ast, visitors).code).toBe('renamed + data.value + renamed;');
	expect(seen).toEqual(['value', 'data', 'value']);
});

test.each(['before', 'after'])(
	'bindings are tracked if `_` is skipped for generated nodes (comments added %s creating visitors)',
	(order) => {
		const source = '(/** @type {string} */ name) => name';
		const { ast, comments: parsed } = acornParse(source, { fileExtension: 'js' });
		const { params, body } = /** @type {any} */ (ast.body[0]).expression;

		/** @type {any[]} */
		const comments = [];
		if (order === 'before') comments.push(...parsed);

		/** @type {any} */
		const base = ts({ comments });
		if (order === 'after') comments.push(...parsed);

		/** @type {any} */
		const visitors = {
			...base,
			_(/** @type {any} */ node, /** @type {Context} */ context, /** @type {any} */ visit) {
				if (node.loc) base._(node, context, visit);
				else visit(node);
			}
		};

		const wrapper = { type: 'ArrowFunctionExpression', params, body };
		expect(print(/** @type {any} */ (wrapper), visitors).code).toBe(source);
	}
);

test('built-in visitors print the same whether or not they are printed directly', () => {
	const samples = new URL('./samples/', import.meta.url);
	let count = 0;

	for (const sample of fs.readdirSync(samples)) {
		for (const extension of /** @type {const} */ (['js', 'ts'])) {
			const file = new URL(`${sample}/input.${extension}`, samples);
			if (!fs.existsSync(file)) continue;

			/** @type {any} */
			let parsed;

			try {
				parsed = acornParse(fs.readFileSync(file, 'utf8'), { fileExtension: extension });
			} catch {
				continue; // not supported by this parser
			}

			const { ast, comments } = parsed;
			const direct = print(ast, ts({ comments }));
			const collected = print(ast, { ...ts({ comments }) });

			expect(collected.code, sample).toBe(direct.code);
			expect(collected.map.mappings, sample).toBe(direct.map.mappings);
			count += 1;
		}
	}

	expect(count).toBeGreaterThan(50);
});

test('built-in visitors can be changed in place', () => {
	const { ast } = acornParse('a = [b];', { fileExtension: 'js' });

	/** @type {any} */
	const visitors = ts();

	visitors.Identifier = (/** @type {any} */ node, /** @type {Context} */ context) => {
		const child = context.new();
		child.write(node.name.toUpperCase());
		context.append(child);
	};

	expect(print(ast, visitors).code).toBe('A = [B];');
});

test.each([
	['call', 'foo(a, bar(b // c\n).d, e);'],
	['array', '[bar(b // c\n).d, bar(e), bar(f // g\n).h];'],
	['conditional', 'a ? bar(b // c\n).d : bar(e // f\n).g;'],
	['declarations', 'let a = bar(b // c\n).d, e = 1;'],
	['nested', 'foo([a, [bar(b // c\n).d, "\\\n\t\t\t"]], e);']
])('a comment does not indent the code after it (%s)', (_, source) => {
	const { ast, comments } = acornParse(`{ ${source} }`, { fileExtension: 'js' });

	const direct = print(ast, ts({ comments }));
	const collected = print(ast, { ...ts({ comments }) });

	expect(direct.code).toMatch(/\n\t\)\./);
	expect(collected.code).toBe(direct.code);
	expect(collected.map.mappings).toBe(direct.map.mappings);
});

test.each([
	['tuple', (/** @type {string} */ a) => `type T = [${a}];`],
	['type argument', (/** @type {string} */ a) => `type T = Foo<${a}>;`],
	['union', (/** @type {string} */ a) => `type T = (${a.replace('|', '&')}) | ${a};`],
	['call', (/** @type {string} */ a) => `foo(b as [${a}], c);`],
	['nested', (/** @type {string} */ a) => `type T = [[Foo<${a}>], ${a}];`]
])('keeps the indentation of content that starts with a newline (%s)', (_, wrap) => {
	const long = 'A'.repeat(33);
	const { ast } = acornParse(wrap(`${long} | ${long}`));

	const direct = print(ast, ts());
	const collected = print(ast, { ...ts() });

	expect(direct.code).toBe(collected.code);
	expect(direct.map.mappings).toBe(collected.map.mappings);
});

test('sourcemaps are independent of what is printed afterwards or in the meantime', () => {
	const parse = (/** @type {string} */ source) => acornParse(source, { fileExtension: 'js' }).ast;
	const [a, b] = [parse('foo(bar, [baz]);\n'.repeat(200)), parse('a = b + c;\n'.repeat(300))];

	const expected_a = print(a, ts()).map.mappings;
	const expected_b = print(b, ts()).map.mappings;

	const first = print(a, ts());
	const second = print(b, ts());
	expect(second.map.mappings).toBe(expected_b);
	expect(first.map.mappings).toBe(expected_a);

	/** @type {any} */
	let inner;

	const outer = print(
		a,
		ts({
			getLeadingComments: () => {
				inner ??= print(b, ts());
				return undefined;
			}
		})
	);

	expect(outer.map.mappings).toBe(expected_a);
	expect(inner.map.mappings).toBe(expected_b);

	const broken = /** @type {any} */ ({ type: 'Program', body: [a.body[0], { type: 'Nope' }] });
	expect(() => print(broken, ts())).toThrow('Not implemented: Nope');
	expect(print(a, ts()).map.mappings).toBe(expected_a);
});
