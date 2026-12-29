// @ts-check
import { parseSync } from 'oxc-parser';
import { expect, test } from 'vitest';
import { print } from '../src/index.js';
import ts from '../src/languages/ts/index.js';
import tsx from '../src/languages/tsx/index.js';
import { acornParse } from './common.js';

for (const [name, language] of Object.entries({ ts, tsx })) {
	for (const expression of [
		'function inner() {}',
		'class inner {}',
		'async function* inner() {}',
		'function inner() {} || null',
		'class inner {} ? 42 : 0'
	]) {
		for (const with_tokens of [false, true]) {
			test(`${name}: default export ${expression}, tokens ${with_tokens}`, async () => {
				const source = `export default (${expression});\nexport const visible = typeof inner;`;
				const tokens = with_tokens ? [] : undefined;
				const { ast } = acornParse(source, { fileExtension: 'js', tokens });
				const { code } = print(ast, language(), { tokens });

				expect(() => acornParse(code, { fileExtension: 'js' })).not.toThrow();
				const original = await import(`data:text/javascript,${encodeURIComponent(source)}`);
				const generated = await import(`data:text/javascript,${encodeURIComponent(code)}`);
				expect(generated.visible).toBe(original.visible);
				expect(typeof generated.default).toBe(typeof original.default);
				expect(generated.default?.name).toBe(original.default?.name);
			});
		}
	}
}

test.each([
	'export default @decorate class Inner {}',
	'export default @decorate class Inner {};',
	'export default  @decorate class Inner {};',
	'export default @decorate class Inner {}\n;',
	'export default\n@decorate\nclass Inner {};',
	'export default\n@decorate\nclass Inner {}\n;',
	'export default /* comment */ @decorate class Inner {};'
])(
	'a decorated class declaration that Acorn parses as an expression keeps its binding: %s',
	(declaration) => {
		const { ast } = acornParse(`${declaration}\nnew Inner();`);

		expect(print(ast, ts()).code).toBe('@decorate\nexport default class Inner {};\n\nnew Inner();');
	}
);

test.each([
	'export default (@decorate class Inner {})',
	'export default (@decorate class Inner {});',
	'export default(@decorate class Inner {})',
	'export default\n\t(@decorate class Inner {})',
	'export default (\n@decorate class Inner {}\n);'
])('a decorated class expression does not create a binding: %s', (declaration) => {
	const { ast } = acornParse(`const Inner = 42;\n${declaration}`);
	const expected = 'const Inner = 42;\n\nexport default (@decorate\nclass Inner {});';

	expect(print(ast, ts()).code).toBe(expected);

	const { program } = parseSync('input.ts', `const Inner = 42;\n${declaration}`, {
		preserveParens: false
	});

	expect(print(program, ts()).code).toBe(expected);
});

test.each([
	'(function () {} || a) as any',
	'(class {} ? 1 : 2) satisfies any',
	'(class {} ? 1 : 2)!'
])('does not parenthesize %s twice', (expression) => {
	const source = `export default ${expression};`;
	expect(print(acornParse(source).ast, ts()).code).toBe(source);
});

test.each([
	'import Inner from "a";',
	'import { a as Inner } from "a";',
	'export const { a: [{ ...Inner }] = [] } = b;',
	'export function Inner() {}',
	'class Inner {}',
	'enum Inner {}'
])('a decorated class expression does not conflict with other bindings: %s', (declaration) => {
	for (const source of [
		`${declaration}\nexport default (@decorate class Inner {});`,
		`export default (@decorate class Inner {});\n${declaration}`
	]) {
		const { code } = print(acornParse(source).ast, ts());
		expect(code).toContain('export default (@decorate\nclass Inner {});');
		expect(() => acornParse(code)).not.toThrow();
	}
});

test('a decorated default class can share its name with an interface', () => {
	const { ast } = acornParse('interface Inner {}\nexport default @decorate class Inner {}');
	expect(print(ast, ts()).code).toContain('@decorate\nexport default class Inner {}');
});
