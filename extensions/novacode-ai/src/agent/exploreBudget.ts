/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Bounds the exploration of a turn so long tasks reach the writing phase quickly (fewer model
// round trips, so less waiting on the network). Counts the read-only calls made since the last
// write: past a soft limit the agent is told to start writing, past the hard limit further
// exploration is refused. Identical re-reads of an unchanged file are answered without rerunning.
// No dependency on `vscode`.

import type { AgentToolName } from './toolDefs.ts';

/** Read-only tools that count as exploration. */
const EXPLORE_TOOLS: ReadonlySet<AgentToolName> = new Set(['find_files', 'list_dir', 'search', 'read_file', 'graph_query', 'read_document', 'search_conversations', 'db_query', 'task']);
/** Tools that write: the first one ends the exploration phase. */
const WRITE_TOOLS: ReadonlySet<AgentToolName> = new Set(['edit_file', 'write_file', 'create_document']);
/** Tools that may change files on disk, so earlier reads may be stale. */
const MUTATING_TOOLS: ReadonlySet<AgentToolName> = new Set(['edit_file', 'write_file', 'create_document', 'run_command']);

/** Shell programs that only read: a command made only of them is exploration, not an action. */
const READ_ONLY_PROGRAMS: ReadonlySet<string> = new Set(['cd', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'sed', 'cat', 'head', 'tail', 'less', 'more', 'find', 'ls', 'tree', 'wc', 'nl', 'sort', 'uniq', 'cut', 'tr', 'file', 'stat', 'pwd', 'echo', 'printf', 'date', 'which', 'basename', 'dirname', 'realpath', 'du', 'jq', 'column', 'xargs', 'true']);
/** Read-only git subcommands. */
const READ_ONLY_GIT: ReadonlySet<string> = new Set(['grep', 'log', 'show', 'status', 'diff', 'ls-files', 'blame', 'rev-parse']);

/**
 * Whether a shell command only reads the project (grep, sed -n, cat, find…, possibly wrapped in
 * `sh -lc "…"` and piped): such commands count as exploration like the search and read tools.
 */
export function isReadOnlyCommand(command: string): boolean {
	let text = command.trim();
	const wrapped = /^(?:ba|z)?sh\s+-l?c\s+(?<quote>["'])(?<body>[\s\S]*)\k<quote>$/.exec(text);
	if (wrapped?.groups) {
		text = wrapped.groups.body.replace(/\\"/g, '"');
	}
	if (/`|\$\(|<\(|>\(/.test(text)) {
		return false; // runs a sub-command
	}
	// sed scripts may write (`w file`) or run (`e`) even when quoted: only printing scripts are read-only.
	for (const match of text.matchAll(/\bsed\s+(?<args>[^|;&]*)/g)) {
		if (/(^|[\s'";,\d$\/{}])[wWe](\s|['"]|$)/.test(match.groups!.args)) {
			return false;
		}
	}
	// Quoted text and escaped characters (e.g. `\|` in a grep pattern) are never operators.
	text = text.replace(/\\./g, '_').replace(/"[^"]*"|'[^']*'/g, 'Q');
	if (/(^|[^>&0-9])>(?!&)/.test(text.replace(/2>\s*\/dev\/null|>\s*\/dev\/null|2>&1/g, ''))) {
		return false; // writes to a file
	}
	const segments = text.split(/\|\|?|&&|;/).map(part => part.trim()).filter(Boolean);
	return segments.length > 0 && segments.every(segment => {
		const words = segment.split(/\s+/).filter(word => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(word));
		const [program = '', sub = ''] = words;
		if (program === 'git') {
			return READ_ONLY_GIT.has(sub);
		}
		if (program === 'sed') {
			return !/(^|\s)-[a-zA-Z]*i|--in-place/.test(segment);
		}
		if (program === 'sort' && /(^|\s)(-o|--output)/.test(segment)) {
			return false;
		}
		if (program === 'rg' && /--pre\b/.test(segment)) {
			return false;
		}
		if (program === 'find') {
			return !/\s-(delete|exec|execdir|ok|fprint)/.test(segment);
		}
		if (program === 'xargs') {
			return READ_ONLY_PROGRAMS.has(words[1] ?? '');
		}
		return READ_ONLY_PROGRAMS.has(program);
	});
}

/** Whether a call delegates to the built-in `worker` sub-agent, which writes code. */
function isWorkerTask(name: AgentToolName, args: Readonly<Record<string, unknown>>): boolean {
	return name === 'task' && typeof args.agent === 'string' && args.agent.trim() === 'worker';
}

/** Whether a call explores (read-only tool or read-only shell command). */
function explores(name: AgentToolName, args: Readonly<Record<string, unknown>>): boolean {
	if (isWorkerTask(name, args)) {
		return false;
	}
	return EXPLORE_TOOLS.has(name) || (name === 'run_command' && typeof args.command === 'string' && isReadOnlyCommand(args.command));
}


/** Default hard limit of exploration calls before the first write (the soft limit is half of it). */
export const DEFAULT_EXPLORE_BUDGET = 120;
/** After a write, exploration until the next write gets this share of the budget. */
const LATER_WINDOW_RATIO = 0.5;

export type ExploreDecision =
	| { readonly kind: 'run'; readonly args?: Readonly<Record<string, unknown>>; readonly note?: string }
	| { readonly kind: 'refuse'; readonly message: string };

/** Reads and searches that are answered from memory when made again on an unchanged project. */
const REPEATABLE_TOOLS: ReadonlySet<AgentToolName> = new Set(['search', 'find_files', 'list_dir', 'graph_query', 'read_document']);

const REREAD_MESSAGE = 'Déjà lu dans ce message et inchangé depuis : réutilise le contenu reçu plus haut au lieu de le relire. (S\'il a été raccourci, relance exactement le même appel.)';
const REPEAT_MESSAGE = 'Même recherche déjà faite dans ce message, et aucun fichier n\'a changé depuis : réutilise le résultat reçu plus haut. (S\'il a été raccourci, relance exactement le même appel.)';

/** Same JSON whatever the order of the keys. */
function stableJson(value: unknown): string {
	if (Array.isArray(value)) {
		return `[${value.map(stableJson).join(',')}]`;
	}
	if (typeof value === 'object' && value !== null) {
		return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson((value as Record<string, unknown>)[key])}`).join(',')}}`;
	}
	return JSON.stringify(value) ?? 'null';
}

/** One form of a path for `a.ts`, `./a.ts` and `a.ts/`. */
function normalizePath(value: string): string {
	return value.trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');
}

/** The files a read_file call asks for. */
function readPaths(args: Readonly<Record<string, unknown>>): string[] {
	const many = Array.isArray(args.paths) ? args.paths.filter((item): item is string => typeof item === 'string') : [];
	return many.length ? many : typeof args.path === 'string' ? [args.path] : [];
}

/** Memory key of one file read (a range read is its own entry). */
function readKey(path: string, args: Readonly<Record<string, unknown>>): string {
	return `read:${normalizePath(path)}|${args.offset ?? ''}|${args.limit ?? ''}`;
}

/** What was read or searched since the last change, and in which tool call (to forget it when that output is cut). */
interface Seen {
	readonly callId: string | undefined;
	/** The agent was already told it repeats this read: the next identical call runs. */
	warned: boolean;
}

export class ExploreBudget {
	private explored = 0;
	private wrote = false;
	private nudged = false;
	private changed = false;
	private readonly seen = new Map<string, Seen>();

	private readonly hardLimit: number;

	/** `hardLimit` 0 (or less) disables the limits; repeated reads are still deduplicated. */
	constructor(hardLimit = DEFAULT_EXPLORE_BUDGET) {
		this.hardLimit = hardLimit;
	}

	private limit(): number {
		return this.wrote ? Math.max(4, Math.round(this.hardLimit * LATER_WINDOW_RATIO)) : this.hardLimit;
	}

	/**
	 * Decides, before running it, whether a call may run, and remembers what it reads. A batched
	 * read keeps only the files not read yet (`args` then replaces the call's arguments).
	 */
	check(name: AgentToolName, args: Readonly<Record<string, unknown>>, callId?: string): ExploreDecision {
		const exploring = explores(name, args);
		if (MUTATING_TOOLS.has(name) && !exploring) {
			return { kind: 'run' };
		}
		let decision: ExploreDecision = { kind: 'run' };
		if (name === 'read_file') {
			const paths = readPaths(args);
			const known = paths.filter(path => this.seen.has(readKey(path, args)));
			const fresh = paths.filter(path => !this.seen.has(readKey(path, args)));
			if (paths.length && !fresh.length) {
				const entries = known.map(path => this.seen.get(readKey(path, args))!);
				if (entries.some(entry => !entry.warned)) {
					entries.forEach(entry => { entry.warned = true; });
					return { kind: 'refuse', message: REREAD_MESSAGE };
				}
				entries.forEach(entry => { entry.warned = false; });
			} else if (known.length) {
				decision = { kind: 'run', args: { ...args, paths: fresh }, note: `[Non relus, déjà reçus plus haut et inchangés : ${known.join(', ')}]` };
			}
			for (const path of fresh) {
				this.seen.set(readKey(path, args), { callId, warned: false });
			}
		} else if (REPEATABLE_TOOLS.has(name) || (name === 'run_command' && exploring)) {
			const key = `call:${name}:${stableJson(args)}`;
			const entry = this.seen.get(key);
			if (entry && !entry.warned) {
				entry.warned = true;
				return { kind: 'refuse', message: REPEAT_MESSAGE };
			}
			if (entry) {
				entry.warned = false;
			} else {
				this.seen.set(key, { callId, warned: false });
			}
		}
		if (!exploring) {
			return decision;
		}
		if (this.exhausted()) {
			return { kind: 'refuse', message: `Budget d'exploration atteint (${this.explored} lectures, recherches ou commandes de lecture ${this.wrote ? 'depuis la dernière écriture' : 'sans aucune écriture'}) : n'explore plus, ni par les outils ni par des commandes grep/sed/cat/find. Passe à l'action maintenant avec ce que tu sais : écris (edit_file, write_file), ou réponds en signalant ce qui reste à vérifier.` };
		}
		this.explored++;
		return decision;
	}

	/** Whether the exploration budget is spent: further reads are refused until the next write. */
	exhausted(): boolean {
		return this.hardLimit > 0 && this.explored >= this.limit();
	}

	/** Whether a call that changes the project (write, non read-only command, worker sub-agent) succeeded. */
	acted(): boolean {
		return this.changed;
	}

	/**
	 * Earlier outputs were cut from the context: what they held may be read again. Without ids,
	 * everything is forgotten.
	 */
	forgetReads(callIds?: ReadonlySet<string>): void {
		if (!callIds) {
			this.seen.clear();
			return;
		}
		for (const [key, entry] of this.seen) {
			if (entry.callId !== undefined && callIds.has(entry.callId)) {
				this.seen.delete(key);
			}
		}
	}

	/** Records the result of a call that ran (with the arguments it ran with). */
	record(name: AgentToolName, ok: boolean, args: Readonly<Record<string, unknown>> = {}): void {
		const worker = isWorkerTask(name, args);
		if (!ok && name === 'read_file') {
			// A failed read (missing file, path refused) may be retried with another path or once fixed.
			readPaths(args).forEach(path => this.seen.delete(readKey(path, args)));
		}
		if (!ok || (!MUTATING_TOOLS.has(name) && !worker) || explores(name, args)) {
			return;
		}
		this.changed = true;
		if (WRITE_TOOLS.has(name) && typeof args.path === 'string') {
			// Only the written file and the searches (whose results may change) are stale.
			const prefix = `read:${normalizePath(args.path)}|`;
			for (const key of [...this.seen.keys()]) {
				if (key.startsWith(prefix) || key.startsWith('call:')) {
					this.seen.delete(key);
				}
			}
		} else {
			this.seen.clear(); // a command or a worker may have changed any file
		}
		if (WRITE_TOOLS.has(name) || worker) {
			this.wrote = true;
			this.explored = 0;
			this.nudged = false;
		}
	}

	/** One-time reminder, appended to a tool result once half of the budget is spent without writing. */
	nudge(): string | undefined {
		if (this.hardLimit <= 0 || this.nudged || this.explored < Math.ceil(this.limit() / 2)) {
			return undefined;
		}
		this.nudged = true;
		return `[Exploration : ${this.explored}/${this.limit()} appels de lecture utilisés${this.wrote ? ' depuis la dernière écriture' : ' avant la première écriture'}. Tu en sais assez pour commencer : écris le code maintenant et ne vérifie ensuite que le strict nécessaire. Ne relis pas les traces (.shilo/traces).]`;
	}
}
