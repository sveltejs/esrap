// @ts-check
import { expect, test } from 'vitest';
import { print } from '../src/index.js';
import ts from '../src/languages/ts/index.js';
import { acornParse } from './common.js';

test.each([
	["import('a'); // outside", 'options', "import('a', added); // outside"],
	['f(a); // outside', 'arguments', 'f(a, added); // outside']
])('arguments without a location do not attract comments: %s', (source, where, expected) => {
	const { ast, comments } = acornParse(source, { fileExtension: 'js' });
	const call = /** @type {any} */ (ast.body[0]).expression;
	const added = { type: 'Identifier', name: 'added' };

	if (where === 'options') call.options = added;
	else call.arguments.push(added);

	expect(print(ast, ts({ comments })).code).toBe(expected);
});

test('an import() without a location does not attract comments', () => {
	const { ast, comments } = acornParse("import('a'); // outside", { fileExtension: 'js' });
	delete (/** @type {any} */ (ast.body[0]).expression.loc);
	expect(print(ast, ts({ comments })).code).toBe("import('a'); // outside");
});

test('a cast stays with an expression that a transform wrapped', () => {
	const { ast, comments } = acornParse('import(a, /** @type {ImportCallOptions} */ (b));', {
		fileExtension: 'js'
	});
	const call = /** @type {any} */ (ast.body[0]).expression;
	call.options = {
		type: 'ObjectExpression',
		properties: [{ type: 'SpreadElement', argument: call.options }]
	};

	expect(print(ast, ts({ comments })).code).toBe(
		'import(a, { .../** @type {ImportCallOptions} */ (b) });'
	);
});

test('a comment before import() options stays on its own line', () => {
	const source = 'import(a, /* @ts-expect-error */\n\tb);';
	const { ast, comments } = acornParse(source, { fileExtension: 'js' });
	expect(print(ast, ts({ comments })).code).toMatch(/\/\* @ts-expect-error \*\/\n\s*b/);
});

test('a cast of import() options applies to all of them', () => {
	const source = 'import(a, /** @type {ImportCallOptions} */ ((b ?? c).d));';
	const { ast, comments } = acornParse(source, { fileExtension: 'js' });
	expect(print(ast, ts({ comments })).code).toBe(source);
});

test('a bracket in a comment does not take the place of the closing parenthesis', () => {
	const source = 'f(\n/* g(\n  x\n)\n*/\n);';
	/** @type {any[]} */
	const tokens = [];
	const { ast, comments } = acornParse(source, { fileExtension: 'js', tokens });
	const { code, map } = print(ast, ts({ comments }), { tokens, sourceMapEncodeMappings: false });

	const mappings = /** @type {any[][][]} */ (/** @type {any} */ (map.mappings));
	const mapped = mappings.flatMap((line, i) =>
		line.filter((mapping) => mapping[2] === 5 && mapping[3] === 0).map((mapping) => [i, mapping[0]])
	);
	const lines = code.split('\n');
	expect(mapped).toEqual([[lines.length - 1, 0]]);
	expect(lines.at(-1)).toBe(');');
});
