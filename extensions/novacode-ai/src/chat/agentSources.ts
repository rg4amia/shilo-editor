/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// One registry of the agent ecosystems Shilo follows, so that the same file is never read twice
// and every system is supported in one place:
// - AGENTS.md / SHILO.md / NOVACODE.md (Codex, Aider, opencode, the Shilo harness)
// - CLAUDE.md, .claude/CLAUDE.md, .claude/rules/ (Claude Code)
// - .clinerules and .clinerules/ (Cline)
// No dependency on `vscode`: chatView.ts gives the reader, so the registry stays testable.

import { clipText } from './text.ts';

/** Identity of the agent, shared by the panel, the native chat participant and the harness. */
export const BASE_IDENTITY = 'Tu es Shilo, un agent de programmation intégré à l\'éditeur.';

/** Instruction files read at the project root, in priority order. `.clinerules` may be a file or a folder. */
export const ROOT_INSTRUCTION_FILES: readonly string[] = ['AGENTS.md', 'SHILO.md', 'NOVACODE.md', 'CLAUDE.md', '.claude/CLAUDE.md', '.clinerules'];

/** Folders of Markdown rules read at the project root: Shilo, Cline and Claude Code conventions. */
export const RULE_DIRS: readonly string[] = ['.shilo/rules', '.clinerules', '.claude/rules'];

/** Files read at the root of a subfolder; the first one found completes the root instructions. */
export const FOLDER_INSTRUCTION_FILES: readonly string[] = ['AGENTS.md', 'CLAUDE.md', 'SHILO.md', 'NOVACODE.md'];

/** One total budget for all the instructions of the project, in characters. */
export const MAX_INSTRUCTIONS_CHARS = 12_000;
/** Most rule files read in all rule folders. */
export const MAX_RULE_FILES = 50;
/** A bigger file is not an instruction file: it is ignored instead of read into the prompt. */
export const MAX_INSTRUCTION_FILE_BYTES = 200_000;

/** How the registry reads the project: the caller decides (workspace API, or a fake in tests). */
export interface InstructionReader {
	/** Text of a project file, or undefined when it is absent, unreadable or too big. */
	read(relativePath: string): Promise<string | undefined>;
	/** Names of the files of a project folder, or undefined when it is not a folder. */
	list(relativeDir: string): Promise<readonly string[] | undefined>;
}

/**
 * Instruction blocks of the project, in a stable order: root files first, then the Markdown rule
 * files of each rule folder, sorted by name. Empty files add nothing.
 */
export async function projectInstructionBlocks(reader: InstructionReader): Promise<string[]> {
	const blocks: string[] = [];
	for (const name of ROOT_INSTRUCTION_FILES) {
		const text = (await reader.read(name))?.trim();
		if (text) {
			blocks.push(`--- ${name} ---\n${text}`);
		}
	}
	let ruleCount = 0;
	for (const dir of RULE_DIRS) {
		const names = (await reader.list(dir))?.filter(name => name.toLowerCase().endsWith('.md')).sort() ?? [];
		for (const name of names) {
			if (ruleCount >= MAX_RULE_FILES) {
				break;
			}
			const text = (await reader.read(`${dir}/${name}`))?.trim();
			if (text) {
				blocks.push(`--- ${dir}/${name} ---\n${text}`);
				ruleCount++;
			}
		}
	}
	return blocks;
}

/** The project instructions as they go into the system prompt, within one budget. */
export async function projectInstructionsText(reader: InstructionReader): Promise<string> {
	return clipText((await projectInstructionBlocks(reader)).join('\n\n'), MAX_INSTRUCTIONS_CHARS);
}
