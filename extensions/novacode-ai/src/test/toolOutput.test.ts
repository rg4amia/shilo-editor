/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { TOOL_OUTPUT_DIR, TOOL_OUTPUT_RETENTION_MS, overflowPreview, saveToolOutput } from '../agent/toolOutput.ts';
import { similarNames } from '../agent/toolDefs.ts';

test('a long output is saved whole and previewed by its beginning and end', async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shilo-output-'));
	try {
		const dir = path.join(root, TOOL_OUTPUT_DIR);
		fs.mkdirSync(dir, { recursive: true });
		const stale = path.join(dir, 'tool_old_abcdef.txt');
		fs.writeFileSync(stale, 'old');
		const now = Date.now();
		fs.utimesSync(stale, new Date(now - TOOL_OUTPUT_RETENTION_MS - 1000), new Date(now - TOOL_OUTPUT_RETENTION_MS - 1000));
		const text = Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n');
		const saved = await saveToolOutput(root, text, now);
		const preview = overflowPreview(text, 40, saved);
		assert.deepStrictEqual({
			savedInFolder: saved.startsWith(`${TOOL_OUTPUT_DIR}/tool_`),
			savedWhole: fs.readFileSync(path.join(root, saved), 'utf8') === text,
			gitignored: fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'),
			stalePurged: fs.existsSync(stale),
			head: preview.split('\n')[0],
			tail: preview.split('\n').at(-1),
			pointsToFile: preview.includes(`Sortie complète : ${saved}`),
		}, {
			savedInFolder: true,
			savedWhole: true,
			gitignored: '*\n',
			stalePurged: false,
			head: 'line 0',
			tail: 'line 99',
			pointsToFile: true,
		});
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test('a missing path is answered with the closest names', () => {
	const names = ['UserController.php', 'UsersController.php', 'user.ts', 'README.md', 'BookingService.php', 'index.ts'];
	assert.deepStrictEqual({
		typo: similarNames(names, 'UserControler.php'),
		otherExtension: similarNames(names, 'user.js'),
		otherCase: similarNames(names, 'readme.md'),
		contained: similarNames(names, 'Booking.php'),
		nothing: similarNames(names, 'zzz.go'),
	}, {
		typo: ['UserController.php', 'UsersController.php'],
		otherExtension: ['user.ts'],
		otherCase: ['README.md'],
		contained: ['BookingService.php'],
		nothing: [],
	});
});
