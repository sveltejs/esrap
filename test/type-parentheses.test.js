// @ts-check
import { expect, test } from 'vitest';
import { walk } from 'zimmerframe';
import { print } from '../src/index.js';
import ts from '../src/languages/ts/index.js';
import { acornParse } from './common.js';

/**
 * `acorn-typescript` keeps the parentheses in types. Other parsers, such as
 * `typescript-estree`, don't, and rely on the printer to add them back
 * @param {string} source
 */
function parse(source) {
	const { ast } = acornParse(source);

	return walk(/** @type {any} */ (ast), null, {
		TSParenthesizedType: (node, { visit }) => visit(node.typeAnnotation)
	});
}

test.each([
	'(A | B)[]',
	'(() => A)[]',
	'(keyof A)[]',
	'(A extends B ? C : D)[]',
	"(A & B)['x']",
	'keyof (A | B)',
	'keyof (A & B)',
	'(A | B) & C',
	'A & (B | C)',
	'(() => A) | B',
	'A | (() => B)',
	'(new () => A) & B',
	'A | (B extends C ? D : E)',
	'(() => A) extends B ? C : D',
	'(A extends B ? C : D) extends E ? F : G',
	'A extends (B extends C ? D : E) ? F : G',
	'A extends (() => B extends C ? D : E) ? F : G',
	'A extends (() => infer B extends C) ? D : E',
	'[(A | B)?]',
	'A extends (infer B)[] ? B : C',
	'A extends (infer B extends C) | D ? E : F',
	'A extends (infer B extends C) & D ? E : F',
	'A extends keyof (infer B extends C) | D ? E : F',
	'A extends infer B extends (C extends D ? E : F) ? G : H',
	'A extends infer B extends (() => C extends D ? E : F) ? G : H',
	'A extends [infer B extends (C extends D ? E : F)] ? G : H',
	'<T extends A extends B ? C : D>() => T',
	'A extends ((x: B) => x is infer C extends D) ? E : F',
	'A extends ((x: B) => asserts x is infer C extends D) ? E : F',
	'A extends ((x: B) => x is () => infer C extends D) ? E : F',
	'A extends ((x: B extends C ? D : E) => F) ? G : H',
	'A extends ((...x: B extends C ? D : E) => F) ? G : H',
	'A extends (new (x: B extends C ? D : E) => F) ? G : H',
	'A extends ((x: (y: B extends C ? D : E) => F) => G) ? H : I',
	'A extends (<T extends B extends C ? D : E>() => T) ? F : G',
	'A extends (<T = B extends C ? D : E>() => T) ? F : G',
	'A extends infer B extends ((x: C extends D ? E : F) => G) ? H : I'
])('preserves necessary parentheses: %s', (type) => {
	const source = `type T = ${type};`;
	expect(print(parse(source), ts()).code).toBe(source);
});

test.each([
	['(A)[]', 'A[]'],
	['(A[])[]', 'A[][]'],
	['(typeof a)[]', 'typeof a[]'],
	['(A & B) | C', 'A & B | C'],
	['(A | B) | C', 'A | B | C'],
	['() => (A | B)', '() => A | B'],
	['A extends (infer B extends C) ? D : E', 'A extends infer B extends C ? D : E'],
	['A extends (() => B) ? C : D', 'A extends () => B ? C : D'],
	[
		'A extends ((x: () => B extends C ? D : E) => F) ? G : H',
		'A extends (x: () => B extends C ? D : E) => F ? G : H'
	],
	[
		'A extends ((x: [B extends C ? D : E]) => x is F) ? G : H',
		'A extends (x: [B extends C ? D : E]) => x is F ? G : H'
	],
	['A extends B ? C : (D extends E ? F : G)', 'A extends B ? C : D extends E ? F : G']
])('omits unnecessary parentheses: %s', (input, expected) => {
	expect(print(parse(`type T = ${input};`), ts()).code).toBe(`type T = ${expected};`);
});

test('added parentheses do not take the place of those of a function type', () => {
	const source = 'type T = A extends () => (infer B extends C) ? D : E;';
	/** @type {any[]} */
	const tokens = [];
	const { ast } = acornParse(source, { tokens });
	const without_parens = walk(/** @type {any} */ (ast), null, {
		TSParenthesizedType: (node, { visit }) => visit(node.typeAnnotation)
	});
	const { code, map } = print(without_parens, ts(), { tokens, sourceMapEncodeMappings: false });

	expect(code).toBe('type T = A extends (() => infer B extends C) ? D : E;');

	/** @param {string} text */
	const get_columns = (text) =>
		/** @type {any} */ (map.mappings)[0]
			.filter((/** @type {number[]} */ mapping) => mapping[0] === code.indexOf(text))
			.map((/** @type {number[]} */ mapping) => mapping[3]);

	expect(get_columns(') =>')).toEqual([source.indexOf(') =>')]);
	expect(get_columns('=>')).toEqual([source.indexOf('=>')]);
	expect(get_columns(') ?')).not.toContain(source.indexOf(') =>'));
});
