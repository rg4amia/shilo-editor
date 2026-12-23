/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Converts the chat's messages (OpenAI Chat Completions shape) to a Claude Messages API request. Pure: no network, no `vscode`.

import type Anthropic from '@anthropic-ai/sdk';
import type { ChatMessage, ContentPart, ToolDefinition } from '../azureClient.ts';

type MessageParam = Anthropic.Beta.BetaMessageParam;
type BlockParam = Anthropic.Beta.BetaContentBlockParam;
type ToolParam = Anthropic.Beta.BetaTool;

/**
 * Content of earlier Claude replies that called tools, keyed by their first tool call id. Replaying the reply as Claude
 * produced it keeps its thinking blocks, which the model needs to continue the same turn.
 */
export class ReplyCache {
	private readonly entries = new Map<string, readonly BlockParam[]>();
	private readonly limit: number;

	constructor(limit = 300) {
		this.limit = limit;
	}

	remember(content: readonly BlockParam[]): void {
		const first = content.find(block => block.type === 'tool_use');
		if (!first || first.type !== 'tool_use') {
			return;
		}
		this.entries.delete(first.id);
		this.entries.set(first.id, content);
		while (this.entries.size > this.limit) {
			this.entries.delete(this.entries.keys().next().value!);
		}
	}

	/** The stored reply, only when it called exactly these tools in this order. */
	lookup(toolCallIds: readonly string[]): readonly BlockParam[] | undefined {
		const content = toolCallIds.length ? this.entries.get(toolCallIds[0]) : undefined;
		const ids = content?.flatMap(block => block.type === 'tool_use' ? [block.id] : []);
		return ids && ids.length === toolCallIds.length && ids.every((id, i) => id === toolCallIds[i]) ? content : undefined;
	}
}

const DATA_URL = /^data:(?<mime>image\/(?:png|jpeg|gif|webp));base64,(?<data>[A-Za-z0-9+/=]+)$/;

function partToBlock(part: ContentPart): BlockParam | undefined {
	if (part.type === 'text') {
		return part.text ? { type: 'text', text: part.text } : undefined;
	}
	const url = part.image_url.url;
	const inline = DATA_URL.exec(url)?.groups;
	if (inline) {
		return { type: 'image', source: { type: 'base64', media_type: inline.mime as 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp', data: inline.data } };
	}
	return /^https:\/\//i.test(url) ? { type: 'image', source: { type: 'url', url } } : undefined;
}

function contentBlocks(content: ChatMessage['content']): BlockParam[] {
	if (typeof content === 'string') {
		return content ? [{ type: 'text', text: content }] : [];
	}
	return (content ?? []).flatMap(part => partToBlock(part) ?? []);
}

function textOf(content: ChatMessage['content']): string {
	return typeof content === 'string' ? content : (content ?? []).map(part => part.type === 'text' ? part.text : '').join('');
}

function parseInput(raw: string): Record<string, unknown> {
	try {
		const value: unknown = JSON.parse(raw);
		return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
	} catch {
		return {};
	}
}

/** Adds `blocks` to the conversation, merged into the last message when it has the same role. */
function append(messages: MessageParam[], role: 'user' | 'assistant', blocks: readonly BlockParam[]): void {
	if (blocks.length === 0) {
		return;
	}
	const last = messages[messages.length - 1];
	if (last?.role === role && Array.isArray(last.content)) {
		(last.content as BlockParam[]).push(...blocks);
	} else {
		messages.push({ role, content: [...blocks] });
	}
}

/**
 * Every tool call must be answered in the next user message, and every answer must follow its call: the chat may have
 * compacted or trimmed its history, so unanswered calls get an error result and orphan results become plain text.
 */
function pairToolResults(messages: MessageParam[]): void {
	for (let i = 0; i < messages.length; i++) {
		const message = messages[i];
		const blocks = message.content as BlockParam[];
		if (message.role === 'user') {
			const previous = messages[i - 1];
			const called = new Set(previous?.role === 'assistant' ? (previous.content as BlockParam[]).flatMap(b => b.type === 'tool_use' ? [b.id] : []) : []);
			message.content = blocks.map(block => block.type === 'tool_result' && !called.has(block.tool_use_id)
				? { type: 'text', text: `[Résultat d'outil] ${typeof block.content === 'string' ? block.content : ''}` }
				: block);
			continue;
		}
		const calls = blocks.flatMap(b => b.type === 'tool_use' ? [b.id] : []);
		if (calls.length === 0) {
			continue;
		}
		const next = messages[i + 1];
		const answered = new Set(next?.role === 'user' ? (next.content as BlockParam[]).flatMap(b => b.type === 'tool_result' ? [b.tool_use_id] : []) : []);
		const missing: BlockParam[] = calls.filter(id => !answered.has(id)).map(id => ({ type: 'tool_result', tool_use_id: id, content: 'Résultat indisponible.', is_error: true }));
		if (missing.length === 0) {
			continue;
		}
		if (next?.role === 'user') {
			next.content = [...missing, ...next.content as BlockParam[]];
		} else {
			messages.splice(i + 1, 0, { role: 'user', content: missing });
		}
	}
	// Results go first in a user message, before any text.
	for (const message of messages) {
		if (message.role === 'user') {
			const blocks = message.content as BlockParam[];
			message.content = [...blocks.filter(b => b.type === 'tool_result'), ...blocks.filter(b => b.type !== 'tool_result')];
		}
	}
}

export interface AnthropicConversation {
	readonly system: string;
	readonly messages: MessageParam[];
}

/** Builds the `system` prompt and `messages` of a Claude request from the chat's messages. */
export function toAnthropicConversation(input: readonly ChatMessage[], replies?: ReplyCache): AnthropicConversation {
	const system: string[] = [];
	const messages: MessageParam[] = [];
	for (const message of input) {
		switch (message.role) {
			case 'system':
				// Leading instructions form the system prompt; later ones are notes from Shilo, sent in the user turn.
				if (messages.length === 0) {
					system.push(textOf(message.content));
				} else {
					append(messages, 'user', [{ type: 'text', text: `[Système] ${textOf(message.content)}` }]);
				}
				break;
			case 'user':
				append(messages, 'user', contentBlocks(message.content));
				break;
			case 'tool':
				append(messages, 'user', [{ type: 'tool_result', tool_use_id: message.tool_call_id ?? '', content: textOf(message.content) || '(vide)' }]);
				break;
			case 'assistant': {
				const calls = message.tool_calls ?? [];
				const replayed = replies?.lookup(calls.map(call => call.id));
				if (replayed) {
					// A new assistant message: a reply is never merged into another one.
					messages.push({ role: 'assistant', content: [...replayed] });
					break;
				}
				const blocks: BlockParam[] = [...contentBlocks(message.content).filter(b => b.type === 'text'), ...calls.map((call): BlockParam => ({ type: 'tool_use', id: call.id, name: call.function.name, input: parseInput(call.function.arguments) }))];
				append(messages, 'assistant', blocks);
				break;
			}
		}
	}
	pairToolResults(messages);
	if (messages[0]?.role !== 'user') {
		messages.unshift({ role: 'user', content: [{ type: 'text', text: '(début de la conversation)' }] });
	}
	// Claude does not continue a reply left as the last message: ask it to go on instead.
	if (messages[messages.length - 1].role === 'assistant') {
		messages.push({ role: 'user', content: [{ type: 'text', text: 'Continue.' }] });
	}
	return { system: system.filter(Boolean).join('\n\n'), messages };
}

/** Shilo's function tools in the Claude shape. Tool inputs stream as they are generated. */
export function toAnthropicTools(tools: readonly ToolDefinition[] | undefined): ToolParam[] {
	return (tools ?? []).map(tool => ({
		name: tool.function.name,
		description: tool.function.description,
		input_schema: tool.function.parameters as ToolParam['input_schema'],
		eager_input_streaming: true,
	}));
}

/** Claude stop reasons in the vocabulary the chat already understands. */
export function finishReason(stopReason: string | null | undefined): string {
	switch (stopReason) {
		case 'tool_use':
			return 'tool_calls';
		case 'max_tokens':
		case 'model_context_window_exceeded':
			return 'length';
		case 'refusal':
			return 'content_filter';
		default:
			return 'stop';
	}
}
