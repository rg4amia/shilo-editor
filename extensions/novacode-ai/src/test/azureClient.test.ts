/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AzureOpenAIError, buildChatUrl, buildRequestBody, streamChat } from '../azureClient.ts';
import { readAzureConfig } from '../azureConfig.ts';

const SECRET = 'sk-test-SECRET-VALUE-123';
const result = readAzureConfig({
	AZURE_OPENAI_API_KEY: SECRET,
	AZURE_OPENAI_URL: 'https://my-res.openai.azure.com/some/path?x=1',
	AZURE_OPENAI_API_VERSION: '2024-10-21',
	AZURE_OPENAI_DEPLOYMENT: 'my-deploy',
});
if (!result.ok) {
	throw new Error('test config must be valid');
}
const config = result.config;
const messages = [{ role: 'user' as const, content: 'hi' }];

function sse(...events: string[]): Response {
	const body = events.map(e => `data: ${e}\n\n`).join('');
	return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}
const delta = (content: string) => JSON.stringify({ choices: [{ delta: { content } }] });

async function collect(gen: AsyncGenerator<string>): Promise<string> {
	let out = '';
	for await (const part of gen) {
		out += part;
	}
	return out;
}

async function failure(gen: AsyncGenerator<string>): Promise<AzureOpenAIError> {
	try {
		await collect(gen);
	} catch (error) {
		assert.ok(error instanceof AzureOpenAIError, String(error));
		return error;
	}
	throw new Error('expected failure');
}

test('builds the URL from origin, deployment and api-version only', () => {
	assert.equal(buildChatUrl(config), 'https://my-res.openai.azure.com/openai/deployments/my-deploy/chat/completions?api-version=2024-10-21');
});

test('streams deltas, sends the key only in the api-key header', async () => {
	let seen: { url: string; init: RequestInit } | undefined;
	const fakeFetch = (async (url: string, init: RequestInit) => {
		seen = { url, init };
		return sse(delta('Hel'), JSON.stringify({ choices: [] }), delta('lo'), '[DONE]');
	}) as unknown as typeof fetch;
	assert.equal(await collect(streamChat(config, messages, { fetch: fakeFetch })), 'Hello');
	assert.ok(seen);
	assert.ok(!seen.url.includes(SECRET));
	assert.ok(!String(seen.init.body).includes(SECRET));
	assert.equal((seen.init.headers as Record<string, string>)['api-key'], SECRET);
	assert.equal(seen.init.redirect, 'error');
});

test('maps HTTP errors without leaking the key or the Azure message', async () => {
	const cases: [number, string][] = [[401, 'auth'], [404, 'not-found'], [429, 'rate-limit'], [400, 'bad-request'], [503, 'server']];
	for (const [status, kind] of cases) {
		const fakeFetch = (async () => new Response(JSON.stringify({ error: { code: 'SomeCode', message: `leak ${SECRET}` } }), { status, headers: { 'retry-after': '7' } })) as unknown as typeof fetch;
		const error = await failure(streamChat(config, messages, { fetch: fakeFetch }));
		assert.equal(error.kind, kind);
		assert.ok(!error.message.includes(SECRET));
		assert.ok(!error.message.includes('leak'));
		assert.match(error.message, /SomeCode/);
		if (status === 429) {
			assert.equal(error.retryAfterSeconds, 7);
		}
	}
});

test('network failure is reported without details beyond a safe code', async () => {
	const fakeFetch = (async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); }) as unknown as typeof fetch;
	const error = await failure(streamChat(config, messages, { fetch: fakeFetch }));
	assert.equal(error.kind, 'network');
	assert.match(error.message, /ENOTFOUND/);
});

test('cancellation before and during the request', async () => {
	const never = ((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
		init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
	})) as unknown as typeof fetch;
	const already = { isCancellationRequested: true, onCancellationRequested: () => ({ dispose() { } }) };
	assert.equal((await failure(streamChat(config, messages, { fetch: never, token: already }))).kind, 'cancelled');

	let fire: () => void = () => { };
	const token = { isCancellationRequested: false, onCancellationRequested: (l: () => void) => { fire = l; return { dispose() { } }; } };
	const pending = failure(streamChat(config, messages, { fetch: never, token }));
	setTimeout(() => fire(), 10);
	assert.equal((await pending).kind, 'cancelled');
});

test('connect timeout', async () => {
	const never = ((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
		init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
	})) as unknown as typeof fetch;
	assert.equal((await failure(streamChat(config, messages, { fetch: never, connectTimeoutMs: 20 }))).kind, 'timeout');
});

test('malformed stream event is a protocol error', async () => {
	const fakeFetch = (async () => sse('{not json')) as unknown as typeof fetch;
	assert.equal((await failure(streamChat(config, messages, { fetch: fakeFetch }))).kind, 'protocol');
});

test('response size is capped', async () => {
	const fakeFetch = (async () => sse(delta('x'.repeat(50)), delta('y'.repeat(50)), '[DONE]')) as unknown as typeof fetch;
	assert.equal((await failure(streamChat(config, messages, { fetch: fakeFetch, maxResponseChars: 60 }))).kind, 'too-large');
});

test('request body carries tools and reasoning effort only when set', () => {
	const messages = [{ role: 'user' as const, content: 'hi' }];
	const tool = { type: 'function' as const, function: { name: 'f', description: 'd', parameters: {} } };
	assert.deepStrictEqual([
		Object.keys(JSON.parse(buildRequestBody(messages, {}))),
		Object.keys(JSON.parse(buildRequestBody(messages, { tools: [tool], reasoningEffort: 'high' }))),
	], [['messages', 'stream'], ['messages', 'stream', 'tools', 'tool_choice', 'reasoning_effort']]);
});

test('connection problems are retryable, with growing delays and Retry-After honoured', async () => {
	const { isRetryable, retryDelayMs } = await import('../azureClient.ts');
	const kinds = ['network', 'timeout', 'server', 'rate-limit', 'auth', 'cancelled', 'bad-request'] as const;
	assert.deepStrictEqual({
		retryable: kinds.filter(kind => isRetryable(new AzureOpenAIError(kind, 'x'))),
		delays: [0, 1, 2, 4, 5, 9].map(attempt => retryDelayMs(attempt)),
		retryAfter: [retryDelayMs(0, 20), retryDelayMs(0, 600)],
	}, { retryable: ['network', 'timeout', 'server', 'rate-limit'], delays: [1000, 2000, 4000, 16000, 30000, 30000], retryAfter: [20000, 60000] });
});
