/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Instructions of subfolders, as in opencode: the root AGENTS.md is in the system prompt, and the
// AGENTS.md (or CLAUDE.md, SHILO.md) of a subfolder is added to the result of the first tool
// call that touches a file of that folder. No dependency on `vscode`.

import * as fs from 'fs';
import * as path from 'path';
import { FOLDER_INSTRUCTION_FILES, MAX_INSTRUCTION_FILE_BYTES } from '../chat/agentSources.ts';
import { clipText } from '../chat/text.ts';

// Same file names and same size limit as the root instructions: one registry for both.
export { FOLDER_INSTRUCTION_FILES };
export const MAX_FOLDER_INSTRUCTIONS_CHARS = 8_000;

/** Folders from the outermost to `folder` itself, below `root` (excluded); empty when `folder` is the root or outside it. */
export function foldersBelowRoot(root: string, folder: string): string[] {
	const relative = path.relative(root, folder);
	if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
		return [];
	}
	const parts = relative.split(path.sep);
	return parts.map((_, i) => path.join(root, ...parts.slice(0, i + 1)));
}

/**
 * Instructions of the folders between `root` and `folder` not yet in `seen` (absolute file paths,
 * updated). Undefined when there is nothing new.
 */
export async function newFolderInstructions(root: string, folder: string, seen: Set<string>): Promise<string | undefined> {
	const blocks: string[] = [];
	for (const dir of foldersBelowRoot(root, folder)) {
		for (const name of FOLDER_INSTRUCTION_FILES) {
			const file = path.join(dir, name);
			const stat = await fs.promises.lstat(file).catch(() => undefined);
			if (!stat?.isFile()) {
				continue;
			}
			if (!seen.has(file)) {
				seen.add(file);
				if (stat.size <= MAX_INSTRUCTION_FILE_BYTES) {
					const text = (await fs.promises.readFile(file, 'utf8')).trim();
					const relative = path.relative(root, file).split(path.sep).join('/');
					const body = clipText(text, MAX_FOLDER_INSTRUCTIONS_CHARS);
					blocks.push(`[Instructions du dossier ${path.dirname(relative)}/ (${relative}) : elles s'appliquent aux fichiers de ce dossier et, pour eux, priment sur les instructions générales du projet.]\n${body}`);
				}
			}
			break;
		}
	}
	return blocks.length ? blocks.join('\n\n') : undefined;
}
