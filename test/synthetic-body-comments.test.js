// @ts-check
import { expect, test } from 'vitest';
import { print } from '../src/index.js';
import { acornParse } from './common.js';
import ts from '../src/languages/ts/index.js';

test('keeps the comments after a synthetic block body', () => {
	const input = `const a = 1;

// Leading
export const b = 2; // Trailing
`;
	const { ast, comments } = acornParse(input);

	// no `loc`, like a node an add-on or codemod inserts
	const synthetic = /** @type {any} */ ({
		type: 'FunctionDeclaration',
		id: { type: 'Identifier', name: 'c' },
		params: [],
		body: {
			type: 'BlockStatement',
			body: [{ type: 'ReturnStatement', argument: { type: 'Literal', value: 3, raw: '3' } }]
		}
	});
	ast.body.splice(1, 0, synthetic);

	const { code } = print(ast, ts({ comments }));

	expect(code).toBe(`const a = 1;

function c() {
	return 3;
}

// Leading
export const b = 2; // Trailing`);
});
