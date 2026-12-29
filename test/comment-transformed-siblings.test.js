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

test('a block without a location does not discard the comments after it', () => {
	const { ast, comments } = acornParse('a(); b(/* arg */ c);');
	const block = { type: 'BlockStatement', body: [{ type: 'DebuggerStatement' }] };
	ast.body.splice(1, 0, /** @type {any} */ (block));

	expect(print(ast, tsx({ comments })).code).toBe('a();\n\n{\n\tdebugger;\n}\n\nb(/* arg */ c);');
});

test('a block without a location does not repeat the comments inside it', () => {
	const { ast, comments } = acornParse('a(); { /* one */ } b(/* two */ c);');
	const [, block] = ast.body;
	ast.body[1] = /** @type {any} */ ({ type: 'BlockStatement', body: [block] });

	expect(print(ast, tsx({ comments })).code).toBe(
		'a();\n\n{\n\t{\n\t\t/* one */\n\t}\n}\n\nb(/* two */ c);'
	);
});

test('a class field without a location keeps the comment next to its value', () => {
	const { ast, comments } = acornParse('class A {\n\t#a = b(); // comment\n\tc = 1;\n}');
	const { body } = /** @type {any} */ (ast.body[0]).body;
	body[0] = {
		type: 'PropertyDefinition',
		static: false,
		computed: false,
		key: { type: 'Identifier', name: '_a' },
		value: body[0].value
	};

	expect(print(ast, tsx({ comments })).code).toBe('class A {\n\t_a = b(); // comment\n\tc = 1;\n}');
});

test('a statement in a block without a location does not attract the comments after it', () => {
	const { ast, comments } = acornParse('if (a) { b(); } if (c) { /* comment */ }');
	ast.body[0] = /** @type {any} */ ({ type: 'BlockStatement', body: [ast.body[0]] });

	expect(print(ast, tsx({ comments })).code).toBe(
		'{\n\tif (a) {\n\t\tb();\n\t}\n}\n\nif (c) {\n\t/* comment */\n}'
	);
});

test('a method does not attract the comments in a class field without a location', () => {
	const { ast, comments } = acornParse('class A { a() {} #b = () => { /* comment */ }; }');
	const { body } = /** @type {any} */ (ast.body[0]).body;
	body[1] = {
		type: 'PropertyDefinition',
		static: false,
		computed: false,
		key: { type: 'Identifier', name: '_b' },
		value: body[1].value
	};

	const { code } = print(ast, tsx({ comments }));
	expect(code).toBe('class A {\n\ta() {}\n\n\t_b = () => {\n\t\t/* comment */\n\t};\n}');
});

test('a class field without a location or value keeps the comment next to its type', () => {
	const { ast, comments } = acornParse('class A {\n\ta: any; // comment\n\tb = 1;\n}');
	const { body } = /** @type {any} */ (ast.body[0]).body;
	body[0] = {
		type: 'PropertyDefinition',
		static: false,
		computed: false,
		key: { type: 'Identifier', name: 'c' },
		typeAnnotation: body[0].typeAnnotation,
		value: null
	};

	expect(print(ast, tsx({ comments })).code).toBe('class A {\n\tc: any; // comment\n\tb = 1;\n}');
});
