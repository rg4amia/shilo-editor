/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Azure OpenAI behind the provider interface: the existing client, with the deployment as the model.

import { type ChatEvent, type ChatMessage, AzureOpenAIError, streamChatEvents } from '../azureClient.ts';
import { type AzureConfigResult, deploymentChoices, describeAzureConfig, readAzureConfig } from '../azureConfig.ts';
import { resolveEffort } from '../agent/modelGuards.ts';
import { type EffortChoice, type ModelProvider, type ProviderState, type ProviderStreamOptions, type ProviderUsage, rateLimitWindows } from './modelProvider.ts';

export class AzureProvider implements ModelProvider {
	readonly id = 'azure';
	readonly label = 'Azure OpenAI';

	private lastUsage: ProviderUsage | undefined;

	/**
	 * @param env Azure variables (saved in the panel, then the process environment).
	 * @param extraDeployments The `shilo.deployments` setting.
	 * @param usageChanged Called when a response reported new rate limits.
	 */
	constructor(
		private readonly env: () => Readonly<Record<string, string | undefined>>,
		private readonly extraDeployments: () => unknown,
		private readonly usageChanged: () => void = () => { },
	) { }

	usage(): ProviderUsage | undefined {
		return this.lastUsage;
	}

	private config(): AzureConfigResult {
		return readAzureConfig(this.env());
	}

	state(): ProviderState {
		const result = this.config();
		if (!result.ok) {
			return { ready: false, summary: describeAzureConfig(result) };
		}
		return { ready: true, summary: `${result.config.endpoint.host} · déploiement ${result.config.deployment}`, auth: 'apiKey' };
	}

	models(): readonly string[] {
		const result = this.config();
		return result.ok ? deploymentChoices(result, this.extraDeployments()) : [];
	}

	endpoint(): URL | undefined {
		const result = this.config();
		return result.ok ? result.config.endpoint : undefined;
	}

	effort(chosen: EffortChoice, model: string, firstRound: boolean): ProviderStreamOptions['reasoningEffort'] {
		return resolveEffort(chosen, model, firstRound);
	}

	async *streamEvents(model: string, messages: readonly ChatMessage[], options: ProviderStreamOptions): AsyncGenerator<ChatEvent> {
		const result = this.config();
		if (!result.ok) {
			throw new AzureOpenAIError('auth', describeAzureConfig(result));
		}
		yield* streamChatEvents({ ...result.config, deployment: model }, messages, {
			...options,
			onHeaders: headers => {
				const windows = rateLimitWindows(name => headers.get(name), 'azure');
				if (windows.length) {
					this.lastUsage = { windows, updatedAt: Date.now() };
					this.usageChanged();
				}
			},
		});
	}
}
