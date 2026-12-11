/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Custom slash commands, as in opencode and Claude Code: each `<name>.md` file of a commands
// folder becomes `/name`. Its body is the prompt sent to the agent, with `$ARGUMENTS` (all the
// text after the command) and `$1`…`$9` (one argument each) replaced. No dependency on `vscode`.

import type { MarkdownDefinition } from '../skills/skillLoader';

/** Commands folders inside the project and the home folder, by priority (the first command of a name wins). */
export const COMMAND_DIRS: readonly string[] = ['.shilo/commands', '.claude/commands', '.opencode/commands', '.opencode/command'];

export interface CustomCommand {
	readonly name: string;
	readonly description: string;
	/** Prompt template. */
	readonly body: string;
	/** Sub-agent the task is delegated to (`agent` field). */
	readonly agent?: string;
	/** Expected arguments shown in the menu (`argument-hint` field), e.g. `<fichier>`. */
	readonly argumentHint?: string;
}

const MAX_COMMANDS = 100;
const MAX_DESCRIPTION = 140;

/** Commands from definitions in priority order; names in `reserved` (built-in commands) and duplicates are skipped. */
export function toCustomCommands(definitions: readonly MarkdownDefinition[], reserved: ReadonlySet<string>): CustomCommand[] {
	const commands = new Map<string, CustomCommand>();
	for (const { name, fields, body } of definitions) {
		if (reserved.has(name) || commands.has(name) || !body) {
			continue;
		}
		const firstLine = body.split('\n').find(line => line.trim())?.replace(/^#+\s*/, '').trim() ?? '';
		commands.set(name, {
			name,
			description: (fields.description || firstLine).replace(/\s+/g, ' ').slice(0, MAX_DESCRIPTION),
			body,
			agent: /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(fields.agent ?? '') ? fields.agent : undefined,
			argumentHint: fields['argument-hint']?.slice(0, 60) || undefined,
		});
	}
	return [...commands.values()].slice(0, MAX_COMMANDS);
}

/** Arguments split on spaces, quotes keeping spaces together (`"a b" c` → `a b`, `c`). */
function splitArguments(text: string): string[] {
	return [...text.matchAll(/"(?<double>[^"]*)"|'(?<single>[^']*)'|(?<bare>\S+)/g)].map(match => match.groups?.double ?? match.groups?.single ?? match.groups?.bare ?? '');
}

/** The prompt of `command` for the text typed after it. */
export function renderCommand(command: CustomCommand, rest: string): string {
	const args = splitArguments(rest);
	const placeholders = /\$ARGUMENTS|\$[1-9]/.test(command.body);
	let prompt = command.body.replace(/\$ARGUMENTS/g, () => rest).replace(/\$(?<index>[1-9])/g, (_, index: string) => args[Number(index) - 1] ?? '');
	if (!placeholders && rest) {
		prompt += `\n\nPrécision de l'utilisateur : ${rest}`;
	}
	return command.agent ? `Délègue cette tâche au sous-agent « ${command.agent} » avec l'outil task (agent: "${command.agent}"), en lui transmettant la consigne complète ci-dessous, puis rapporte sa synthèse.\n\n${prompt}` : prompt;
}

/** Expands `/name rest` when `name` is a custom command; undefined otherwise. */
export function expandCustomCommand(text: string, commands: readonly CustomCommand[]): { readonly name: string; readonly prompt: string } | undefined {
	const match = /^\/(?<name>[a-z0-9]+(?:-[a-z0-9]+)*)(?:\s+(?<rest>[\s\S]*))?$/.exec(text.trim());
	const command = commands.find(c => c.name === match?.groups?.name);
	return command && { name: command.name, prompt: renderCommand(command, match?.groups?.rest?.trim() ?? '') };
}
