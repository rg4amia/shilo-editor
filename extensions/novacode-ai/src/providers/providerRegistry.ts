/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// The model providers of Shilo, their settings and their sign-in actions.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { azureCredentials } from '../azureCredentials.ts';
import { buildPath, findBinary } from '../tools/toolManager.ts';
import { AnthropicProvider } from './anthropicProvider.ts';
import { AzureProvider } from './azureProvider.ts';
import { ChatgptProvider } from './chatgptProvider.ts';
import { type ModelChoice, type ModelProvider, type ModelTarget, type ProviderId, type ProviderState, type ProviderUsage, PROVIDER_IDS, choiceId, parseChoiceId } from './modelProvider.ts';

const ANTHROPIC_KEY_SECRET = 'shilo.anthropic.apiKey';

/** Folders where Node version managers put global commands such as `codex` (the editor rarely has them in PATH). */
async function nodeManagerBinDirs(home: string): Promise<string[]> {
	const roots = [
		path.join(home, '.nvm', 'versions', 'node'),
		path.join(home, 'Library', 'Application Support', 'Herd', 'config', 'nvm', 'versions', 'node'),
		path.join(home, '.local', 'share', 'fnm', 'node-versions'),
	];
	const dirs = [path.join(home, '.npm-global', 'bin'), path.join(home, '.volta', 'bin'), path.join(home, '.bun', 'bin')];
	for (const root of roots) {
		try {
			// Newest version first.
			for (const version of (await fs.promises.readdir(root)).sort().reverse()) {
				dirs.push(path.join(root, version, 'bin'), path.join(root, version, 'installation', 'bin'));
			}
		} catch { /* manager not installed */ }
	}
	return dirs;
}

async function searchPath(): Promise<string> {
	return [buildPath(process.env.PATH), ...await nodeManagerBinDirs(os.homedir())].join(path.delimiter);
}

/** Panel view of one provider. Never contains a secret. */
export interface ProviderView extends ProviderState {
	readonly id: ProviderId;
	readonly label: string;
	readonly enabled: boolean;
	readonly models: readonly string[];
	/** Claude: an API key is saved in the keychain. */
	readonly hasKey?: boolean;
	/** ChatGPT: the Codex CLI was found. */
	readonly installed?: boolean;
	/** Limits last reported by the service. */
	readonly usage?: ProviderUsage;
}

export class ProviderRegistry implements vscode.Disposable {
	readonly azure: AzureProvider;
	readonly anthropic: AnthropicProvider;
	readonly chatgpt: ChatgptProvider;
	private anthropicKey: string | undefined;
	/** PATH used to find and run `codex` and `ant`, computed when they are looked up. */
	private toolPath = buildPath(process.env.PATH);
	private readonly changeEmitter = new vscode.EventEmitter<void>();
	/** Fired when a provider's state or model list changes. */
	readonly onDidChange = this.changeEmitter.event;
	private readonly disposables: vscode.Disposable[] = [this.changeEmitter];

	constructor(private readonly context: vscode.ExtensionContext, log: (line: string) => void) {
		const changed = () => this.changeEmitter.fire();
		this.azure = new AzureProvider(() => azureCredentials.env(), () => vscode.workspace.getConfiguration('shilo').get<unknown>('deployments'), changed);
		this.anthropic = new AnthropicProvider(() => this.anthropicKey, changed);
		this.chatgpt = new ChatgptProvider({
			findCodex: async () => {
				this.toolPath = await searchPath();
				const configured = vscode.workspace.getConfiguration('shilo').get<string>('codexPath')?.trim();
				if (configured) {
					try {
						await fs.promises.access(configured, fs.constants.X_OK);
						return configured;
					} catch {
						return undefined;
					}
				}
				return findBinary(process.platform === 'win32' ? 'codex.cmd' : 'codex', this.toolPath);
			},
			env: () => ({ ...process.env, PATH: this.toolPath }),
			cwd: () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
			changed,
			log,
			version: String(context.extension.packageJSON.version ?? '0.0.0'),
		});
		this.disposables.push(
			{ dispose: () => this.chatgpt.dispose() },
			vscode.workspace.onDidChangeConfiguration(event => {
				if (event.affectsConfiguration('shilo.codexPath')) {
					this.chatgpt.dispose();
					void this.chatgpt.refresh();
				} else if (event.affectsConfiguration('shilo.providers') || event.affectsConfiguration('shilo.deployments')) {
					changed();
				}
			}),
		);
	}

	/** Reads the saved credentials, then asks each enabled provider what it can do. */
	async load(): Promise<void> {
		this.anthropicKey = (await this.context.secrets.get(ANTHROPIC_KEY_SECRET))?.trim() || undefined;
		this.changeEmitter.fire();
		await Promise.all([
			this.enabled('anthropic') ? this.anthropic.refreshModels() : undefined,
			this.enabled('chatgpt') ? this.chatgpt.refresh() : undefined,
		]);
	}

	providers(): readonly ModelProvider[] {
		return [this.azure, this.anthropic, this.chatgpt];
	}

	provider(id: ProviderId): ModelProvider {
		return id === 'azure' ? this.azure : id === 'anthropic' ? this.anthropic : this.chatgpt;
	}

	/** The `shilo.providers` setting: providers offered in the model picker. */
	enabled(id: ProviderId): boolean {
		const value = vscode.workspace.getConfiguration('shilo').get<unknown>('providers');
		return Array.isArray(value) ? value.includes(id) : true;
	}

	async setEnabled(id: ProviderId, on: boolean): Promise<void> {
		const current = PROVIDER_IDS.filter(provider => this.enabled(provider));
		const next = on ? [...new Set([...current, id])] : current.filter(provider => provider !== id);
		await vscode.workspace.getConfiguration('shilo').update('providers', PROVIDER_IDS.filter(provider => next.includes(provider)), vscode.ConfigurationTarget.Global);
		if (on && id === 'chatgpt') {
			void this.chatgpt.refresh();
		} else if (on && id === 'anthropic') {
			void this.anthropic.refreshModels();
		}
	}

	/** Every model the user can pick, grouped by provider. */
	choices(): ModelChoice[] {
		return this.providers().filter(provider => this.enabled(provider.id)).flatMap(provider => provider.models().map(model => ({ id: choiceId(provider.id, model), provider: provider.id, providerLabel: provider.label, model })));
	}

	/** The model a stored or posted choice points to, if it is still offered. */
	target(choice: unknown): ModelTarget | undefined {
		const parsed = parseChoiceId(choice);
		if (!parsed || !this.enabled(parsed.provider)) {
			return undefined;
		}
		const provider = this.provider(parsed.provider);
		return provider.models().includes(parsed.model) ? { provider, model: parsed.model } : undefined;
	}

	/** Same provider, another model (a sub-agent's `model:`), when that model is offered. */
	withModel(base: ModelTarget, model: string | undefined): ModelTarget {
		if (!model) {
			return base;
		}
		const parsed = parseChoiceId(model.includes(':') ? model : choiceId(base.provider.id, model));
		const target = parsed && this.target(choiceId(parsed.provider, parsed.model));
		return target ?? base;
	}

	views(): ProviderView[] {
		return this.providers().map(provider => ({
			id: provider.id,
			label: provider.label,
			enabled: this.enabled(provider.id),
			models: provider.models(),
			...provider.state(),
			...(provider.id === 'anthropic' ? { hasKey: !!this.anthropicKey } : {}),
			...(provider.id === 'chatgpt' ? { installed: this.chatgpt.installed } : {}),
			...(provider.usage?.() ? { usage: provider.usage!() } : {}),
		}));
	}

	// ---------- Claude ----------

	async saveAnthropicKey(key: string): Promise<void> {
		const clean = key.trim();
		if (!/^[\x21-\x7e]{20,300}$/.test(clean)) {
			throw new Error('Clé API Claude invalide.');
		}
		await this.context.secrets.store(ANTHROPIC_KEY_SECRET, clean);
		this.anthropicKey = clean;
		this.anthropic.reset();
		this.changeEmitter.fire();
		await this.anthropic.refreshModels();
	}

	async clearAnthropicKey(): Promise<void> {
		await this.context.secrets.delete(ANTHROPIC_KEY_SECRET);
		this.anthropicKey = undefined;
		this.anthropic.reset();
		this.changeEmitter.fire();
		await this.anthropic.refreshModels();
	}

	/**
	 * Claude Console sign-in in the browser, through the official `ant` CLI in a terminal (so the user sees and
	 * controls it). The SDK reads the resulting profile by itself. Offers to install `ant` with Homebrew if missing.
	 */
	async signInClaude(): Promise<void> {
		this.toolPath = await searchPath();
		const ant = await findBinary(process.platform === 'win32' ? 'ant.exe' : 'ant', this.toolPath);
		let command: string;
		if (ant) {
			command = `"${ant}" auth login`;
		} else {
			const brew = await findBinary('brew', this.toolPath);
			if (!brew) {
				const open = 'Voir l\'installation';
				if (await vscode.window.showWarningMessage('La connexion Claude par navigateur utilise le CLI officiel « ant », qui n\'est pas installé.', open) === open) {
					void vscode.env.openExternal(vscode.Uri.parse('https://github.com/anthropics/anthropic-cli'));
				}
				return;
			}
			const install = 'Installer et se connecter';
			if (await vscode.window.showInformationMessage('La connexion Claude par navigateur utilise le CLI officiel « ant ». L\'installer avec Homebrew ?', { modal: true }, install) !== install) {
				return;
			}
			command = `"${brew}" install anthropics/tap/ant && ant auth login`;
		}
		const terminal = vscode.window.createTerminal({ name: 'Shilo · Connexion Claude', env: { PATH: this.toolPath } });
		terminal.show();
		terminal.sendText(command);
		const watcher = vscode.window.onDidCloseTerminal(async closed => {
			if (closed === terminal) {
				watcher.dispose();
				await this.refreshClaude();
			}
		});
		this.disposables.push(watcher);
		void vscode.window.showInformationMessage('Terminez la connexion dans le navigateur, puis fermez le terminal « Shilo · Connexion Claude » (ou cliquez sur « Revérifier »).');
	}

	async refreshClaude(): Promise<void> {
		this.anthropic.reset();
		this.changeEmitter.fire();
		await this.anthropic.refreshModels();
	}

	// ---------- ChatGPT ----------

	async signInChatgpt(): Promise<boolean> {
		const { authUrl, done } = await this.chatgpt.login();
		await vscode.env.openExternal(vscode.Uri.parse(authUrl));
		return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Connexion à ChatGPT dans le navigateur…', cancellable: false }, () => done);
	}

	async signOutChatgpt(): Promise<void> {
		await this.chatgpt.logout();
	}

	dispose(): void {
		for (const disposable of this.disposables) {
			disposable.dispose();
		}
	}
}

