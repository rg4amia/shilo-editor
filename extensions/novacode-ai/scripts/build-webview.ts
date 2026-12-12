/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Builds the cockpit bundle: webview/*.ts and the pure modules it shares with the extension
// (src/protocol, src/state) are transpiled, file by file, to ES modules in media/cockpit/.
// No bundler and no dependency: the webview loads them with <script type="module">.
// Usage: node --experimental-strip-types scripts/build-webview.ts [--check]

import * as ts from 'typescript';
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const OUT = join(root, 'media', 'cockpit');
const SOURCES = ['webview', 'src/protocol', 'src/state'];

export function sourceFiles(): string[] {
	return SOURCES.flatMap(dir => readdirSync(join(root, dir)).filter(name => name.endsWith('.ts')).map(name => `${dir}/${name}`));
}

export function transpile(file: string): string {
	const source = readFileSync(join(root, file), 'utf8');
	return ts.transpileModule(source, {
		fileName: file,
		compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, rewriteRelativeImportExtensions: true, sourceMap: false, removeComments: false },
	}).outputText;
}

export function outputPath(file: string): string {
	return join(OUT, file.replace(/\.ts$/, '.js'));
}

if (process.argv[1] === import.meta.filename) {
	const check = process.argv.includes('--check');
	let stale = 0;
	for (const file of sourceFiles()) {
		const output = outputPath(file);
		const code = transpile(file);
		if (check) {
			if (!existsSync(output) || readFileSync(output, 'utf8') !== code) {
				console.error(`stale: ${output}`);
				stale++;
			}
		} else {
			mkdirSync(dirname(output), { recursive: true });
			writeFileSync(output, code);
		}
	}
	if (check && stale) {
		process.exit(1);
	}
	console.log(check ? 'cockpit bundle is up to date' : `cockpit bundle written to ${OUT}`);
}
