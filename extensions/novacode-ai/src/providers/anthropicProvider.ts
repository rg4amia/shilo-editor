/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Claude through the official Anthropic SDK. Credentials, first match wins: the key saved in the panel (OS keychain),
// then what the SDK finds by itself: ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN, or the Claude Console browser sign-in
// made with `ant auth login`. Keys and tokens are never logged nor sent to a webview.

import Anthropic from '@anthropic-ai/sdk';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { type ChatEvent, type ChatMessage, AzureOpenAIError } from '../azureClient.ts';
import { ReplyCache, finishReason, toAnthropicConversation, toAnthropicTools } from './anthropicMessages.ts';
import { type EffortChoice, type ModelProvider, type ProviderState, type ProviderStreamOptions, type ProviderUsage, rateLimitWindows } from './modelProvider.ts';

/** Offered before the Models API has answered; the first one is the default. */
export const DEFAULT_CLAUDE_MODELS: readonly string[] = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];

const API_ENDPOINT = new URL('https://api.anthropic.com');
const MAX_OUTPUT_TOKENS = 64_000;
const MAX_LISTED_MODELS = 12;
/** Thinking can keep a stream silent for a while: never wait less than this between two events. */
const MIN_IDLE_TIMEOUT_MS = 180_000;
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const BINDING_BETA = 'thinking-binding-controls-2026-08-01';

/** Models with adaptive thinking; older ones run without the `thinking` parameter. */
function hasAdaptiveThinking(model: string): boolean {
	return /^claude-(?:(?:opus|sonnet|fable|mythos|haiku)-5|opus-4-[6-9]|sonnet-4-6)/.test(model);
}

/** Models served with Anthropic's recommended fallback when their safety classifiers decline a request. */
function hasServerFallback(model: string): boolean {
	return /^claude-(?:opus-5|sonnet-5-5|fable-5|mythos-5)/.test(model);
}

/** Where `ant auth login` keeps its profiles, as the SDK resolves it. */
export function anthropicConfigDir(env: Readonly<Record<string, string | undefined>>): string | undefined {
	if (env.ANTHROPIC_CONFIG_DIR) {
		return env.ANTHROPIC_CONFIG_DIR;
	}
	if (process.platform === 'win32') {
		return env.APPDATA ? path.join(env.APPDATA, 'Anthropic') : undefined;
	}
	if (env.XDG_CONFIG_HOME) {
		return path.join(env.XDG_CONFIG_HOME, 'anthropic');
	}
	return path.join(env.HOME || os.homedir(), '.config', 'anthropic');
}

/** Name of the browser sign-in profile the SDK will use, if its credentials exist on disk. */
async function signedInProfile(env: Readonly<Record<string, string | undefined>>): Promise<string | undefined> {
	const dir = anthropicConfigDir(env);
	if (!dir) {
		return undefined;
	}
	let profile = env.ANTHROPIC_PROFILE?.trim();
	if (!profile) {
		try {
			profile = (await fs.promises.readFile(path.join(dir, 'active_config'), 'utf8')).trim() || 'default';
		} catch {
			profile = 'default';
		}
	}
	if (!/^[A-Za-z0-9._-]{1,64}$/.test(profile)) {
		return undefined;
	}
	try {
		await fs.promises.access(path.join(dir, 'credentials', `${profile}.json`));
		return profile;
	} catch {
		return undefined;
	}
}

function toModelError(error: unknown, timedOut: boolean, cancelled: boolean): AzureOpenAIError {
	if (error instanceof AzureOpenAIError) {
		return error;
	}
	if (timedOut) {
		return new AzureOpenAIError('timeout', 'Claude n\'a pas répondu dans le délai imparti.');
	}
	if (cancelled || error instanceof Anthropic.APIUserAbortError) {
		return new AzureOpenAIError('cancelled', 'Requête annulée.');
	}
	if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
		return new AzureOpenAIError('auth', `Authentification refusée par Claude (HTTP ${error.status}). Reconnectez-vous (Claude Console) ou vérifiez la clé API.`, error.status);
	}
	if (error instanceof Anthropic.NotFoundError) {
		return new AzureOpenAIError('not-found', 'Modèle Claude introuvable (HTTP 404). Choisissez un autre modèle.', 404);
	}
	if (error instanceof Anthropic.RateLimitError) {
		const retry = Number(error.headers?.get('retry-after'));
		const seconds = Number.isFinite(retry) && retry >= 0 ? Math.min(retry, 3600) : undefined;
		return new AzureOpenAIError('rate-limit', `Limite de débit Claude atteinte (HTTP 429).${seconds !== undefined ? ` Réessayez dans ${seconds} s.` : ''}`, 429, seconds);
	}
	if (error instanceof Anthropic.InternalServerError) {
		return new AzureOpenAIError('server', `Erreur côté service Claude (HTTP ${error.status}).`, error.status);
	}
	if (error instanceof Anthropic.BadRequestError) {
		return new AzureOpenAIError('bad-request', `Requête refusée par Claude (HTTP ${error.status}) : ${String(error.message).slice(0, 300)}`, error.status);
	}
	if (error instanceof Anthropic.APIError && error.status) {
		return new AzureOpenAIError(error.status >= 500 ? 'server' : 'bad-request', `Erreur Claude (HTTP ${error.status}).`, error.status);
	}
	if (error instanceof Anthropic.APIConnectionTimeoutError) {
		return new AzureOpenAIError('timeout', 'Claude n\'a pas répondu dans le délai imparti.');
	}
	if (error instanceof Anthropic.APIConnectionError) {
		return new AzureOpenAIError('network', 'Échec réseau lors de l\'appel à Claude.');
	}
	if (error instanceof Anthropic.AnthropicError) {
		// No credential found by the SDK, or an unreadable sign-in.
		return new AzureOpenAIError('auth', 'Aucun identifiant Claude utilisable : connectez-vous avec la Claude Console ou enregistrez une clé API dans les paramètres de Shilo.');
	}
	return new AzureOpenAIError('protocol', 'Erreur inattendue lors de l\'appel à Claude.');
}

export class AnthropicProvider implements ModelProvider {
	readonly id = 'anthropic';
	readonly label = 'Claude';

	private readonly replies = new ReplyCache();
	private listed: readonly string[] | undefined;
	private lastUsage: ProviderUsage | undefined;
	/** Browser sign-in profile found on disk at the last check. */
	private profile: string | undefined;
	private cachedClient: { readonly key: string | undefined; readonly client: Anthropic } | undefined;

	/**
	 * @param savedKey The key typed in the settings panel, if any.
	 * @param changed Called when the model list changes (the picker refreshes).
	 */
	constructor(
		private readonly savedKey: () => string | undefined,
		private readonly changed: () => void,
		private readonly env: Readonly<Record<string, string | undefined>> = process.env,
	) { }

	private client(): Anthropic {
		const key = this.savedKey();
		if (!this.cachedClient || this.cachedClient.key !== key) {
			// Shilo retries itself (and waits for the network to come back): the SDK must not retry on top of it.
			this.cachedClient = { key, client: new Anthropic({ ...(key ? { apiKey: key } : {}), maxRetries: 0 }) };
		}
		return this.cachedClient.client;
	}

	/** How Claude is authenticated, without any network call. */
	authSource(): 'apiKey' | 'env' | 'browser' | undefined {
		if (this.savedKey()) {
			return 'apiKey';
		}
		if (this.env.ANTHROPIC_API_KEY?.trim() || this.env.ANTHROPIC_AUTH_TOKEN?.trim()) {
			return 'env';
		}
		return this.profile ? 'browser' : undefined;
	}

	state(): ProviderState {
		switch (this.authSource()) {
			case 'apiKey':
				return { ready: true, summary: 'Clé API enregistrée dans le trousseau.', auth: 'apiKey' };
			case 'env':
				return { ready: true, summary: 'Identifiant lu dans ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN.', auth: 'env' };
			case 'browser':
				return { ready: true, summary: `Connecté avec la Claude Console (profil ${this.profile}).`, auth: 'browser' };
			default:
				return { ready: false, summary: 'Non connecté : connectez-vous avec la Claude Console ou enregistrez une clé API.' };
		}
	}

	models(): readonly string[] {
		return this.state().ready ? this.listed ?? DEFAULT_CLAUDE_MODELS : [];
	}

	/** Asks the Models API which models this account can use; the defaults stay in place if it fails. */
	async refreshModels(): Promise<void> {
		const profile = await signedInProfile(this.env);
		if (profile !== this.profile) {
			this.profile = profile;
			this.cachedClient = undefined;
			this.changed();
		}
		if (!this.state().ready) {
			this.listed = undefined;
			return;
		}
		try {
			const ids: string[] = [];
			for await (const model of this.client().models.list({ limit: 100 })) {
				if (model.id.startsWith('claude-')) {
					ids.push(model.id);
				}
			}
			if (ids.length) {
				const preferred = DEFAULT_CLAUDE_MODELS.filter(id => ids.includes(id));
				this.listed = [...preferred, ...ids.filter(id => !preferred.includes(id))].slice(0, MAX_LISTED_MODELS);
				this.changed();
			}
		} catch {
			// Offline or not allowed to list: the default models are still offered.
		}
	}

	usage(): ProviderUsage | undefined {
		return this.lastUsage;
	}

	/** Forgets what was learnt with the previous credentials. */
	reset(): void {
		this.listed = undefined;
		this.lastUsage = undefined;
		this.cachedClient = undefined;
	}

	endpoint(): URL | undefined {
		return API_ENDPOINT;
	}

	effort(chosen: EffortChoice, model: string): ProviderStreamOptions['reasoningEffort'] {
		// A fixed effort for the whole conversation: changing it between requests would invalidate the prompt cache.
		return hasAdaptiveThinking(model) && chosen !== 'default' ? chosen : undefined;
	}

	async *streamEvents(model: string, messages: readonly ChatMessage[], options: ProviderStreamOptions): AsyncGenerator<ChatEvent> {
		const { system, messages: conversation } = toAnthropicConversation(messages, this.replies);
		const tools = toAnthropicTools(options.tools);
		const adaptive = hasAdaptiveThinking(model);
		const fallback = hasServerFallback(model);
		const effort = options.reasoningEffort === 'minimal' ? 'low' : options.reasoningEffort;
		const betas = [...(adaptive ? [BINDING_BETA] : []), ...(fallback ? [FALLBACK_BETA] : [])];
		const params: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming = {
			model,
			max_tokens: MAX_OUTPUT_TOKENS,
			messages: conversation,
			// The system prompt and the conversation so far are cached between the rounds of a turn.
			cache_control: { type: 'ephemeral' },
			...(system ? { system } : {}),
			...(tools.length ? { tools, tool_choice: { type: 'auto' } } : {}),
			// The chat trims and compacts its history: a thinking block that no longer matches is dropped, not refused.
			...(adaptive ? { thinking: { type: 'adaptive', block_binding: { prefix_mismatch_behavior: 'drop_block' } } } : {}),
			...(adaptive && effort ? { output_config: { effort } } : {}),
			...(fallback ? { fallbacks: 'default' } : {}),
			...(betas.length ? { betas } : {}),
		};

		const controller = new AbortController();
		const idleMs = Math.max(options.idleTimeoutMs ?? 0, MIN_IDLE_TIMEOUT_MS);
		const maxChars = options.maxResponseChars ?? 200_000;
		let timedOut = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const arm = () => {
			clearTimeout(timer);
			timer = setTimeout(() => { timedOut = true; controller.abort(); }, idleMs);
		};
		const subscription = options.token?.onCancellationRequested(() => controller.abort());
		if (options.token?.isCancellationRequested) {
			controller.abort();
		}

		try {
			arm();
			const stream = this.client().beta.messages.stream(params, { signal: controller.signal });
			// Rate limits of the account, read from the response headers as soon as the request is accepted.
			void stream.withResponse().then(({ response }) => {
				const windows = rateLimitWindows(name => response.headers.get(name), 'anthropic');
				if (windows.length) {
					this.lastUsage = { windows, updatedAt: Date.now() };
					this.changed();
				}
			}, () => undefined);
			let total = 0;
			for await (const event of stream) {
				arm();
				if (event.type === 'content_block_delta' && event.delta.type === 'text_delta' && event.delta.text) {
					total += event.delta.text.length;
					if (total > maxChars) {
						throw new AzureOpenAIError('too-large', 'La réponse dépasse la taille maximale autorisée ; flux interrompu.');
					}
					yield { type: 'text', text: event.delta.text };
				}
			}
			const final = await stream.finalMessage();
			const calls = final.content.flatMap(block => block.type === 'tool_use' ? [{ id: block.id, name: block.name, arguments: JSON.stringify(block.input ?? {}) }] : []);
			if (calls.length) {
				this.replies.remember(final.content as Anthropic.Beta.BetaContentBlockParam[]);
				yield { type: 'toolCalls', calls };
			}
			yield { type: 'finish', reason: finishReason(final.stop_reason) };
		} catch (error) {
			throw toModelError(error, timedOut, controller.signal.aborted && !timedOut);
		} finally {
			clearTimeout(timer);
			subscription?.dispose();
			controller.abort();
		}
	}
}
