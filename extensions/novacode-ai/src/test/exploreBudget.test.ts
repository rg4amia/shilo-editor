/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ExploreBudget, isReadOnlyCommand } from '../agent/exploreBudget.ts';

test('exploration is nudged at half the budget and refused past it, until the first write', () => {
	const budget = new ExploreBudget(6);
	const kinds: string[] = [];
	const nudges: boolean[] = [];
	for (let i = 0; i < 7; i++) {
		kinds.push(budget.check('search', { pattern: `p${i}` }).kind);
		nudges.push(budget.nudge() !== undefined);
	}
	budget.record('edit_file', true);
	const afterWrite = budget.check('search', { pattern: 'again' }).kind;
	assert.deepStrictEqual(
		{ kinds, nudges, afterWrite },
		{ kinds: ['run', 'run', 'run', 'run', 'run', 'run', 'refuse'], nudges: [false, false, true, false, false, false, false], afterWrite: 'run' },
	);
});

test('an identical re-read is answered once from memory, and allowed again after a change on disk', () => {
	const budget = new ExploreBudget(0);
	const read = () => budget.check('read_file', { path: 'a.ts' }).kind;
	const first = read();
	const second = read();
	const third = read();
	budget.record('run_command', true);
	const afterCommand = read();
	assert.deepStrictEqual({ first, second, third, afterCommand }, { first: 'run', second: 'refuse', third: 'run', afterCommand: 'run' });
});

test('writes and commands are never limited', () => {
	const budget = new ExploreBudget(6);
	for (let i = 0; i < 10; i++) {
		budget.check('search', { pattern: `p${i}` });
	}
	assert.deepStrictEqual([budget.check('write_file', { path: 'x' }).kind, budget.check('run_command', { command: 'npm test' }).kind], ['run', 'run']);
});

test('a read cut from the context can be re-read right away', () => {
	const budget = new ExploreBudget(0);
	budget.check('read_file', { path: 'a.ts' });
	budget.forgetReads();
	assert.equal(budget.check('read_file', { path: 'a.ts' }).kind, 'run');
});

test('read-only shell commands count as exploration, real actions do not', () => {
	const commands = [
		`sh -lc "sed -n '1,120p' app/Http/Controllers/Api/V1/A.php"`,
		`sh -lc "grep -R -n \\"class Stage\\|date_fin\\" app | head -n 40"`,
		'grep -n libres config/acces.php 2>/dev/null | head -n 5',
		'TZ=Africa/Abidjan date +%G-%V',
		'git log --oneline -5',
		'php artisan test --filter Calendar',
		'npm run build',
		`sed -i '' 's/a/b/' x.php`,
		'cat a > b',
		'find . -name "*.log" -delete',
		'grep -n x a && php artisan migrate',
		`cd "/Users/me/PROJET PERSO/app" && ls app/Models && grep -rn "date_fin" app/Models | head -40 && sed -n '1,80p' routes/web.php`,
		`cd app && cat > routes/x.php <<'EOF'`,
		`sed -n '1,5w out.txt' a.php`,
		`awk '{ print > "out" }' a`,
		'sort -o a.txt b.txt',
		'git branch -D main',
		'diff <(ls a) <(ls b)',
	];
	assert.deepStrictEqual(commands.map(isReadOnlyCommand), [true, true, true, true, true, false, false, false, false, false, false, true, false, false, false, false, false, false]);
});

test('past the budget, grep through run_command is refused like the reading tools', () => {
	const budget = new ExploreBudget(6);
	for (let i = 0; i < 6; i++) {
		budget.check('run_command', { command: `grep -n p${i} a.ts` });
	}
	assert.deepStrictEqual({
		grep: budget.check('run_command', { command: 'grep -n q a.ts' }).kind,
		test: budget.check('run_command', { command: 'npm test' }).kind,
		exhausted: budget.exhausted(),
	}, { grep: 'refuse', test: 'run', exhausted: true });
});

test('delegating to a worker counts as writing: the exploration budget starts again', () => {
	const budget = new ExploreBudget(6);
	for (let i = 0; i < 6; i++) {
		budget.check('search', { pattern: `p${i}` });
	}
	const before = budget.check('task', { task: 'explore', agent: 'explore' }).kind;
	const worker = budget.check('task', { task: 'implémente', agent: 'worker' }).kind;
	budget.record('task', true, { task: 'implémente', agent: 'worker' });
	assert.deepStrictEqual({ before, worker, after: budget.check('search', { pattern: 'x' }).kind }, { before: 'refuse', worker: 'run', after: 'run' });
});

test('a batched read skips the files already read and unchanged', () => {
	const budget = new ExploreBudget(0);
	budget.check('read_file', { path: './a.ts' }, 'c1');
	const decision = budget.check('read_file', { paths: ['a.ts', 'b.ts'] }, 'c2');
	assert.deepStrictEqual(decision, { kind: 'run', args: { paths: ['b.ts'] }, note: '[Non relus, déjà reçus plus haut et inchangés : a.ts]' });
});

test('writing a file makes only that file readable again', () => {
	const budget = new ExploreBudget(0);
	budget.check('read_file', { paths: ['a.ts', 'b.ts'] }, 'c1');
	budget.record('edit_file', true, { path: 'a.ts', old_string: 'x', new_string: 'y' });
	assert.deepStrictEqual([budget.check('read_file', { path: 'a.ts' }).kind, budget.check('read_file', { path: 'b.ts' }).kind], ['run', 'refuse']);
});

test('only the reads whose output was cut from the context are forgotten', () => {
	const budget = new ExploreBudget(0);
	budget.check('read_file', { path: 'a.ts' }, 'c1');
	budget.check('read_file', { path: 'b.ts' }, 'c2');
	budget.forgetReads(new Set(['c1']));
	assert.deepStrictEqual([budget.check('read_file', { path: 'a.ts' }).kind, budget.check('read_file', { path: 'b.ts' }).kind], ['run', 'refuse']);
});

test('the same search or read-only command is answered once from memory until a file changes', () => {
	const budget = new ExploreBudget(0);
	const kinds = [
		budget.check('search', { pattern: 'Pharmacy' }).kind,
		budget.check('search', { pattern: 'Pharmacy' }).kind,
		budget.check('run_command', { command: 'sed -n 1,80p routes/api.php' }).kind,
		budget.check('run_command', { command: 'sed -n 1,80p routes/api.php' }).kind,
	];
	budget.record('write_file', true, { path: 'routes/api.php', content: '' });
	kinds.push(budget.check('search', { pattern: 'Pharmacy' }).kind);
	assert.deepStrictEqual(kinds, ['run', 'refuse', 'run', 'refuse', 'run']);
});

test('a failed read can be retried', () => {
	const budget = new ExploreBudget(0);
	budget.check('read_file', { path: 'missing.ts' });
	budget.record('read_file', false, { path: 'missing.ts' });
	assert.equal(budget.check('read_file', { path: 'missing.ts' }).kind, 'run');
});
