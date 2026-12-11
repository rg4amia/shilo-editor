/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_INSTRUCTIONS_CHARS, projectInstructionBlocks, projectInstructionsText } from '../chat/agentSources.ts';
import { clipText } from '../chat/text.ts';

test('project instructions are read once each, root files first, then rule folders', async () => {
	const files: Record<string, string> = {
		'AGENTS.md': 'instructions agents',
		'CLAUDE.md': 'instructions claude',
		'.clinerules': 'clinerules en fichier',
		'.shilo/rules/b.md': 'règle b',
		'.shilo/rules/a.md': 'règle a',
		'.shilo/rules/notes.txt': 'pas une règle',
		'.clinerules/z.md': 'clinerule en dossier',
		'.claude/rules/c.md': 'règle claude',
	};
	const folders: Record<string, string[]> = {
		'.shilo/rules': ['b.md', 'a.md', 'notes.txt'],
		'.clinerules': ['z.md'],
		'.claude/rules': ['c.md'],
	};
	const blocks = await projectInstructionBlocks({
		read: async path => files[path],
		list: async path => folders[path],
	});

	assert.deepStrictEqual(blocks.map(block => block.split('\n')[0]), [
		'--- AGENTS.md ---',
		'--- CLAUDE.md ---',
		'--- .clinerules ---',
		'--- .shilo/rules/a.md ---',
		'--- .shilo/rules/b.md ---',
		'--- .clinerules/z.md ---',
		'--- .claude/rules/c.md ---',
	]);
	assert.ok(blocks[0].endsWith('instructions agents'));
	assert.ok(!blocks.some(block => block.includes('notes.txt')));

	// Absent, empty and non-Markdown sources add nothing.
	const empty = await projectInstructionBlocks({
		read: async path => (path === 'SHILO.md' ? '   ' : undefined),
		list: async () => undefined,
	});
	assert.deepStrictEqual(empty, []);
});

test('all project instructions share one budget and one truncation marker', async () => {
	const read = async (path: string) => (path === 'AGENTS.md' ? 'a'.repeat(10_000) : path === 'CLAUDE.md' ? 'b'.repeat(10_000) : undefined);
	const text = await projectInstructionsText({ read, list: async () => undefined });
	assert.ok(text.length <= MAX_INSTRUCTIONS_CHARS + 20);
	assert.ok(text.endsWith('[… tronqué]'));
	assert.ok((text.match(/b/g) ?? []).length < 5_000, 'the second file is cut by the shared budget');
});

test('clipText keeps short text and cuts long text at a line break', () => {
	assert.strictEqual(clipText('court', 100), 'court');
	assert.strictEqual(clipText('abc', 0), '');
	const long = clipText(`${'x'.repeat(50)}\n${'y'.repeat(100)}`, 80);
	assert.strictEqual(long, `${'x'.repeat(50)}\n[… tronqué]`);
	const noBreak = clipText('z'.repeat(120), 20);
	assert.strictEqual(noBreak, `${'z'.repeat(20)}\n[… tronqué]`);
	assert.strictEqual(clipText('z'.repeat(120), 20, '…'), `${'z'.repeat(20)}\n…`);
});
