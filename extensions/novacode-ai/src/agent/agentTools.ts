/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Executes agent tools inside the first workspace folder. Reads are free; edits and commands
// require explicit user approval. Secrets files are never read or written.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawn } from 'child_process';
import * as vscode from 'vscode';
import { appendMemory, MAX_MEMORY_CHARS, MEMORY_FILE } from '../chat/memory';
import { isSensitivePath } from '../chat/contextBuilder';
import type { FileIndex } from '../index/fileIndex';
import { discoverSkills, loadSkillBody, SkillMetadata } from '../skills/skillLoader';
import { pathExists } from '../fsAsync';
import { buildPath, findBinary, run, ToolManager } from '../tools/toolManager';
import { BackgroundTasks, formatDuration, tail, trailingAmpersand } from './backgroundTasks';
import { BrowserSession, type BrowserCredentials } from './browserSession';
import { evaluateCommand, mergeCommandRules, type CommandRule } from './commandRules';
import { applyRanges, closestSnippet, findEditRanges, matchLineEndings } from './editMatch';
import { TOOL_OUTPUT_DIR, overflowPreview, saveToolOutput } from './toolOutput';
import { isTracePath } from '../harness/trace';
import { newFolderInstructions } from './folderInstructions';
import { describeSteps, parseBrowserSteps } from './browserSteps';
import { buildDbCommand, connectionFromEnv, describeConnection, parseEnv, readOnlyViolation } from './dbQuery';
import { findBrowser, isLocalUrl, loginArgs, screenshotArgs } from './screenshot';
import { isReadOnlyCommand } from './exploreBudget';
import { BATCH_TIMEOUT_MS, LIGHTROOM_ACTIONS, lightroomPaths, validateDevelopSettings, type LightroomAction } from './lightroomBridge';
import { sendLightroomRequest } from './lightroomClient';
import { AgentToolName, BATCH_ARGS, MAX_BATCH, SPEC_DIR, isSpecDocument, MAX_READ_CHARS, documentExtension, MAX_OUTPUT_CHARS, ParsedCall, PermissionMode, isToolAllowed, namedFolders, requiresApproval, resolveInFolders, resolveInside, similarNames, truncateOutput, withLineNumbers } from './toolDefs';


/** Longest a command may run (tests, builds); past it, it is stopped. */
const COMMAND_TIMEOUT_MS = 300_000;
/** UI generation delegated to Claude Code (claude-ui skill) takes longer than an ordinary command. */
const CLAUDE_UI_TIMEOUT_MS = 1_200_000;
export interface ToolOutcome {
	/** Text returned to the model. */
	readonly result: string;
	/** Short label shown to the user. */
	readonly label: string;
	readonly ok: boolean;
	/** Pictures the model must see (PNG, base64), sent as a follow-up user message and shown in the panel. */
	readonly images?: readonly string[];
}

/** Serves the proposed content of a pending edit to the diff editor (scheme `shilo-proposed`). */
export class ProposedContentProvider implements vscode.TextDocumentContentProvider {
	static readonly scheme = 'shilo-proposed';
	private readonly contents = new Map<string, string>();

	provideTextDocumentContent(uri: vscode.Uri): string {
		return this.contents.get(uri.path) ?? '';
	}

	/** Registers proposed content and returns the URI to show in a diff; call the returned function to forget it. */
	set(path: string, content: string): { uri: vscode.Uri; dispose(): void } {
		const key = `/${Date.now().toString(36)}${path.startsWith('/') ? path : `/${path}`}`;
		this.contents.set(key, content);
		return { uri: vscode.Uri.from({ scheme: ProposedContentProvider.scheme, path: key }), dispose: () => this.contents.delete(key) };
	}
}

interface Preview {
	readonly target: string;
	readonly proposed: string;
}

/** Tools that ask the user before running. */
export type ApprovalTool = 'edit_file' | 'write_file' | 'create_document' | 'run_command' | 'browser' | 'lightroom';

/** What the chat panel shows in its approval screen. */
export interface ApprovalRequest {
	readonly tool: ApprovalTool;
	readonly title: string;
	readonly detail: string;
	/** Label of the "allow for the session" choice; absent: no such choice. */
	readonly rememberLabel?: string;
	/** Whether a side-by-side diff of the change can be opened. */
	readonly hasDiff: boolean;
}

export type ApprovalChoice = 'allow' | 'always' | 'deny';

/**
 * Asks the user in the chat panel. Resolves undefined when the panel cannot show the request
 * (closed, not loaded): the runner then falls back to the editor's modal dialog.
 */
export type ApprovalPrompt = (request: ApprovalRequest, openDiff?: () => Promise<void>) => Promise<ApprovalChoice | undefined>;

const MAX_SKILLS = 80;
const SECRET_PATTERN = /(api[_-]?key|secret|password|mot de passe|token)\s*[:=]\s*\S{6,}|sk-[A-Za-z0-9]{10,}|-----BEGIN/i;

/** Tools whose `path` brings in the instructions of its folder. */
const FOLDER_TOOLS: ReadonlySet<string> = new Set(['read_file', 'edit_file', 'write_file', 'list_dir', 'read_document', 'create_document']);

const SEARCH_EXCLUDES = ['node_modules', '.git', 'vendor', 'dist', 'out', 'build', 'storage', 'graphify-out'];

export class AgentToolRunner {
	private sessionApproved = new Set<string>();
	/** Approval screen of the chat panel (set by the view); without it, the modal dialog is used. */
	private approvalPrompt: ApprovalPrompt | undefined;
	/** Command patterns allowed for the session (`npm test *`), never a whole tool: see `runCommand`. */
	private sessionCommandPatterns = new Set<string>();
	/** Subfolder instruction files already given to the main agent in this conversation. */
	private folderInstructionsSeen = new Set<string>();
	/** Content of each file before the first change of the current turn (undefined: did not exist). */
	private checkpoint = new Map<string, Buffer | undefined>();
	/** Commands running in the background (dev servers, long builds…), shared with the panel. */
	readonly background = new BackgroundTasks();
	/** Conversation the next background task belongs to (its end is reported there). */
	private sessionId: () => string = () => '';
	/** Resolvers of the foreground commands being waited for: calling one moves its command to the background. */
	private readonly foregroundWaits = new Set<() => void>();
	/** Told when a foreground command starts or stops, so the panel offers « Passer en arrière-plan ». */
	private foregroundListener: ((command: string | undefined) => void) | undefined;
	/** Folders outside the project named by the user in this conversation: readable, never writable. */
	private readonly readFolders = new Set<string>();

	private skills: SkillMetadata[] = [];

	/** Skills discovered for this project (metadata only). */
	availableSkills(): readonly SkillMetadata[] {
		return this.skills;
	}

	constructor(
		private readonly fileIndex: FileIndex,
		private readonly tools: ToolManager,
		private readonly skillsRoot: string,
		private readonly getMode: () => PermissionMode,
		private readonly proposed: ProposedContentProvider,
		private readonly searchConversations: (query: string) => string,
		private readonly runSubAgent: (task: string, agent: string, token: vscode.CancellationToken) => Promise<{ readonly ok: boolean; readonly text: string }> = async () => ({ ok: false, text: 'Sous-agent indisponible.' }),
		/** Persistent browser profile shared by screenshots and `/connexion`, so a page behind a login can be captured. */
		private readonly browserProfileDir?: string,
		/** Where the sign-in credentials of local sites are kept (the editor's secret storage, never sent to the model). */
		private readonly secrets?: vscode.SecretStorage,
	) {
		void this.reloadSkills();
	}

	/**
	 * Skill folders, by priority: the project's own skills, then the user's (Claude Code, Codex,
	 * Shilo), then the skills bundled with Shilo. The first skill of a given name wins.
	 */
	private skillRoots(): string[] {
		const root = this.root();
		const home = os.homedir();
		return [
			...(root ? ['.shilo/skills', '.claude/skills', '.agents/skills', '.codex/skills'].map(dir => path.join(root, dir)) : []),
			...['.shilo/skills', '.claude/skills', '.agents/skills', '.codex/skills'].map(dir => path.join(home, dir)),
			this.skillsRoot,
		];
	}

	/** Re-discovers the skills (metadata only), so skills added to the project are picked up. */
	async reloadSkills(): Promise<void> {
		const byName = new Map<string, SkillMetadata>();
		for (const root of this.skillRoots()) {
			if (!await pathExists(root)) {
				continue;
			}
			for (const skill of (await discoverSkills(root)).skills) {
				if (!byName.has(skill.name)) {
					byName.set(skill.name, skill);
				}
			}
		}
		this.skills = [...byName.values()].slice(0, MAX_SKILLS);
	}

	/** Project memory written by the `remember` tool (empty when absent). */
	async readMemory(): Promise<string> {
		const root = this.root();
		const file = root ? path.join(root, MEMORY_FILE) : undefined;
		if (!file || !await pathExists(file)) {
			return '';
		}
		const text = await fs.promises.readFile(file, 'utf8');
		return text.length > MAX_MEMORY_CHARS ? text.slice(-MAX_MEMORY_CHARS) : text;
	}

	/** Starts a new turn: changes made from now on can be undone together. */
	beginTurn(): void {
		this.checkpoint = new Map();
	}

	/** Relative paths of the files changed during the current turn. */
	changedFiles(): string[] {
		const root = this.root();
		return [...this.checkpoint.keys()].map(file => root && file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file);
	}

	/** Restores every file changed during the last turn. Returns the number of restored files. */
	async undoTurn(): Promise<number> {
		let restored = 0;
		for (const [file, original] of this.checkpoint) {
			const uri = vscode.Uri.file(file);
			if (original === undefined) {
				await vscode.workspace.fs.delete(uri, { useTrash: true }).then(() => restored++, () => undefined);
			} else {
				await vscode.workspace.fs.writeFile(uri, original);
				restored++;
			}
		}
		this.checkpoint.clear();
		return restored;
	}

	private async snapshot(target: string): Promise<void> {
		if (!this.checkpoint.has(target)) {
			this.checkpoint.set(target, await fs.promises.readFile(target).catch(() => undefined));
		}
	}

	/** Shows the approvals in the chat panel instead of a modal dialog. */
	setApprovalPrompt(prompt: ApprovalPrompt | undefined): void {
		this.approvalPrompt = prompt;
	}

	/** Forgets the "allow for the session" choices (new conversation). */
	resetApprovals(): void {
		this.sessionApproved.clear();
		this.sessionCommandPatterns.clear();
		this.readFolders.clear();
		this.forgetFolderInstructions();
	}

	/**
	 * Opens to reading (read_file, list_dir, search, read_document) the existing folders outside the
	 * project that the user named by absolute path in `text`, and the other folders of the workspace.
	 * Returns every folder readable this way, for the system prompt.
	 */
	async grantReadFolders(text: string): Promise<string[]> {
		const root = this.root();
		const others = (vscode.workspace.workspaceFolders ?? []).slice(1).map(folder => folder.uri.fsPath);
		for (const candidate of [...namedFolders(text, os.homedir()), ...others]) {
			if (this.readFolders.has(candidate) || (root && resolveInside(root, candidate))) {
				continue;
			}
			const stat = await fs.promises.stat(candidate).catch(() => undefined);
			if (stat?.isDirectory()) {
				this.readFolders.add(candidate);
			}
		}
		return [...this.readFolders];
	}

	/** Conversation of the tasks started from now on, and listener of the running foreground command. */
	setSession(sessionId: () => string, onForeground?: (command: string | undefined) => void): void {
		this.sessionId = sessionId;
		this.foregroundListener = onForeground;
	}

	/** Moves the foreground commands being waited for to the background (button of the panel). Returns whether there was one. */
	detachForeground(): boolean {
		const waits = [...this.foregroundWaits];
		waits.forEach(resolve => resolve());
		return waits.length > 0;
	}

	/** One line per available skill, for the system prompt (metadata only). */
	skillsSummary(): string {
		return this.skills.map(skill => `- ${skill.name} : ${skill.description.slice(0, 180)}`).join('\n');
	}

	private root(): string | undefined {
		return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
	}

	/** Real path of an existing target, or of its nearest existing parent, must stay inside the root. */
	private async safePath(root: string, requested: string, read = false): Promise<string | undefined> {
		const resolved = resolveInside(root, requested);
		if (!resolved) {
			return read ? this.readablePath(requested) : undefined;
		}
		try {
			let probe = resolved;
			while (!await pathExists(probe) && probe !== root) {
				probe = probe.slice(0, probe.lastIndexOf('/')) || root;
			}
			const [realRoot, realProbe] = await Promise.all([fs.promises.realpath(root), fs.promises.realpath(probe)]);
			return resolveInside(realRoot, realProbe) ? resolved : undefined;
		} catch {
			return undefined;
		}
	}

	/** Absolute path inside a folder opened to reading by `grantReadFolders` (symlinks must stay inside it). */
	private async readablePath(requested: string): Promise<string | undefined> {
		const resolved = resolveInFolders(this.readFolders, requested);
		if (!resolved) {
			return undefined;
		}
		const real = await fs.promises.realpath(resolved).catch(() => undefined);
		const realFolders = await Promise.all([...this.readFolders].map(folder => fs.promises.realpath(folder).catch(() => folder)));
		return !real || resolveInFolders(realFolders, real) ? resolved : undefined;
	}

	/**
	 * Asks the user, in the approval screen of the chat panel (modal dialog when the panel is unavailable).
	 * `remember` replaces the default "allow the tool for the session" choice; null offers no such choice.
	 */
	private async approve(tool: ApprovalTool, title: string, detail: string, preview?: Preview, remember?: { readonly label: string; apply(): void } | null): Promise<boolean> {
		if (!requiresApproval(this.getMode(), tool) || this.sessionApproved.has(tool)) {
			return true;
		}
		const always = remember === undefined ? { label: 'Autoriser pour la session', apply: () => this.sessionApproved.add(tool) } : remember;
		const answer = await this.approvalPrompt?.({ tool, title, detail, rememberLabel: always?.label, hasDiff: !!preview }, preview ? () => this.openDiff(preview) : undefined);
		if (answer !== undefined) {
			if (answer === 'always') {
				always?.apply();
			}
			return answer !== 'deny';
		}
		const allow = 'Autoriser';
		const showDiff = 'Voir le diff';
		const actions = [allow, ...(always ? [always.label] : []), ...(preview ? [showDiff] : [])];
		for (;;) {
			const choice = await vscode.window.showWarningMessage(title, { modal: true, detail }, ...actions);
			if (choice !== showDiff || !preview) {
				if (always && choice === always.label) {
					always.apply();
				}
				return choice !== undefined;
			}
			await this.openDiff(preview);
		}
	}

	/** Shows current content vs proposed content side by side. */
	private async openDiff(preview: Preview): Promise<void> {
		const proposed = this.proposed.set(preview.target, preview.proposed);
		const original = await pathExists(preview.target) ? vscode.Uri.file(preview.target) : proposed.uri.with({ path: `${proposed.uri.path}.empty` });
		const name = preview.target.slice(preview.target.lastIndexOf('/') + 1);
		await vscode.commands.executeCommand('vscode.diff', original, proposed.uri, `${name} (modification proposée par Shilo)`, { preview: true });
		setTimeout(() => proposed.dispose(), 10 * 60_000);
	}

	/** Subfolder instructions will be given again (new or compacted conversation: the earlier tool results are gone). */
	forgetFolderInstructions(): void {
		this.folderInstructionsSeen.clear();
	}

	/**
	 * Runs a tool call. The AGENTS.md of the subfolders a file tool touches are appended to its result once
	 * per `seen` set (one per agent context: a sub-agent passes its own, so the main agent still gets them).
	 */
	async execute(call: ParsedCall, token: vscode.CancellationToken, seen = this.folderInstructionsSeen): Promise<ToolOutcome> {
		const outcome = await this.executeTool(call, token);
		const root = this.root();
		const target = call.ok && outcome.ok && root && typeof call.args.path === 'string' && FOLDER_TOOLS.has(call.name) ? resolveInside(root, call.args.path) : undefined;
		if (!root || !target) {
			return outcome;
		}
		const instructions = await newFolderInstructions(root, call.ok && call.name === 'list_dir' ? target : path.dirname(target), seen).catch(() => undefined);
		return instructions ? { ...outcome, result: `${outcome.result}\n\n${instructions}` } : outcome;
	}

	private async executeTool(call: ParsedCall, token: vscode.CancellationToken): Promise<ToolOutcome> {
		if (!call.ok) {
			return { ok: false, label: 'Appel d\'outil invalide', result: `Erreur : ${call.error}` };
		}
		const root = this.root();
		if (!root) {
			return { ok: false, label: 'Aucun dossier ouvert', result: 'Erreur : aucun dossier de projet n\'est ouvert.' };
		}
		const a = call.args;
		const batch = BATCH_ARGS[call.name];
		if (batch && Array.isArray(a[batch.many]) && typeof a[batch.single] !== 'string') {
			return this.executeBatch(call.name, a, batch, token);
		}
		const text = (key: string) => String(a[key]);
		if (typeof a.path === 'string' && isTracePath(path.relative(root, path.resolve(root, a.path)))) {
			return { ok: false, label: 'Traces non lisibles', result: 'Erreur : .shilo/traces contient le journal d\'exécution de Shilo, pas le code du projet. Ne le lis pas : travaille sur les sources.' };
		}
		if (!isToolAllowed(this.getMode(), call.name)) {
			return { ok: false, label: `Bloqué en mode ${this.getMode() === 'spec' ? 'Spec' : 'Plan'} : ${call.name}`, result: `Erreur : le mode ${this.getMode() === 'spec' ? 'Spec' : 'Plan'} est actif, ${this.getMode() === 'spec' ? 'seuls les documents de spec sont modifiables' : 'aucune modification ni commande n\'est autorisée'}. Présente ton travail à l'utilisateur.` };
		}
		if (this.getMode() === 'spec' && (call.name === 'edit_file' || call.name === 'write_file') && !isSpecDocument(root, text('path'))) {
			return { ok: false, label: `Bloqué en mode Spec : ${text('path').slice(0, 60)}`, result: `Erreur : en mode Spec, tu ne peux écrire que des fichiers .md dans ${SPEC_DIR}/<nom-de-la-fonctionnalité>/ (requirements.md, design.md, tasks.md). Le code sera modifié après validation de la spec, en phase d'implémentation.` };
		}
		try {
			switch (call.name) {
				case 'db_query': return await this.dbQuery(root, text('sql'));
				case 'screenshot': return await this.screenshot(text('url'), a.full_page === true);
				case 'browser': return await this.browserTest(a.steps);
				case 'lightroom': return await this.lightroomAction(a);
				case 'task': {
					const agent = typeof a.agent === 'string' && a.agent.trim() ? a.agent.trim() : 'explore';
					const report = await this.runSubAgent(text('task'), agent, token);
					return { ok: report.ok, label: `Sous-agent ${agent} : ${text('task').slice(0, 60)}`, result: await this.fitOutput(root, report.text) };
				}
				case 'update_plan': return { ok: true, label: 'Plan mis à jour', result: 'Plan affiché à l\'utilisateur.' };
				case 'ask_user': return { ok: false, label: 'Question indisponible', result: 'ask_user n\'est disponible que pour l\'agent principal.' };
				case 'remember': return await this.rememberFact(root, text('fact'));
				case 'task_output': return await this.taskOutput(text('id').trim(), a.wait_seconds, a.lines, token);
				case 'task_stop': {
					const id = text('id').trim();
					const stopped = this.background.stop(id);
					if (stopped) {
						await this.background.wait(id, 4_000);
					}
					return { ok: stopped, label: stopped ? `Tâche ${id} arrêtée` : `Tâche ${id} non arrêtée`, result: stopped ? this.background.describe(id, 10) : `${this.background.get(id) ? 'La tâche n\'était plus en cours.' : ''}\n${this.background.describe(id, 10)}`.trim() };
				}
				case 'search_conversations': {
					const found = this.searchConversations(text('query'));
					return { ok: true, label: `Conversations passées : ${text('query').slice(0, 60)}`, result: truncateOutput(found) };
				}
				case 'read_document': return await this.readDocument(root, text('path'));
				case 'graph_query': return await this.graphQuery(root, text('query'), a.mode === 'explain');
				case 'use_skill': return this.useSkill(text('name'));
				case 'find_files': {
					const found = this.fileIndex.search(text('query'), 20);
					return { ok: true, label: `Index : ${text('query').slice(0, 60)} (${found.length})`, result: found.join('\n') || 'Aucun fichier correspondant.' };
				}
				case 'read_file': return await this.readFile(root, text('path'), a.offset, a.limit);
				case 'list_dir': return await this.listDir(root, text('path'));
				case 'search': return await this.search(root, text('pattern'), typeof a.path === 'string' ? a.path : '.');
				case 'edit_file':
				case 'create_document':
				case 'write_file':
				case 'run_command':
					if (token.isCancellationRequested) {
						return { ok: false, label: 'Annulé', result: 'Erreur : annulé.' };
					}
					if (call.name === 'run_command') {
						return await this.runCommand(root, text('command'), typeof a.description === 'string' ? a.description : undefined, a.run_in_background === true, token);
					}
					if (call.name === 'create_document') {
						return await this.createDocument(root, text('path'), text('content'));
					}
					return call.name === 'edit_file' ? await this.editFile(root, text('path'), text('old_string'), text('new_string'), a.replace_all === true) : await this.writeFile(root, text('path'), text('content'));
			}
		} catch (error) {
			return { ok: false, label: `Échec : ${call.name}`, result: `Erreur : ${error instanceof Error ? error.message.slice(0, 200) : 'inattendue'}.` };
		}
	}

	/** Drives Lightroom Classic through the local Shilo plugin (~/.shilo/lightroom). No network. */
	private async lightroomAction(args: Record<string, unknown>): Promise<ToolOutcome> {
		const action = String(args.action);
		if (!(LIGHTROOM_ACTIONS as readonly string[]).includes(action)) {
			return { ok: false, label: 'Lightroom : action invalide', result: `Erreur : action doit être ${LIGHTROOM_ACTIONS.join(', ')}.` };
		}
		const paths = lightroomPaths(os.homedir());
		if (action === 'batch') {
			const hasSettings = args.settings !== undefined;
			const hasPreset = args.preset !== undefined;
			if (hasSettings === hasPreset) {
				return { ok: false, label: 'Lightroom : retouche invalide', result: 'Erreur : indique soit settings, soit le nom exact d’un preset.' };
			}
			let settings: Record<string, number> | undefined;
			let preset: string | undefined;
			if (hasSettings) {
				const checked = validateDevelopSettings(args.settings);
				if (!checked.ok) {
					return { ok: false, label: 'Réglages Lightroom invalides', result: `Erreur : ${checked.error}` };
				}
				settings = checked.settings;
			} else {
				preset = typeof args.preset === 'string' ? args.preset.trim() : '';
				if (!preset) {
					return { ok: false, label: 'Preset manquant', result: 'Erreur : indique le nom exact du preset (action presets pour les lister).' };
				}
			}
			const scopeFolder = typeof args.folder === 'string' && args.folder.trim() ? args.folder.trim() : undefined;
			const catalogReply = await sendLightroomRequest(paths, 'catalog', scopeFolder ? { folder: scopeFolder } : {});
			if (!catalogReply.ok) {
				return { ok: false, label: 'Lightroom : catalogue', result: `Erreur : ${catalogReply.error}` };
			}
			const photoCount = catalogReply.data?.photos;
			if (typeof photoCount !== 'number' || !Number.isSafeInteger(photoCount) || photoCount < 1) {
				return { ok: false, label: 'Lightroom : catalogue vide', result: 'Le catalogue ne contient aucune photo à traiter.' };
			}
			const catalogPath = catalogReply.data?.catalog;
			if (typeof catalogPath !== 'string' || !catalogPath) {
				return { ok: false, label: 'Lightroom : catalogue inconnu', result: 'Lightroom n’a pas fourni le chemin du catalogue ; aucun traitement n’a été lancé.' };
			}
			const exportRoot = path.join(os.homedir(), 'Pictures', 'Shilo-Export');
			const historyName = typeof args.history_name === 'string' && args.history_name.trim()
				? args.history_name.trim().slice(0, 80)
				: 'Shilo : catalogue';
			const change = settings
				? Object.entries(settings).map(([key, value]) => `${key} = ${value}`).join(', ')
				: `preset « ${preset} »`;
			const videos = typeof catalogReply.data?.videos === 'number' ? catalogReply.data.videos : 0;
			const scope = scopeFolder ? `Dossier « ${scopeFolder} » du catalogue` : 'Catalogue entier';
			const detail = `${scope} ${catalogPath} ; ${photoCount} photos (vidéos exclues${videos ? `, ${videos} vidéo${videos > 1 ? 's' : ''} ignorée${videos > 1 ? 's' : ''}` : ''}) ; ${change} ; export JPEG dans ${exportRoot}/<date-heure> ; aucun écrasement.`;
			if (!await this.approve('lightroom', scopeFolder ? `Retoucher et exporter le dossier « ${scopeFolder} » ?` : 'Retoucher et exporter tout le catalogue ?', detail)) {
				return { ok: false, label: 'Lightroom refusé', result: 'L’utilisateur a refusé le traitement complet du catalogue.' };
			}
			const reply = await sendLightroomRequest(paths, 'batch', {
				...(settings ? { settings } : { preset }),
				historyName,
				exportRoot,
				expectedPhotoCount: photoCount,
				expectedCatalog: catalogPath,
				...(scopeFolder ? { folder: scopeFolder } : {}),
			}, { timeoutMs: BATCH_TIMEOUT_MS });
			if (!reply.ok) {
				return { ok: false, label: 'Lightroom : traitement du catalogue échoué', result: `Erreur : ${reply.error}` };
			}
			const data = reply.data ?? {};
			const applied = typeof data.appliedCount === 'number' ? data.appliedCount : 0;
			const exported = typeof data.exportedCount === 'number' ? data.exportedCount : 0;
			const folder = typeof data.exportFolder === 'string' ? data.exportFolder : exportRoot;
			const applyFailures = typeof data.applyFailureCount === 'number' ? data.applyFailureCount : 0;
			const exportFailures = typeof data.exportFailureCount === 'number' ? data.exportFailureCount : 0;
			const failures = Array.isArray(data.failures) ? data.failures.filter((failure): failure is string => typeof failure === 'string') : [];
			const result = [
				`Photos retouchées : ${applied}/${photoCount}.`,
				`Photos exportées en JPEG : ${exported}.`,
				`Dossier : ${folder}.`,
				applyFailures ? `Échecs de retouche : ${applyFailures}.` : '',
				exportFailures ? `Échecs d’export : ${exportFailures}.` : '',
				failures.length ? `Détails (10 premiers au maximum par catégorie) : ${JSON.stringify(failures)}` : '',
			].filter(Boolean).join('\n');
			return { ok: applied > 0 && exported > 0, label: `Lightroom : ${exported}/${photoCount} photos exportées`, result };
		}
		if (action === 'apply') {
			const checked = validateDevelopSettings(args.settings);
			if (!checked.ok) {
				return { ok: false, label: 'Réglages Lightroom invalides', result: `Erreur : ${checked.error}` };
			}
			const historyName = typeof args.history_name === 'string' && args.history_name.trim() ? args.history_name.trim().slice(0, 80) : 'Shilo';
			const detail = Object.entries(checked.settings).map(([key, value]) => `${key} = ${value}`).join(', ');
			if (!await this.approve('lightroom', 'Modifier la photo dans Lightroom Classic ?', detail)) {
				return { ok: false, label: 'Lightroom refusé', result: 'L\'utilisateur a refusé la modification de la photo.' };
			}
			const reply = await sendLightroomRequest(paths, 'apply', { settings: checked.settings, historyName });
			if (!reply.ok) {
				return { ok: false, label: 'Lightroom : réglages non appliqués', result: `Erreur : ${reply.error}` };
			}
			const photo = (reply.data?.photo ?? {}) as { fileName?: unknown };
			const name = typeof photo.fileName === 'string' ? photo.fileName : 'la photo';
			return { ok: true, label: `Lightroom : réglages appliqués à ${name}`, result: truncateOutput(`Réglages appliqués à ${name} dans Lightroom Classic.\n${JSON.stringify(reply.data, null, 2)}`, MAX_OUTPUT_CHARS) };
		}
		if (action === 'preset') {
			const preset = typeof args.preset === 'string' ? args.preset.trim() : '';
			if (!preset) {
				return { ok: false, label: 'Preset manquant', result: 'Erreur : indique le nom exact du preset (action presets pour les lister).' };
			}
			if (!await this.approve('lightroom', `Appliquer le preset « ${preset} » dans Lightroom Classic ?`, `Photo sélectionnée dans Lightroom`)) {
				return { ok: false, label: 'Lightroom refusé', result: 'L\'utilisateur a refusé l\'application du preset.' };
			}
			const reply = await sendLightroomRequest(paths, 'preset', { preset });
			if (!reply.ok) {
				return { ok: false, label: 'Lightroom : preset non appliqué', result: `Erreur : ${reply.error}` };
			}
			return { ok: true, label: `Lightroom : preset « ${preset} » appliqué`, result: truncateOutput(`Preset appliqué dans Lightroom Classic.\n${JSON.stringify(reply.data, null, 2)}`, MAX_OUTPUT_CHARS) };
		}
		const reply = await sendLightroomRequest(paths, action as LightroomAction);
		if (!reply.ok) {
			return { ok: false, label: `Lightroom : ${action}`, result: `Erreur : ${reply.error}` };
		}
		const label = action === 'selection' ? 'Lightroom : photo sélectionnée'
			: action === 'presets' ? 'Lightroom : presets'
			: action === 'catalog' ? 'Lightroom : catalogue'
			: 'Lightroom : état';
		return { ok: true, label, result: truncateOutput(`Réponse de Lightroom Classic (${action}) :\n${JSON.stringify(reply.data, null, 2)}`, MAX_OUTPUT_CHARS) };
	}

	private denied(path: string): ToolOutcome {
		return { ok: false, label: `Accès refusé : ${path}`, result: 'Erreur : chemin hors du projet ou fichier sensible (.env, clés) : accès refusé. Hors du projet, seuls les dossiers dont l\'utilisateur a écrit le chemin absolu sont lisibles (read_file, list_dir, search, read_document avec ce chemin absolu).' };
	}

	/** A missing path, with the closest names in its nearest existing folder and in the file index (as opencode's read tool). */
	private async notFound(root: string, rel: string, target: string): Promise<ToolOutcome> {
		const external = !resolveInside(root, target);
		let parent = path.dirname(target);
		while ((external ? parent !== path.dirname(parent) : parent.length > root.length) && !await fs.promises.stat(parent).then(stat => stat.isDirectory(), () => false)) {
			parent = path.dirname(parent);
		}
		const names = await fs.promises.readdir(parent).catch(() => []);
		const prefix = external ? parent : path.relative(root, parent).split(path.sep).join('/');
		const nearby = similarNames(names, path.basename(target)).map(name => prefix ? `${prefix}/${name}` : name);
		const indexed = external ? [] : this.fileIndex.search(path.basename(target).replace(/\.[^.]*$/, ''), 5);
		const suggestions = [...new Set([...nearby, ...indexed])].filter(file => !isSensitivePath(file)).slice(0, 5);
		const hint = suggestions.length ? `\nVouliez-vous dire :\n${suggestions.join('\n')}` : '\nUtilisez find_files pour retrouver le bon chemin.';
		return { ok: false, label: `Introuvable : ${rel}`, result: `Erreur : ${rel} n'existe pas.${hint}` };
	}

	/** `text` as is when it fits `max`; otherwise saved in full under the tool output folder and previewed (beginning, end, path). */
	/**
	 * Runs a batched read-only call (`paths`, `patterns`, `queries`) as several single calls in
	 * parallel, in one tool result: one model round trip instead of one per item.
	 */
	private async executeBatch(name: AgentToolName, args: Record<string, unknown>, batch: { readonly single: string; readonly many: string }, token: vscode.CancellationToken): Promise<ToolOutcome> {
		const items = [...new Set((args[batch.many] as string[]).slice(0, MAX_BATCH))];
		const outcomes = await Promise.all(items.map(item => this.executeTool({ ok: true, name, args: { ...args, [batch.many]: undefined, [batch.single]: item } }, token)));
		return {
			ok: outcomes.some(outcome => outcome.ok),
			label: outcomes.map(outcome => outcome.label).join(' · ').slice(0, 200),
			result: outcomes.map((outcome, i) => `===== ${items[i]} =====\n${outcome.result}`).join('\n\n'),
		};
	}

	private async fitOutput(root: string, text: string, max = MAX_OUTPUT_CHARS): Promise<string> {
		if (text.length <= max) {
			return text;
		}
		try {
			return overflowPreview(text, max, await saveToolOutput(root, text));
		} catch {
			return truncateOutput(text, max);
		}
	}

	/** Extracts the text of a user-picked .docx/.pdf/.xlsx (may be outside the project). */
	extractDocument(absolutePath: string): Promise<{ ok: boolean; message: string }> {
		return this.officeCall('read', absolutePath);
	}

	private async officeCall(action: 'read' | 'write', target: string, content = ''): Promise<{ ok: boolean; message: string }> {
		const python = await this.tools.documentsPython();
		if (!python) {
			return { ok: false, message: 'L\'environnement documents n\'est pas installé (voir l\'onglet Configuration > Outils, ou la commande « Shilo: Installer les outils »).' };
		}
		const script = `${this.skillsRoot}/../scripts/office.py`;
		const result = await run(python, ['-I', script], { timeoutMs: 120_000, input: JSON.stringify({ action, path: target, content }) });
		try {
			const parsed = JSON.parse(result.stdout.trim().split('\n').pop() ?? '') as { ok: boolean; message: string };
			return { ok: parsed.ok === true, message: String(parsed.message) };
		} catch {
			return { ok: false, message: 'Échec du moteur de documents.' };
		}
	}

	private async readDocument(root: string, rel: string): Promise<ToolOutcome> {
		const target = await this.safePath(root, rel, true);
		if (!target || isSensitivePath(rel)) {
			return this.denied(rel);
		}
		if (documentExtension(rel) && !await pathExists(target)) {
			return this.notFound(root, rel, target);
		}
		if (!documentExtension(rel) || (await fs.promises.stat(target)).size > 25_000_000) {
			return { ok: false, label: `Lecture impossible : ${rel}`, result: 'Erreur : fichier .docx, .pdf ou .xlsx existant (max 25 Mo) requis.' };
		}
		const out = await this.officeCall('read', target);
		return { ok: out.ok, label: `Lecture du document ${rel}`, result: truncateOutput(out.message, MAX_READ_CHARS) };
	}

	private async createDocument(root: string, rel: string, content: string): Promise<ToolOutcome> {
		const target = await this.safePath(root, rel);
		if (!target || isSensitivePath(rel)) {
			return this.denied(rel);
		}
		if (!documentExtension(rel)) {
			return { ok: false, label: `Format non géré : ${rel}`, result: 'Erreur : l\'extension doit être .docx, .pdf ou .xlsx.' };
		}
		const exists = await pathExists(target);
		if (!await this.approve('create_document', `${exists ? 'Remplacer' : 'Créer'} le document ${rel} ?`, content.slice(0, 800))) {
			return { ok: false, label: `Création refusée : ${rel}`, result: 'L\'utilisateur a refusé la création du document.' };
		}
		await fs.promises.mkdir(target.slice(0, target.lastIndexOf('/')), { recursive: true });
		await this.snapshot(target);
		const out = await this.officeCall('write', target, content);
		return { ok: out.ok, label: `${exists ? 'Remplacé' : 'Créé'} : ${rel}`, result: out.message };
	}

	private async graphQuery(root: string, query: string, explain: boolean): Promise<ToolOutcome> {
		const graphify = await this.tools.binary('graphify');
		if (!graphify) {
			return { ok: false, label: 'graphify non installé', result: 'Erreur : graphify n\'est pas installé ; utilisez find_files et search.' };
		}
		const graph = `${root}/graphify-out/graph.json`;
		if (!await pathExists(graph)) {
			// First use in this project: build it now (code only, no model call) instead of failing.
			await run(graphify, ['update', root], { cwd: root, timeoutMs: 180_000 });
		}
		if (!await pathExists(graph)) {
			return { ok: false, label: 'Graphe absent', result: 'Le graphe n\'existe pas encore (commande « Shilo: Générer le graphe du projet »). Utilisez find_files et search en attendant.' };
		}
		const args = explain ? ['explain', query, '--graph', graph] : ['query', query, '--budget', '2500', '--graph', graph];
		const result = await run(graphify, args, { cwd: root, timeoutMs: 20_000 });
		return { ok: result.ok && !!result.stdout.trim(), label: `Graphe graphify : ${query.slice(0, 60)}`, result: await this.fitOutput(root, result.stdout.trim() || 'Aucun résultat dans le graphe.') };
	}

	/** Instructions of a skill, or undefined when unknown or unreadable. Used by the automatic skill interception. */
	async skillInstructions(name: string, maxChars = 12_000): Promise<string | undefined> {
		const outcome = await this.useSkill(name);
		return outcome.ok ? truncateOutput(outcome.result, maxChars) : undefined;
	}

	private async useSkill(name: string): Promise<ToolOutcome> {
		const skill = this.skills.find(s => s.name === name);
		if (!skill) {
			return { ok: false, label: `Compétence inconnue : ${name.slice(0, 40)}`, result: `Erreur : compétence inconnue. Disponibles : ${this.skills.map(s => s.name).join(', ')}.` };
		}
		const skillDir = path.dirname(skill.filePath);
		const extra = (await fs.promises.readdir(skillDir)).filter(f => f !== 'SKILL.md').slice(0, 30);
		const note = extra.length ? `\n\n[Fichiers de la compétence dans ${skillDir} : ${extra.join(', ')}]` : '';
		return { ok: true, label: `Compétence : ${name}`, result: truncateOutput(await loadSkillBody(skill, path.dirname(skillDir)) + note, 30_000) };
	}

	private async rememberFact(root: string, fact: string): Promise<ToolOutcome> {
		if (SECRET_PATTERN.test(fact)) {
			return { ok: false, label: 'Mémoire refusée (secret)', result: 'Erreur : ne jamais enregistrer de secret dans la mémoire.' };
		}
		const file = path.join(root, MEMORY_FILE);
		const existing = await fs.promises.readFile(file, 'utf8').catch(() => '');
		const { content, added } = appendMemory(existing, fact, new Date().toISOString().slice(0, 10));
		if (added) {
			await vscode.workspace.fs.writeFile(vscode.Uri.file(file), Buffer.from(content, 'utf8'));
		}
		return { ok: true, label: added ? `Mémorisé : ${fact.slice(0, 60)}` : 'Déjà en mémoire', result: added ? 'Fait enregistré dans la mémoire du projet.' : 'Ce fait est déjà en mémoire.' };
	}

	private async readFile(root: string, rel: string, offset: unknown, limit: unknown): Promise<ToolOutcome> {
		const target = await this.safePath(root, rel, true);
		if (!target || isSensitivePath(rel)) {
			return this.denied(rel);
		}
		const stat = await fs.promises.stat(target).catch(() => undefined);
		if (!stat) {
			return this.notFound(root, rel, target);
		}
		if (!stat.isFile() || stat.size > 2_000_000) {
			return { ok: false, label: `Lecture impossible : ${rel}`, result: 'Erreur : pas un fichier, ou fichier trop volumineux (> 2 Mo).' };
		}
		const content = await fs.promises.readFile(target, 'utf8');
		if (content.includes('\0')) {
			return { ok: false, label: `Lecture impossible : ${rel}`, result: 'Erreur : fichier binaire (pour .docx, .pdf, .xlsx utilisez read_document).' };
		}
		const rtk = await this.tools.binary('rtk');
		const whole = typeof offset !== 'number' && typeof limit !== 'number';
		if (rtk && whole && content.split('\n').length > 150) {
			const compact = await run(rtk, ['read', target, '--level', 'minimal'], { timeoutMs: 10_000 });
			if (compact.ok && compact.stdout.trim() && compact.stdout.length < content.length && compact.stdout.length <= MAX_READ_CHARS) {
				const note = '[Contenu compressé par rtk : commentaires retirés. Les numéros de ligne ne sont pas fournis : relisez avec offset/limit pour le texte exact avant edit_file.]\n';
				return { ok: true, label: `Lecture de ${rel} (rtk)`, result: note + compact.stdout };
			}
		}
		const numbered = withLineNumbers(content, typeof offset === 'number' ? offset : 1, typeof limit === 'number' ? limit : undefined);
		const note = numbered.length > MAX_READ_CHARS ? '\n[Lisez la suite avec offset et limit.]' : '';
		return { ok: true, label: `Lecture de ${rel}`, result: truncateOutput(numbered, MAX_READ_CHARS) + note };
	}

	private async listDir(root: string, rel: string): Promise<ToolOutcome> {
		const target = await this.safePath(root, rel, true);
		if (!target) {
			return this.denied(rel);
		}
		const found = await fs.promises.readdir(target, { withFileTypes: true }).catch(() => undefined);
		if (!found) {
			return this.notFound(root, rel, target);
		}
		const entries = found
			.filter(e => !SEARCH_EXCLUDES.includes(e.name) || e.name === 'build')
			.filter(e => !isTracePath(path.relative(root, path.join(target, e.name))))
			.map(e => (e.isDirectory() ? `${e.name}/` : e.name)).sort();
		return { ok: true, label: `Liste de ${rel}`, result: await this.fitOutput(root, entries.join('\n') || '(vide)') };
	}

	private async search(root: string, pattern: string, rel: string): Promise<ToolOutcome> {
		const target = await this.safePath(root, rel, true);
		if (!target) {
			return this.denied(rel);
		}
		if (!await pathExists(target)) {
			return this.notFound(root, rel, target);
		}
		// Saved tool outputs are searched only when asked for explicitly: they would flood ordinary searches.
		const outputs = path.join(root, TOOL_OUTPUT_DIR);
		const excludes = target === outputs || target.startsWith(`${outputs}${path.sep}`) ? SEARCH_EXCLUDES : [...SEARCH_EXCLUDES, path.basename(TOOL_OUTPUT_DIR)];
		const args = ['-rIn', '-E', '-m', '20', ...excludes.map(d => `--exclude-dir=${d}`), '--exclude=.env*', '-e', pattern, '--', target];
		const result = await run('/usr/bin/grep', args, { cwd: root, timeoutMs: 15_000 });
		// grep excludes folders by name only: the trace folder is filtered by path so a project `traces/` folder stays searchable.
		const out = result.stdout.split(root + '/').join('').split('\n').filter(line => !isTracePath(line)).join('\n');
		return { ok: true, label: `Recherche : ${pattern.slice(0, 60)}`, result: await this.fitOutput(root, out.trim() || 'Aucun résultat.') };
	}

	private async editFile(root: string, rel: string, oldText: string, newText: string, replaceAll: boolean): Promise<ToolOutcome> {
		const target = await this.safePath(root, rel);
		if (!target || isSensitivePath(rel)) {
			return this.denied(rel);
		}
		if (oldText === newText) {
			return { ok: false, label: `Modification inutile : ${rel}`, result: 'Erreur : old_string et new_string sont identiques.' };
		}
		if (!await pathExists(target)) {
			return this.notFound(root, rel, target);
		}
		const uri = vscode.Uri.file(target);
		// The open document, so that unsaved changes in the editor are taken into account.
		const document = await vscode.workspace.openTextDocument(uri);
		const content = document.getText();
		const found = findEditRanges(content, oldText);
		if (!found) {
			const hint = closestSnippet(content, oldText);
			return { ok: false, label: `Modification impossible : ${rel}`, result: 'Erreur : old_string est introuvable, même en ignorant les espaces de fin de ligne et les caractères typographiques. Relisez le fichier avec read_file (offset/limit) et copiez le texte exact.' + (hint ? `\nLignes les plus proches dans le fichier (numéro, tabulation, texte) :\n${hint}` : '') };
		}
		if (found.ranges.length > 1 && !replaceAll) {
			return { ok: false, label: `Modification ambiguë : ${rel}`, result: `Erreur : old_string apparaît ${found.ranges.length} fois. Ajoutez des lignes de contexte pour le rendre unique, ou passez replace_all: true pour tout remplacer.` };
		}
		const replacement = matchLineEndings(content, newText);
		const proposed = applyRanges(content, found.ranges, replacement);
		const detail = `${found.ranges.length > 1 ? `${found.ranges.length} occurrences\n` : ''}- ${oldText.slice(0, 600)}\n+ ${newText.slice(0, 600)}`;
		if (!await this.approve('edit_file', `Modifier ${rel} ?`, detail, { target, proposed })) {
			return { ok: false, label: `Modification refusée : ${rel}`, result: 'L\'utilisateur a refusé la modification.' };
		}
		await this.snapshot(target);
		const edit = new vscode.WorkspaceEdit();
		for (const range of found.ranges) {
			edit.replace(uri, new vscode.Range(document.positionAt(range.start), document.positionAt(range.end)), replacement);
		}
		if (!await vscode.workspace.applyEdit(edit)) {
			return { ok: false, label: `Modification impossible : ${rel}`, result: 'Erreur : l\'éditeur a rejeté la modification (fichier modifié entre-temps ?). Relisez-le.' };
		}
		await document.save();
		const note = found.tier === 'exact' ? '' : ` (correspondance tolérante : ${found.tier === 'lines' ? 'espaces de fin de ligne ignorés' : 'caractères typographiques normalisés'})`;
		return { ok: true, label: `Modifié : ${rel}${found.ranges.length > 1 ? ` (${found.ranges.length}×)` : ''}`, result: `Modification appliquée à ${found.ranges.length} occurrence(s)${note}.` };
	}

	private async writeFile(root: string, rel: string, content: string): Promise<ToolOutcome> {
		const target = await this.safePath(root, rel);
		if (!target || isSensitivePath(rel)) {
			return this.denied(rel);
		}
		const exists = await pathExists(target);
		if (!await this.approve('write_file', `${exists ? 'Remplacer' : 'Créer'} ${rel} ?`, `${content.split('\n').length} lignes.\n\n${content.slice(0, 800)}`, { target, proposed: content })) {
			return { ok: false, label: `Écriture refusée : ${rel}`, result: 'L\'utilisateur a refusé l\'écriture.' };
		}
		await this.snapshot(target);
		await vscode.workspace.fs.writeFile(vscode.Uri.file(target), Buffer.from(content, 'utf8'));
		return { ok: true, label: `${exists ? 'Remplacé' : 'Créé'} : ${rel}`, result: 'Fichier écrit.' };
	}

	/** Rules of the `shilo.commandPermissions` setting; the workspace may only add ask and deny rules. */
	private commandRules(): CommandRule[] {
		const inspected = vscode.workspace.getConfiguration('shilo').inspect<Record<string, string>>('commandPermissions');
		return mergeCommandRules(inspected?.globalValue, [inspected?.workspaceValue, inspected?.workspaceFolderValue]);
	}

	private async runCommand(root: string, command: string, description?: string, background = false, token?: vscode.CancellationToken): Promise<ToolOutcome> {
		const evaluated = evaluateCommand(command, this.commandRules(), [...this.sessionCommandPatterns]);
		// A command that only reads (grep, sed -n, cat, ls…, chained or piped) runs without asking, unless a rule denies it.
		const decision = evaluated.effect === 'ask' && isReadOnlyCommand(command) ? { effect: 'allow' as const } : evaluated;
		if (decision.effect === 'deny') {
			return { ok: false, label: `Commande interdite : ${command.slice(0, 60)}`, result: `Erreur : commande interdite par la règle « ${decision.deniedBy} » du réglage shilo.commandPermissions. Ne cherche pas à la contourner : propose une autre approche ou demande à l'utilisateur de la lancer lui-même.` };
		}
		const patterns = decision.remember;
		const remember = patterns ? { label: `Toujours autoriser ${patterns.map(p => `« ${p.slice(0, 40)} »`).join(', ')}`.slice(0, 120), apply: () => patterns.forEach(p => this.sessionCommandPatterns.add(p)) } : null;
		if (decision.effect === 'ask' && !await this.approve('run_command', 'Exécuter cette commande ?', command.slice(0, 1000), undefined, remember)) {
			return { ok: false, label: 'Commande refusée', result: 'L\'utilisateur a refusé la commande.' };
		}
		const label = description?.trim() ? description.trim().slice(0, 80) : `Commande : ${command.slice(0, 60)}`;
		// `cmd &` would keep the output pipe open: run it as a background task instead.
		const stripped = trailingAmpersand(command);
		const shell = stripped ?? command;
		const task = this.background.start(shell, {
			cwd: root,
			description: label,
			sessionId: this.sessionId(),
			logDir: path.join(root, TOOL_OUTPUT_DIR, 'background'),
			env: { ...process.env, PATH: buildPath(process.env.PATH), NO_COLOR: '1', HOMEBREW_NO_AUTO_UPDATE: '1' },
		});
		if (background || stripped) {
			this.background.detach(task.id);
			// A few seconds of output: a server that fails at once (port taken, missing script) is seen right away.
			const ended = await this.background.wait(task.id, 3_000);
			const info = this.background.get(task.id);
			if (ended && info) {
				return { ok: info.exitCode === 0, label: `${label} (tâche ${task.id} déjà terminée)`, result: this.background.describe(task.id, 60) };
			}
			const first = tail(this.background.output(task.id) ?? '', 15);
			return { ok: true, label: `${label} — tâche de fond ${task.id}`, result: `Lancée en tâche de fond : ${task.id}. Continue ton travail sans attendre ni sonder en boucle : tu seras prévenu automatiquement quand elle se terminera. task_output (avec wait_seconds si tu as besoin du résultat pour continuer) donne l'état et la sortie, task_stop l'arrête.${first ? `\nPremières lignes :\n${first}` : ''}` };
		}
		let detachRequested!: () => void;
		const detached = new Promise<void>(resolve => { detachRequested = resolve; });
		const cancelled = new Promise<void>(resolve => token?.onCancellationRequested(() => resolve()));
		this.foregroundWaits.add(detachRequested);
		this.foregroundListener?.(label);
		let reason: 'ended' | 'user' | 'time' | 'cancel';
		try {
			const limit = /\/claude-ui\/claude-ui\.sh\b/.test(command) ? CLAUDE_UI_TIMEOUT_MS : COMMAND_TIMEOUT_MS;
			let byUser = false;
			let byCancel = false;
			const ended = await this.background.wait(task.id, limit, Promise.race([detached.then(() => { byUser = true; }), cancelled.then(() => { byCancel = true; })]));
			reason = ended ? 'ended' : byCancel ? 'cancel' : byUser ? 'user' : 'time';
		} finally {
			this.foregroundWaits.delete(detachRequested);
			this.foregroundListener?.(undefined);
		}
		if (reason === 'cancel') {
			this.background.stop(task.id);
			this.background.discard(task.id);
			return { ok: false, label: 'Commande annulée', result: 'Erreur : commande arrêtée (tour annulé par l\'utilisateur).' };
		}
		if (reason !== 'ended') {
			this.background.detach(task.id);
			const why = reason === 'user' ? 'l\'utilisateur l\'a passée en arrière-plan' : `elle dépasse ${formatDuration(Date.now() - task.startedAt)}`;
			return { ok: true, label: `${label} — passée en tâche de fond ${task.id}`, result: `La commande n'est pas terminée (${why}) : elle continue en tâche de fond ${task.id}. Poursuis le reste du travail ; tu seras prévenu automatiquement à la fin (task_output avec wait_seconds si tu ne peux plus avancer sans son résultat).\n\n${this.background.describe(task.id, 30)}` };
		}
		const info = this.background.get(task.id);
		const raw = this.background.output(task.id) ?? '';
		this.background.discard(task.id);
		const ok = info?.exitCode === 0;
		const output = await this.fitOutput(root, raw.trim() || '(aucune sortie)');
		this.lastCommandOutput = { command, output };
		return { ok, label, result: `${ok ? 'Succès' : `Échec (code ${info?.exitCode ?? '?'})`}\n${output}` };
	}

	/** State and last lines of a background task, optionally after waiting for its end. */
	private async taskOutput(id: string, waitSeconds: unknown, lines: unknown, token?: vscode.CancellationToken): Promise<ToolOutcome> {
		const info = this.background.get(id);
		if (!info) {
			return { ok: false, label: `Tâche inconnue : ${id.slice(0, 20)}`, result: this.background.describe(id) };
		}
		const wait = typeof waitSeconds === 'number' && waitSeconds > 0 ? Math.min(waitSeconds, 600) * 1000 : 0;
		if (wait && info.state === 'running') {
			await this.background.wait(id, wait, new Promise<void>(resolve => token?.onCancellationRequested(() => resolve())));
		}
		const count = typeof lines === 'number' && lines > 0 ? Math.min(Math.round(lines), 400) : 40;
		const state = this.background.get(id)?.state;
		return { ok: state !== 'failed', label: `Tâche ${id} : ${state === 'running' ? 'en cours' : state === 'done' ? 'terminée' : state === 'stopped' ? 'arrêtée' : 'échec'}`, result: this.background.describe(id, count) };
	}

	private async dbQuery(root: string, sql: string): Promise<ToolOutcome> {
		const violation = readOnlyViolation(sql);
		if (violation) {
			return { ok: false, label: 'Requête refusée', result: `Erreur : ${violation}` };
		}
		const envFile = path.join(root, '.env');
		const envText = await fs.promises.readFile(envFile, 'utf8').catch(() => undefined);
		const connection = envText !== undefined ? connectionFromEnv(parseEnv(envText)) : undefined;
		if (!connection) {
			return { ok: false, label: 'Base non configurée', result: 'Erreur : aucune base détectée (.env avec DB_CONNECTION=mysql|pgsql et DB_DATABASE requis).' };
		}
		const binary = connection.driver === 'mysql'
			? (await findBinary('mysql') ?? await findBinary('mariadb') ?? await firstExisting(['/Applications/MAMP/Library/bin/mysql80/bin/mysql', '/Applications/MAMP/Library/bin/mysql']))
			: await findBinary('psql');
		if (!binary) {
			return { ok: false, label: 'Client SQL introuvable', result: `Erreur : le client ${connection.driver === 'mysql' ? 'mysql' : 'psql'} n'est pas installé.` };
		}
		const command = buildDbCommand(connection, binary, sql);
		const result = await run(command.binary, command.args, { cwd: root, timeoutMs: 30_000, env: command.env });
		const output = truncateOutput(`${result.stdout}${result.stderr ? `\n[stderr]\n${result.stderr.split(connection.password || '\0').join('***')}` : ''}`.trim() || '(aucune ligne)', 20_000);
		return { ok: result.ok, label: `SQL : ${sql.trim().slice(0, 60)}`, result: `${describeConnection(connection)}\n${output}` };
	}

	/** Last command run by the agent in this session, for the `@terminal` mention. */
	lastCommandOutput: { readonly command: string; readonly output: string } | undefined;

	private lastScreenshotUrl: string | undefined;
	private screenshotQueue: Promise<unknown> = Promise.resolve();

	/** Opens a visible browser window on the persistent profile so the user can sign in; later captures reuse the session. */
	async openBrowserLogin(requested: string | undefined): Promise<{ readonly ok: boolean; readonly text: string }> {
		const url = requested?.trim() || this.lastScreenshotUrl;
		if (!url || !isLocalUrl(url)) {
			return { ok: false, text: 'Indiquez une URL locale : /connexion http://mon-site.test/login (localhost, 127.0.0.1, *.test, *.local).' };
		}
		const browser = findBrowser();
		if (!browser || !this.browserProfileDir) {
			return { ok: false, text: 'Installez Google Chrome, Chromium, Edge ou Brave pour ouvrir le navigateur de Shilo.' };
		}
		await fs.promises.mkdir(this.browserProfileDir, { recursive: true });
		const child = spawn(browser, loginArgs(url, this.browserProfileDir), { detached: true, stdio: 'ignore' });
		child.on('error', () => { /* reported by the missing window */ });
		child.unref();
		this.lastScreenshotUrl = url;
		return { ok: true, text: `Navigateur ouvert sur ${url}. Connectez-vous, puis quittez-le complètement (Cmd+Q / Alt+F4) : les prochaines captures utiliseront cette session.` };
	}

	/** Browser work runs one job at a time: everything shares one browser profile, which cannot be opened twice. */
	private exclusiveBrowser<T>(job: () => Promise<T>): Promise<T> {
		const next = this.screenshotQueue.then(job);
		this.screenshotQueue = next.catch(() => undefined);
		return next;
	}

	private screenshot(url: string, fullPage: boolean): Promise<ToolOutcome> {
		return this.exclusiveBrowser(() => this.takeScreenshot(url, fullPage));
	}

	private static credentialKey(origin: string): string {
		return `shilo.browser.${origin}`;
	}

	/** Saves the credentials used to sign in automatically on `origin` (a local site). */
	async saveCredentials(origin: string, credentials: BrowserCredentials): Promise<void> {
		await this.secrets?.store(AgentToolRunner.credentialKey(origin), JSON.stringify(credentials));
	}

	async forgetCredentials(origin: string): Promise<void> {
		await this.secrets?.delete(AgentToolRunner.credentialKey(origin));
	}

	hasCredentials(origin: string): Promise<boolean> {
		return this.readCredentials(origin).then(credentials => credentials !== undefined);
	}

	private async readCredentials(origin: string): Promise<BrowserCredentials | undefined> {
		try {
			const raw = await this.secrets?.get(AgentToolRunner.credentialKey(origin));
			const value = raw ? JSON.parse(raw) as Partial<BrowserCredentials> : undefined;
			return typeof value?.user === 'string' && typeof value.password === 'string' ? { user: value.user, password: value.password } : undefined;
		} catch {
			return undefined;
		}
	}

	/** Runs the steps of the `browser` tool in a headless browser, after the user's approval. */
	private async browserTest(rawSteps: unknown): Promise<ToolOutcome> {
		const parsed = parseBrowserSteps(rawSteps);
		if (!parsed.ok) {
			return { ok: false, label: 'Étapes invalides', result: `Erreur : ${parsed.error}` };
		}
		const binary = findBrowser();
		if (!binary || !this.browserProfileDir) {
			return { ok: false, label: 'Navigateur introuvable', result: 'Erreur : installe Google Chrome, Chromium, Edge ou Brave pour piloter le navigateur.' };
		}
		const first = parsed.steps.find(step => step.action === 'goto');
		if (!await this.approve('browser', 'Piloter le navigateur ?', `${first && first.action === 'goto' ? new URL(first.url).origin : 'Page courante'}\n\n${describeSteps(parsed.steps)}`)) {
			return { ok: false, label: 'Navigateur refusé', result: 'L\'utilisateur a refusé cette série d\'étapes.' };
		}
		const profile = this.browserProfileDir;
		return this.exclusiveBrowser(async () => {
			let session: BrowserSession | undefined;
			try {
				session = await BrowserSession.launch(binary, profile, origin => this.readCredentials(origin));
				const report = await session.run(parsed.steps);
				return { ok: report.ok, label: report.ok ? `Navigateur : ${report.passed} étape(s) réussie(s)` : `Navigateur : échec (${report.failed})`, result: truncateOutput(report.text, 14_000), images: report.images };
			} catch (error) {
				return { ok: false, label: 'Navigateur indisponible', result: `Erreur : ${error instanceof Error ? error.message : 'lancement impossible.'}` };
			} finally {
				await session?.close();
			}
		});
	}

	private async takeScreenshot(url: string, fullPage: boolean): Promise<ToolOutcome> {
		if (!isLocalUrl(url)) {
			return { ok: false, label: 'URL refusée', result: 'Erreur : seules les pages locales (localhost, 127.0.0.1, *.test, *.local) peuvent être capturées.' };
		}
		const browser = findBrowser();
		if (!browser) {
			return { ok: false, label: 'Navigateur introuvable', result: 'Erreur : installe Google Chrome, Chromium, Edge ou Brave pour les captures.' };
		}
		this.lastScreenshotUrl = url;
		const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'shilo-shot-'));
		try {
			const target = path.join(dir, 'page.png');
			const profile = this.browserProfileDir ?? path.join(dir, 'profile');
			await fs.promises.mkdir(profile, { recursive: true });
			await run(browser, screenshotArgs(url, target, profile, fullPage), { timeoutMs: 45_000 });
			if (!await pathExists(target)) {
				return { ok: false, label: `Capture échouée : ${url}`, result: 'Erreur : le navigateur n\'a produit aucune image. Le serveur est peut-être arrêté, ou le navigateur de Shilo (/connexion) est encore ouvert : demande à l\'utilisateur de le quitter complètement (Cmd+Q).' };
			}
			return { ok: true, label: `Capture : ${url}`, result: 'Capture prise ; l\'image est jointe au message suivant et affichée à l\'utilisateur. Si elle montre une page de connexion, dis à l\'utilisateur de lancer /connexion pour se connecter une fois, puis recommence.', images: [(await fs.promises.readFile(target)).toString('base64')] };
		} finally {
			await fs.promises.rm(dir, { recursive: true, force: true });
		}
	}
}

/** First of `candidates` that exists, checked in order. */
async function firstExisting(candidates: readonly string[]): Promise<string | undefined> {
	for (const candidate of candidates) {
		if (await pathExists(candidate)) {
			return candidate;
		}
	}
	return undefined;
}
