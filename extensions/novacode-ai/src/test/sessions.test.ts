/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatMessage } from '../azureClient.ts';
import { MAX_SESSIONS, type StoredSession, readSessions, relativeAge, sessionTitle, setPinned, summarizeSessions, transcriptFromHistory, trimForStorage, upsertSession } from '../chat/sessions.ts';

const history: ChatMessage[] = [
	{ role: 'tool', tool_call_id: 'orphan', content: 'x' },
	{ role: 'user', content: 'Pièce jointe : notes.md\n```\nhello\n```\n\n---\nCorrige le bug du panier' },
	{ role: 'assistant', content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'read_file', arguments: '{}' } }] },
	{ role: 'tool', tool_call_id: 'a', content: 'y'.repeat(5000) },
	{ role: 'assistant', content: 'Corrigé.' },
];

test('sessions keep the question, drop orphan tool messages and truncate long outputs', () => {
	const stored = trimForStorage(history);
	assert.deepStrictEqual({
		title: sessionTitle(history),
		first: stored[0].role,
		toolLength: (stored[2].content as string).length < 5000,
		transcript: transcriptFromHistory(stored),
	}, {
		title: 'Corrige le bug du panier',
		first: 'user',
		toolLength: true,
		transcript: [
			{ role: 'user', text: 'Corrige le bug du panier\n📎 notes.md' },
			{ role: 'tool', text: 'read_file' },
			{ role: 'assistant', text: 'Corrigé.' },
		],
	});
});

test('session list is capped, most recent first, and malformed entries are dropped', () => {
	let sessions = readSessions([{ id: 'bad' }, 'x']);
	for (let i = 0; i < MAX_SESSIONS + 5; i++) {
		sessions = upsertSession(sessions, { id: String(i), title: 't', updatedAt: i, history: [] });
	}
	sessions = upsertSession(sessions, { id: '10', title: 'again', updatedAt: 99, history: [] });
	assert.deepStrictEqual({ count: sessions.length, first: sessions[0].title, ids: sessions.slice(1, 3).map(s => s.id) }, { count: MAX_SESSIONS, first: 'again', ids: ['34', '33'] });
});

test('relative age uses short French units', () => {
	const now = Date.UTC(2026, 11, 9);
	const ago = (ms: number) => relativeAge(now - ms, now);
	assert.deepStrictEqual(
		[ago(10_000), ago(12 * 60_000), ago(23 * 3_600_000), ago(2 * 86_400_000), ago(8 * 86_400_000), ago(95 * 86_400_000), ago(800 * 86_400_000), relativeAge(now + 5_000, now)],
		['maintenant', '12 min', '23 h', '2 j', '1 sem.', '3 mois', '2 ans', 'maintenant'],
	);
});

test('pinned sessions survive eviction and new saves, and are listed first', () => {
	const session = (id: string, updatedAt: number, text = 'x'): StoredSession => ({ id, title: id, updatedAt, history: [{ role: 'user', content: text }] });
	let sessions = upsertSession([], session('old', 1, 'Corrige le panier'));
	sessions = setPinned(sessions, 'old', true);
	for (let i = 0; i < MAX_SESSIONS + 5; i++) {
		sessions = upsertSession(sessions, session(`s${i}`, 10 + i));
	}
	sessions = upsertSession(sessions, session('old', 100, 'Corrige le panier'));
	const now = 100 + 2 * 3_600_000;
	assert.deepStrictEqual({
		count: sessions.length,
		list: summarizeSessions(sessions, 's34', now).slice(0, 2),
		search: summarizeSessions(sessions, 's34', now, 'PANIER corrige').map(s => s.id),
	}, {
		count: MAX_SESSIONS,
		list: [
			{ id: 'old', title: 'old', age: '2 h', pinned: true, current: false },
			{ id: 's34', title: 's34', age: '2 h', pinned: false, current: true },
		],
		search: ['old'],
	});
});
