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
	'<T extends A extends B ? C : D>() => T'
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
	['A extends B ? C : (D extends E ? F : G)', 'A extends B ? C : D extends E ? F : G']
])('omits unnecessary parentheses: %s', (input, expected) => {
	expect(print(parse(`type T = ${input};`), ts()).code).toBe(`type T = ${expected};`);
});
