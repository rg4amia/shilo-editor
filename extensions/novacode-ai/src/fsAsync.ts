/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Non-blocking filesystem helpers shared by the extension. No dependency on `vscode`.

import * as fs from 'fs';

/** Whether something exists at `target`, without blocking the extension host. */
export function pathExists(target: string): Promise<boolean> {
	return fs.promises.access(target).then(() => true, () => false);
}

/** Stats of `target` (following symlinks), or undefined when it does not exist or cannot be read. */
export function statOrUndefined(target: string): Promise<fs.Stats | undefined> {
	return fs.promises.stat(target).then(stats => stats, () => undefined);
}
