/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PERMISSION_MODES, countOccurrences, planNeedsSync, settlePlan, isSpecDocument, isToolAllowed, namedFolders, specProgress, parseToolCall, requiresApproval, resolveInFolders, resolveInside, toolsForMode, withLineNumbers } from '../agent/toolDefs.ts';

test('paths cannot escape the project root', () => {
	assert.deepStrictEqual(
		['app/a.php', '.', '../etc/passwd', '/etc/passwd', 'a/../../x', '/root/proj/b.ts', 'x\0y'].map(p => resolveInside('/root/proj', p)),
		['/root/proj/app/a.php', '/root/proj', undefined, undefined, undefined, '/root/proj/b.ts', undefined]);
});

test('model tool calls are validated', () => {
	assert.deepStrictEqual(
		[parseToolCall('read_file', '{"path":"a.ts"}').ok, parseToolCall('rm_rf', '{}').ok, parseToolCall('read_file', 'nope').ok, parseToolCall('read_file', '{"path":3}').ok, parseToolCall('run_command', '[]').ok],
		[true, false, false, false, false]);
});

test('reads, searches and file lookups can be batched in one call, up to 10 items', () => {
	assert.deepStrictEqual([
		parseToolCall('read_file', '{"paths":["a.ts","b.ts"]}').ok,
		parseToolCall('search', '{"patterns":["foo","bar"],"path":"src"}').ok,
		parseToolCall('find_files', '{"queries":["calendar"]}').ok,
		parseToolCall('read_file', '{"paths":[]}').ok,
		parseToolCall('read_file', '{"paths":["a",3]}').ok,
		parseToolCall('search', JSON.stringify({ patterns: Array.from({ length: 11 }, (_, i) => `p${i}`) })).ok,
		parseToolCall('read_file', '{}').ok,
	], [true, true, true, false, false, false, false]);
});

test('line numbers and occurrence counting', () => {
	assert.equal(withLineNumbers('a\nb\nc', 2, 1), '2\tb');
	assert.deepStrictEqual([countOccurrences('aXbXc', 'X'), countOccurrences('abc', 'z'), countOccurrences('abc', '')], [2, 0, 0]);
});

test('permission modes decide which tools run and which ask first', () => {
	const summary = Object.fromEntries(PERMISSION_MODES.map(mode => [mode, {
		offered: toolsForMode(mode).length,
		edit: isToolAllowed(mode, 'edit_file') ? (requiresApproval(mode, 'edit_file') ? 'ask' : 'auto') : 'blocked',
		command: isToolAllowed(mode, 'run_command') ? (requiresApproval(mode, 'run_command') ? 'ask' : 'auto') : 'blocked',
		read: requiresApproval(mode, 'read_file') ? 'ask' : 'auto',
	}]));
	assert.deepStrictEqual(summary, {
		plan: { offered: 14, edit: 'blocked', command: 'blocked', read: 'auto' },
		spec: { offered: 16, edit: 'auto', command: 'blocked', read: 'auto' },
		ask: { offered: 19, edit: 'ask', command: 'ask', read: 'auto' },
		acceptEdits: { offered: 19, edit: 'auto', command: 'ask', read: 'auto' },
		full: { offered: 19, edit: 'auto', command: 'auto', read: 'auto' },
	});
});

test('update_plan steps are validated', () => {
	assert.deepStrictEqual([
		parseToolCall('update_plan', JSON.stringify({ steps: [{ step: 'Lire', status: 'completed' }, { step: 'Corriger', status: 'in_progress' }] })).ok,
		parseToolCall('update_plan', JSON.stringify({ steps: [{ step: 'Lire', status: 'done' }] })).ok,
		parseToolCall('update_plan', JSON.stringify({ steps: [] })).ok,
	], [true, false, false]);
});

test('spec mode only writes Markdown documents of a spec folder', () => {
	const root = '/root/proj';
	assert.deepStrictEqual({
		writable: ['.shilo/specs/export-pdf/requirements.md', '.shilo/specs/export-pdf/tasks.md'].map(file => isSpecDocument(root, file)),
		refused: ['src/app.ts', '.shilo/specs/requirements.md', '.shilo/specs/a/b/c.md', '.shilo/specs/a/x.ts', '.shilo/specs/../../etc/x.md', '/etc/passwd', '.shilo/memory.md'].map(file => isSpecDocument(root, file)),
		progress: [specProgress(['src/a.ts']), specProgress(['.shilo/specs/x/requirements.md', '.shilo/specs/x/design.md']), specProgress(['.shilo/specs/x/tasks.md', '.shilo/specs/x/requirements.md'])],
	}, {
		writable: [true, true],
		refused: [false, false, false, false, false, false, false],
		progress: [undefined, { name: 'x', phase: 'design' }, { name: 'x', phase: 'tasks' }],
	});
});

test('the plan must be synced before the turn ends, and is never left in progress', () => {
	const plan = (...statuses: ('pending' | 'in_progress' | 'completed')[]) => statuses.map((status, i) => ({ step: `s${i}`, status }));
	assert.deepStrictEqual({
		running: planNeedsSync(plan('completed', 'in_progress', 'pending'), 'ask', false),
		halfDoneThisTurn: planNeedsSync(plan('completed', 'pending'), 'acceptEdits', true),
		halfDoneEarlier: planNeedsSync(plan('completed', 'pending'), 'ask', false),
		halfDoneInPlanMode: planNeedsSync(plan('completed', 'pending'), 'plan', true),
		allPending: planNeedsSync(plan('pending', 'pending'), 'ask', true),
		finished: planNeedsSync(plan('completed', 'completed'), 'full', true),
		none: planNeedsSync(undefined, 'ask', true),
		settled: settlePlan(plan('completed', 'in_progress', 'pending')).map(step => step.status),
	}, {
		running: true,
		halfDoneThisTurn: true,
		halfDoneEarlier: false,
		halfDoneInPlanMode: false,
		allPending: false,
		finished: false,
		none: false,
		settled: ['completed', 'pending', 'pending'],
	});
});

test('absolute folders named by the user become read-only candidates, never system or secret folders', () => {
	const text = 'le backend est dans /Applications/MAMP/htdocs/e-aej, à explorer. Voir aussi ~/projets/api. Pas /etc/passwd ni / ni ~/.ssh/id_rsa ni /Users/moi ni « /tmp ».';
	assert.deepStrictEqual(namedFolders(text, '/Users/moi'), ['/Applications/MAMP/htdocs/e-aej', '/Users/moi/projets/api']);
});

test('extra read folders only resolve absolute paths inside them', () => {
	const folders = ['/Applications/MAMP/htdocs/e-aej'];
	assert.deepStrictEqual(
		['/Applications/MAMP/htdocs/e-aej/routes/api.php', '/Applications/MAMP/htdocs/e-aej/../other/x', 'routes/api.php', '/Applications/MAMP/htdocs/e-aej-copy/a'].map(p => resolveInFolders(folders, p)),
		['/Applications/MAMP/htdocs/e-aej/routes/api.php', undefined, undefined, undefined],
	);
});
