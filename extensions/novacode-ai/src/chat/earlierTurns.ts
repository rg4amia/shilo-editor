/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// The cockpit shows one mission per message: the earlier exchanges of the conversation are sent
// with it so that the first prompt and the previous answers stay readable. Pure helpers.

import type { ChatMessage } from '../azureClient';

/** One earlier exchange: what the user wrote and the final answer of the agent. */
export interface EarlierTurn {
	readonly prompt: string;
	readonly answer: string;
}

/** Most exchanges sent to the panel (the most recent ones). */
const MAX_TURNS = 30;
/** Longest prompt and answer sent (the conversation keeps the whole text). */
const MAX_PROMPT_CHARS = 12_000;
const MAX_ANSWER_CHARS = 20_000;

/** Messages written by Shilo itself in the user role: never shown as something the user typed. */
const INTERNAL_PREFIXES = ['Résumé de la partie précédente de notre conversation', 'Indication de l\'utilisateur en cours de mission'];

/** The text of a message, images left out. */
function textOf(message: ChatMessage): string {
	if (typeof message.content === 'string') {
		return message.content;
	}
	return (message.content ?? []).flatMap(part => part.type === 'text' ? [part.text] : []).join('\n');
}

/** Cuts `text` to `max` characters, saying so. */
function cut(text: string, max: number): string {
	return text.length > max ? `${text.slice(0, max)}\n\n[… ${text.length - max} caractères de plus]` : text;
}

/**
 * The exchanges of `history` before its last user message (the prompt of the current mission),
 * each with the last answer written before the next user message.
 */
export function earlierTurns(history: readonly ChatMessage[]): EarlierTurn[] {
	const turns: { prompt: string; answer: string }[] = [];
	let lastUser = -1;
	for (let i = history.length - 1; i >= 0; i--) {
		if (history[i].role === 'user' && !isInternal(history[i])) {
			lastUser = i;
			break;
		}
	}
	for (let i = 0; i < lastUser; i++) {
		const message = history[i];
		if (message.role === 'user' && !isInternal(message)) {
			turns.push({ prompt: textOf(message).trim(), answer: '' });
		} else if (message.role === 'assistant' && !message.tool_calls?.length && turns.length) {
			const text = textOf(message).trim();
			if (text) {
				turns[turns.length - 1].answer = text;
			}
		}
	}
	return turns.filter(turn => turn.prompt).slice(-MAX_TURNS).map(turn => ({ prompt: cut(turn.prompt, MAX_PROMPT_CHARS), answer: cut(turn.answer, MAX_ANSWER_CHARS) }));
}

/** Whether a user-role message was written by Shilo (summary of a compaction, guidance note). */
function isInternal(message: ChatMessage): boolean {
	const text = textOf(message);
	return INTERNAL_PREFIXES.some(prefix => text.startsWith(prefix));
}
