/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { migrateFolders, migrateState } from '../migration.ts';

class Store {
	readonly values = new Map<string, unknown>();
	get<T>(key: string): T | undefined { return this.values.get(key) as T | undefined; }
	update(key: string, value: unknown): Promise<void> { if (value === undefined) { this.values.delete(key); } else { this.values.set(key, value); } return Promise.resolve(); }
}

test('the former NovaCode keys and folders move to Shilo without overwriting anything', async () => {
	const store = new Store();
	store.values.set('novacode.sessions', ['ancienne conversation']);
	store.values.set('novacode.permissionMode', 'full');
	store.values.set('shilo.permissionMode', 'ask');
	void migrateState([store]);
	const base = fs.mkdtempSync(path.join(os.tmpdir(), 'shilo-migrate-'));
	try {
		const [fresh, both] = ['fresh', 'both'].map(name => path.join(base, name));
		fs.mkdirSync(path.join(fresh, '.novacode', 'commands'), { recursive: true });
		fs.writeFileSync(path.join(fresh, '.novacode', 'memory.md'), 'mémoire');
		fs.mkdirSync(path.join(both, '.novacode'), { recursive: true });
		fs.mkdirSync(path.join(both, '.shilo'), { recursive: true });
		const renamed = await migrateFolders([fresh, both, path.join(base, 'missing')]);
		assert.deepStrictEqual({
			state: Object.fromEntries(store.values),
			renamed: renamed.map(dir => path.relative(base, dir)),
			memory: fs.readFileSync(path.join(fresh, '.shilo', 'memory.md'), 'utf8'),
			legacyLeft: [fs.existsSync(path.join(fresh, '.novacode')), fs.existsSync(path.join(both, '.novacode'))],
		}, {
			state: { 'shilo.sessions': ['ancienne conversation'], 'shilo.permissionMode': 'ask' },
			renamed: ['fresh/.shilo'],
			memory: 'mémoire',
			legacyLeft: [false, true],
		});
	} finally {
		fs.rmSync(base, { recursive: true, force: true });
	}
});
