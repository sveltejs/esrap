// @ts-check
// Prints every program in `test262-parser-tests` and checks that it still means the same
import { test } from 'vitest';
import { print } from '../../src/index.js';
import ts from '../../src/languages/ts/index.js';
import {
	check,
	expect_known_failures,
	normalize,
	parse_acorn,
	parse_oxc,
	programs
} from './utils.js';

for (const [name, parse] of Object.entries({ acorn: parse_acorn, oxc: parse_oxc })) {
	test(`programs keep their meaning, parser: ${name}`, { timeout: 60_000 }, async () => {
		const failures = [];
		let checked = 0;

		for (const { name, source, module } of programs) {
			let ast;

			try {
				ast = parse(source, module);
			} catch {
				continue; // not supported by this parser
			}

			checked += 1;

			const expected = normalize(ast);
			const { code } = print(ast, ts());
			const result = check(expected, () => parse(code, module));
			const failure =
				result.failure ?? (print(result.ast, ts()).code === code ? null : 'not idempotent');

			if (failure) failures.push(`${failure}: ${name} ${JSON.stringify(source)}`);
		}

		await expect_known_failures(`programs-${name}`, checked, failures);
	});
}

const LEAVES = new Set(['Identifier', 'PrivateIdentifier', 'Literal', 'ThisExpression']);

/**
 * @param {any} node
 * @param {any[]} leaves
 */
function collect_leaves(node, leaves = []) {
	if (LEAVES.has(node?.type)) {
		leaves.push(node);
	} else if (node && typeof node === 'object') {
		for (const key in node) {
			if (key !== 'loc') collect_leaves(node[key], leaves);
		}
	}

	return leaves;
}

// If printing didn't change the AST, the nth leaf of the output comes from the nth
// leaf of the input. That tells us the correct mapping without having to write it down
test('sourcemaps point to where each leaf came from', { timeout: 60_000 }, async () => {
	const failures = [];
	let checked = 0;

	for (const { name, source, module } of programs) {
		const ast = parse_acorn(source, module);
		const expected = normalize(ast);
		const { code, map } = print(ast, ts(), { sourceMapEncodeMappings: false });
		const result = check(expected, () => parse_acorn(code, module));

		if (result.failure) continue; // reported above

		const originals = collect_leaves(ast);
		const leaves = collect_leaves(result.ast);

		if (originals.length !== leaves.length) {
			failures.push(`different leaves: ${name} ${JSON.stringify(source)}`);
			continue;
		}

		for (let i = 0; i < leaves.length; i += 1) {
			const generated = leaves[i].loc.start;
			const original = originals[i].loc.start;
			checked += 1;

			const is_mapped = map.mappings[generated.line - 1].some(
				(/** @type {number[]} */ [column, , line, original_column]) =>
					column === generated.column &&
					line === original.line - 1 &&
					original_column === original.column
			);

			if (!is_mapped) {
				failures.push(
					`${original.line}:${original.column} is not mapped: ${name} ${JSON.stringify(source)}`
				);
			}
		}
	}

	await expect_known_failures('sourcemaps', checked, failures);
});
