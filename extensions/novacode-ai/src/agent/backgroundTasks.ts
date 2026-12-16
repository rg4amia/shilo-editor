/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Shell commands that keep running while the agent goes on: dev servers, long builds and test
// suites, watchers. Each one runs in its own process group (so stopping it stops its children),
// its output goes to a log file and to a bounded in-memory buffer, and listeners hear about
// every change (panel) and every end (notification to the agent). No dependency on `vscode`.

import { spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

export type BackgroundState = 'running' | 'done' | 'failed' | 'stopped';

/** What the panel and the agent see of a task. */
export interface BackgroundTaskInfo {
	readonly id: string;
	readonly command: string;
	readonly description: string;
	readonly state: BackgroundState;
	readonly startedAt: number;
	readonly endedAt?: number;
	readonly exitCode?: number | null;
	/** Conversation that started it: its end is reported there only. */
	readonly sessionId: string;
	readonly logFile?: string;
	/** Whether it started in the foreground and was moved to the background (time limit or user). */
	readonly detached: boolean;
}

interface Task extends BackgroundTaskInfo {
	state: BackgroundState;
	endedAt?: number;
	exitCode?: number | null;
	detached: boolean;
	output: string;
	/** Characters dropped from the start of `output` (bounded buffer). */
	dropped: number;
	child: ChildProcess;
	finished: Promise<void>;
	log?: fs.WriteStream;
	logFile?: string;
	readonly logDir?: string;
}

/** Characters kept in memory per task (the log file has everything). */
const MAX_BUFFER_CHARS = 200_000;
/** Tasks kept in the list once finished. */
const MAX_FINISHED = 20;
/** Hard limit of a background task, so a forgotten one does not run forever. */
export const MAX_BACKGROUND_MS = 4 * 60 * 60_000;

export interface StartOptions {
	readonly cwd: string;
	readonly description?: string;
	readonly sessionId: string;
	/** Folder for the log file (created if needed); no file when undefined. */
	readonly logDir?: string;
	readonly env?: NodeJS.ProcessEnv;
	readonly shell?: string;
}

/**
 * Whether `command` asks to run in the background by itself (`npm run dev &`): the trailing `&`
 * would keep the output pipe open and block a foreground run until its time limit.
 */
export function trailingAmpersand(command: string): string | undefined {
	const match = /^(?<body>[\s\S]*?[^&|>\s])\s*&\s*$/.exec(command.trim());
	return match ? match.groups!.body.replace(/^\s*(?:nohup\s+)/, '').trim() : undefined;
}

/** Last `lines` lines of `text`, cut to `maxChars`. */
export function tail(text: string, lines = 40, maxChars = 6_000): string {
	const kept = text.replace(/\s+$/, '').split('\n').slice(-lines).join('\n');
	return kept.length > maxChars ? `…${kept.slice(-maxChars)}` : kept;
}

/** Duration for people: « 42 s », « 3 min 05 s », « 1 h 02 min ». */
export function formatDuration(ms: number): string {
	const seconds = Math.max(0, Math.round(ms / 1000));
	if (seconds < 60) {
		return `${seconds} s`;
	}
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) {
		return `${minutes} min ${String(seconds % 60).padStart(2, '0')} s`;
	}
	return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

export class BackgroundTasks {
	private readonly tasks = new Map<string, Task>();
	private next = 1;
	private readonly changeListeners = new Set<(tasks: readonly BackgroundTaskInfo[]) => void>();
	private readonly endListeners = new Set<(task: BackgroundTaskInfo, output: string) => void>();

	private readonly now: () => number;

	constructor(now: () => number = Date.now) {
		this.now = now;
	}

	/** Called on every start, output-free change and end (for the panel). */
	onChange(listener: (tasks: readonly BackgroundTaskInfo[]) => void): () => void {
		this.changeListeners.add(listener);
		return () => this.changeListeners.delete(listener);
	}

	/** Called once when a task moved to the background ends (for the agent notification). */
	onEnd(listener: (task: BackgroundTaskInfo, output: string) => void): () => void {
		this.endListeners.add(listener);
		return () => this.endListeners.delete(listener);
	}

	/** Starts `command` with `zsh -lc` in its own process group. Not detached yet: see `detach`. */
	start(command: string, options: StartOptions): BackgroundTaskInfo {
		const id = `bg-${this.next++}`;
		const child = spawn(options.shell ?? '/bin/zsh', ['-lc', command], {
			cwd: options.cwd,
			env: options.env ?? process.env,
			detached: true, // own process group: `kill(-pid)` stops the whole tree
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		let resolveFinished!: () => void;
		const task: Task = {
			id, command, description: options.description?.trim() || command.slice(0, 80), state: 'running', startedAt: this.now(),
			sessionId: options.sessionId, logDir: options.logDir, detached: false, output: '', dropped: 0, child,
			finished: new Promise<void>(resolve => { resolveFinished = resolve; }),
		};
		const append = (chunk: Buffer) => {
			const text = chunk.toString('utf8');
			task.log?.write(text);
			task.output += text;
			if (task.output.length > MAX_BUFFER_CHARS) {
				const cut = task.output.length - MAX_BUFFER_CHARS;
				task.output = task.output.slice(cut);
				task.dropped += cut;
			}
		};
		child.stdout?.on('data', append);
		child.stderr?.on('data', append);
		const limit = setTimeout(() => this.stop(id), MAX_BACKGROUND_MS);
		let ended = false;
		const end = (code: number | null, error?: Error) => {
			if (ended) {
				return;
			}
			ended = true;
			clearTimeout(limit);
			if (error) {
				append(Buffer.from(`\n[Erreur de lancement : ${error.message}]\n`));
			}
			task.exitCode = code;
			task.endedAt = this.now();
			if (task.state === 'running') {
				task.state = code === 0 ? 'done' : 'failed';
			}
			task.log?.end();
			task.log = undefined;
			resolveFinished();
			this.prune();
			this.changed();
			if (task.detached) {
				const info = this.info(task);
				for (const listener of this.endListeners) {
					listener(info, task.output);
				}
			}
		};
		child.on('error', error => end(null, error));
		child.on('close', code => end(code));
		this.tasks.set(id, task);
		return this.info(task);
	}

	/**
	 * Waits until the task ends, `timeoutMs` passes or `signal` fires. Returns whether it ended.
	 * Used for foreground commands: when it did not end, the caller moves it to the background.
	 */
	async wait(id: string, timeoutMs: number, signal?: Promise<void>): Promise<boolean> {
		const task = this.tasks.get(id);
		if (!task) {
			return true;
		}
		let timer: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<'timeout'>(resolve => { timer = setTimeout(() => resolve('timeout'), Math.max(0, timeoutMs)); });
		const result = await Promise.race([task.finished.then(() => 'ended' as const), timeout, ...(signal ? [signal.then(() => 'signal' as const)] : [])]);
		clearTimeout(timer);
		return result === 'ended';
	}

	/** Moves a running task to the background: listed in the panel, its end is reported to the agent. */
	detach(id: string): void {
		const task = this.tasks.get(id);
		if (task && task.state === 'running' && !task.detached) {
			task.detached = true;
			this.openLog(task);
			this.changed();
		}
	}

	/** Log file of a task moved to the background: the output so far, then everything that follows. */
	private openLog(task: Task): void {
		if (!task.logDir || task.log) {
			return;
		}
		try {
			fs.mkdirSync(task.logDir, { recursive: true });
			const file = path.join(task.logDir, `${task.id}-${task.startedAt}.log`);
			const log = fs.createWriteStream(file);
			log.on('error', () => { task.log = undefined; });
			log.write(`$ ${task.command}\n\n${task.output}`);
			task.log = log;
			task.logFile = file;
		} catch {
			task.log = undefined;
		}
	}

	/** Forgets a foreground task that ended normally (it was never shown as a background task). */
	discard(id: string): void {
		const task = this.tasks.get(id);
		if (task && task.state !== 'running' && !task.detached) {
			this.tasks.delete(id);
		}
	}

	/** Stops the task and its children (SIGTERM, then SIGKILL after 3 s). Returns whether it was running. */
	stop(id: string): boolean {
		const task = this.tasks.get(id);
		if (!task || task.state !== 'running') {
			return false;
		}
		task.state = 'stopped';
		const signal = (name: NodeJS.Signals) => {
			try {
				if (task.child.pid) {
					process.kill(-task.child.pid, name);
				}
			} catch {
				try { task.child.kill(name); } catch { /* already gone */ }
			}
		};
		signal('SIGTERM');
		const force = setTimeout(() => signal('SIGKILL'), 3_000);
		void task.finished.then(() => clearTimeout(force));
		this.changed();
		return true;
	}

	/** Stops every running task (extension shutdown). */
	stopAll(): void {
		for (const task of this.tasks.values()) {
			this.stop(task.id);
		}
	}

	get(id: string): BackgroundTaskInfo | undefined {
		const task = this.tasks.get(id);
		return task ? this.info(task) : undefined;
	}

	/** Full output kept in memory (the start may be cut: see the log file). */
	output(id: string): string | undefined {
		const task = this.tasks.get(id);
		if (!task) {
			return undefined;
		}
		return task.dropped ? `[… ${task.dropped} caractères plus anciens omis${task.logFile ? ` : sortie complète dans ${task.logFile}` : ''}]\n${task.output}` : task.output;
	}

	/** Tasks shown in the panel: moved to the background, most recent first. */
	list(): BackgroundTaskInfo[] {
		return [...this.tasks.values()].filter(task => task.detached).map(task => this.info(task)).sort((a, b) => b.startedAt - a.startedAt);
	}

	/** Report for the agent: state, duration, exit code and last lines of output. */
	describe(id: string, lines = 40): string {
		const task = this.tasks.get(id);
		if (!task) {
			return `Erreur : tâche de fond ${id} inconnue. Tâches connues : ${[...this.tasks.keys()].join(', ') || 'aucune'}.`;
		}
		const duration = formatDuration((task.endedAt ?? this.now()) - task.startedAt);
		const state = task.state === 'running' ? `en cours depuis ${duration}`
			: task.state === 'stopped' ? `arrêtée après ${duration}`
				: `terminée en ${duration} (code ${task.exitCode ?? '?'}${task.state === 'failed' ? ', échec' : ''})`;
		const out = tail(task.output, lines);
		return [
			`Tâche de fond ${task.id} — ${state}`,
			`Commande : ${task.command.slice(0, 300)}`,
			task.logFile ? `Journal complet : ${task.logFile}` : '',
			out ? `Dernières lignes :\n${out}` : '(aucune sortie pour l\'instant)',
		].filter(Boolean).join('\n');
	}

	private info(task: Task): BackgroundTaskInfo {
		return {
			id: task.id, command: task.command, description: task.description, state: task.state, startedAt: task.startedAt,
			endedAt: task.endedAt, exitCode: task.exitCode, sessionId: task.sessionId, logFile: task.logFile, detached: task.detached,
		};
	}

	private prune(): void {
		const finished = [...this.tasks.values()].filter(task => task.state !== 'running' && task.detached).sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
		for (const task of finished.slice(MAX_FINISHED)) {
			this.tasks.delete(task.id);
		}
	}

	private changed(): void {
		const list = this.list();
		for (const listener of this.changeListeners) {
			listener(list);
		}
	}
}
