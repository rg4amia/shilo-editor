/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

export const AZURE_ENV_VARS = [
	'AZURE_OPENAI_API_KEY',
	'AZURE_OPENAI_URL',
	'AZURE_OPENAI_API_VERSION',
	'AZURE_OPENAI_DEPLOYMENT',
] as const;

export type AzureEnvVar = typeof AZURE_ENV_VARS[number];

export interface AzureConfigIssue {
	readonly variable: AzureEnvVar;
	readonly code: 'missing' | 'invalid';
	readonly message: string;
}

/** Validated configuration. `apiKey` must never be logged or sent to a webview. */
export interface AzureConfig {
	readonly endpoint: URL;
	readonly apiVersion: string;
	readonly deployment: string;
	readonly apiKey: string;
}

export type AzureConfigResult =
	| { readonly ok: true; readonly config: AzureConfig }
	| { readonly ok: false; readonly issues: readonly AzureConfigIssue[] };

const API_VERSION_PATTERN = /^\d{4}-\d{2}-\d{2}(-preview)?$|^v\d+$/;
const DEPLOYMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** Whether a deployment name is safe to place in the request URL. */
export function isValidDeployment(value: unknown): value is string {
	return typeof value === 'string' && DEPLOYMENT_PATTERN.test(value);
}

/**
 * Reads and validates the Azure OpenAI configuration from the given environment.
 * Issue messages never contain variable values.
 */
export function readAzureConfig(env: Readonly<Record<string, string | undefined>>): AzureConfigResult {
	const issues: AzureConfigIssue[] = [];
	const get = (name: AzureEnvVar): string | undefined => {
		const value = env[name]?.trim();
		if (!value) {
			issues.push({ variable: name, code: 'missing', message: `${name} est absente ou vide.` });
			return undefined;
		}
		return value;
	};
	const invalid = (variable: AzureEnvVar, message: string) => issues.push({ variable, code: 'invalid', message });

	const apiKey = get('AZURE_OPENAI_API_KEY');
	const rawUrl = get('AZURE_OPENAI_URL');
	const apiVersion = get('AZURE_OPENAI_API_VERSION');
	const deployment = get('AZURE_OPENAI_DEPLOYMENT');

	let endpoint: URL | undefined;
	if (rawUrl) {
		try {
			const url = new URL(rawUrl);
			if (url.protocol !== 'https:') {
				invalid('AZURE_OPENAI_URL', 'AZURE_OPENAI_URL doit utiliser HTTPS.');
			} else if (url.username || url.password) {
				invalid('AZURE_OPENAI_URL', 'AZURE_OPENAI_URL ne doit pas contenir d\'identifiants.');
			} else {
				endpoint = url;
			}
		} catch {
			invalid('AZURE_OPENAI_URL', 'AZURE_OPENAI_URL n\'est pas une URL valide.');
		}
	}
	if (apiVersion && !API_VERSION_PATTERN.test(apiVersion)) {
		invalid('AZURE_OPENAI_API_VERSION', 'AZURE_OPENAI_API_VERSION a un format inattendu (ex. AAAA-MM-JJ ou AAAA-MM-JJ-preview).');
	}
	if (deployment && !DEPLOYMENT_PATTERN.test(deployment)) {
		invalid('AZURE_OPENAI_DEPLOYMENT', 'AZURE_OPENAI_DEPLOYMENT contient des caractères non autorisés.');
	}

	if (issues.length > 0 || !apiKey || !endpoint || !apiVersion || !deployment) {
		return { ok: false, issues };
	}
	return { ok: true, config: { endpoint, apiVersion, deployment, apiKey } };
}

/** Safe-to-display summary: the API key is never included. */
export function describeAzureConfig(result: AzureConfigResult): string {
	if (!result.ok) {
		return `Configuration Azure OpenAI incomplète :\n${result.issues.map(i => `- ${i.message}`).join('\n')}`;
	}
	const { endpoint, apiVersion, deployment } = result.config;
	return `Configuration Azure OpenAI valide (format uniquement, aucune connexion testée) : hôte ${endpoint.host}, déploiement ${deployment}, API ${apiVersion}.`;
}

/** Deployments offered to the user: the environment's default first, then the valid extra ones, without duplicates. */
export function deploymentChoices(result: AzureConfigResult, extra: unknown): string[] {
	const list = [result.ok ? result.config.deployment : undefined, ...(Array.isArray(extra) ? extra : [])];
	return [...new Set(list.filter(isValidDeployment))];
}
