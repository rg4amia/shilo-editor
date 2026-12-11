/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Project snapshots, as in opencode: a hidden git repository kept in the extension's storage
// (never in the project, never touching its own .git) records the whole work tree before each
// message, so that files can be put back as they were, including files changed by commands.
// Secrets (.env, keys), dependencies, media and files over 2 MB (data exports, dumps) are not
// recorded. No dependency on `vscode`.

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { run } from '../tools/toolManager.ts';

/** A file that differs between a snapshot and the current work tree. */
export interface SnapshotChange {
	/** `added`: created since the snapshot (restoring deletes it); `modified`; `deleted`: removed since (restoring brings it back). */
	readonly status: 'added' | 'modified' | 'deleted';
	/** Path relative to the project root, with `/`. */
	readonly path: string;
}

/** Never recorded, in addition to the project's .gitignore files. Not restored either: secrets stay where they are. */
const EXCLUDES = [
	'.git/', 'node_modules/', 'vendor/', 'dist/', 'out/', 'build/', '.next/', '.nuxt/', '.svelte-kit/', '.venv/', 'venv/', '__pycache__/',
	'coverage/', '.dart_tool/', 'Pods/', '.gradle/', 'DerivedData/', 'target/', 'graphify-out/', '/storage/', 'bootstrap/cache/',
	'.shilo/tool-output/', '.shilo/traces/',
	'.env', '.env.*', '*.pem', '*.key', '*.p12', '*.pfx', 'id_rsa*', 'id_ed25519*',
	'*.mp4', '*.mov', '*.mkv', '*.avi', '*.webm', '*.mp3', '*.wav', '*.zip', '*.tar', '*.gz', '*.7z', '*.rar', '*.dmg', '*.iso', '*.sqlite', '*.log',
];

const GIT_TIMEOUT_MS = 120_000;
/** Larger files are not recorded: they are rarely edited by the agent and often hold data that should not be copied. */
export const MAX_SNAPSHOT_FILE_BYTES = 2 * 1024 * 1024;

/** `relative` as an anchored gitignore pattern matching only that path. */
function exactPattern(relative: string): string {
	return `/${relative.replace(/[\\*?[\]#!]/g, '\\$&').replace(/ $/, '\\ ')}`;
}

/** Folder of the hidden repository of `root` inside `storageDir`. */
export function snapshotGitDir(storageDir: string, root: string): string {
	return path.join(storageDir, crypto.createHash('sha1').update(root).digest('hex').slice(0, 16));
}

/** Parses `git diff-tree -r --name-status -z` between a snapshot and a later state. */
export function parseChanges(output: string): SnapshotChange[] {
	const fields = output.split('\0').filter(Boolean);
	const changes: SnapshotChange[] = [];
	for (let i = 0; i + 1 < fields.length; i += 2) {
		const status = fields[i] === 'A' ? 'added' : fields[i] === 'D' ? 'deleted' : 'modified';
		changes.push({ status, path: fields[i + 1] });
	}
	return changes;
}

export class Snapshots {
	private queue: Promise<unknown> = Promise.resolve();
	private ready: Promise<boolean> | undefined;
	private collected = false;
	/** Files left out for their size, relative to the root (kept in `info/large-files`). */
	private large: Set<string> | undefined;

	private readonly root: string;
	readonly gitDir: string;
	private readonly gitBinary: string;

	constructor(root: string, gitDir: string, gitBinary = 'git') {
		this.root = root;
		this.gitDir = gitDir;
		this.gitBinary = gitBinary;
	}

	private git(args: readonly string[]) {
		return run(this.gitBinary, ['--git-dir', this.gitDir, '--work-tree', this.root, '-c', 'core.autocrlf=false', '-c', 'core.quotepath=false', '-c', 'core.safecrlf=false', ...args], { cwd: this.root, timeoutMs: GIT_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
	}

	/** Git commands share one index: they run one at a time. */
	private exclusive<T>(job: () => Promise<T>): Promise<T> {
		const next = this.queue.then(job);
		this.queue = next.catch(() => undefined);
		return next;
	}

	private init(): Promise<boolean> {
		this.ready ??= (async () => {
			if (!await fs.promises.access(path.join(this.gitDir, 'HEAD')).then(() => true, () => false)) {
				await fs.promises.mkdir(this.gitDir, { recursive: true });
				if (!(await run(this.gitBinary, ['init', '--quiet', '--bare', this.gitDir], { timeoutMs: 30_000 })).ok) {
					return false;
				}
			}
			await fs.promises.mkdir(path.join(this.gitDir, 'info'), { recursive: true });
			const saved = await fs.promises.readFile(path.join(this.gitDir, 'info', 'large-files'), 'utf8').catch(() => '');
			this.large = new Set(saved.split('\n').filter(Boolean));
			return true;
		})();
		return this.ready;
	}

	/** Records the current work tree and returns its id (a git tree), or undefined when it failed. */
	capture(): Promise<string | undefined> {
		return this.exclusive(async () => {
			if (!await this.init()) {
				return undefined;
			}
			await this.excludeLargeFiles();
			if (!(await this.git(['add', '--all', '--ignore-errors', '--', '.'])).ok) {
				// Unreadable files are skipped by --ignore-errors; a failure here is an unusable work tree.
				return undefined;
			}
			const tree = await this.git(['write-tree']);
			const id = tree.stdout.trim();
			if (tree.ok && /^[0-9a-f]{40,64}$/.test(id)) {
				// Files left out for their size existed at that time with an unknown content: a restore must never delete them.
				await fs.promises.mkdir(path.join(this.gitDir, 'large'), { recursive: true });
				await fs.promises.writeFile(path.join(this.gitDir, 'large', id), [...this.large ?? []].join('\n'));
			}
			if (!this.collected) {
				// Snapshots are unreferenced trees: git's own collection prunes the old ones.
				this.collected = true;
				void this.git(['-c', 'gc.pruneExpire=14.days.ago', 'gc', '--auto', '--quiet']);
			}
			return tree.ok && /^[0-9a-f]{40,64}$/.test(id) ? id : undefined;
		});
	}

	/** Updates the excluded large files: new or changed files over the limit join them, files back under it leave. */
	private async excludeLargeFiles(): Promise<void> {
		const large = this.large ?? new Set<string>();
		const size = (relative: string) => fs.promises.stat(path.join(this.root, relative)).then(stat => stat.isFile() ? stat.size : 0, () => 0);
		for (const relative of [...large]) {
			if (await size(relative) <= MAX_SNAPSHOT_FILE_BYTES) {
				large.delete(relative);
			}
		}
		await fs.promises.writeFile(path.join(this.gitDir, 'info', 'exclude'), `${EXCLUDES.join('\n')}\n${[...large].map(exactPattern).join('\n')}\n`);
		const pending = await this.git(['ls-files', '--others', '--modified', '--exclude-standard', '-z']);
		const added: string[] = [];
		for (const relative of new Set(pending.stdout.split('\0').filter(Boolean))) {
			if (await size(relative) > MAX_SNAPSHOT_FILE_BYTES) {
				large.add(relative);
				added.push(relative);
			}
		}
		if (added.length) {
			await fs.promises.appendFile(path.join(this.gitDir, 'info', 'exclude'), `${added.map(exactPattern).join('\n')}\n`);
			// A recorded file that grew over the limit leaves the index too (excludes only apply to new files).
			await this.git(['rm', '--cached', '--force', '--quiet', '--ignore-unmatch', '--', ...added]);
		}
		this.large = large;
		await fs.promises.writeFile(path.join(this.gitDir, 'info', 'large-files'), [...large].join('\n'));
	}

	/** Whether the snapshot `tree` is still stored. */
	async has(tree: string): Promise<boolean> {
		return /^[0-9a-f]{40,64}$/.test(tree) && (await this.git(['cat-file', '-e', `${tree}^{tree}`])).ok;
	}

	/** Files that differ between the snapshot `tree` and the current work tree; undefined when the snapshot is gone. */
	async changesSince(tree: string): Promise<SnapshotChange[] | undefined> {
		const current = await this.capture();
		if (!current || !await this.has(tree)) {
			return undefined;
		}
		const diff = await this.exclusive(() => this.git(['diff-tree', '-r', '--name-status', '--no-renames', '-z', tree, current]));
		const unrecorded = new Set((await fs.promises.readFile(path.join(this.gitDir, 'large', tree), 'utf8').catch(() => '')).split('\n').filter(Boolean));
		return diff.ok ? parseChanges(diff.stdout).filter(change => !(change.status === 'added' && unrecorded.has(change.path))) : undefined;
	}

	/**
	 * Puts the `changes` back as they were in the snapshot `tree`: files created since are removed with
	 * `remove`, the others are rewritten from the snapshot. Returns the number of files restored.
	 */
	restore(tree: string, changes: readonly SnapshotChange[], remove: (absolutePath: string) => Promise<void> = file => fs.promises.rm(file, { force: true })): Promise<number> {
		return this.exclusive(async () => {
			let restored = 0;
			for (const change of changes.filter(c => c.status === 'added')) {
				await remove(path.join(this.root, change.path));
				restored++;
			}
			const rewritten = changes.filter(c => c.status !== 'added').map(c => c.path);
			for (let i = 0; i < rewritten.length; i += 100) {
				const batch = rewritten.slice(i, i + 100);
				const result = await this.git(['checkout', tree, '--', ...batch]);
				if (!result.ok) {
					throw new Error(result.stderr.trim().split('\n')[0] || 'restauration impossible');
				}
				restored += batch.length;
			}
			return restored;
		});
	}
}
