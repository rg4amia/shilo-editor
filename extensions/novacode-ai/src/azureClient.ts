/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Azure OpenAI chat adapter (Chat Completions, streaming). No dependency on the `vscode` module.
// The API key is only ever placed in the `api-key` request header: never in URLs, logs or errors.

import type { AzureConfig } from './azureConfig';

export interface ToolCall {
	readonly id: string;
	readonly name: string;
	/** Raw JSON arguments as produced by the model (untrusted: validate before use). */
	readonly arguments: string;
}

export interface ToolDefinition {
	readonly type: 'function';
	readonly function: { readonly name: string; readonly description: string; readonly parameters: object };
}

export type ContentPart = { readonly type: 'text'; readonly text: string } | { readonly type: 'image_url'; readonly image_url: { readonly url: string } };

export interface ChatMessage {
	readonly role: 'system' | 'user' | 'assistant' | 'tool';
	readonly content: string | readonly ContentPart[] | null;
	readonly tool_calls?: readonly { readonly id: string; readonly type: 'function'; readonly function: { readonly name: string; readonly arguments: string } }[];
	readonly tool_call_id?: string;
}

export type ChatEvent =
	| { readonly type: 'text'; readonly text: string }
	| { readonly type: 'toolCalls'; readonly calls: readonly ToolCall[] }
	/** Why the model stopped (`stop`, `tool_calls`, `length`, `content_filter`); sent last, only when the service reports it. */
	| { readonly type: 'finish'; readonly reason: string };

/** Structurally compatible with `vscode.CancellationToken`. */
export interface CancellationLike {
	readonly isCancellationRequested: boolean;
	onCancellationRequested(listener: () => void): { dispose(): void };
}

export type AzureErrorKind = 'auth' | 'not-found' | 'rate-limit' | 'bad-request' | 'server' | 'network' | 'timeout' | 'cancelled' | 'protocol' | 'too-large';

export class AzureOpenAIError extends Error {
	readonly kind: AzureErrorKind;
	readonly status?: number;
	readonly retryAfterSeconds?: number;

	constructor(kind: AzureErrorKind, message: string, status?: number, retryAfterSeconds?: number) {
		super(message);
		this.name = 'AzureOpenAIError';
		this.kind = kind;
		this.status = status;
		this.retryAfterSeconds = retryAfterSeconds;
	}
}

export interface StreamOptions {
	readonly token?: CancellationLike;
	/** Time allowed to receive response headers. Default 30 s. */
	readonly connectTimeoutMs?: number;
	/** Max silence between streamed chunks. Default 30 s. */
	readonly idleTimeoutMs?: number;
	/** Hard cap on streamed characters. Default 200 000. */
	readonly maxResponseChars?: number;
	/** Function tools the model may call. */
	readonly tools?: readonly ToolDefinition[];
	/** `reasoning_effort` for reasoning deployments (o-series, gpt-5); omitted when undefined. */
	readonly reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high';
	/** Called with the response headers once the service has accepted the request (rate limits). */
	readonly onHeaders?: (headers: Headers) => void;
	/** Injected for tests; defaults to the global `fetch`. */
	readonly fetch?: typeof fetch;
}

const DEFAULT_CONNECT_TIMEOUT_MS = 30_000;
const DEFAULT_IDLE_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RESPONSE_CHARS = 200_000;
const SAFE_CODE = /^[A-Za-z0-9._-]{1,64}$/;

export function buildChatUrl(config: AzureConfig): string {
	// Only the origin of AZURE_OPENAI_URL is used; the deployment name is validated by readAzureConfig.
	const url = new URL(`/openai/deployments/${encodeURIComponent(config.deployment)}/chat/completions`, config.endpoint.origin);
	url.searchParams.set('api-version', config.apiVersion);
	return url.toString();
}

/** Connection problems worth retrying: network loss, silence, server errors and throttling. */
export function isRetryable(error: unknown): error is AzureOpenAIError {
	return error instanceof AzureOpenAIError && (error.kind === 'network' || error.kind === 'timeout' || error.kind === 'server' || error.kind === 'rate-limit');
}

/** Automatic retries of one request (~3 min in total); time spent waiting for the network to come back is not counted. */
export const MAX_AUTO_RETRIES = 10;
const RETRY_BASE_MS = 1_000;
const RETRY_CAP_MS = 30_000;

/** Delay before automatic retry number `attempt` (0-based): exponential, capped at 30 s; honours Retry-After, capped at 60 s. */
export function retryDelayMs(attempt: number, retryAfterSeconds?: number): number {
	const base = Math.min(RETRY_CAP_MS, RETRY_BASE_MS * 2 ** Math.min(attempt, 10));
	return retryAfterSeconds !== undefined ? Math.min(60_000, Math.max(base, retryAfterSeconds * 1000)) : base;
}

export function buildRequestBody(messages: readonly ChatMessage[], options: Pick<StreamOptions, 'tools' | 'reasoningEffort'>): string {
	return JSON.stringify({
		messages,
		stream: true,
		...(options.tools?.length ? { tools: options.tools, tool_choice: 'auto' } : {}),
		...(options.reasoningEffort ? { reasoning_effort: options.reasoningEffort } : {}),
	});
}

function parseRetryAfter(value: string | null): number | undefined {
	if (!value) {
		return undefined;
	}
	const seconds = Number(value);
	return Number.isFinite(seconds) && seconds >= 0 ? Math.min(seconds, 3600) : undefined;
}

/** Extracts only a short, safe error code from an Azure error body; never the free-text message. */
async function readErrorCode(response: Response): Promise<string | undefined> {
	try {
		const body = JSON.parse((await response.text()).slice(0, 8192));
		const code = body?.error?.code;
		return typeof code === 'string' && SAFE_CODE.test(code) ? code : undefined;
	} catch {
		return undefined;
	}
}

async function toHttpError(response: Response): Promise<AzureOpenAIError> {
	const status = response.status;
	const code = await readErrorCode(response);
	const suffix = code ? ` (code Azure : ${code})` : '';
	if (status === 401 || status === 403) {
		return new AzureOpenAIError('auth', `Authentification refusée par Azure OpenAI (HTTP ${status}). Vérifiez AZURE_OPENAI_API_KEY et les droits de la ressource${suffix}.`, status);
	}
	if (status === 404) {
		return new AzureOpenAIError('not-found', `Déploiement ou endpoint introuvable (HTTP 404). Vérifiez AZURE_OPENAI_URL, AZURE_OPENAI_DEPLOYMENT et AZURE_OPENAI_API_VERSION${suffix}.`, status);
	}
	if (status === 429) {
		const retry = parseRetryAfter(response.headers.get('retry-after'));
		const when = retry !== undefined ? ` Réessayez dans ${retry} s.` : '';
		return new AzureOpenAIError('rate-limit', `Quota ou limite de débit atteint (HTTP 429).${when}${suffix}`, status, retry);
	}
	if (status >= 500) {
		return new AzureOpenAIError('server', `Erreur côté service Azure OpenAI (HTTP ${status})${suffix}.`, status);
	}
	return new AzureOpenAIError('bad-request', `Requête refusée par Azure OpenAI (HTTP ${status})${suffix}.`, status);
}

function networkErrorCode(error: unknown): string {
	const cause = (error as { cause?: { code?: unknown } } | undefined)?.cause;
	return typeof cause?.code === 'string' && SAFE_CODE.test(cause.code) ? ` (${cause.code})` : '';
}

/**
 * Streams the assistant reply as text deltas. Throws AzureOpenAIError; never falls back silently.
 */
export async function* streamChat(config: AzureConfig, messages: readonly ChatMessage[], options: StreamOptions = {}): AsyncGenerator<string> {
	for await (const event of streamChatEvents(config, messages, options)) {
		if (event.type === 'text') {
			yield event.text;
		}
	}
}

/** Streams text deltas and, at the end, the tool calls requested by the model (if any). */
export async function* streamChatEvents(config: AzureConfig, messages: readonly ChatMessage[], options: StreamOptions = {}): AsyncGenerator<ChatEvent> {
	const pendingCalls = new Map<number, { id: string; name: string; arguments: string }>();
	let finishReason: string | undefined;
	const doFetch = options.fetch ?? fetch;
	const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
	const maxChars = options.maxResponseChars ?? DEFAULT_MAX_RESPONSE_CHARS;

	// AbortController only at the network boundary; cancellation is driven by the token.
	const controller = new AbortController();
	let timedOut = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const arm = (ms: number) => {
		clearTimeout(timer);
		timer = setTimeout(() => { timedOut = true; controller.abort(); }, ms);
	};
	const subscription = options.token?.onCancellationRequested(() => controller.abort());
	if (options.token?.isCancellationRequested) {
		controller.abort();
	}

	const fail = (error: unknown): never => {
		if (error instanceof AzureOpenAIError) {
			throw error;
		}
		if (timedOut) {
			throw new AzureOpenAIError('timeout', 'Azure OpenAI n\'a pas répondu dans le délai imparti.');
		}
		if (controller.signal.aborted) {
			throw new AzureOpenAIError('cancelled', 'Requête annulée.');
		}
		throw new AzureOpenAIError('network', `Échec réseau lors de l'appel à Azure OpenAI${networkErrorCode(error)}.`);
	};

	try {
		if (controller.signal.aborted) {
			throw new AzureOpenAIError('cancelled', 'Requête annulée.');
		}
		arm(options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS);
		let response: Response;
		try {
			response = await doFetch(buildChatUrl(config), {
				method: 'POST',
				headers: { 'content-type': 'application/json', 'api-key': config.apiKey, accept: 'text/event-stream' },
				body: buildRequestBody(messages, options),
				redirect: 'error', // never forward the key to another host
				signal: controller.signal,
			});
		} catch (error) {
			return fail(error);
		}
		if (!response.ok) {
			throw await toHttpError(response);
		}
		if (!response.body) {
			throw new AzureOpenAIError('protocol', 'Réponse Azure OpenAI sans corps de flux.');
		}
		options.onHeaders?.(response.headers);

		const reader = response.body.getReader();
		const decoder = new TextDecoder();
		let buffer = '';
		let total = 0;
		let done = false;
		try {
			while (!done) {
				arm(idleTimeoutMs);
				const chunk = await reader.read();
				if (chunk.done) {
					break;
				}
				buffer += decoder.decode(chunk.value, { stream: true });
				let newline: number;
				while ((newline = buffer.indexOf('\n')) >= 0) {
					const line = buffer.slice(0, newline).replace(/\r$/, '');
					buffer = buffer.slice(newline + 1);
					if (!line.startsWith('data:')) {
						continue;
					}
					const data = line.slice(5).trim();
					if (data === '[DONE]') {
						done = true;
						break;
					}
					let event: { choices?: { finish_reason?: unknown; delta?: { content?: unknown; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[] };
					try {
						event = JSON.parse(data);
					} catch {
						throw new AzureOpenAIError('protocol', 'Événement de flux Azure OpenAI illisible.');
					}
					const reason = event.choices?.[0]?.finish_reason;
					if (typeof reason === 'string' && SAFE_CODE.test(reason)) {
						finishReason = reason;
					}
					// Some chunks carry no choices (e.g. content-filter metadata): skip them.
					for (const fragment of event.choices?.[0]?.delta?.tool_calls ?? []) {
						const index = typeof fragment.index === 'number' ? fragment.index : 0;
						const call = pendingCalls.get(index) ?? { id: '', name: '', arguments: '' };
						call.id = fragment.id ?? call.id;
						call.name += fragment.function?.name ?? '';
						call.arguments += fragment.function?.arguments ?? '';
						if (call.arguments.length > 100_000) {
							throw new AzureOpenAIError('too-large', 'Arguments d\'outil trop volumineux ; flux interrompu.');
						}
						pendingCalls.set(index, call);
					}
					const delta = event.choices?.[0]?.delta?.content;
					if (typeof delta === 'string' && delta.length > 0) {
						total += delta.length;
						if (total > maxChars) {
							throw new AzureOpenAIError('too-large', 'La réponse dépasse la taille maximale autorisée ; flux interrompu.');
						}
						yield { type: 'text', text: delta };
					}
				}
			}
			if (pendingCalls.size > 0) {
				yield { type: 'toolCalls', calls: [...pendingCalls.entries()].sort((a, b) => a[0] - b[0]).map(([, call]) => ({ id: call.id, name: call.name, arguments: call.arguments })) };
			}
			if (finishReason) {
				yield { type: 'finish', reason: finishReason };
			}
		} catch (error) {
			return fail(error);
		} finally {
			controller.abort(); // release the connection
			reader.releaseLock?.();
		}
	} finally {
		clearTimeout(timer);
		subscription?.dispose();
	}
}
