/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { MAX_GATE_ROUNDS, MAX_STALLED_ROUNDS, gateMessage, harnessPhase, parseTasks } from '../harness/projectGate.ts';
import { appendTrace, sanitizeDetail } from '../harness/trace.ts';

const TASKS = [
	'# Tâches',
	'- [x] 1. Squelette',
	'  - [x] 1.1 Générer le projet',
	'- [ ] 2. Authentification',
	'  - [ ] 2.1 Modèle User',
	'- [ ] 3. Tests',
].join('\n');

test('parseTasks counts checkboxes and lists open tasks', () => {
	assert.deepStrictEqual(parseTasks(TASKS), { total: 5, done: 2, open: ['2. Authentification', '2.1 Modèle User', '3. Tests'] });
});

test('gateMessage lets the run stop when there is no task file or all is done', () => {
	assert.strictEqual(gateMessage(undefined, 0, 0), undefined);
	assert.strictEqual(gateMessage(parseTasks('- [x] 1. A\n- [x] 2. B'), 0, 0), undefined);
});

test('gateMessage sends the agent back while tasks remain', () => {
	const message = gateMessage(parseTasks(TASKS), 0, 0);
	assert.match(message ?? '', /2\/5 tâches/);
	assert.match(message ?? '', /- 2\. Authentification/);
});

test('gateMessage gives up when the round budget is spent or the run is stalled', () => {
	assert.strictEqual(gateMessage(parseTasks(TASKS), MAX_GATE_ROUNDS, 0), undefined);
	assert.strictEqual(gateMessage(parseTasks(TASKS), 1, MAX_STALLED_ROUNDS), undefined);
});

test('harnessPhase follows the run from spec to done', () => {
	const open = parseTasks(TASKS);
	const closed = parseTasks('- [x] 1. A');
	assert.deepStrictEqual(
		[harnessPhase(undefined, false), harnessPhase(open, false), harnessPhase(closed, false), harnessPhase(closed, true), harnessPhase(open, true)],
		['spec', 'build', 'validate', 'done', 'build'],
	);
});

test('sanitizeDetail redacts secrets and truncates', () => {
	assert.strictEqual(sanitizeDetail('curl -H "token: abc123" x'), 'curl -H "token=[redacted] x');
	assert.strictEqual(sanitizeDetail('x'.repeat(500)).length, 301);
});

test('appendTrace writes JSON lines and ignores unsafe session ids', async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shilo-trace-'));
	const now = () => new Date('2026-01-01T00:00:00.000Z');
	await appendTrace(root, 'abc123', { stage: 'tool', name: 'read_file', ok: true }, now);
	await appendTrace(root, '../evil', { stage: 'tool', name: 'x' }, now);
	assert.deepStrictEqual(fs.readdirSync(path.join(root, '.shilo', 'traces')), ['abc123.jsonl']);
	assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(root, '.shilo', 'traces', 'abc123.jsonl'), 'utf8')), { t: '2026-01-01T00:00:00.000Z', stage: 'tool', name: 'read_file', ok: true });
});
