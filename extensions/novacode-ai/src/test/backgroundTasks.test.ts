/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { BackgroundTasks, formatDuration, tail, trailingAmpersand } from '../agent/backgroundTasks.ts';

const cwd = os.tmpdir();

test('a foreground command that ends is waited for and forgotten', async () => {
	const tasks = new BackgroundTasks();
	const task = tasks.start('echo un; echo deux >&2; exit 3', { cwd, sessionId: 's' });
	const ended = await tasks.wait(task.id, 5_000);
	const info = tasks.get(task.id);
	const output = tasks.output(task.id);
	tasks.discard(task.id);
	assert.deepStrictEqual([ended, info?.state, info?.exitCode, output?.includes('un') && output.includes('deux'), tasks.get(task.id), tasks.list()], [true, 'failed', 3, true, undefined, []]);
});

test('a command past its wait moves to the background, writes a log and reports its end', async () => {
	const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shilo-bg-'));
	const tasks = new BackgroundTasks();
	const ends: string[] = [];
	tasks.onEnd((info, output) => ends.push(`${info.id}:${info.state}:${output.trim().split('\n').pop()}`));
	const task = tasks.start('echo debut; sleep 0.4; echo fin', { cwd, sessionId: 's', logDir });
	const ended = await tasks.wait(task.id, 100);
	tasks.detach(task.id);
	const listed = tasks.list().map(t => `${t.id}:${t.state}`);
	await tasks.wait(task.id, 5_000);
	await new Promise(resolve => setTimeout(resolve, 50)); // log stream flush
	const log = fs.readFileSync(tasks.get(task.id)!.logFile!, 'utf8');
	assert.deepStrictEqual([ended, listed, ends, log.includes('debut') && log.includes('fin')], [false, [`${task.id}:running`], [`${task.id}:done:fin`], true]);
});

test('stopping a task kills its children and is not reported as a failure', async () => {
	const tasks = new BackgroundTasks();
	const task = tasks.start('sleep 30 & sleep 30; wait', { cwd, sessionId: 's' });
	tasks.detach(task.id);
	const stopped = tasks.stop(task.id);
	const ended = await tasks.wait(task.id, 5_000);
	assert.deepStrictEqual([stopped, ended, tasks.get(task.id)?.state, tasks.stop(task.id)], [true, true, 'stopped', false]);
});

test('a detach signal ends the wait early', async () => {
	const tasks = new BackgroundTasks();
	const task = tasks.start('sleep 5', { cwd, sessionId: 's' });
	const started = Date.now();
	const ended = await tasks.wait(task.id, 10_000, new Promise<void>(resolve => setTimeout(resolve, 50)));
	tasks.stop(task.id);
	assert.deepStrictEqual([ended, Date.now() - started < 2_000], [false, true]);
});

test('helpers: trailing &, tail and durations', () => {
	assert.deepStrictEqual(
		[trailingAmpersand('npm run dev &'), trailingAmpersand('nohup php artisan serve > /tmp/x 2>&1 &'), trailingAmpersand('a && b'), trailingAmpersand('echo "a & b"'), trailingAmpersand('cmd 2>&1')],
		['npm run dev', 'php artisan serve > /tmp/x 2>&1', undefined, undefined, undefined],
	);
	assert.deepStrictEqual([tail('a\nb\nc\n', 2), formatDuration(42_000), formatDuration(185_000), formatDuration(3_720_000)], ['b\nc', '42 s', '3 min 05 s', '1 h 02 min']);
});
