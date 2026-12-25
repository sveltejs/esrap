// @ts-check
import { parse } from 'acorn';
import { expect, test } from 'vitest';
import { print } from '../src/index.js';
import ts from '../src/languages/ts/index.js';
import tsx from '../src/languages/tsx/index.js';
import { acornParse } from './common.js';

for (const [name, language] of /** @type {const} */ ([
	['ts', ts],
	['tsx', tsx]
])) {
	test(`${name} preserves explicit properties when shorthand normalization is disabled`, () => {
		const source = 'var x = 1; var o = { x: x };';
		const { ast } = acornParse(source, { fileExtension: 'js' });
		const output = print(ast, language({ normalizeShorthand: false })).code;

		expect(output).toContain('x: x');
		expect(() => parse(output, { ecmaVersion: 5 })).not.toThrow();
	});

	test(`${name} keeps existing shorthand and default normalization`, () => {
		const { ast } = acornParse('const x = 1; const o = { x, y: y, [x]: x };', {
			fileExtension: 'js'
		});
		expect(print(ast, language({ normalizeShorthand: false })).code).toContain(
			'{ x, y: y, [x]: x }'
		);
		expect(print(ast, language()).code).toContain('{ x, y, [x]: x }');
	});
}
