/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildContext, isSensitivePath, isShiloOutputPath, MAX_FILE_CHARS } from '../chat/contextBuilder.ts';
import { buildPath, findBinary } from '../tools/toolManager.ts';

test('attaches the active file with a relative path and a summary', () => {
	const built = buildContext({ file: { relativePath: 'app/Enums/BookingStatus.php', languageId: 'php', content: '<?php\nenum A {}\n' } }, 'improve');
	assert.deepStrictEqual(
		{ hasPath: built.text.includes('app/Enums/BookingStatus.php'), endsWithQuestion: built.text.endsWith('improve'), summary: built.summary },
		{ hasPath: true, endsWithQuestion: true, summary: 'app/Enums/BookingStatus.php (3 lignes)' });
});

test('never attaches secret files', () => {
	assert.deepStrictEqual(['.env', 'config/.env.prod', 'keys/server.pem', 'src/app.ts'].map(isSensitivePath), [true, true, true, false]);
	const built = buildContext({ file: { relativePath: '.env', languageId: 'dotenv', content: 'KEY=secret' } }, 'q');
	assert.deepStrictEqual({ text: built.text, summary: built.summary }, { text: 'q', summary: '' });
});

test('truncates oversized files and prefers compressed content', () => {
	const big = buildContext({ file: { relativePath: 'a.ts', languageId: 'ts', content: 'x'.repeat(MAX_FILE_CHARS + 10) } }, 'q');
	assert.match(big.summary, /tronqué/);
	const compressed = buildContext({ file: { relativePath: 'a.ts', languageId: 'ts', content: 'long content' }, compressedContent: 'short' }, 'q');
	assert.ok(compressed.text.includes('short') && !compressed.text.includes('long content'));
});

test('tool lookup searches ~/.local/bin and homebrew before PATH', async () => {
	assert.ok(buildPath('/bin', '/home/u').startsWith('/home/u/.local/bin'));
	assert.equal(await findBinary('definitely-not-a-real-binary-xyz', '/nonexistent', '/nonexistent'), undefined);
});

test('Shilo run logs and saved tool outputs are never attached as the active file', () => {
	assert.deepStrictEqual(
		['.shilo/traces/abc.jsonl', './.shilo/tool-output/x.txt', '.shilo/memory.md', 'app/traces/log.ts'].map(isShiloOutputPath),
		[true, true, false, false],
	);
});
