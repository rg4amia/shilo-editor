/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Model providers: every service Shilo can talk to (Azure OpenAI, Claude, ChatGPT) behind one streaming interface.
// The chat keeps its messages in the OpenAI Chat Completions shape; each provider converts them. No dependency on `vscode`.

import type { ChatEvent, ChatMessage, StreamOptions } from '../azureClient.ts';

export type ProviderId = 'azure' | 'anthropic' | 'chatgpt';

export const PROVIDER_IDS: readonly ProviderId[] = ['azure', 'anthropic', 'chatgpt'];

export function isProviderId(value: unknown): value is ProviderId {
	return typeof value === 'string' && (PROVIDER_IDS as readonly string[]).includes(value);
}

/** Options a provider receives; `fetch` stays an Azure test hook. */
export type ProviderStreamOptions = Omit<StreamOptions, 'fetch'>;

/** Reasoning effort chosen in the panel (`default` lets Shilo or the service decide). */
export type EffortChoice = 'default' | 'minimal' | 'low' | 'medium' | 'high';

/** What the settings panel shows for a provider. Never contains a secret. */
export interface ProviderState {
	/** The provider can serve requests now. */
	readonly ready: boolean;
	/** One line: who is signed in, or what is missing. */
	readonly summary: string;
	/** How the provider is authenticated (`browser`, `apiKey`, `env`…), for the panel. */
	readonly auth?: string;
}

export interface ModelProvider {
	readonly id: ProviderId;
	readonly label: string;
	state(): ProviderState;
	/** Model ids offered in the picker, the provider's default first. Empty when not ready. */
	models(): readonly string[];
	/** Host to wait for when the network drops; undefined when the provider has none to probe. */
	endpoint(): URL | undefined;
	/** Effort sent for `model`, or undefined to let the service use its own default. */
	effort(chosen: EffortChoice, model: string, firstRound: boolean): ProviderStreamOptions['reasoningEffort'];
	/** Limits last reported by the service, if any. */
	usage?(): ProviderUsage | undefined;
	/** Streams text deltas, then the requested tool calls, then the finish reason (`stop`, `tool_calls`, `length`, `content_filter`). */
	streamEvents(model: string, messages: readonly ChatMessage[], options: ProviderStreamOptions): AsyncGenerator<ChatEvent>;
}

/** The model a request goes to. */
export interface ModelTarget {
	readonly provider: ModelProvider;
	readonly model: string;
}

/** An entry of the model picker. */
export interface ModelChoice {
	/** `provider:model`, the value stored and sent back by the panel. */
	readonly id: string;
	readonly provider: ProviderId;
	readonly providerLabel: string;
	readonly model: string;
}

const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;

/** Whether a model id is safe to send to a service and show in the panel. */
export function isValidModelId(value: unknown): value is string {
	return typeof value === 'string' && MODEL_PATTERN.test(value);
}

export function choiceId(provider: ProviderId, model: string): string {
	return `${provider}:${model}`;
}

/** Reads a stored or posted choice. A bare name is an Azure deployment saved before providers existed. */
export function parseChoiceId(value: unknown): { readonly provider: ProviderId; readonly model: string } | undefined {
	if (typeof value !== 'string') {
		return undefined;
	}
	const colon = value.indexOf(':');
	const provider = colon > 0 ? value.slice(0, colon) : 'azure';
	const model = colon > 0 ? value.slice(colon + 1) : value;
	return isProviderId(provider) && isValidModelId(model) ? { provider, model } : undefined;
}

/** Streams only the text of a reply (summaries, follow-ups, connection tests). */
export async function* streamText(target: ModelTarget, messages: readonly ChatMessage[], options: ProviderStreamOptions = {}): AsyncGenerator<string> {
	for await (const event of target.provider.streamEvents(target.model, messages, options)) {
		if (event.type === 'text') {
			yield event.text;
		}
	}
}

/** One limit of a provider: a plan window (ChatGPT) or a per-minute rate limit (Claude, Azure). */
export interface UsageWindow {
	readonly label: string;
	/** 0–100, when the provider reports enough to compute it. */
	readonly usedPercent?: number;
	readonly remaining?: number;
	readonly limit?: number;
	/** When the window resets (ms since epoch). */
	readonly resetsAt?: number;
}

/** What a provider reported about its limits, last time it was asked or answered. */
export interface ProviderUsage {
	readonly windows: readonly UsageWindow[];
	/** A limit is reached, credits left… */
	readonly note?: string;
	readonly updatedAt: number;
}

const WINDOW_LABELS: Readonly<Record<string, string>> = {
	'requests': 'Requêtes / min',
	'tokens': 'Tokens / min',
	'input-tokens': 'Tokens en entrée / min',
	'output-tokens': 'Tokens en sortie / min',
};

function headerNumber(value: string | null): number | undefined {
	const parsed = value === null || value.trim() === '' ? NaN : Number(value);
	return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

/**
 * Rate limits read from response headers: `anthropic-ratelimit-<kind>-{limit,remaining,reset}` (Claude) or
 * `x-ratelimit-{limit,remaining}-<kind>` (Azure OpenAI). Kinds the response does not report are left out.
 */
export function rateLimitWindows(get: (name: string) => string | null, scheme: 'anthropic' | 'azure'): UsageWindow[] {
	const kinds = scheme === 'anthropic' ? ['requests', 'input-tokens', 'output-tokens', 'tokens'] : ['requests', 'tokens'];
	const windows: UsageWindow[] = [];
	for (const kind of kinds) {
		const limit = headerNumber(get(scheme === 'anthropic' ? `anthropic-ratelimit-${kind}-limit` : `x-ratelimit-limit-${kind}`));
		const remaining = headerNumber(get(scheme === 'anthropic' ? `anthropic-ratelimit-${kind}-remaining` : `x-ratelimit-remaining-${kind}`));
		if (remaining === undefined) {
			continue;
		}
		const reset = scheme === 'anthropic' ? Date.parse(get(`anthropic-ratelimit-${kind}-reset`) ?? '') : NaN;
		windows.push({
			label: WINDOW_LABELS[kind],
			remaining,
			...(limit ? { limit, usedPercent: Math.max(0, Math.min(100, Math.round((1 - remaining / limit) * 100))) } : {}),
			...(Number.isFinite(reset) ? { resetsAt: reset } : {}),
		});
	}
	return windows;
}

/** Label of a ChatGPT plan window from its length: « 5 h », « semaine »… */
function planWindowLabel(minutes: number | undefined): string {
	if (!minutes) {
		return 'Limite du forfait';
	}
	if (minutes === 10_080) {
		return 'Limite hebdomadaire';
	}
	if (minutes % 1440 === 0) {
		return `Limite sur ${minutes / 1440} j`;
	}
	return minutes % 60 === 0 ? `Limite sur ${minutes / 60} h` : `Limite sur ${minutes} min`;
}

interface CodexWindow { readonly usedPercent?: unknown; readonly windowDurationMins?: unknown; readonly resetsAt?: unknown }
interface CodexSnapshot { readonly primary?: CodexWindow | null; readonly secondary?: CodexWindow | null; readonly rateLimitReachedType?: unknown; readonly credits?: { readonly hasCredits?: unknown; readonly unlimited?: unknown; readonly balance?: unknown } | null }

/** ChatGPT plan usage from a Codex `RateLimitSnapshot`. */
export function codexUsage(snapshot: CodexSnapshot | null | undefined, now = Date.now()): ProviderUsage | undefined {
	if (!snapshot || typeof snapshot !== 'object') {
		return undefined;
	}
	const windows: UsageWindow[] = [];
	for (const window of [snapshot.primary, snapshot.secondary]) {
		if (!window || typeof window.usedPercent !== 'number') {
			continue;
		}
		windows.push({
			label: planWindowLabel(typeof window.windowDurationMins === 'number' ? window.windowDurationMins : undefined),
			usedPercent: Math.max(0, Math.min(100, Math.round(window.usedPercent))),
			...(typeof window.resetsAt === 'number' ? { resetsAt: window.resetsAt * 1000 } : {}),
		});
	}
	const credits = snapshot.credits;
	const note = typeof snapshot.rateLimitReachedType === 'string'
		? 'Limite du forfait atteinte.'
		: credits?.unlimited === true ? 'Crédits illimités.'
			: credits?.hasCredits === true && typeof credits.balance === 'string' ? `Crédits restants : ${credits.balance.slice(0, 20)}.` : undefined;
	return windows.length || note ? { windows, ...(note ? { note } : {}), updatedAt: now } : undefined;
}

/** The most used window: what the composer shows for the selected provider. */
export function busiestWindow(usage: ProviderUsage | undefined): UsageWindow | undefined {
	return usage?.windows.filter(window => window.usedPercent !== undefined).sort((a, b) => b.usedPercent! - a.usedPercent!)[0];
}
