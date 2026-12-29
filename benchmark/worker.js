// @ts-check
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { minify } from 'oxc-minify';
import { acornParse } from '../test/common.js';

/**
 * @typedef {{ name: string, times: number[], hash: string }} Result
 * @typedef {{ file: string, source: string }} Input
 * @typedef {{ code: string, map?: string }} Output
 */

const WARMUP_TIME = 300;
const MEASURE_TIME = 200;
const MIN_ITERATIONS = 5;

const root = new URL('..', import.meta.url);

/**
 * @param {string} path
 * @returns {Input}
 */
const read = (path) => ({
	file: path.slice(path.lastIndexOf('/') + 1),
	source: readFileSync(new URL(path, root), 'utf8')
});

/** @param {Input} input */
const parse = ({ file, source }) =>
	acornParse(source, { fileExtension: file.endsWith('.ts') ? 'ts' : 'js' });

/**
 * Some samples use syntax that Acorn doesn't support
 * @param {Input} input
 */
function can_parse(input) {
	try {
		return !!parse(input);
	} catch {
		return false;
	}
}

/**
 * Real code whose version is pinned by the lockfile, plus every test sample as
 * a proxy for printing lots of small programs
 * @type {Record<string, Input[]>}
 */
const fixtures = {
	'acorn.mjs (230kB)': [read('node_modules/acorn/dist/acorn.mjs')],
	'typescript.d.ts (586kB)': [read('node_modules/typescript/lib/typescript.d.ts')],
	'test samples (many small files)': readdirSync(new URL('test/samples', root))
		.flatMap((name) => [`test/samples/${name}/input.js`, `test/samples/${name}/input.ts`])
		.filter((path) => existsSync(new URL(path, root)))
		.map(read)
		.filter(can_parse)
};

/**
 * Returns a function that prints `input`
 * @type {(input: Input) => (sourcemap: boolean) => Output}
 */
let prepare;

const target = process.argv[2];

if (target === 'oxc') {
	// oxc doesn't expose its codegen on its own. This is the closest thing to it — parsing
	// is included, so it is an upper bound on the time codegen takes
	prepare =
		({ file, source }) =>
		(sourcemap) => {
			const result = minify(file, source, {
				compress: false,
				mangle: false,
				codegen: { removeWhitespace: false },
				sourcemap
			});
			return { code: result.code, map: result.map?.mappings };
		};
} else {
	const src = pathToFileURL(`${target}/src/`);
	const { print } = await import(new URL('index.js', src).href);
	const { default: ts } = await import(new URL('languages/ts/index.js', src).href);

	prepare = (input) => {
		const { ast, comments } = parse(input);

		return (sourcemap) => {
			const result = print(ast, ts({ comments }));
			// strings are concatenated lazily. Reading a character forces the work to be done
			result.code.charCodeAt(0);
			return { code: result.code, map: sourcemap ? result.map.mappings : undefined };
		};
	};
}

/** @type {Result[]} */
const results = [];

for (const [name, inputs] of Object.entries(fixtures)) {
	const printers = inputs.map(prepare);

	for (const sourcemap of [false, true]) {
		const hash = createHash('sha256');
		for (const print of printers) hash.update(JSON.stringify(print(sourcemap)));

		/** @param {number} duration */
		const run = (duration) => {
			/** @type {number[]} */
			const times = [];
			const end = performance.now() + duration;

			while (times.length < MIN_ITERATIONS || performance.now() < end) {
				const start = performance.now();
				for (const print of printers) print(sourcemap);
				times.push(performance.now() - start);
			}

			return times;
		};

		run(WARMUP_TIME);
		globalThis.gc?.();
		const times = run(MEASURE_TIME);

		results.push({
			name: `${name}${sourcemap ? ' + sourcemap' : ''}`,
			times,
			hash: hash.digest('hex')
		});
	}
}

process.stdout.write(JSON.stringify(results));
