/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contextMentionHelp, extractContextMentions, htmlToText, mergeContextMentions, parseContextCommand, readLimitedBody } from '../chat/contextMentions.ts';
import { extractMentions } from '../chat/chatOptions.ts';

test('context mentions are extracted, with URLs, and are not file paths', () => {
	assert.deepStrictEqual(extractContextMentions('Corrige @problems puis @git-changes.'), [
		{ name: 'problems' },
		{ name: 'git-changes' },
	]);
	assert.deepStrictEqual(extractContextMentions('Résume @url https://example.com/a?b=1 et @terminal'), [
		{ name: 'url', url: 'https://example.com/a?b=1' },
		{ name: 'terminal' },
	]);
	assert.deepStrictEqual(extractContextMentions('problemes sans arobase'), []);

	// `@problems` and `@url` are reserved: the file mention parser ignores them.
	assert.deepStrictEqual(extractMentions('@problems @terminal @src/app.ts'), [{ path: 'src/app.ts' }]);
});

test('/context arguments are parsed without rewriting the message', () => {
	assert.deepStrictEqual(parseContextCommand('/context problems git-changes'), {
		mentions: [{ name: 'problems' }, { name: 'git-changes' }],
		unknown: [],
	});
	assert.deepStrictEqual(parseContextCommand('/CONTEXT Terminal'), {
		mentions: [{ name: 'terminal' }],
		unknown: [],
	});
	assert.deepStrictEqual(parseContextCommand('/context url https://example.com/a?b=1 problems'), {
		mentions: [{ name: 'url', url: 'https://example.com/a?b=1' }, { name: 'problems' }],
		unknown: [],
	});
	assert.deepStrictEqual(parseContextCommand('/context'), { mentions: [], unknown: [] });
	assert.strictEqual(parseContextCommand('/diff'), undefined);
	assert.strictEqual(parseContextCommand('git status'), undefined);

	// Unknown words and a missing address are reported, not silently dropped.
	const bad = parseContextCommand('/context git-diff url ftp://example.com');
	assert.deepStrictEqual(bad?.mentions, []);
	assert.deepStrictEqual(bad?.unknown, ['git-diff', 'url (adresse http(s) attendue)', 'ftp://example.com']);

	// Order is kept and duplicates are removed when the command meets an `@` mention.
	assert.deepStrictEqual(
		mergeContextMentions([{ name: 'problems' }], [{ name: 'problems' }, { name: 'url', url: 'https://a.test' }]),
		[{ name: 'problems' }, { name: 'url', url: 'https://a.test' }],
	);
});

test('a web response is read up to a byte limit', async () => {
	const encoder = new TextEncoder();
	const stream = (...parts: string[]) => new ReadableStream<Uint8Array>({
		start(controller) {
			for (const part of parts) {
				controller.enqueue(encoder.encode(part));
			}
			controller.close();
		},
	});

	const big = await readLimitedBody({ body: stream('a'.repeat(100), 'b'.repeat(100)) }, 150);
	assert.strictEqual(big.text, `${'a'.repeat(100)}${'b'.repeat(50)}`);
	assert.strictEqual(big.truncated, true);

	const small = await readLimitedBody({ body: stream('café', ' et thé') }, 150);
	assert.strictEqual(small.text, 'café et thé');
	assert.strictEqual(small.truncated, false);

	const noStream = await readLimitedBody({ arrayBuffer: async () => encoder.encode('court').buffer as ArrayBuffer }, 150);
	assert.strictEqual(noStream.text, 'court');
	assert.strictEqual(noStream.truncated, false);
});

test('the prompt help line lists every context mention, built from the registry', () => {
	const help = contextMentionHelp();
	assert.ok(help.startsWith('@problems ('));
	for (const part of ['@terminal (', '@git-changes (', '@url <adresse> (']) {
		assert.ok(help.includes(part), part);
	}
});

test('HTML pages become readable text', () => {
	const html = '<html><head><title>T</title><style>p{}</style></head><body><h1>Titre</h1><p>Caf&eacute; &amp; th&eacute;</p><script>alert(1)</script></body></html>';
	const text = htmlToText(html);
	assert.ok(!text.includes('<') && !text.includes('alert'));
	assert.ok(text.includes('Titre') && text.includes('Café') && text.includes('&'));
	assert.ok(!/\n{3,}/.test(text));
});
