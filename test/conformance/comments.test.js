// @ts-check
// Puts a comment before every token and checks that it's printed exactly once,
// without changing what the program does
import { test } from 'vitest';
import { print } from '../../src/index.js';
import ts from '../../src/languages/ts/index.js';
import { check, expect_known_failures, normalize, parse_acorn, programs, same } from './utils.js';

// `test262-parser-tests` rarely has parentheses in places where a newline is significant
const extra = [
	'function f() { return (a); }',
	'function f() { return (a).b; }',
	'function f() { return (a) + b; }',
	'function f() { throw (a); }',
	'function f() { throw (a).b; }',
	'function* f() { yield (a); }',
	'function* f() { yield (a).b; }',
	'f(); g();',
	'f(a, b); g();'
].map((source) => ({ name: 'extra', source, module: false }));

const inputs = [...extra, ...programs.filter(({ source }) => source.length <= 100)];

for (const [name, comment] of Object.entries({ block: '/*C*/', line: '//C\n' })) {
	test(`${name} comments`, { timeout: 120_000 }, async () => {
		/** @type {string[]} */
		const failures = [];
		let checked = 0;

		for (const { source, module } of inputs) {
			/** @type {import('acorn').Token[]} */
			const tokens = [];
			const expected = normalize(parse_acorn(source, module, { onToken: tokens }));

			for (const { start } of tokens) {
				const input = source.slice(0, start) + comment + source.slice(start);

				/** @type {any[]} */
				const comments = [];
				let ast;

				try {
					ast = parse_acorn(input, module, { onComment: comments });
				} catch {
					continue; // a newline isn't allowed here
				}

				if (!same(expected, normalize(ast))) continue; // the newline changed the meaning

				checked += 1;

				const { code } = print(ast, ts({ comments }));

				/** @type {any[]} */
				const printed = [];
				const result = check(expected, () => parse_acorn(code, module, { onComment: printed }));
				const failure =
					result.failure ??
					(printed.length === comments.length
						? null
						: `${printed.length} comments instead of ${comments.length}`);

				if (failure) failures.push(`${failure}: ${JSON.stringify(input)}`);
			}
		}

		await expect_known_failures(`comments-${name}`, checked, failures);
	});
}
