/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Detection, automatic installation and invocation of the companion CLI tools
// (rtk, graphify, headroom). No dependency on `vscode`.
// Security: commands are fixed (no user input), run with execFile (no shell), with timeouts.

import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathExists } from '../fsAsync.ts';

export type ToolName = 'rtk' | 'graphify' | 'headroom' | 'documents';

export interface InstallStep {
	readonly installer: string;
	readonly args: readonly string[];
}

export interface ToolSpec {
	readonly name: ToolName;
	readonly label: string;
	readonly purpose: string;
	/** Installers tried in order; the first one available on the machine is used. */
	readonly installers: readonly InstallStep[];
}

/** Tools installed through a system package manager. `documents` has its own installer (see ensureDocuments). */
export const TOOLS: readonly ToolSpec[] = [
	{ name: 'rtk', label: 'rtk', purpose: 'compresse le contenu des fichiers avant envoi', installers: [{ installer: 'brew', args: ['install', 'rtk'] }] },
	{ name: 'graphify', label: 'graphify', purpose: 'graphe de connaissances du projet (relations entre fichiers)', installers: [{ installer: 'uv', args: ['tool', 'install', 'graphifyy'] }, { installer: 'pipx', args: ['install', 'graphifyy'] }] },
	{ name: 'headroom', label: 'headroom', purpose: 'optimisation de contexte LLM', installers: [{ installer: 'uv', args: ['tool', 'install', 'headroom-ai'] }, { installer: 'pipx', args: ['install', 'headroom-ai'] }] },
];

/** One-line description of a tool, shown in the configuration view. */
export function toolPurpose(name: ToolName): string {
	return TOOLS.find(tool => tool.name === name)?.purpose ?? 'lit et crée des fichiers Word, PDF et Excel';
}

export type ToolState = 'installed' | 'missing' | 'installing' | 'failed';

export interface ToolStatus {
	readonly name: ToolName;
	readonly state: ToolState;
	readonly version?: string;
	readonly detail?: string;
}

/** Directories searched in addition to PATH (the editor is often started without the shell PATH). */
export function extraBinDirs(home = os.homedir()): string[] {
	return [path.join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.cargo', 'bin')];
}

export function buildPath(basePath: string | undefined, home = os.homedir()): string {
	return [...extraBinDirs(home), ...(basePath ?? '').split(path.delimiter)].filter(Boolean).join(path.delimiter);
}

export async function findBinary(name: string, basePath = process.env.PATH, home = os.homedir()): Promise<string | undefined> {
	for (const dir of buildPath(basePath, home).split(path.delimiter)) {
		const candidate = path.join(dir, name);
		try {
			await fs.promises.access(candidate, fs.constants.X_OK);
			return candidate;
		} catch { /* keep looking */ }
	}
	return undefined;
}

export interface RunResult {
	readonly ok: boolean;
	readonly stdout: string;
	readonly stderr: string;
}

export function run(file: string, args: readonly string[], options: { cwd?: string; timeoutMs?: number; maxBuffer?: number; input?: string; env?: Record<string, string> } = {}): Promise<RunResult> {
	return new Promise(resolve => {
		const child = execFile(file, [...args], {
			cwd: options.cwd,
			timeout: options.timeoutMs ?? 30_000,
			maxBuffer: options.maxBuffer ?? 4 * 1024 * 1024,
			env: { ...process.env, PATH: buildPath(process.env.PATH), NO_COLOR: '1', HOMEBREW_NO_AUTO_UPDATE: '1', ...options.env },
		}, (error, stdout, stderr) => resolve({ ok: !error, stdout: String(stdout), stderr: String(stderr) }));
		if (options.input !== undefined) {
			child.stdin?.on('error', () => { /* process exited early */ });
			child.stdin?.end(options.input);
		}
	});
}

export class ToolManager {
	private readonly statuses = new Map<ToolName, ToolStatus>();
	private installing: Promise<void> | undefined;

	private readonly log: (line: string) => void;
	private documentsDir: string | undefined;
	private documentsState: ToolStatus = { name: 'documents', state: 'missing' };

	constructor(log: (line: string) => void = () => { }) {
		this.log = log;
		for (const tool of TOOLS) {
			this.statuses.set(tool.name, { name: tool.name, state: 'missing' });
		}
	}

	getStatuses(): ToolStatus[] {
		return [...TOOLS.map(tool => this.statuses.get(tool.name)!), this.documentsState];
	}

	/** Python interpreter of the document environment (docx/pdf/xlsx), if installed. */
	async documentsPython(): Promise<string | undefined> {
		if (!this.documentsDir) {
			return undefined;
		}
		const python = path.join(this.documentsDir, 'venv', 'bin', 'python');
		return await pathExists(python) && await pathExists(path.join(this.documentsDir, '.ready')) ? python : undefined;
	}

	/**
	 * Creates a private virtualenv in `dir` with python-docx, openpyxl, reportlab and pypdf.
	 * Packages are fixed (no user input) and installed with uv, or pip as a fallback.
	 */
	async ensureDocuments(dir: string, onChange: () => void = () => { }): Promise<void> {
		this.documentsDir = dir;
		if (await this.documentsPython()) {
			this.documentsState = { name: 'documents', state: 'installed', version: 'docx · pdf · xlsx' };
			return;
		}
		this.documentsState = { name: 'documents', state: 'installing' };
		onChange();
		const venv = path.join(dir, 'venv');
		const packages = ['python-docx', 'openpyxl', 'reportlab', 'pypdf'];
		await fs.promises.mkdir(dir, { recursive: true });
		const uv = await findBinary('uv');
		let ok = false;
		this.log('Installation de l\'environnement documents (docx, pdf, xlsx)…');
		if (uv) {
			ok = (await run(uv, ['venv', venv, '-q'], { timeoutMs: 120_000 })).ok
				&& (await run(uv, ['pip', 'install', '-q', '--python', path.join(venv, 'bin', 'python'), ...packages], { timeoutMs: 10 * 60_000 })).ok;
		} else {
			const python3 = await findBinary('python3');
			if (python3) {
				ok = (await run(python3, ['-m', 'venv', venv], { timeoutMs: 120_000 })).ok
					&& (await run(path.join(venv, 'bin', 'python'), ['-m', 'pip', 'install', '-q', ...packages], { timeoutMs: 10 * 60_000 })).ok;
			}
		}
		if (ok) {
			await fs.promises.writeFile(path.join(dir, '.ready'), 'ok');
			this.documentsState = { name: 'documents', state: 'installed', version: 'docx · pdf · xlsx' };
			this.log('Environnement documents prêt.');
		} else {
			this.documentsState = { name: 'documents', state: 'failed', detail: uv || await findBinary('python3') ? 'installation des paquets échouée' : 'uv ou python3 introuvable' };
			this.log(`Environnement documents : ${this.documentsState.detail}.`);
		}
		onChange();
	}

	isInstalled(name: ToolName): boolean {
		return this.statuses.get(name)?.state === 'installed';
	}

	binary(name: ToolName): Promise<string | undefined> {
		return findBinary(name);
	}

	async refresh(): Promise<void> {
		for (const tool of TOOLS) {
			const bin = await findBinary(tool.name);
			if (!bin) {
				if (this.statuses.get(tool.name)?.state !== 'installing') {
					this.statuses.set(tool.name, { name: tool.name, state: 'missing' });
				}
				continue;
			}
			const result = await run(bin, ['--version'], { timeoutMs: 10_000 });
			const version = result.ok ? (result.stdout.trim().split('\n')[0] ?? '').slice(0, 60) : undefined;
			this.statuses.set(tool.name, { name: tool.name, state: 'installed', version });
		}
	}

	/** Installs every missing tool, one at a time. Concurrent calls share the same run. */
	ensureInstalled(onChange: () => void = () => { }): Promise<void> {
		this.installing ??= this.doEnsure(onChange).finally(() => { this.installing = undefined; });
		return this.installing;
	}

	private async doEnsure(onChange: () => void): Promise<void> {
		await this.refresh();
		onChange();
		for (const tool of TOOLS) {
			if (this.isInstalled(tool.name)) {
				continue;
			}
			let step: InstallStep | undefined;
			let installer: string | undefined;
			for (const candidate of tool.installers) {
				installer = await findBinary(candidate.installer);
				if (installer) {
					step = candidate;
					break;
				}
			}
			if (!step || !installer) {
				const wanted = tool.installers.map(i => i.installer).join(' ou ');
				this.statuses.set(tool.name, { name: tool.name, state: 'failed', detail: `Installeur introuvable (${wanted}).` });
				this.log(`${tool.name} : aucun installeur disponible (${wanted}).`);
				onChange();
				continue;
			}
			this.statuses.set(tool.name, { name: tool.name, state: 'installing' });
			onChange();
			this.log(`Installation de ${tool.name} via ${step.installer}…`);
			const result = await run(installer, step.args, { timeoutMs: 10 * 60_000 });
			await this.refresh();
			if (!this.isInstalled(tool.name)) {
				const reason = result.ok ? 'binaire introuvable après installation' : result.stderr.trim().split('\n').slice(-1)[0]?.slice(0, 200) || 'échec';
				this.statuses.set(tool.name, { name: tool.name, state: 'failed', detail: reason });
				this.log(`${tool.name} : installation échouée (${reason}).`);
			} else {
				this.log(`${tool.name} installé.`);
			}
			onChange();
		}
	}
}
