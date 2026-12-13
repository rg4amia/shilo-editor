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
export const DEFAULT_EXPLORE_BUDGET = 800;
/** After a write, exploration until the next write gets this share of the budget. */
const LATER_WINDOW_RATIO = 0.5;

export type ExploreDecision =
	| { readonly kind: 'run' }
	| { readonly kind: 'refuse'; readonly message: string };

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

export class ExploreBudget {
	private explored = 0;
	private wrote = false;
	private nudged = false;
	private changed = false;
	/** Signatures of reads answered since the last change on disk; true once the agent was told it repeats itself. */
	private readonly reads = new Map<string, boolean>();

	private readonly hardLimit: number;

	/** `hardLimit` 0 (or less) disables the limits; re-reads are still deduplicated. */
	constructor(hardLimit = DEFAULT_EXPLORE_BUDGET) {
		this.hardLimit = hardLimit;
	}

	private limit(): number {
		return this.wrote ? Math.max(4, Math.round(this.hardLimit * LATER_WINDOW_RATIO)) : this.hardLimit;
	}

	/** Decides, before running it, whether a call may run. Records it when it runs. */
	check(name: AgentToolName, args: Readonly<Record<string, unknown>>): ExploreDecision {
		const exploring = explores(name, args);
		if (MUTATING_TOOLS.has(name) && !exploring) {
			return { kind: 'run' };
		}
		if (name === 'read_file') {
			const signature = stableJson(args);
			const warned = this.reads.get(signature);
			if (warned === false) {
				this.reads.set(signature, true);
				return { kind: 'refuse', message: 'Déjà lu dans ce message et inchangé depuis : réutilise le contenu reçu plus haut au lieu de le relire. (S\'il a été raccourci, relance exactement le même appel.)' };
			}
			this.reads.set(signature, false);
		}
		if (!exploring) {
			return { kind: 'run' };
		}
		if (this.exhausted()) {
			return { kind: 'refuse', message: `Budget d'exploration atteint (${this.explored} lectures, recherches ou commandes de lecture ${this.wrote ? 'depuis la dernière écriture' : 'sans aucune écriture'}) : n'explore plus, ni par les outils ni par des commandes grep/sed/cat/find. Passe à l'action maintenant avec ce que tu sais : écris (edit_file, write_file), ou réponds en signalant ce qui reste à vérifier.` };
		}
		this.explored++;
		return { kind: 'run' };
	}

	/** Whether the exploration budget is spent: further reads are refused until the next write. */
	exhausted(): boolean {
		return this.hardLimit > 0 && this.explored >= this.limit();
	}

	/** Whether a call that changes the project (write, non read-only command, worker sub-agent) succeeded. */
	acted(): boolean {
		return this.changed;
	}

	/** Earlier reads may have been cut from the context: re-reading them is allowed again. */
	forgetReads(): void {
		this.reads.clear();
	}

	/** Records the result of a call that ran. */
	record(name: AgentToolName, ok: boolean, args: Readonly<Record<string, unknown>> = {}): void {
		const worker = isWorkerTask(name, args);
		if (!ok || (!MUTATING_TOOLS.has(name) && !worker) || explores(name, args)) {
			return;
		}
		this.changed = true;
		this.reads.clear();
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
