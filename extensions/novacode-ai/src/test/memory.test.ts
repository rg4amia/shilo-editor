/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatMessage } from '../azureClient.ts';
import { appendMemory, consistentLength, contextWindow, leanContextWindow, MEMORY_HEADER, searchSessions, shrinkOlderToolMessages, splitForCompaction } from '../chat/memory.ts';

const call = (id: string): ChatMessage => ({ role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: 'read_file', arguments: '{}' } }] });
const result = (id: string, size = 10): ChatMessage => ({ role: 'tool', tool_call_id: id, content: 'x'.repeat(size) });

/** A long agent turn (many tool steps) followed by « continuer »: the bug seen with the 20-message window. */
const longTask: ChatMessage[] = [
	{ role: 'user', content: 'Ajoute la gestion des produits' },
	...Array.from({ length: 15 }, (_, i) => [call(`c${i}`), result(`c${i}`)]).flat(),
	{ role: 'assistant', content: '[Limite atteinte]' },
	{ role: 'user', content: 'continuer' },
];

test('« continuer » after a long task keeps the original request', () => {
	const window = contextWindow(longTask, 100_000);
	assert.deepStrictEqual({ first: window.messages[0].content, size: window.messages.length, dropped: window.droppedTurns }, { first: 'Ajoute la gestion des produits', size: longTask.length, dropped: 0 });
});

test('turns that do not fit are reported for compaction; the current turn is always kept', () => {
	const history: ChatMessage[] = [{ role: 'user', content: 'a'.repeat(500) }, { role: 'assistant', content: 'ok' }, { role: 'user', content: 'b'.repeat(500) }];
	const window = contextWindow(history, 600);
	const split = splitForCompaction(history, 1);
	assert.deepStrictEqual(
		{ kept: window.messages.length, dropped: window.droppedTurns, older: split.older.length, recent: split.recent.length, tiny: contextWindow(history, 1).messages.length },
		{ kept: 1, dropped: 1, older: 2, recent: 1, tiny: 1 });
});

test('old tool outputs are shortened, recent ones are kept', () => {
	const sizes = shrinkOlderToolMessages([call('a'), result('a', 5000), call('b'), result('b', 5000)], 1).map(m => typeof m.content === 'string' ? m.content.length : 0);
	assert.deepStrictEqual([sizes[1] < 1700, sizes[3]], [true, 5000]);
});

test('after an interruption, only complete tool exchanges are kept', () => {
	const history: ChatMessage[] = [{ role: 'user', content: 'q' }, call('a'), result('a'), { role: 'assistant', content: null, tool_calls: [...call('b').tool_calls!, ...call('c').tool_calls!] }, result('b')];
	assert.deepStrictEqual([consistentLength(history, 1), consistentLength(history.slice(0, 2), 1)], [3, 1]);
});

test('memory facts are appended once, without duplicates', () => {
	const first = appendMemory('', 'Les tests se lancent avec flutter test', '2026-12-09');
	const again = appendMemory(first.content, 'les tests se lancent avec FLUTTER TEST', '2026-12-10');
	assert.deepStrictEqual({ added: [first.added, again.added], content: again.content }, {
		added: [true, false],
		content: `${MEMORY_HEADER.trimEnd()}\n- Les tests se lancent avec flutter test (2026-12-09)\n`,
	});
});

test('past conversations are searchable', () => {
	const sessions = [
		{ id: '1', title: 'Panier', updatedAt: 0, history: [{ role: 'user' as const, content: 'Corrige le calcul du panier' }] },
		{ id: '2', title: 'Auth', updatedAt: 0, history: [{ role: 'user' as const, content: 'Ajoute la connexion Google' }] },
	];
	const found = searchSessions(sessions, 'panier calcul');
	assert.deepStrictEqual([found.includes('Panier'), found.includes('Auth'), searchSessions(sessions, 'panier', '1')], [true, false, 'Aucune conversation passée ne correspond.']);
});

test('compaction waits until cutting old tool outputs hard is not enough', () => {
	const bigTurn: ChatMessage[] = [{ role: 'user', content: 'lis tout' }, call('a'), result('a', 3000), { role: 'assistant', content: 'fait' }];
	const history: ChatMessage[] = [...bigTurn, { role: 'user', content: 'suite' }];
	assert.deepStrictEqual(
		{ normal: contextWindow(history, 1000).droppedTurns, lean: leanContextWindow(history, 1000).needsCompaction, tooSmall: leanContextWindow(history, 50).needsCompaction },
		{ normal: 1, lean: false, tooSmall: true },
	);
});
