// @ts-check
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

/** @import { Result } from './worker.js' */

const ROUNDS = 5;

const root = fileURLToPath(new URL('..', import.meta.url));
const worker = fileURLToPath(new URL('./worker.js', import.meta.url));
const ref = process.argv[2];

/** @param {string[]} args */
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

/**
 * Check out the source as of `ref` inside this directory, so that it can still resolve `node_modules`
 * @param {string} ref
 */
function checkout(ref) {
	const sha = git('rev-parse', '--verify', `${ref}^{commit}`);
	const dir = fileURLToPath(new URL(`./.baseline/${sha}`, import.meta.url));

	if (!existsSync(dir)) {
		mkdirSync(dir, { recursive: true });
		try {
			for (const file of git('ls-tree', '-r', '--name-only', sha, 'package.json', 'src').split(
				'\n'
			)) {
				mkdirSync(dirname(`${dir}/${file}`), { recursive: true });
				writeFileSync(`${dir}/${file}`, git('show', `${sha}:${file}`));
			}
		} catch (error) {
			rmSync(dir, { recursive: true });
			throw error;
		}
	}

	return dir;
}

/** @param {string} dir */
async function size(dir) {
	const result = await build({
		stdin: {
			contents: `export { print } from './src/index.js'; export { default as ts } from './src/languages/ts/index.js';`,
			resolveDir: dir
		},
		// the languages import `esrap` itself
		alias: { esrap: `${dir}/src/index.js` },
		bundle: true,
		minify: true,
		format: 'esm',
		write: false
	});

	const { contents } = result.outputFiles[0];
	return { minified: contents.length, gzipped: gzipSync(contents).length };
}

/** @type {Map<string, string>} */
const targets = new Map();
if (ref) targets.set(ref, checkout(ref));
targets.set('current', root);
targets.set('oxc', 'oxc');

/** @type {Map<string, Result[]>} */
const results = new Map();

// each target gets its own process, so that they don't share JIT state. Alternating
// between them spreads any drift evenly, and since background load can only ever make things
// slower, the fastest run is the most reproducible one
for (let round = 0; round < ROUNDS; round += 1) {
	for (const [name, target] of targets) {
		// this is only here for orientation, it doesn't need to be precise
		if (target === 'oxc' && round > 0) continue;

		const output = execFileSync(process.execPath, ['--expose-gc', worker, target], {
			encoding: 'utf8',
			maxBuffer: 1 << 28
		});

		/** @type {Result[]} */ (JSON.parse(output)).forEach((result, i) => {
			const existing = results.get(name) ?? [];
			results.set(name, existing);
			if (existing[i]) existing[i].times.push(...result.times);
			else existing[i] = result;
		});
	}
}

const current = /** @type {Result[]} */ (results.get('current'));
const baseline = ref ? results.get(ref) : undefined;
const oxc = /** @type {Result[]} */ (results.get('oxc'));

console.log('fastest time per print, in milliseconds\n');
console.table(
	Object.fromEntries(
		current.map((result, i) => {
			const time = Math.min(...result.times);
			/** @type {Record<string, string>} */
			const row = {};

			if (baseline) {
				const before = Math.min(...baseline[i].times);
				row[ref] = before.toFixed(2);
				row.current = time.toFixed(2);
				row.speedup = `${(before / time).toFixed(2)}x`;
				row.output = baseline[i].hash === result.hash ? 'identical' : 'DIFFERENT';
			} else {
				row.current = time.toFixed(2);
			}

			row['oxc (parse + codegen)'] = Math.min(...oxc[i].times).toFixed(2);

			return [result.name, row];
		})
	)
);

console.log('\nbundle size of `print` and `ts`, in bytes\n');
console.table(
	Object.fromEntries(
		await Promise.all(
			[...targets]
				.filter(([name]) => name !== 'oxc')
				.map(async ([name, dir]) => [name, await size(dir)])
		)
	)
);
