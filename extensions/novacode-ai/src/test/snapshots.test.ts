/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Snapshots, snapshotGitDir } from '../agent/snapshots.ts';
import { foldersBelowRoot, newFolderInstructions } from '../agent/folderInstructions.ts';

function tempDir(): string {
	return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'shilo-snap-')));
}

function write(root: string, files: Record<string, string>): void {
	for (const [name, content] of Object.entries(files)) {
		fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
		fs.writeFileSync(path.join(root, name), content);
	}
}

test('a snapshot brings back modified, deleted and created files, but never touches secrets or ignored files', async () => {
	const root = tempDir();
	const storage = tempDir();
	try {
		write(root, { 'src/a.ts': 'a1', 'src/b.ts': 'b1', 'README.md': 'r1', '.env': 'KEY=1', '.gitignore': 'tmp/\n', 'tmp/cache.txt': 'c1', 'data/BDD [2025] #1.csv': 'x'.repeat(3 * 1024 * 1024), 'data/small.csv': 's1' });
		fs.mkdirSync(path.join(root, '.git'));
		fs.writeFileSync(path.join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n');
		const snapshots = new Snapshots(root, snapshotGitDir(storage, root));
		const before = await snapshots.capture();
		assert.ok(before);
		// What the agent (or one of its commands) does during the message.
		write(root, { 'src/a.ts': 'a2', 'src/new.ts': 'n', 'src/deep/x.ts': 'x', '.env': 'KEY=2', 'tmp/cache.txt': 'c2', 'data/BDD [2025] #1.csv': 'y', 'data/small.csv': 'x'.repeat(3 * 1024 * 1024) });
		fs.rmSync(path.join(root, 'README.md'));
		const changes = await snapshots.changesSince(before);
		const restored = await snapshots.restore(before, changes ?? []);
		const read = (name: string) => fs.existsSync(path.join(root, name)) ? fs.readFileSync(path.join(root, name), 'utf8') : null;
		assert.deepStrictEqual({
			changes: changes?.map(c => `${c.status} ${c.path}`).sort(),
			restored,
			files: Object.fromEntries(['src/a.ts', 'src/b.ts', 'src/new.ts', 'src/deep/x.ts', 'README.md', '.env', 'tmp/cache.txt', '.git/HEAD', 'data/BDD [2025] #1.csv', 'data/small.csv'].map(name => [name, read(name)])),
			nothingLeft: await snapshots.changesSince(before),
			unknownSnapshot: await snapshots.changesSince('0'.repeat(40)),
		}, {
			// The large file was never recorded, so it is never deleted; small.csv grew over the limit: it leaves the index and is restored from the snapshot.
			changes: ['added src/deep/x.ts', 'added src/new.ts', 'deleted README.md', 'deleted data/small.csv', 'modified src/a.ts'],
			restored: 5,
			files: { 'src/a.ts': 'a1', 'src/b.ts': 'b1', 'src/new.ts': null, 'src/deep/x.ts': null, 'README.md': 'r1', '.env': 'KEY=2', 'tmp/cache.txt': 'c2', '.git/HEAD': 'ref: refs/heads/main\n', 'data/BDD [2025] #1.csv': 'y', 'data/small.csv': 's1' },
			nothingLeft: [],
			unknownSnapshot: undefined,
		});
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
		fs.rmSync(storage, { recursive: true, force: true });
	}
});

test('subfolder instructions are given once, outermost first, without the root ones', async () => {
	const root = tempDir();
	try {
		write(root, { 'AGENTS.md': 'racine', 'app/AGENTS.md': 'règles app', 'app/CLAUDE.md': 'ignoré : AGENTS.md prime', 'app/Http/CLAUDE.md': 'règles http', 'app/Http/Controllers/X.php': '' });
		const seen = new Set<string>();
		const first = await newFolderInstructions(root, path.join(root, 'app/Http/Controllers'), seen);
		assert.deepStrictEqual({
			folders: foldersBelowRoot(root, path.join(root, 'app/Http')).map(dir => path.relative(root, dir)),
			rootOnly: foldersBelowRoot(root, root),
			outside: foldersBelowRoot(root, path.dirname(root)),
			first: first?.split('\n').filter(line => !line.startsWith('[')),
			mentions: [first?.includes('(app/AGENTS.md)'), first?.includes('(app/Http/CLAUDE.md)'), first?.includes('racine')],
			again: await newFolderInstructions(root, path.join(root, 'app/Http'), seen),
		}, {
			folders: ['app', 'app/Http'],
			rootOnly: [],
			outside: [],
			first: ['règles app', '', 'règles http'],
			mentions: [true, true, false],
			again: undefined,
		});
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});
