/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Keeps a FileIndex in sync with the first workspace folder.

import * as vscode from 'vscode';
import { isSensitivePath } from '../chat/contextBuilder';
import { FileIndex, INDEX_EXCLUDE_GLOB, MAX_INDEXED_FILES } from './fileIndex';
import { RepoMap } from './repoMap';

/** Files larger than this are not read for the repository map. */
const MAX_MAP_FILE_BYTES = 200_000;

export class WorkspaceIndex implements vscode.Disposable {
	readonly index = new FileIndex(isSensitivePath);
	private readonly repoMap: RepoMap;
	private readonly disposables: vscode.Disposable[] = [];
	private readonly changed = new vscode.EventEmitter<void>();
	readonly onDidChange = this.changed.event;

	constructor() {
		const folder = vscode.workspace.workspaceFolders?.[0];
		this.repoMap = new RepoMap(async relative => {
			const current = vscode.workspace.workspaceFolders?.[0];
			if (!current) {
				return undefined;
			}
			const uri = vscode.Uri.joinPath(current.uri, relative);
			const bytes = await vscode.workspace.fs.readFile(uri);
			return bytes.byteLength > MAX_MAP_FILE_BYTES ? undefined : Buffer.from(bytes).toString('utf8');
		});
		if (!folder) {
			return;
		}
		const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, '**/*'));
		const relative = (uri: vscode.Uri) => vscode.workspace.asRelativePath(uri, false);
		const excluded = (rel: string) => /(^|\/)(node_modules|\.git|vendor|dist|out|build|storage|graphify-out|\.next|\.venv|__pycache__|coverage)\//.test(rel);
		this.disposables.push(
			watcher,
			this.changed,
			watcher.onDidCreate(uri => { const rel = relative(uri); if (!excluded(rel)) { this.index.add(rel); this.repoMap.invalidate(rel); this.changed.fire(); } }),
			watcher.onDidDelete(uri => { const rel = relative(uri); this.index.remove(rel); this.repoMap.invalidate(rel); this.changed.fire(); }),
			watcher.onDidChange(uri => this.repoMap.invalidate(relative(uri))),
		);
		void this.rebuild();
	}

	async rebuild(): Promise<void> {
		const folder = vscode.workspace.workspaceFolders?.[0];
		if (!folder) {
			return;
		}
		const uris = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, '**/*'), INDEX_EXCLUDE_GLOB, MAX_INDEXED_FILES);
		this.index.replaceAll(uris.map(uri => vscode.workspace.asRelativePath(uri, false)));
		this.repoMap.invalidate();
		this.changed.fire();
	}

	/**
	 * Compact map of the project's files and definitions (Aider-style repo map), best matches
	 * for `question` first, cut at `maxTokens` (about 4 characters per token).
	 */
	repoMapText(question: string, maxTokens: number): Promise<string> {
		if (maxTokens <= 0) {
			return Promise.resolve('');
		}
		return this.repoMap.build(this.index.all(), question, Math.min(maxTokens, 20_000) * 4);
	}

	dispose(): void {
		this.disposables.forEach(d => d.dispose());
	}
}
