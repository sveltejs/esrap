// @ts-check
// Puts every kind of expression and type into every place that can hold one, and checks that
// the printer adds the parentheses it needs. The inputs are always parenthesized, but the AST
// doesn't say so, because `typescript-estree` drops parentheses (even the ones in types, which
// `acorn-typescript` keeps)
import * as typescript_estree from '@typescript-eslint/typescript-estree';
import { test } from 'vitest';
import { print } from '../../src/index.js';
import ts from '../../src/languages/ts/index.js';
import { check, expect_no_failures, normalize, parse_acorn } from './utils.js';

// prettier-ignore
const expressions = [
	'a', '1', '"s"', '`t`', '/r/', '{}', '{ a: 1 }', '[a]', 'function () {}', 'class {}', '() => a',
	'() => ({})', 'async () => a', 'a.b', 'a?.b', 'a?.()', 'a()', 'new a', 'new a()', 'new.target',
	'import("a")', 'a``', 'a++', '--a', '-a', '+a', 'typeof a', '!a', 'await a', 'yield', 'yield a',
	'yield* a', 'a + b', 'a - b', 'a * b', 'a ** b', 'a < b', 'a in b', 'a << b', 'a == b', 'a & b',
	'a && b', 'a || b', 'a ?? b', 'a ? b : c', 'a = b', 'a += b', '{ a } = b', 'a, b', 'a as T',
	'a satisfies T', 'a!', '<T>a', 'a<T>', 'let', 'async'
];

// prettier-ignore
const expression_parents = [
	'_.x', '_[x]', 'x[_]', '_?.x', '_()', '_?.()', 'x(_)', 'x(..._)', 'new _', 'new _()', '_`t`', '-_',
	'+_', 'typeof _', 'await _', 'yield _', 'yield* _', '_ + x', 'x + _', '_ - x', 'x - _', '_ * x',
	'x * _', '_ ** x', 'x ** _', '_ < x', 'x < _', '_ << x', 'x << _', '_ in x', 'x in _', '_ & x',
	'x & _', '_ && x', 'x && _', '_ || x', 'x || _', '_ ?? x', 'x ?? _', '_ ? x : y', 'x ? _ : y',
	'x ? y : _', 'x = _', 'x += _', '() => _', '_ as T', '_ satisfies T', '_!', '<T>_', '_<T>', '[_]',
	'[..._]', '{ x: _ }', '{ [_]: x }', '{ ..._ }', '`${_}`', 'class extends _ {}', 'import(_)'
];

const statements = [
	'_;',
	'for (_;;);',
	'for (x of _);',
	'for (_ of x);',
	'for (x in _);',
	'for (_ in x);',
	'for (let x = _;;);',
	'if (_);',
	'throw _;',
	'return _;',
	'class C { @(_) m() {} }',
	'class C { x = _ }',
	'class C { [_] = 1 }',
	'enum E { A = _ }',
	'function f(x = _) {}'
];

// prettier-ignore
const types = [
	'A', 'A[]', 'A["b"]', 'A | B', 'A & B', '() => A', 'new () => A', 'abstract new () => A',
	'keyof A', 'unique symbol', 'readonly A[]', 'A extends B ? C : D',
	'A extends infer U extends V ? C : D', 'typeof a', 'typeof a.b', 'import("a").B', '{ a: 1 }',
	'{ [K in A]: B }', '[A]', '`a${A}`', '"s"', '-1', 'this', 'A<B>'
];

// prettier-ignore
const type_parents = [
	'_[]', '_["x"]', 'X[_]', '_ | X', 'X | _', '_ & X', 'X & _', '() => _', 'keyof _',
	'_ extends X ? Y : Z', 'X extends _ ? Y : Z', 'X extends Y ? _ : Z', 'X extends Y ? Z : _', '[_]',
	'[_?]', '[..._]', '[n: _]', 'X<_>', '{ [K in _]: X }', '{ [K in X as _]: Y }', '`${_}`',
	'(x: _) => X'
];

/**
 * @param {string[]} parents
 * @param {string[]} children
 */
function combine(parents, children) {
	return parents.flatMap((parent) =>
		children.map((child) => parent.replace('_', () => `(${child})`))
	);
}

/** @param {string} source */
function parse(source) {
	return typescript_estree.parse(source, { suppressDeprecatedPropertyWarnings: true });
}

/** @param {string} source */
function in_function(source) {
	return `async function* f() { ${source} }`;
}

/**
 * TypeScript accepts some things that aren't valid JavaScript, such as `for (async of x);`
 * @param {string} source
 * @param {string} code
 */
function check_javascript(source, code) {
	const module = source.startsWith('export');
	let ast;

	try {
		ast = parse_acorn(source, module);
	} catch {
		return null; // it contains types
	}

	return check(normalize(ast), () => parse_acorn(code, module)).failure;
}

/**
 * @param {string[]} sources
 * @param {number} minimum
 */
function check_all(sources, minimum) {
	const failures = [];
	let checked = 0;

	for (const source of sources) {
		/** @type {any} */
		let ast;

		try {
			ast = parse(source);
		} catch {
			continue; // not everything can go everywhere
		}

		checked += 1;

		const { code } = print(ast, ts());
		const failure =
			check(normalize(ast), () => parse(code)).failure ?? check_javascript(source, code);
		if (failure) failures.push(`${failure}: ${source}`);
	}

	expect_no_failures(failures, checked, minimum);
}

test('expressions in expressions', { timeout: 60_000 }, () => {
	const sources = combine(expression_parents, expressions);
	check_all(
		sources.map((source) => in_function(`(${source});`)),
		3_200
	);
});

test('expressions in statements', { timeout: 60_000 }, () => {
	// some places also care about what the expression starts with, as in `({}).x;`
	const nested = combine(
		expression_parents.filter((parent) => parent.startsWith('_')),
		expressions
	);

	check_all(
		[
			...combine(statements, expressions).map(in_function),
			...combine(['_;', 'for (_;;);', 'for (_ of x);'], nested).map(in_function),
			...combine(['export default _;'], [...expressions, ...nested]).filter(
				(source) => !source.includes('yield') // not allowed at the top level
			)
		],
		4_500
	);
});

test('types in types', { timeout: 60_000 }, () => {
	check_all(
		combine(type_parents, types).map((source) => `type T = ${source};`),
		500
	);
});
