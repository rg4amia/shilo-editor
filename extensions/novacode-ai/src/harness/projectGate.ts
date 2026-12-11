/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Project harness gate: decides whether a project build run may stop, from the
// checkboxes of `.shilo/specs/<name>/tasks.md`. Pure parsing, no dependency on `vscode`.

import * as fs from 'node:fs';
import * as path from 'node:path';

/** Most times the gate sends the agent back to work in one run. */
export const MAX_GATE_ROUNDS = 30;
/** Same set of open tasks this many rounds in a row means the agent is stuck: let it stop and say why. */
export const MAX_STALLED_ROUNDS = 3;

export interface TaskProgress {
	readonly total: number;
	readonly done: number;
	/** Titles of the unchecked tasks (sub-tasks included), in order. */
	readonly open: readonly string[];
}

/** Counts `- [ ]` / `- [x]` items of a tasks.md (nested sub-tasks included). */
export function parseTasks(markdown: string): TaskProgress {
	let total = 0;
	let done = 0;
	const open: string[] = [];
	for (const line of markdown.split(/\r?\n/)) {
		const match = /^(?<indent>\s*)[-*]\s+\[(?<mark>[ xX])\]\s+(?<title>.+)$/.exec(line);
		if (!match?.groups) {
			continue;
		}
		total++;
		if (match.groups.mark === ' ') {
			open.push(match.groups.title.trim());
		} else {
			done++;
		}
	}
	return { total, done, open };
}

/**
 * Message sent back to the agent when tasks remain, or undefined when the run may stop
 * (no task file, all done, round budget spent, or no progress for too long).
 */
export function gateMessage(progress: TaskProgress | undefined, round: number, stalledRounds: number): string | undefined {
	if (!progress || progress.total === 0 || progress.done === progress.total) {
		return undefined;
	}
	if (round >= MAX_GATE_ROUNDS || stalledRounds >= MAX_STALLED_ROUNDS) {
		return undefined;
	}
	const next = progress.open.slice(0, 5).map(title => `- ${title}`).join('\n');
	return `[Harness] ${progress.done}/${progress.total} tâches terminées dans tasks.md. Tu ne peux pas conclure : il reste des tâches non cochées.\n${next}\nPrends la première, réalise-la, vérifie-la (test, lint ou build réellement exécuté), puis coche-la dans tasks.md. Si une tâche est impossible ou bloquée, explique précisément pourquoi dans ta réponse au lieu de l'ignorer.`;
}

/** Phase of a project run shown in the panel: spec until tasks.md exists, then build, validate and done. */
export type HarnessPhase = 'spec' | 'build' | 'validate' | 'done';

/** Derives the phase of a project run from tasks.md progress, `finished` once the run has stopped. */
export function harnessPhase(progress: TaskProgress | undefined, finished: boolean): HarnessPhase {
	if (!progress || progress.total === 0) {
		return finished ? 'done' : 'spec';
	}
	if (progress.done < progress.total) {
		return 'build';
	}
	return finished ? 'done' : 'validate';
}

/** Signature of the open tasks, to detect a run that makes no progress. */
export function progressSignature(progress: TaskProgress | undefined): string {
	return progress ? `${progress.done}/${progress.total}` : '';
}

/** Progress of the most recently modified `.shilo/specs/<name>/tasks.md` under `root`, or undefined when there is none. */
export async function latestTasksProgress(root: string): Promise<TaskProgress | undefined> {
	const specs = path.join(root, '.shilo', 'specs');
	let latest: { file: string; mtime: number } | undefined;
	try {
		for (const entry of await fs.promises.readdir(specs, { withFileTypes: true })) {
			if (!entry.isDirectory()) {
				continue;
			}
			const file = path.join(specs, entry.name, 'tasks.md');
			const mtime = await fs.promises.stat(file).then(stat => stat.mtimeMs, () => undefined);
			if (mtime !== undefined && (!latest || mtime > latest.mtime)) {
				latest = { file, mtime };
			}
		}
		return latest ? parseTasks(await fs.promises.readFile(latest.file, 'utf8')) : undefined;
	} catch {
		return undefined;
	}
}
