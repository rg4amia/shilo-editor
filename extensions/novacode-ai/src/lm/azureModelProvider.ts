/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Azure OpenAI deployments exposed to the native chat as language models (model picker, streaming).
// Security: the API key is read from the extension host environment and only sent to the configured endpoint.

import * as vscode from 'vscode';
import { AzureOpenAIError, ChatMessage, streamChat } from '../azureClient';
import { deploymentChoices, readAzureConfig } from '../azureConfig';
import { azureCredentials } from '../azureCredentials';

/** Vendor id, also declared under `languageModelChatProviders` in package.json. */
export const AZURE_VENDOR = 'shilo-azure';

/** Conservative defaults: Azure does not report the context window of a deployment. */
const MAX_INPUT_TOKENS = 128000;
const MAX_OUTPUT_TOKENS = 16384;

/** Rough estimate (about 4 characters per token), enough for the chat's context budgeting. */
function estimateTokens(text: string): number {
	return Math.ceil(text.length / 4);
}

function partsText(content: readonly unknown[]): string {
	return content.map(part => part instanceof vscode.LanguageModelTextPart ? part.value : '').join('');
}

/** Converts the chat's messages to Azure messages. Step 0: text only, tool parts come with the agent tools. */
function toAzureMessages(messages: readonly vscode.LanguageModelChatRequestMessage[]): ChatMessage[] {
	return messages.map(message => ({
		role: message.role === vscode.LanguageModelChatMessageRole.Assistant ? 'assistant' : message.role === vscode.LanguageModelChatMessageRole.User ? 'user' : 'system',
		content: partsText(message.content),
	}));
}

/** Fields of the proposed `chatProvider` API (enabled in package.json) used to preselect the model. */
interface SelectableModelInformation extends vscode.LanguageModelChatInformation {
	readonly isUserSelectable?: boolean;
	readonly isDefault?: boolean;
}

export class AzureModelProvider implements vscode.LanguageModelChatProvider {

	private readonly changeEmitter = new vscode.EventEmitter<void>();
	readonly onDidChangeLanguageModelChatInformation = this.changeEmitter.event;

	/** Lets the model picker refresh when `shilo.deployments` changes. */
	notifyChanged(): void {
		this.changeEmitter.fire();
	}

	provideLanguageModelChatInformation(): SelectableModelInformation[] {
		const result = readAzureConfig(azureCredentials.env());
		const extra = vscode.workspace.getConfiguration('shilo').get<unknown>('deployments');
		return deploymentChoices(result, extra).map((deployment, index) => ({
			id: deployment,
			name: deployment,
			family: deployment,
			version: '1',
			detail: 'Azure OpenAI',
			maxInputTokens: MAX_INPUT_TOKENS,
			maxOutputTokens: MAX_OUTPUT_TOKENS,
			// Agent mode only lists tool-calling models; tools are passed through in the next step.
			capabilities: { imageInput: false, toolCalling: true },
			isUserSelectable: true,
			// The environment's deployment is preselected in the model picker.
			isDefault: index === 0,
		}));
	}

	async provideLanguageModelChatResponse(model: vscode.LanguageModelChatInformation, messages: readonly vscode.LanguageModelChatRequestMessage[], _options: vscode.ProvideLanguageModelChatResponseOptions, progress: vscode.Progress<vscode.LanguageModelResponsePart>, token: vscode.CancellationToken): Promise<void> {
		const result = readAzureConfig(azureCredentials.env());
		if (!result.ok) {
			throw new Error(result.issues.map(issue => issue.message).join('\n'));
		}
		try {
			for await (const text of streamChat({ ...result.config, deployment: model.id }, toAzureMessages(messages), { token })) {
				progress.report(new vscode.LanguageModelTextPart(text));
			}
		} catch (error) {
			if (error instanceof AzureOpenAIError && error.kind === 'cancelled') {
				return;
			}
			throw error instanceof AzureOpenAIError ? new Error(error.message) : error;
		}
	}

	async provideTokenCount(_model: vscode.LanguageModelChatInformation, text: string | vscode.LanguageModelChatRequestMessage): Promise<number> {
		return estimateTokens(typeof text === 'string' ? text : partsText(text.content));
	}

	dispose(): void {
		this.changeEmitter.dispose();
	}
}
