// @ts-check
import { expect, test } from 'vitest';
import { print } from '../src/index.js';
import ts from '../src/languages/ts/index.js';
import { acornParse } from './common.js';

test.each([
	['((a + b)) * c;', '*'],
	['((a || b))();', '()'],
	['f((a, b));', '));'],
	['x = a && (\n\ta.hasOwnProperty(b) || c\n);', '('],
	['x = (a.constructor || b) && c;', '&&']
])('tokens after or around parentheses are mapped: %s', (source, text) => {
	/** @type {any[]} */
	const tokens = [];
	const { ast } = acornParse(source, { fileExtension: 'js', tokens });
	const { code, map } = print(ast, ts(), { tokens, sourceMapEncodeMappings: false });

	expect(/** @type {any} */ (map.mappings)[0]).toContainEqual([
		code.indexOf(text),
		0,
		0,
		source.indexOf(text)
	]);
});
