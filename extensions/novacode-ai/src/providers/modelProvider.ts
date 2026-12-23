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
