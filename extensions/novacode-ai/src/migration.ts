/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Migration from the former name (NovaCode): the stored conversations and preferences move to
// their `shilo.*` keys, and the `.novacode` folders of the project and of the home folder are
// renamed `.shilo` (only when there is no `.shilo` folder yet, so nothing is ever overwritten).

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/** Memento subset used by the migration (vscode.Memento). */
interface KeyValueStore {
	get<T>(key: string): T | undefined;
	update(key: string, value: unknown): Thenable<void>;
}

const LEGACY_PREFIX = 'novacode.';
const PREFIX = 'shilo.';
const STATE_KEYS: readonly string[] = ['sessions', 'permissionMode', 'reasoningEffort', 'deployment'];
const LEGACY_FOLDER = '.novacode';
const FOLDER = '.shilo';

/**
 * Copies the values stored under the former keys to the new ones when those are still empty, then clears
 * the former keys. Mementos update their in-memory value at once, so the new keys can be read right after
 * this call; the returned promise only tracks the writes to disk.
 */
export function migrateState(stores: readonly KeyValueStore[]): Promise<unknown> {
	const writes: Thenable<void>[] = [];
	for (const store of stores) {
		for (const key of STATE_KEYS) {
			const legacy = store.get<unknown>(LEGACY_PREFIX + key);
			if (legacy === undefined) {
				continue;
			}
			if (store.get<unknown>(PREFIX + key) === undefined) {
				writes.push(store.update(PREFIX + key, legacy));
			}
			writes.push(store.update(LEGACY_PREFIX + key, undefined));
		}
	}
	return Promise.all(writes);
}

/** Renames `<dir>/.novacode` to `<dir>/.shilo` for each folder that has the former one and not the new one. Returns the renamed folders. */
export async function migrateFolders(dirs: readonly string[] = [os.homedir()]): Promise<string[]> {
	const renamed: string[] = [];
	for (const dir of dirs) {
		const legacy = path.join(dir, LEGACY_FOLDER);
		const target = path.join(dir, FOLDER);
		const legacyStat = await fs.promises.lstat(legacy).catch(() => undefined);
		const exists = await fs.promises.lstat(target).then(() => true, () => false);
		if (legacyStat?.isDirectory() && !exists) {
			try {
				await fs.promises.rename(legacy, target);
				renamed.push(target);
			} catch {
				// Read-only or busy folder: the former folder stays, Shilo simply starts with a new one.
			}
		}
	}
	return renamed;
}
