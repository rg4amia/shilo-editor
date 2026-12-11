/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Saved conversations: storage trimming and transcript rebuilding. No dependency on `vscode`.

import type { ChatMessage, ContentPart } from '../azureClient';
import type { PlanStep } from '../agent/toolDefs';
import { splitTurns, totalChars } from './memory.ts';

export interface StoredSession {
	readonly id: string;
	readonly title: string;
	readonly updatedAt: number;
	readonly history: readonly ChatMessage[];
	/** Last plan shown with update_plan. */
	readonly plan?: readonly PlanStep[];
	/** Pinned sessions are listed first and never evicted by newer ones. */
	readonly pinned?: boolean;
	/** Project snapshots taken before user messages: `index` is the message's position in `history`. */
	readonly checkpoints?: readonly StoredCheckpoint[];
}

export interface StoredCheckpoint {
	readonly index: number;
	readonly id: string;
	/** Snapshot id (git tree) in the project's hidden snapshot repository. */
	readonly tree: string;
}

/** What the conversation lists of the panel show for a session. */
export interface SessionSummary {
	readonly id: string;
	readonly title: string;
	/** Relative age of the last activity, e.g. `23 h`. */
	readonly age: string;
	readonly pinned: boolean;
	readonly current: boolean;
}

export interface TranscriptItem {
	readonly role: 'user' | 'assistant' | 'tool';
	readonly text: string;
	/** Checkpoint of a user message, to go back to the state before it. */
	readonly checkpoint?: string;
}

export const MAX_SESSIONS = 30;
const MAX_STORED_CHARS = 400_000;
const MAX_STORED_TOOL_CHARS = 4_000;
const ATTACHMENT_SEPARATOR = '\n\n---\n';

function contentText(content: ChatMessage['content']): string {
	if (typeof content === 'string') {
		return content;
	}
	return (content ?? []).filter((p): p is Extract<ContentPart, { type: 'text' }> => p.type === 'text').map(p => p.text).join('\n');
}

/** The question typed by the user, without inlined attachments. */
export function userQuestion(content: ChatMessage['content']): string {
	const text = contentText(content);
	if (!text.startsWith('Pièce jointe : ') && !text.startsWith('[Image')) {
		return text;
	}
	const names = [...text.matchAll(/^Pièce jointe : (?<name>.+)$/gm)].map(m => m.groups?.name ?? '');
	const at = text.lastIndexOf(ATTACHMENT_SEPARATOR);
	const question = at >= 0 ? text.slice(at + ATTACHMENT_SEPARATOR.length) : text;
	return names.length ? `${question}\n📎 ${names.join(', ')}` : question;
}

export function sessionTitle(history: readonly ChatMessage[]): string {
	const first = history.find(m => m.role === 'user');
	const text = first ? userQuestion(first.content).split('\n')[0].trim() : '';
	return text.length > 70 ? `${text.slice(0, 69)}…` : text || 'Conversation sans titre';
}

/**
 * Keeps the storage small without breaking turns: long tool outputs are truncated, then the most
 * recent whole turns are kept within MAX_STORED_CHARS (the last turn always, with its question).
 */
export function trimForStorage(history: readonly ChatMessage[]): ChatMessage[] {
	const shrunk = history.map(m => m.role === 'tool' && typeof m.content === 'string' && m.content.length > MAX_STORED_TOOL_CHARS
		? { ...m, content: `${m.content.slice(0, MAX_STORED_TOOL_CHARS)}\n[… tronqué]` }
		: m);
	const turns = splitTurns(shrunk);
	const kept: ChatMessage[][] = [];
	let used = 0;
	for (let i = turns.length - 1; i >= 0; i--) {
		const size = totalChars(turns[i]);
		if (kept.length > 0 && used + size > MAX_STORED_CHARS) {
			break;
		}
		kept.unshift(turns[i]);
		used += size;
	}
	return kept.flat();
}

/**
 * Inserts or replaces a session, most recent first, capped at MAX_SESSIONS. The pin of a
 * session saved again is kept, and pinned sessions are never evicted by unpinned ones.
 */
export function upsertSession(sessions: readonly StoredSession[], session: StoredSession): StoredSession[] {
	const previous = sessions.find(s => s.id === session.id);
	const merged = session.pinned === undefined && previous?.pinned ? { ...session, pinned: true } : session;
	const all = [merged, ...sessions.filter(s => s.id !== session.id)];
	const pinned = all.filter(s => s.pinned).slice(0, MAX_SESSIONS);
	const kept = new Set([...pinned, ...all.filter(s => !s.pinned).slice(0, MAX_SESSIONS - pinned.length)]);
	return all.filter(s => kept.has(s));
}

/** Pins or unpins a session without changing its last activity. */
export function setPinned(sessions: readonly StoredSession[], id: string, pinned: boolean): StoredSession[] {
	return sessions.map(s => s.id === id ? { ...s, pinned } : s);
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Short relative age shown next to a conversation: `maintenant`, `12 min`, `23 h`, `2 j`, `1 sem.`, `3 mois`, `1 an`. */
export function relativeAge(then: number, now: number): string {
	const elapsed = Math.max(0, now - then);
	if (elapsed < MINUTE) {
		return 'maintenant';
	}
	if (elapsed < HOUR) {
		return `${Math.floor(elapsed / MINUTE)} min`;
	}
	if (elapsed < DAY) {
		return `${Math.floor(elapsed / HOUR)} h`;
	}
	if (elapsed < 7 * DAY) {
		return `${Math.floor(elapsed / DAY)} j`;
	}
	if (elapsed < 30 * DAY) {
		return `${Math.floor(elapsed / (7 * DAY))} sem.`;
	}
	if (elapsed < 365 * DAY) {
		return `${Math.floor(elapsed / (30 * DAY))} mois`;
	}
	const years = Math.floor(elapsed / (365 * DAY));
	return `${years} an${years > 1 ? 's' : ''}`;
}

/** Whether every word of `query` appears in the title or in a user or assistant message (case-insensitive). */
export function sessionMatches(session: StoredSession, query: string): boolean {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (!words.length) {
		return true;
	}
	const text = [session.title, ...session.history.filter(m => m.role === 'user' || m.role === 'assistant').map(m => contentText(m.content))].join('\n').toLowerCase();
	return words.every(word => text.includes(word));
}

/** The sessions matching `query`, pinned first then most recent first, as the panel lists them. */
export function summarizeSessions(sessions: readonly StoredSession[], currentId: string, now: number, query = ''): SessionSummary[] {
	return sessions
		.filter(s => sessionMatches(s, query))
		.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt)
		.map(s => ({ id: s.id, title: s.title, age: relativeAge(s.updatedAt, now), pinned: !!s.pinned, current: s.id === currentId }));
}

/** Rebuilds what the panel shows from a saved history. */
export function transcriptFromHistory(history: readonly ChatMessage[], checkpointOf: (message: ChatMessage) => string | undefined = () => undefined): TranscriptItem[] {
	const items: TranscriptItem[] = [];
	for (const message of history) {
		if (message.role === 'user') {
			const checkpoint = checkpointOf(message);
			items.push(checkpoint ? { role: 'user', text: userQuestion(message.content), checkpoint } : { role: 'user', text: userQuestion(message.content) });
		} else if (message.role === 'assistant') {
			const text = contentText(message.content);
			if (text) {
				items.push({ role: 'assistant', text });
			}
			for (const call of message.tool_calls ?? []) {
				items.push({ role: 'tool', text: call.function.name });
			}
		}
	}
	return items;
}

/** Accepts only well-formed sessions read back from storage. */
export function readSessions(value: unknown): StoredSession[] {
	if (!Array.isArray(value)) {
		return [];
	}
	return value.filter((s): s is StoredSession => typeof s?.id === 'string' && typeof s.title === 'string' && typeof s.updatedAt === 'number' && Array.isArray(s.history));
}

/** Well-formed checkpoints of a stored session that point to a user message of its history. */
export function readCheckpoints(session: StoredSession): StoredCheckpoint[] {
	return (Array.isArray(session.checkpoints) ? session.checkpoints : []).filter((c: Partial<StoredCheckpoint>): c is StoredCheckpoint =>
		Number.isInteger(c?.index) && typeof c.id === 'string' && typeof c.tree === 'string' && /^[0-9a-f]{40,64}$/.test(c.tree) && session.history[c.index as number]?.role === 'user');
}
