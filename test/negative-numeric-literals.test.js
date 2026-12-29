// @ts-check
/** @import { TSESTree } from '@typescript-eslint/types' */
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { walk } from 'zimmerframe';
import { print } from '../src/index.js';
import { acornParse } from './common.js';
import ts from '../src/languages/ts/index.js';
import tsx from '../src/languages/tsx/index.js';

const source = readFileSync(
	new URL('./samples/negative-numeric-literals/input.js', import.meta.url),
	'utf8'
);

for (const [name, language] of Object.entries({ ts, tsx })) {
	for (const with_tokens of [false, true]) {
		for (const bigint_string of [false, true]) {
			test(`${name}: generated negative literals, tokens ${with_tokens}, bigint string ${bigint_string}`, () => {
				const tokens = with_tokens ? [] : undefined;
				const { ast } = acornParse(source, { fileExtension: 'js', tokens });
				const generated = walk(/** @type {TSESTree.Node} */ (ast), null, {
					UnaryExpression(node, { next }) {
						if (
							node.operator === '-' &&
							node.argument.type === 'Literal' &&
							(typeof node.argument.value === 'number' || typeof node.argument.value === 'bigint')
						) {
							const value = -node.argument.value;
							// Model constants created by AST builders, without a source spelling.
							return /** @type {any} */ ({
								type: 'Literal',
								loc: node.loc,
								...(typeof value === 'bigint' && bigint_string
									? { value: null, bigint: String(value) }
									: { value })
							});
						}

						next();
					}
				});
				const { code } = print(generated, language(), { tokens });
				expect(() => acornParse(code, { fileExtension: 'js' })).not.toThrow();
				expect(new Function(`${code}; return values;`)()).toEqual([
					1,
					4,
					-0,
					0,
					-0,
					1n,
					4n,
					0.5,
					1,
					3,
					'-1'
				]);
			});
		}
	}
}

test.each([
	['-0', { value: 0, raw: '-0' }],
	['-2', { raw: '-2' }],
	['-2n', { value: null, raw: '-2n' }]
])('uses the printed sign of a literal: %s', (printed, literal) => {
	const argument = { type: 'Literal', ...literal };
	const negation = { type: 'UnaryExpression', operator: '-', prefix: true, argument };
	const power = {
		type: 'BinaryExpression',
		operator: '**',
		left: argument,
		right: { type: 'Literal', value: 3 }
	};

	expect(print(negation, ts()).code).toBe(`- ${printed}`);
	expect(print(power, ts()).code).toBe(`(${printed}) ** 3`);
});

test('negative zero is not a valid key', () => {
	const { ast } = acornParse(
		'x = { 0: a, [0]: b }; class C { 0 = a; 0() {} [0] = b } type T = { 0: A; 0(): B };'
	);

	const generated = walk(/** @type {TSESTree.Node} */ (ast), null, {
		Literal: () => /** @type {any} */ ({ type: 'Literal', value: -0 })
	});

	expect(print(generated, ts()).code).toMatchInlineSnapshot(`
		"x = { 0: a, [-0]: b };

		class C {
			0 = a;

			0() {}

			[-0] = b;
		}

		type T = { 0: A; 0(): B };"
	`);
});

test.each([
	{ value: -0 },
	{ value: -0, raw: '' },
	{ value: -0, raw: '-0' },
	{ value: 0, raw: '-0' }
])('a negative zero can be both a key and a value: %o', (literal) => {
	const zero = { type: 'Literal', ...literal };
	const property = {
		type: 'Property',
		kind: 'init',
		computed: false,
		method: false,
		shorthand: false,
		key: zero,
		value: zero
	};
	const object = { type: 'ObjectExpression', properties: [property] };

	expect(print(object, ts()).code).toBe('{ 0: -0 }');
});
