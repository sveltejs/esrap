// @ts-check
import { expect, test } from 'vitest';
import { print } from '../src/index.js';
import tsx from '../src/languages/tsx/index.js';
import { acornParse } from './common.js';

test('a statement without a location does not attract the comments after it', () => {
	const { ast, comments } = acornParse('a(); if (b) { /* in if */ }');
	ast.body.splice(1, 0, /** @type {any} */ ({ type: 'DebuggerStatement' }));

	expect(print(ast, tsx({ comments })).code).toBe(
		'a();\n\ndebugger;\n\nif (b) {\n\t/* in if */\n}'
	);
});

test('a comment stays inside JSX braces when the expression has no location', () => {
	const { ast, comments } = acornParse('<a>{b /* c */}</a>;', { jsxMode: true });
	const element = /** @type {any} */ (ast.body[0]).expression;
	element.children[0].expression = { type: 'Identifier', name: 'd' };

	const { code } = print(ast, tsx({ comments }));
	const { ast: reparsed, comments: printed } = acornParse(code, { jsxMode: true });

	expect(printed.map((comment) => comment.value)).toEqual([' c ']);
	expect(/** @type {any} */ (reparsed.body[0]).expression.children).toHaveLength(1);
});
