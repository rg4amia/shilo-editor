/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Pattern rules for `run_command`, inspired by opencode's permission policy: each rule maps a
// wildcard pattern to allow, ask or deny, and the last matching rule wins. A command chained
// with `&&`, `;`, `|`… is judged part by part. No dependency on `vscode`.

export type RuleEffect = 'allow' | 'ask' | 'deny';

export interface CommandRule {
	readonly pattern: string;
	readonly effect: RuleEffect;
}

export interface CommandDecision {
	readonly effect: RuleEffect;
	/** The rule that denied the command. */
	readonly deniedBy?: string;
	/** Patterns that "allow for the session" would remember; undefined when the command cannot be remembered safely. */
	readonly remember?: readonly string[];
}

const EFFECTS: readonly string[] = ['allow', 'ask', 'deny'];

/**
 * Rules from the user's settings, then the workspace's. A workspace can only make rules stricter
 * (ask, deny): a cloned repository must not be able to allow commands on its own.
 */
export function mergeCommandRules(user: unknown, workspaceLayers: readonly unknown[]): CommandRule[] {
	const read = (value: unknown, allowAllowed: boolean): CommandRule[] => {
		if (typeof value !== 'object' || value === null || Array.isArray(value)) {
			return [];
		}
		return Object.entries(value)
			.filter((entry): entry is [string, RuleEffect] => typeof entry[1] === 'string' && EFFECTS.includes(entry[1]) && entry[0].trim().length > 0 && (allowAllowed || entry[1] !== 'allow'))
			.map(([pattern, effect]) => ({ pattern: pattern.trim(), effect }));
	};
	return [...read(user, true), ...workspaceLayers.flatMap(layer => read(layer, false))];
}

/** Whether `command` matches the wildcard `pattern` (`*` is any text; a trailing ` *` also matches no arguments). */
export function matchesPattern(command: string, pattern: string): boolean {
	const optionalArgs = pattern.endsWith(' *');
	const body = (optionalArgs ? pattern.slice(0, -2) : pattern).split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
	return new RegExp(`^${body}${optionalArgs ? '( .*)?' : ''}$`, 's').test(command);
}

/**
 * The simple commands of a command line, split on `&&`, `||`, `;`, `|`, `&` and new lines outside quotes.
 * `opaque` is set when the line hides commands or writes files (substitution, redirection to a file),
 * which a rule on the visible parts cannot vouch for.
 */
export function splitCommand(command: string): { readonly parts: readonly string[]; readonly opaque: boolean } {
	const cleaned = command.replace(/(?:^|\s)(?:\d?>|&>)\s*\/dev\/null\b/g, ' ').replace(/\s\d?>&\d\b/g, ' ');
	const parts: string[] = [];
	let opaque = false;
	let current = '';
	let quote: '\'' | '"' | undefined;
	for (let i = 0; i < cleaned.length; i++) {
		const char = cleaned[i];
		const next = cleaned[i + 1];
		if (quote) {
			if (char === quote) {
				quote = undefined;
			} else if (quote === '"' && (char === '`' || (char === '$' && next === '('))) {
				opaque = true;
			} else if (quote === '"' && char === '\\') {
				current += char + (next ?? '');
				i++;
				continue;
			}
			current += char;
			continue;
		}
		if (char === '\'' || char === '"') {
			quote = char;
			current += char;
		} else if (char === '\\') {
			current += char + (next ?? '');
			i++;
		} else if (char === '`' || ((char === '$' || char === '<' || char === '>') && next === '(')) {
			opaque = true;
			current += char;
		} else if (char === '>') {
			opaque = true;
			current += char;
		} else if (char === ';' || char === '\n' || char === '|' || char === '&') {
			parts.push(current);
			current = '';
			if ((char === '|' || char === '&') && next === char) {
				i++;
			}
		} else {
			current += char;
		}
	}
	parts.push(current);
	return { parts: parts.map(part => part.trim().replace(/\s+/g, ' ')).filter(Boolean), opaque: opaque || quote !== undefined };
}

/** Commands whose session approval would be too broad (`rm *`, `sudo *`…): they always ask. */
const NEVER_REMEMBER = new Set(['sudo', 'su', 'doas', 'eval', 'exec', 'xargs', 'env', 'rm', 'rmdir', 'dd', 'mkfs', 'chmod', 'chown', 'curl', 'wget', 'ssh', 'scp', 'rsync', 'kill', 'killall', 'pkill', 'shutdown', 'reboot', 'find']);
/** Interpreters: only the script they run may be remembered, never inline code (`node -e`). */
const INTERPRETERS = new Set(['node', 'python', 'python3', 'php', 'ruby', 'perl', 'bash', 'sh', 'zsh', 'deno', 'osascript']);
/** Tools whose first argument is a subcommand (`git status`, `npm test`). */
const SUBCOMMAND_TOOLS = new Set(['git', 'npm', 'pnpm', 'yarn', 'bun', 'npx', 'pnpx', 'composer', 'cargo', 'go', 'docker', 'kubectl', 'make', 'gh', 'brew', 'pip', 'pip3', 'dotnet', 'mvn', 'gradle', 'flutter', 'dart', 'rtk', 'swift', 'uv']);
/** Subcommands followed by the name of what they run (`npm run build`, `php artisan migrate`). */
const RUNNER_SUBCOMMANDS = new Set(['run', 'exec', 'x', 'dlx', 'compose', 'artisan', 'workspace']);

/** The prefix of a simple command that a session approval remembers (`git status`, `npm run build`), or undefined. */
export function commandPrefix(part: string): string | undefined {
	const tokens = part.split(' ');
	const isWord = (token: string | undefined) => token !== undefined && /^[\w@][\w@:./-]*$/.test(token);
	const program = tokens[0];
	if (!isWord(program) || program.includes('=') || NEVER_REMEMBER.has(program)) {
		return undefined;
	}
	if (!INTERPRETERS.has(program) && !SUBCOMMAND_TOOLS.has(program)) {
		return program;
	}
	if (!isWord(tokens[1])) {
		return INTERPRETERS.has(program) ? undefined : program;
	}
	return RUNNER_SUBCOMMANDS.has(tokens[1]) && isWord(tokens[2]) ? tokens.slice(0, 3).join(' ') : tokens.slice(0, 2).join(' ');
}

/** Last rule matching `command`, also tried without leading `VAR=value` assignments. */
function lastMatch(rules: readonly CommandRule[], command: string): CommandRule | undefined {
	const bare = command.replace(/^(?:\w+=\S*\s+)+/, '');
	return rules.findLast(rule => matchesPattern(command, rule.pattern) || matchesPattern(bare, rule.pattern));
}

/**
 * Decides whether `command` may run without asking. A deny rule on the whole line or on any part
 * wins; an explicit ask rule always asks; otherwise every part must be allowed by a rule or a
 * session approval. Parts that only change directory (`cd x`) are ignored.
 */
export function evaluateCommand(command: string, rules: readonly CommandRule[], sessionPatterns: readonly string[]): CommandDecision {
	const { parts, opaque } = splitCommand(command);
	const whole = command.trim().replace(/\s+/g, ' ');
	for (const candidate of [whole, ...parts]) {
		const rule = lastMatch(rules, candidate);
		if (rule?.effect === 'deny') {
			return { effect: 'deny', deniedBy: rule.pattern };
		}
	}
	const session = sessionPatterns.map((pattern): CommandRule => ({ pattern, effect: 'allow' }));
	const pending: string[] = [];
	let asks = opaque || parts.length === 0;
	let rememberable = !opaque;
	for (const part of parts.filter(p => !/^cd(?: |$)/.test(p))) {
		const rule = lastMatch(rules, part);
		if (rule?.effect === 'allow' || (rule?.effect !== 'ask' && lastMatch(session, part))) {
			continue;
		}
		asks = true;
		const prefix = rule?.effect === 'ask' ? undefined : commandPrefix(part);
		if (prefix === undefined) {
			rememberable = false;
		} else {
			pending.push(`${prefix} *`);
		}
	}
	if (!asks) {
		return { effect: 'allow' };
	}
	return { effect: 'ask', remember: rememberable && pending.length ? [...new Set(pending)] : undefined };
}
