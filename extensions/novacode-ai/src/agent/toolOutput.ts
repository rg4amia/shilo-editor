/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Long tool outputs, as in opencode: instead of cutting them, the whole text is saved under
// `.shilo/tool-output/` (ignored by git, purged after a week) and the model receives the
// beginning, the end and the path, so it can read the rest with read_file or search.
// No dependency on `vscode`.

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

/** Folder of the saved outputs, relative to the project root. */
export const TOOL_OUTPUT_DIR = '.shilo/tool-output';
/** Saved outputs older than this are deleted. */
export const TOOL_OUTPUT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
/** Share of the preview taken from the beginning; the rest comes from the end, where errors and summaries usually are. */
const HEAD_SHARE = 0.4;

/** Beginning and end of `text` within `max` characters, with a note pointing to the saved file `savedPath`. */
export function overflowPreview(text: string, max: number, savedPath: string): string {
	const head = Math.floor(max * HEAD_SHARE);
	const tail = max - head;
	const omittedLines = text.slice(head, text.length - tail).split('\n').length - 1;
	return `${text.slice(0, head)}\n\n[… ${text.length - max} caractères omis (${omittedLines} lignes). Sortie complète : ${savedPath} ; lis la partie utile avec read_file (offset/limit) ou search sur ce fichier au lieu de relancer l'outil.]\n\n${text.slice(text.length - tail)}`;
}

/** Saves `text` under the project's tool output folder and returns its path relative to `root`; purges old outputs. */
export async function saveToolOutput(root: string, text: string, now = Date.now()): Promise<string> {
	const dir = path.join(root, TOOL_OUTPUT_DIR);
	await fs.promises.mkdir(dir, { recursive: true });
	// A .gitignore inside the folder keeps the outputs out of the repository without touching the project's own one.
	await fs.promises.writeFile(path.join(dir, '.gitignore'), '*\n', { flag: 'wx' }).catch(() => undefined);
	const name = `tool_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}.txt`;
	await fs.promises.writeFile(path.join(dir, name), text, 'utf8');
	await purgeToolOutputs(dir, now);
	return `${TOOL_OUTPUT_DIR}/${name}`;
}

/** Deletes the saved outputs of `dir` older than the retention. */
export async function purgeToolOutputs(dir: string, now = Date.now()): Promise<void> {
	const names = (await fs.promises.readdir(dir).catch(() => [])).filter(name => /^tool_[0-9a-z]+_[0-9a-f]+\.txt$/.test(name));
	await Promise.all(names.map(async name => {
		const file = path.join(dir, name);
		const stat = await fs.promises.stat(file).catch(() => undefined);
		if (stat && now - stat.mtimeMs > TOOL_OUTPUT_RETENTION_MS) {
			await fs.promises.rm(file, { force: true });
		}
	}));
}
