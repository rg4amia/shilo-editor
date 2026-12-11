/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Conversation memory: context window by budget and whole turns, tool output shrinking,
// compaction split, project memory file and search in past conversations.
// No dependency on `vscode`.

import type { ChatMessage } from '../azureClient';
import type { StoredSession } from './sessions';

/** Characters counted for an image part (roughly 1000 tokens). */
const IMAGE_CHARS = 4000;
/** Tool outputs of older turns are cut to this size in the window sent to the model. */
const OLD_TOOL_OUTPUT_CHARS = 1500;

export function messageChars(message: ChatMessage): number {
	let chars = 0;
	if (typeof message.content === 'string') {
		chars += message.content.length;
	} else {
		for (const part of message.content ?? []) {
			chars += part.type === 'text' ? part.text.length : IMAGE_CHARS;
		}
	}
	for (const call of message.tool_calls ?? []) {
		chars += call.function.name.length + call.function.arguments.length;
	}
	return chars;
}

export function totalChars(messages: readonly ChatMessage[]): number {
	return messages.reduce((sum, m) => sum + messageChars(m), 0);
}

/** Splits the history into turns; each turn starts with a user message. Leading non-user messages are dropped. */
export function splitTurns(history: readonly ChatMessage[]): ChatMessage[][] {
	const turns: ChatMessage[][] = [];
	for (const message of history) {
		if (message.role === 'user') {
			turns.push([message]);
		} else if (turns.length) {
			turns[turns.length - 1].push(message);
		}
	}
	return turns;
}

/** Cuts long tool outputs, except in the last `keepTurns` turns. */
export function shrinkToolOutputs(messages: readonly ChatMessage[], keepTurns: number, max = OLD_TOOL_OUTPUT_CHARS): ChatMessage[] {
	const userIndexes = messages.map((m, i) => m.role === 'user' ? i : -1).filter(i => i >= 0);
	const protectedFrom = userIndexes.length >= keepTurns && keepTurns > 0 ? userIndexes[userIndexes.length - keepTurns] : keepTurns > 0 ? 0 : messages.length;
	return messages.map((m, i) => i < protectedFrom && m.role === 'tool' && typeof m.content === 'string' && m.content.length > max
		? { ...m, content: `${m.content.slice(0, max)}\n[… sortie d'outil raccourcie dans l'historique, ${m.content.length - max} caractères omis : relance l'outil si besoin]` }
		: m);
}

export interface ContextWindow {
	readonly messages: ChatMessage[];
	/** Number of old turns that did not fit in the budget (compaction is needed). */
	readonly droppedTurns: number;
}

/**
 * Keeps as many whole turns as fit in `budgetChars`, newest first, after shrinking the tool
 * outputs of older turns. The last turn (the current question) is always kept.
 */
export function contextWindow(history: readonly ChatMessage[], budgetChars: number, shrink: { readonly keepTurns: number; readonly maxToolChars: number } = { keepTurns: 2, maxToolChars: OLD_TOOL_OUTPUT_CHARS }): ContextWindow {
	const turns = splitTurns(shrinkToolOutputs(history, shrink.keepTurns, shrink.maxToolChars));
	const kept: ChatMessage[][] = [];
	let used = 0;
	for (let i = turns.length - 1; i >= 0; i--) {
		const size = totalChars(turns[i]);
		if (kept.length > 0 && used + size > budgetChars) {
			break;
		}
		kept.unshift(turns[i]);
		used += size;
	}
	return { messages: kept.flat(), droppedTurns: turns.length - kept.length };
}

/** Tighter shrinking tried before compacting: old tool outputs are only hints, the summary call costs a round trip. */
export const LEAN_SHRINK = { keepTurns: 1, maxToolChars: 400 } as const;

/**
 * Window to send for the current turn. Compaction (a summary request to the model) is only needed when
 * the history does not fit even after cutting old tool outputs hard: it happens later and less often.
 */
export function leanContextWindow(history: readonly ChatMessage[], budgetChars: number): ContextWindow & { readonly needsCompaction: boolean } {
	const normal = contextWindow(history, budgetChars);
	if (normal.droppedTurns === 0) {
		return { ...normal, needsCompaction: false };
	}
	const lean = contextWindow(history, budgetChars, LEAN_SHRINK);
	return { ...lean, needsCompaction: lean.droppedTurns > 0 };
}

/** Splits the history for compaction: older turns to summarize, the last `keepTurns` turns kept verbatim. */
export function splitForCompaction(history: readonly ChatMessage[], keepTurns: number): { readonly older: ChatMessage[]; readonly recent: ChatMessage[] } {
	const turns = splitTurns(history);
	const cut = Math.max(0, turns.length - keepTurns);
	return { older: turns.slice(0, cut).flat(), recent: turns.slice(cut).flat() };
}

/** Plain-text transcript used as input for a summary. */
export function transcriptText(messages: readonly ChatMessage[], maxChars = 150_000): string {
	const text = messages.map(m => {
		const body = typeof m.content === 'string' ? m.content : (m.content ?? []).map(p => p.type === 'text' ? p.text : '[image]').join('\n');
		const calls = (m.tool_calls ?? []).map(c => `[outil ${c.function.name} ${c.function.arguments.slice(0, 300)}]`).join('\n');
		return `### ${m.role}\n${body.slice(0, 6000)}${calls ? `\n${calls}` : ''}`;
	}).join('\n\n');
	return text.length > maxChars ? text.slice(-maxChars) : text;
}

export const MEMORY_FILE = '.shilo/memory.md';
export const MAX_MEMORY_CHARS = 20_000;
const MAX_FACT_CHARS = 500;
export const MEMORY_HEADER = '# Mémoire Shilo du projet\n\nFaits durables appris par Shilo (modifiable à la main). Lu au début de chaque conversation.\n';

/** Appends a fact to the memory file content, skipping duplicates and dropping the oldest facts beyond the cap. */
export function appendMemory(existing: string, fact: string, date: string): { readonly content: string; readonly added: boolean } {
	const clean = fact.replace(/\s+/g, ' ').trim().slice(0, MAX_FACT_CHARS);
	const base = existing.trim() ? existing.replace(/\s+$/, '') : MEMORY_HEADER.trimEnd();
	if (!clean || base.toLowerCase().includes(clean.toLowerCase())) {
		return { content: `${base}\n`, added: false };
	}
	let content = `${base}\n- ${clean} (${date})\n`;
	while (content.length > MAX_MEMORY_CHARS) {
		const first = content.indexOf('\n- ');
		const next = first >= 0 ? content.indexOf('\n- ', first + 3) : -1;
		if (next < 0) {
			break;
		}
		content = content.slice(0, first) + content.slice(next);
	}
	return { content, added: true };
}

/** Finds past conversations mentioning the query words; returns short excerpts, best first. */
export function searchSessions(sessions: readonly StoredSession[], query: string, excludeId?: string, limit = 5): string {
	const words = query.toLowerCase().split(/\s+/).filter(w => w.length > 1).slice(0, 10);
	if (!words.length) {
		return 'Requête vide.';
	}
	const results: { score: number; text: string }[] = [];
	for (const session of sessions) {
		if (session.id === excludeId) {
			continue;
		}
		let score = 0;
		const excerpts: string[] = [];
		for (const message of session.history) {
			if (message.role !== 'user' && message.role !== 'assistant') {
				continue;
			}
			const text = typeof message.content === 'string' ? message.content : (message.content ?? []).map(p => p.type === 'text' ? p.text : '').join(' ');
			const lower = text.toLowerCase();
			const hits = words.filter(w => lower.includes(w)).length;
			if (hits) {
				score += hits;
				if (excerpts.length < 3) {
					const at = Math.max(0, lower.indexOf(words.find(w => lower.includes(w))!) - 150);
					excerpts.push(`  ${message.role} : ${text.slice(at, at + 400).replace(/\s+/g, ' ')}`);
				}
			}
		}
		if (score) {
			results.push({ score, text: `• « ${session.title} » (${new Date(session.updatedAt).toISOString().slice(0, 16).replace('T', ' ')})\n${excerpts.join('\n')}` });
		}
	}
	return results.sort((a, b) => b.score - a.score).slice(0, limit).map(r => r.text).join('\n\n') || 'Aucune conversation passée ne correspond.';
}

/** Cuts long tool outputs except the last `keepLast` tool messages (used inside a long agent turn). */
export function shrinkOlderToolMessages(messages: readonly ChatMessage[], keepLast: number, max = OLD_TOOL_OUTPUT_CHARS): ChatMessage[] {
	const toolIndexes = messages.map((m, i) => m.role === 'tool' ? i : -1).filter(i => i >= 0);
	const protectedFrom = toolIndexes.length > keepLast ? toolIndexes[toolIndexes.length - keepLast] : 0;
	return messages.map((m, i) => i < protectedFrom && m.role === 'tool' && typeof m.content === 'string' && m.content.length > max
		? { ...m, content: `${m.content.slice(0, max)}\n[… sortie raccourcie pour tenir dans le contexte : relance l'outil si besoin]` }
		: m);
}

/**
 * Length of the longest prefix of `history` (at least `minLength`) in which every tool call has
 * its result: what can be kept after an interruption without the API rejecting the history.
 */
export function consistentLength(history: readonly ChatMessage[], minLength: number): number {
	let pending = new Set<string>();
	let last = minLength;
	for (let i = minLength; i < history.length; i++) {
		const message = history[i];
		if (message.role === 'assistant') {
			if (pending.size) {
				break;
			}
			pending = new Set((message.tool_calls ?? []).map(c => c.id));
		} else if (message.role === 'tool' && message.tool_call_id) {
			pending.delete(message.tool_call_id);
		}
		if (pending.size === 0) {
			last = i + 1;
		}
	}
	return last;
}
