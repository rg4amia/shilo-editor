/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import * as os from 'os';
import * as vscode from 'vscode';
import { AzureOpenAIError, streamChat } from './azureClient';
import { describeAzureConfig, readAzureConfig } from './azureConfig';
import { azureCredentials } from './azureCredentials';
import { ProposedContentProvider } from './agent/agentTools';
import { ShiloChatViewProvider } from './chat/chatView';
import { registerParticipant } from './chat/participant';
import { AZURE_VENDOR, AzureModelProvider } from './lm/azureModelProvider';
import { WorkspaceIndex } from './index/workspaceIndex';
import { run, ToolManager } from './tools/toolManager';
import { migrateFolders, migrateState } from './migration';
import { ProviderRegistry } from './providers/providerRegistry';

const TEST_PROMPT = 'Réponds uniquement par le mot : OK';

export function activate(context: vscode.ExtensionContext): void {
	const output = vscode.window.createOutputChannel('Shilo');
	// Former name (NovaCode): conversations, preferences and .novacode folders move to Shilo's.
	void migrateState([context.globalState, context.workspaceState]);
	const migrateWorkspaceFolders = () => void migrateFolders([os.homedir(), ...(vscode.workspace.workspaceFolders ?? []).map(folder => folder.uri.fsPath)])
		.then(renamed => renamed.forEach(folder => output.appendLine(`Dossier renommé : ${folder.replace(/\.shilo$/, '.novacode')} → ${folder}`)));
	migrateWorkspaceFolders();
	const tools = new ToolManager(line => output.appendLine(line));
	const workspaceIndex = new WorkspaceIndex();
	const proposed = new ProposedContentProvider();
	const providers = new ProviderRegistry(context, line => output.appendLine(line));
	const chat = new ShiloChatViewProvider(providers, tools, workspaceIndex, vscode.Uri.joinPath(context.extensionUri, 'skills').fsPath, context.workspaceState, context.globalState, proposed, vscode.Uri.joinPath(context.globalStorageUri, 'browser').fsPath, context.secrets, vscode.Uri.joinPath(context.globalStorageUri, 'snapshots').fsPath);
	chat.setExtensionUri(context.extensionUri);
	context.subscriptions.push({ dispose: () => chat.stopBackgroundTasks() });
	const models = new AzureModelProvider();
	chat.onAzureChanged = () => models.notifyChanged();
	// Credentials typed in the settings panel (key in the OS keychain) override the environment once loaded.
	void azureCredentials.load(context).then(() => chat.azureChanged(), error => output.appendLine(`Identifiants Azure enregistrés illisibles : ${error instanceof Error ? error.message : String(error)}`));
	// Claude and ChatGPT: saved key, browser sign-ins and model lists, read in the background.
	providers.onDidChange(() => chat.providersChanged());
	void providers.load().catch(error => output.appendLine(`Fournisseurs de modèles : ${error instanceof Error ? error.message : String(error)}`));
	context.subscriptions.push(
		vscode.workspace.onDidChangeWorkspaceFolders(migrateWorkspaceFolders),
		providers,
		models,
		vscode.lm.registerLanguageModelChatProvider(AZURE_VENDOR, models),
		vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('shilo.deployments')) { models.notifyChanged(); } }),
		registerParticipant(context.extensionUri),
		output,
		vscode.workspace.registerTextDocumentContentProvider(ProposedContentProvider.scheme, proposed),
		vscode.commands.registerCommand('shilo.attachToChat', async (uri?: vscode.Uri, selected?: vscode.Uri[]) => {
			const uris = selected?.length ? selected : uri ? [uri] : [];
			await vscode.commands.executeCommand('shilo.chatView.focus');
			await chat.attachUris(uris.filter(u => u.scheme === 'file'));
		}),
		workspaceIndex,
		vscode.commands.registerCommand('shilo.reindex', () => workspaceIndex.rebuild()),
		vscode.window.registerWebviewViewProvider(ShiloChatViewProvider.viewType, chat, { webviewOptions: { retainContextWhenHidden: true } }),
		vscode.commands.registerCommand('shilo.replayDemo', () => chat.replayDemo()),
		vscode.commands.registerCommand('shilo.openChat', () => vscode.commands.executeCommand('shilo.chatView.focus')),
		vscode.commands.registerCommand('shilo.newChat', async () => {
			await vscode.commands.executeCommand('shilo.chatView.focus');
			chat.newConversation();
		}),
		vscode.commands.registerCommand('shilo.showHistory', async () => {
			await vscode.commands.executeCommand('shilo.chatView.focus');
			chat.showView('history');
		}),
		vscode.commands.registerCommand('shilo.showConfig', async () => {
			await vscode.commands.executeCommand('shilo.chatView.focus');
			chat.showView('config');
		}),
		vscode.commands.registerCommand('shilo.installTools', async () => { await tools.ensureInstalled(() => chat.refreshTools()); await tools.ensureDocuments(vscode.Uri.joinPath(context.globalStorageUri, 'documents').fsPath, () => chat.refreshTools()); }),
		vscode.commands.registerCommand('shilo.buildProjectGraph', () => buildProjectGraph(tools, output)),
		vscode.commands.registerCommand('shilo.checkAzureConfig', async () => {
			// Saved credentials, then the extension host's environment; the key is never displayed.
			const result = readAzureConfig(azureCredentials.env());
			const message = describeAzureConfig(result);
			if (result.ok) {
				await vscode.window.showInformationMessage(message);
			} else {
				await vscode.window.showWarningMessage(message);
			}
		}),
		vscode.commands.registerCommand('shilo.testAzureConnection', async () => {
			const result = readAzureConfig(azureCredentials.env());
			if (!result.ok) {
				await vscode.window.showWarningMessage(describeAzureConfig(result));
				return;
			}
			// Fixed test message only: no workspace content is ever sent by this command.
			await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Shilo : test de connexion Azure OpenAI', cancellable: true }, async (_progress, token) => {
				let reply = '';
				try {
					for await (const part of streamChat(result.config, [{ role: 'user', content: TEST_PROMPT }], { token })) {
						reply += part;
					}
					output.appendLine(`Connexion Azure OpenAI réussie (${result.config.endpoint.host}). Réponse : ${reply.trim().slice(0, 200)}`);
					await vscode.window.showInformationMessage('Connexion Azure OpenAI réussie.');
				} catch (error) {
					const text = error instanceof AzureOpenAIError ? error.message : 'Erreur inattendue lors de l\'appel à Azure OpenAI.';
					output.appendLine(text);
					if (!(error instanceof AzureOpenAIError && error.kind === 'cancelled')) {
						await vscode.window.showErrorMessage(text);
					}
				}
			});
		})
	);

	// Automatic installation of rtk / graphify / headroom, in the background (setting shilo.tools.autoInstall).
	if (vscode.workspace.getConfiguration('shilo.tools').get<boolean>('autoInstall', true)) {
		const documentsDir = vscode.Uri.joinPath(context.globalStorageUri, 'documents').fsPath;
		void tools.ensureInstalled(() => chat.refreshTools()).then(() => tools.ensureDocuments(documentsDir, () => chat.refreshTools())).then(() => {
			chat.refreshTools();
			if (tools.isInstalled('graphify')) {
				void buildProjectGraph(tools, output, true);
			}
		});
	} else {
		void tools.ensureDocuments(vscode.Uri.joinPath(context.globalStorageUri, 'documents').fsPath).then(() => chat.refreshTools());
		void tools.refresh().then(() => chat.refreshTools());
	}
}

/** Builds or updates graphify-out/graph.json (code only, no LLM call) for the first workspace folder. */
async function buildProjectGraph(tools: ToolManager, output: vscode.OutputChannel, silent = false): Promise<void> {
	const folder = vscode.workspace.workspaceFolders?.[0];
	const graphify = await tools.binary('graphify');
	if (!folder || !graphify || !vscode.workspace.isTrusted) {
		return;
	}
	const generated = vscode.Uri.joinPath(folder.uri, 'graphify-out', 'graph.json');
	const exists = await vscode.workspace.fs.stat(generated).then(() => true, () => false);
	if (silent && exists) {
		return; // do not rebuild on every start; the command refreshes on demand
	}
	await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'Shilo : graphe du projet (graphify)' }, async () => {
		const result = await run(graphify, ['update', folder.uri.fsPath], { cwd: folder.uri.fsPath, timeoutMs: 5 * 60_000 });
		output.appendLine(result.ok ? 'Graphe graphify mis à jour.' : `Échec graphify update : ${result.stderr.trim().split('\n').slice(-1)[0] ?? ''}`);
	});
}

export function deactivate(): void { }
