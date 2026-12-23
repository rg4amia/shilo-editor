/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatMessage } from '../azureClient.ts';
import { ReplyCache, finishReason, toAnthropicConversation, toAnthropicTools } from '../providers/anthropicMessages.ts';
import { toCodexThread, toCodexToolOutput, trailingToolResults } from '../providers/codexMessages.ts';
import { busiestWindow, choiceId, codexUsage, parseChoiceId, rateLimitWindows } from '../providers/modelProvider.ts';

const toolTurn: ChatMessage[] = [
	{ role: 'system', content: 'Tu es Shilo.' },
	{ role: 'user', content: 'Lis a.ts' },
	{ role: 'assistant', content: 'Je lis.', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.ts"}' } }, { id: 'c2', type: 'function', function: { name: 'list_dir', arguments: 'pas du json' } }] },
	{ role: 'tool', tool_call_id: 'c1', content: 'contenu' },
	{ role: 'user', content: 'Note de Shilo' },
];

test('model choices: provider prefix, and a bare name is a saved Azure deployment', () => {
	assert.deepStrictEqual([
		parseChoiceId(choiceId('anthropic', 'claude-opus-5-5')),
		parseChoiceId('gpt-4o'),
		parseChoiceId('chatgpt:gpt-5.6-luna'),
		parseChoiceId('inconnu:modele'),
		parseChoiceId('anthropic:../../etc'),
	], [
		{ provider: 'anthropic', model: 'claude-opus-5-5' },
		{ provider: 'azure', model: 'gpt-4o' },
		{ provider: 'chatgpt', model: 'gpt-5.6-luna' },
		undefined,
		undefined,
	]);
});

test('Claude conversation: system prompt apart, unanswered calls answered, results before text', () => {
	assert.deepStrictEqual(toAnthropicConversation(toolTurn), {
		system: 'Tu es Shilo.',
		messages: [
			{ role: 'user', content: [{ type: 'text', text: 'Lis a.ts' }] },
			{ role: 'assistant', content: [{ type: 'text', text: 'Je lis.' }, { type: 'tool_use', id: 'c1', name: 'read_file', input: { path: 'a.ts' } }, { type: 'tool_use', id: 'c2', name: 'list_dir', input: {} }] },
			{ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c2', content: 'Résultat indisponible.', is_error: true }, { type: 'tool_result', tool_use_id: 'c1', content: 'contenu' }, { type: 'text', text: 'Note de Shilo' }] },
		],
	});
});

test('Claude conversation: replays a stored reply with its thinking, orphan results become text, never ends on the assistant', () => {
	const replies = new ReplyCache();
	replies.remember([{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'tool_use', id: 'c1', name: 'read_file', input: { path: 'a.ts' } }]);
	const conversation = toAnthropicConversation([
		{ role: 'tool', tool_call_id: 'perdu', content: 'vieux résultat' },
		{ role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.ts"}' } }] },
		{ role: 'tool', tool_call_id: 'c1', content: 'contenu' },
		{ role: 'assistant', content: 'Fini' },
	], replies);
	assert.deepStrictEqual(conversation.messages, [
		{ role: 'user', content: [{ type: 'text', text: '[Résultat d\'outil] vieux résultat' }] },
		{ role: 'assistant', content: [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'tool_use', id: 'c1', name: 'read_file', input: { path: 'a.ts' } }] },
		{ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c1', content: 'contenu' }] },
		{ role: 'assistant', content: [{ type: 'text', text: 'Fini' }] },
		{ role: 'user', content: [{ type: 'text', text: 'Continue.' }] },
	]);
});

test('Claude tools and stop reasons', () => {
	assert.deepStrictEqual(toAnthropicTools([{ type: 'function', function: { name: 'read_file', description: 'Lit', parameters: { type: 'object', properties: {} } } }]), [
		{ name: 'read_file', description: 'Lit', input_schema: { type: 'object', properties: {} }, eager_input_streaming: true },
	]);
	assert.deepStrictEqual(['tool_use', 'max_tokens', 'refusal', 'end_turn'].map(finishReason), ['tool_calls', 'length', 'content_filter', 'stop']);
});

test('Codex: a new thread gets the system prompt as instructions and earlier exchanges as a transcript', () => {
	const thread = toCodexThread([
		{ role: 'system', content: 'Tu es Shilo.' },
		{ role: 'user', content: 'Bonjour' },
		{ role: 'assistant', content: 'Salut' },
		{ role: 'user', content: [{ type: 'text', text: 'Et ça ?' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] },
	]);
	assert.deepStrictEqual(thread, {
		instructions: 'Tu es Shilo.',
		input: [
			{ type: 'text', text: 'Échanges précédents de cette conversation (contexte, déjà traités) :\n\n[Utilisateur] Bonjour\n\n[Assistant] Salut\n\n---\n\nEt ça ?[image]' },
			{ type: 'image', url: 'data:image/png;base64,AAAA' },
		],
	});
});

test('Codex: tool results and notes after the last reply resume the parked turn', () => {
	const { results, notes } = trailingToolResults(toolTurn);
	assert.deepStrictEqual({ ids: [...results.keys()], notes, ok: toCodexToolOutput(results.get('c1')), missing: toCodexToolOutput(results.get('c2')), failed: toCodexToolOutput({ role: 'tool', tool_call_id: 'x', content: 'Erreur : introuvable' }).success }, {
		ids: ['c1'],
		notes: ['Note de Shilo'],
		ok: { success: true, contentItems: [{ type: 'inputText', text: 'contenu' }] },
		missing: { success: false, contentItems: [{ type: 'inputText', text: 'Résultat indisponible.' }] },
		failed: false,
	});
});

test('usage: rate limit headers of Claude and Azure, ChatGPT plan windows', () => {
	const headers = new Map<string, string>([
		['anthropic-ratelimit-requests-limit', '50'], ['anthropic-ratelimit-requests-remaining', '40'], ['anthropic-ratelimit-requests-reset', '2026-12-23T18:00:00Z'],
		['anthropic-ratelimit-output-tokens-remaining', '8000'],
		['x-ratelimit-remaining-tokens', '900'], ['x-ratelimit-limit-tokens', '1000'],
	]);
	const get = (name: string) => headers.get(name) ?? null;
	const chatgpt = codexUsage({ primary: { usedPercent: 42.4, windowDurationMins: 300, resetsAt: 1_800_000_000 }, secondary: { usedPercent: 81, windowDurationMins: 10_080 }, rateLimitReachedType: null }, 5);
	assert.deepStrictEqual({ claude: rateLimitWindows(get, 'anthropic'), azure: rateLimitWindows(get, 'azure'), chatgpt, busiest: busiestWindow(chatgpt)?.label }, {
		claude: [
			{ label: 'Requêtes / min', remaining: 40, limit: 50, usedPercent: 20, resetsAt: Date.parse('2026-12-23T18:00:00Z') },
			{ label: 'Tokens en sortie / min', remaining: 8000 },
		],
		azure: [{ label: 'Tokens / min', remaining: 900, limit: 1000, usedPercent: 10 }],
		chatgpt: { windows: [{ label: 'Limite sur 5 h', usedPercent: 42, resetsAt: 1_800_000_000_000 }, { label: 'Limite hebdomadaire', usedPercent: 81 }], updatedAt: 5 },
		busiest: 'Limite hebdomadaire',
	});
});
