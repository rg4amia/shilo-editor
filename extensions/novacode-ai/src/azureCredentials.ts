/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import type * as vscode from 'vscode';
import { AZURE_ENV_VARS, type AzureEnvVar } from './azureConfig.ts';

/** Non-secret fields entered in the settings panel. The API key is kept apart, in SecretStorage. */
export interface StoredAzureFields {
	readonly url?: string;
	readonly apiVersion?: string;
	readonly deployment?: string;
}

/** Where the value of each variable comes from: typed in the panel, the process environment, or nowhere. */
export type AzureFieldSource = 'saved' | 'env' | 'none';

const SECRET_KEY = 'shilo.azure.apiKey';
const STATE_KEY = 'shilo.azure.fields';

const FIELD_OF: Readonly<Record<Exclude<AzureEnvVar, 'AZURE_OPENAI_API_KEY'>, keyof StoredAzureFields>> = {
	AZURE_OPENAI_URL: 'url',
	AZURE_OPENAI_API_VERSION: 'apiVersion',
	AZURE_OPENAI_DEPLOYMENT: 'deployment',
};

/**
 * The Azure variables to validate: a value saved in the panel wins over the process environment,
 * so a user can configure Shilo without restarting it with new variables.
 */
export function mergeAzureEnv(env: Readonly<Record<string, string | undefined>>, fields: StoredAzureFields, apiKey: string | undefined): Record<AzureEnvVar, string | undefined> {
	const merged = {} as Record<AzureEnvVar, string | undefined>;
	for (const name of AZURE_ENV_VARS) {
		const saved = name === 'AZURE_OPENAI_API_KEY' ? apiKey : fields[FIELD_OF[name]];
		merged[name] = saved?.trim() ? saved.trim() : env[name];
	}
	return merged;
}

/** Source of each variable, for the panel. */
export function azureSources(env: Readonly<Record<string, string | undefined>>, fields: StoredAzureFields, apiKey: string | undefined): Record<AzureEnvVar, AzureFieldSource> {
	const sources = {} as Record<AzureEnvVar, AzureFieldSource>;
	for (const name of AZURE_ENV_VARS) {
		const saved = name === 'AZURE_OPENAI_API_KEY' ? apiKey : fields[FIELD_OF[name]];
		sources[name] = saved?.trim() ? 'saved' : env[name]?.trim() ? 'env' : 'none';
	}
	return sources;
}

/** Keeps only string fields, trimmed; empty strings are dropped so the environment applies again; a bare host gets `https://`. */
export function cleanFields(value: unknown): StoredAzureFields {
	const source = value && typeof value === 'object' ? value as Record<string, unknown> : {};
	const pick = (key: keyof StoredAzureFields): string | undefined => typeof source[key] === 'string' && (source[key] as string).trim() ? (source[key] as string).trim().slice(0, 500) : undefined;
	const url = pick('url');
	// A bare host (« ma-ressource.openai.azure.com ») is completed with HTTPS, the only scheme accepted.
	return { url: url && !/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? `https://${url}` : url, apiVersion: pick('apiVersion'), deployment: pick('deployment') };
}

/**
 * Azure credentials typed in the settings panel. The key lives in the OS keychain through SecretStorage,
 * is cached in memory for synchronous reads, and is never sent to a webview.
 */
class AzureCredentials {
	private context: vscode.ExtensionContext | undefined;
	private fields: StoredAzureFields = {};
	private apiKey: string | undefined;

	/** Reads the saved values once at activation; until then only the environment is used. */
	async load(context: vscode.ExtensionContext): Promise<void> {
		this.context = context;
		this.fields = cleanFields(context.globalState.get<unknown>(STATE_KEY));
		this.apiKey = (await context.secrets.get(SECRET_KEY))?.trim() || undefined;
	}

	/** Variables used by every Azure call: saved values first, then `process.env`. */
	env(): Record<AzureEnvVar, string | undefined> {
		return mergeAzureEnv(process.env, this.fields, this.apiKey);
	}

	sources(): Record<AzureEnvVar, AzureFieldSource> {
		return azureSources(process.env, this.fields, this.apiKey);
	}

	/** Non-secret saved values, to prefill the form. */
	savedFields(): StoredAzureFields {
		return this.fields;
	}

	hasSavedKey(): boolean {
		return !!this.apiKey;
	}

	/** Saves the fields; an empty `apiKey` keeps the key already saved. */
	async save(fields: StoredAzureFields, apiKey: string | undefined): Promise<void> {
		if (!this.context) {
			throw new Error('Identifiants Azure indisponibles : extension non initialisée.');
		}
		this.fields = cleanFields(fields);
		await this.context.globalState.update(STATE_KEY, this.fields);
		const key = apiKey?.trim();
		if (key) {
			await this.context.secrets.store(SECRET_KEY, key);
			this.apiKey = key;
		}
	}

	/** Forgets everything typed in the panel: the environment applies again. */
	async clear(): Promise<void> {
		this.fields = {};
		this.apiKey = undefined;
		await this.context?.globalState.update(STATE_KEY, undefined);
		await this.context?.secrets.delete(SECRET_KEY);
	}
}

export const azureCredentials = new AzureCredentials();
