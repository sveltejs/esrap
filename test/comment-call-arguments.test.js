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

test.each([
	'f(a, /** @type {A} */ (b));',
	'f(a, /** @type {A} */ (b.c), d);',
	'f(a, /** @type {A} */ (b).c);',
	'f(a, /** @type {A} */ (b)(c), d);',
	'f(a, /** @type {A} */ (b) + c);',
	'import(a, /** @type {A} */ (b).c);'
])('a cast applies to the same expression as in the source: %s', (source) => {
	const { ast, comments } = acornParse(source, { fileExtension: 'js', preserveParens: true });
	expect(print(ast, ts({ comments })).code).toBe(source);
});

test('a cast of the start of an argument is not extended to all of it', () => {
	const { ast, comments } = acornParse('f(a, /** @type {A} */ (b).c);', { fileExtension: 'js' });
	expect(print(ast, ts({ comments })).code).toBe('f(a, /** @type {A} */ b.c);');
});
