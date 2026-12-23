/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Converts the chat's messages for a Codex thread. A Codex thread keeps its own history: a new thread receives the
// system prompt as base instructions and the earlier exchanges as a transcript; a running turn only receives tool
// results and notes. Pure: no process, no `vscode`.

import type { ChatMessage, ContentPart, ToolDefinition } from '../azureClient.ts';

export type CodexInput = { readonly type: 'text'; readonly text: string } | { readonly type: 'image'; readonly url: string };
export type CodexToolOutput = { readonly type: 'inputText'; readonly text: string } | { readonly type: 'inputImage'; readonly imageUrl: string };

export interface CodexDynamicTool {
	readonly type: 'function';
	readonly name: string;
	readonly description: string;
	readonly inputSchema: object;
}

function textOf(content: ChatMessage['content']): string {
	return typeof content === 'string' ? content : (content ?? []).map(part => part.type === 'text' ? part.text : '[image]').join('');
}

function imagesOf(content: ChatMessage['content']): string[] {
	return typeof content === 'string' || !content ? [] : content.flatMap((part: ContentPart) => part.type === 'image_url' && /^(?:data:image\/|https:\/\/)/.test(part.image_url.url) ? [part.image_url.url] : []);
}

export interface CodexThreadStart {
	/** Leading system messages: they replace Codex's own base instructions. */
	readonly instructions: string;
	/** Input of the first turn: the transcript of earlier exchanges, then the last request with its images. */
	readonly input: CodexInput[];
}

/** Builds the base instructions and first input of a new thread from a whole conversation. */
export function toCodexThread(messages: readonly ChatMessage[]): CodexThreadStart {
	let start = 0;
	const instructions: string[] = [];
	while (start < messages.length && messages[start].role === 'system') {
		instructions.push(textOf(messages[start].content));
		start++;
	}
	const rest = messages.slice(start);
	// The last user message is the request; everything before it is context.
	let last = rest.length - 1;
	while (last >= 0 && rest[last].role !== 'user') {
		last--;
	}
	const earlier = last >= 0 ? rest.slice(0, last) : rest;
	const after = last >= 0 ? rest.slice(last + 1) : [];
	const lines: string[] = [];
	for (const message of [...earlier, ...after]) {
		switch (message.role) {
			case 'user':
				lines.push(`[Utilisateur] ${textOf(message.content)}`);
				break;
			case 'system':
				lines.push(`[Système] ${textOf(message.content)}`);
				break;
			case 'assistant': {
				const text = textOf(message.content);
				const calls = (message.tool_calls ?? []).map(call => `${call.function.name}(${call.function.arguments.slice(0, 2000)})`);
				lines.push(`[Assistant] ${text}${calls.length ? `${text ? '\n' : ''}Outils appelés : ${calls.join(' ; ')}` : ''}`);
				break;
			}
			case 'tool':
				lines.push(`[Résultat d'outil] ${textOf(message.content)}`);
				break;
		}
	}
	const request = last >= 0 ? rest[last] : undefined;
	const input: CodexInput[] = [];
	const transcript = lines.length ? `Échanges précédents de cette conversation (contexte, déjà traités) :\n\n${lines.join('\n\n')}\n\n---\n\n` : '';
	const requestText = request ? textOf(request.content) : 'Continue.';
	input.push({ type: 'text', text: `${transcript}${requestText}` });
	for (const url of request ? imagesOf(request.content) : []) {
		input.push({ type: 'image', url });
	}
	return { instructions: instructions.filter(Boolean).join('\n\n'), input };
}

/** Tool results at the end of `messages` (after the last assistant message), keyed by tool call id. */
export function trailingToolResults(messages: readonly ChatMessage[]): { readonly results: Map<string, ChatMessage>; readonly notes: string[] } {
	const results = new Map<string, ChatMessage>();
	const notes: string[] = [];
	for (let i = messages.length - 1; i >= 0 && messages[i].role !== 'assistant'; i--) {
		const message = messages[i];
		if (message.role === 'tool' && message.tool_call_id) {
			results.set(message.tool_call_id, message);
		} else if (message.role === 'user' || message.role === 'system') {
			notes.unshift(textOf(message.content));
		}
	}
	return { results, notes: notes.filter(Boolean) };
}

/** A tool result in the shape Codex expects. Shilo's failed tools answer with a message starting with « Erreur ». */
export function toCodexToolOutput(message: ChatMessage | undefined): { readonly success: boolean; readonly contentItems: CodexToolOutput[] } {
	if (!message) {
		return { success: false, contentItems: [{ type: 'inputText', text: 'Résultat indisponible.' }] };
	}
	const text = textOf(message.content) || '(vide)';
	const images = imagesOf(message.content).map((imageUrl): CodexToolOutput => ({ type: 'inputImage', imageUrl }));
	return { success: !/^Erreur\b/.test(text.trimStart()), contentItems: [{ type: 'inputText', text }, ...images] };
}

export function toCodexTools(tools: readonly ToolDefinition[] | undefined): CodexDynamicTool[] {
	return (tools ?? []).map(tool => ({ type: 'function', name: tool.function.name, description: tool.function.description, inputSchema: tool.function.parameters }));
}
