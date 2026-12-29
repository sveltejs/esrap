// @ts-check
import { expect, test } from 'vitest';
import { print } from '../src/index.js';
import ts from '../src/languages/ts/index.js';
import { acornParse } from './common.js';

// `let` is only an identifier in sloppy mode, so these can't be samples
test.each(['(let as T);', '(let satisfies T);', 'let! as T;'])('%s', (source) => {
	const { ast } = acornParse(source, { sourceType: 'script' });
	expect(print(ast, ts()).code).toBe(source);
});

test.each([
	'(let[a]);',
	'(let[a] = b);',
	'(let[a].b());',
	'let.a[b];',
	'let(a);',
	'let + a;',
	'a = let[b];',
	'for ((let); ; ) ;',
	'for ((let[a]); ; ) ;',
	'for ((let) of a) ;',
	'for ((let.a) of b) ;',
	'for ((let[a]) in b) ;',
	'for ((async) of a) ;',
	'for (async.a of b) ;',
	'for (let a of b) ;'
])('%s', (source) => {
	const { ast } = acornParse(source, { sourceType: 'script', fileExtension: 'js' });
	const { code } = print(ast, ts());

	expect(code).toBe(source);
	expect(() => acornParse(code, { sourceType: 'script', fileExtension: 'js' })).not.toThrow();
});
