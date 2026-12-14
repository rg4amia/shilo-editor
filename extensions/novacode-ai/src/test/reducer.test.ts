/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { CockpitEvent, EventPayloads, EventType } from '../protocol/events.ts';
import { PHASES, isCockpitEvent, parseEventLines } from '../protocol/events.ts';
import { MissionEmitter, toolPhase } from '../protocol/bridge.ts';
import { initialState, missionTitle, phaseMeta, planProgress, reduce, reduceAll, totalDiffStats, changedFiles, isStreamingDiff } from '../state/reducer.ts';
import { buildGraph, inspectNode, typeErrorCount } from '../state/graph.ts';

const T0 = Date.parse('2026-12-12T09:00:00.000Z');
let seq = 0;
function ev<T extends EventType>(t: number, type: T, payload: EventPayloads[T], missionId = 'm1'): CockpitEvent {
	return { v: 1, id: `evt_${seq}`, missionId, seq: seq++, ts: new Date(T0 + t * 1000).toISOString(), type, payload } as CockpitEvent;
}
const start = (): CockpitEvent => { seq = 0; return ev(0, 'mission.started', { title: 'Mission', prompt: 'p', repo: 'r', branch: 'b', attachments: [] }); };
const fixture = () => parseEventLines(readFileSync('fixtures/dropzone-mission.jsonl', 'utf8'));

test('the fixture is a valid event stream and every line passes the guard', () => {
	const { events, invalid } = fixture();
	assert.deepStrictEqual(invalid, []);
	assert.strictEqual(events.length, 54);
	assert.ok(events.every(isCockpitEvent));
});

test('guard rejects wrong version, unknown type and bad payload', () => {
	const good = start();
	assert.strictEqual(isCockpitEvent(good), true);
	assert.strictEqual(isCockpitEvent({ ...good, v: 2 }), false);
	assert.strictEqual(isCockpitEvent({ ...good, type: 'nope' }), false);
	assert.strictEqual(isCockpitEvent({ ...good, payload: { title: 1 } }), false);
	assert.strictEqual(isCockpitEvent(null), false);
});

test('full mission sequence (fixture): phases, plan, repair, diff, checks, finish', () => {
	const state = reduceAll(fixture().events);
	assert.deepStrictEqual({
		status: state.status,
		title: state.title,
		phases: Object.values(state.phases).map(p => p.status),
		plan: planProgress(state),
		repairs: state.repairs.length,
		diff: totalDiffStats(state),
		files: changedFiles(state),
		checks: state.checks.map(c => c.status),
		usage: state.usage,
		explore: { reads: phaseMeta(state, 'explore').reads, searches: phaseMeta(state, 'explore').searches },
		streaming: isStreamingDiff(state),
		statusText: state.statusText,
		hunks: state.diffs[0].hunks.map(h => [h.hunkId, h.final, h.decision]),
	}, {
		status: 'success',
		title: "Ajouter le dropzone au modal Dossier chef d'agence",
		phases: ['done', 'done', 'done', 'done'],
		plan: { done: 3, total: 3 },
		repairs: 1,
		diff: { added: 38, removed: 12 },
		files: ['src/components/agence/DossierChefAgenceModal.tsx'],
		checks: ['pass', 'pass', 'pass', 'warn'],
		usage: { tokens: 33400, contextPct: 17 },
		explore: { reads: 4, searches: 3 },
		streaming: false,
		statusText: '',
		hunks: [['h1', true, 'pending'], ['h2', true, 'pending'], ['h3', true, 'pending']],
	});
});

test('mid-mission snapshot (01:42): edit active, plan 1/3, cursor streaming, repair banner', () => {
	const events = fixture().events.filter(e => Date.parse(e.ts) - T0 <= 102_000);
	const state = reduceAll(events);
	assert.deepStrictEqual({
		status: state.status,
		phases: Object.values(state.phases).map(p => p.status),
		plan: planProgress(state),
		repairs: state.repairs.map(r => [r.target, r.reason]),
		streaming: isStreamingDiff(state),
		edit: totalDiffStats(state),
	}, {
		status: 'running',
		phases: ['done', 'done', 'active', 'pending'],
		plan: { done: 1, total: 3 },
		repairs: [['src/components/agence/DossierChefAgenceModal.tsx', 'Patch rejeté : le contexte ne correspond plus']],
		streaming: true,
		edit: { added: 20 + 1, removed: 10 + 1 },
	});
});

test('auto-repair: failure then success on the same target within 60 s is amber, not red', () => {
	const events = [
		start(),
		ev(1, 'tool.started', { toolId: 'a', kind: 'edit', target: 'x.ts' }),
		ev(2, 'tool.finished', { toolId: 'a', status: 'failed', durationMs: 1000, error: 'boom' }),
		ev(3, 'tool.started', { toolId: 'b', kind: 'edit', target: 'x.ts' }),
		ev(30, 'tool.finished', { toolId: 'b', status: 'ok', durationMs: 1000 }),
	];
	const state = reduceAll(events);
	assert.deepStrictEqual(state.tools.map(t => [t.toolId, t.status, t.repairedBy]), [['a', 'repaired', 'b'], ['b', 'ok', undefined]]);
	assert.strictEqual(state.repairs.length, 1);
});

test('no auto-repair after 60 s, on another target, or on another kind', () => {
	const run = (target: string, kind: 'edit' | 'read', delay: number) => reduceAll([
		start(),
		ev(1, 'tool.started', { toolId: 'a', kind: 'edit', target: 'x.ts' }),
		ev(2, 'tool.finished', { toolId: 'a', status: 'failed', durationMs: 1000, error: 'boom' }),
		ev(2 + delay - 1, 'tool.started', { toolId: 'b', kind, target }),
		ev(2 + delay, 'tool.finished', { toolId: 'b', status: 'ok', durationMs: 1000 }),
	]);
	assert.deepStrictEqual([run('x.ts', 'edit', 61).repairs.length, run('y.ts', 'edit', 5).repairs.length, run('x.ts', 'read', 5).repairs.length, run('x.ts', 'edit', 60).repairs.length], [0, 0, 0, 1]);
	assert.strictEqual(run('x.ts', 'edit', 61).tools[0].status, 'failed');
});

test('without phase.changed, the phase is derived from the tool kind', () => {
	const state = reduceAll([
		start(),
		ev(1, 'tool.started', { toolId: '1', kind: 'read', target: 'a.ts' }),
		ev(2, 'tool.started', { toolId: '2', kind: 'search', target: 'q' }),
		ev(3, 'tool.started', { toolId: '3', kind: 'edit', target: 'a.ts' }),
	]);
	assert.deepStrictEqual(Object.values(state.phases).map(p => p.status), ['done', 'pending', 'active', 'pending']);
	const verify = reduce(state, ev(4, 'tool.started', { toolId: '4', kind: 'command', target: 'tsc' }));
	assert.deepStrictEqual(Object.values(verify.phases).map(p => p.status), ['done', 'pending', 'done', 'active']);
	assert.deepStrictEqual(verify.tools.map(t => t.phase), ['explore', 'explore', 'edit', 'verify']);
});

test('plan counter only comes from plan.updated', () => {
	const state = reduceAll([
		start(),
		ev(1, 'plan.updated', { steps: [{ id: '1', label: 'a', status: 'done' }, { id: '2', label: 'b', status: 'doing' }, { id: '3', label: 'c', status: 'todo' }] }),
		ev(2, 'tool.started', { toolId: 't', kind: 'edit', target: 'f' }),
		ev(3, 'tool.finished', { toolId: 't', status: 'ok', durationMs: 1 }),
	]);
	assert.deepStrictEqual(planProgress(state), { done: 1, total: 3 });
});

test('stopped mission: running tools are cancelled, phases stay as they were, status text cleared', () => {
	const state = reduceAll([
		start(),
		ev(1, 'phase.changed', { phase: 'explore', status: 'active' }),
		ev(2, 'tool.started', { toolId: 'a', kind: 'read', target: 'a.ts' }),
		ev(3, 'status', { text: 'Shilo lit' }),
		ev(4, 'mission.finished', { result: 'stopped', summary: 'Arrêtée', stats: { files: 0, added: 0, removed: 0, durationMs: 4000 } }),
	]);
	assert.deepStrictEqual({ status: state.status, tool: state.tools[0].status, phases: Object.values(state.phases).map(p => p.status), text: state.statusText, elapsed: state.elapsedMs }, {
		status: 'stopped', tool: 'cancelled', phases: ['active', 'pending', 'pending', 'pending'], text: '', elapsed: 4000,
	});
});

test('duplicates, old seq and foreign missions are ignored; a new mission resets', () => {
	const s0 = reduce(initialState(), start());
	const e = ev(1, 'status', { text: 'un' });
	const s1 = reduce(s0, e);
	assert.strictEqual(reduce(s1, e), s1);
	assert.strictEqual(reduce(s1, ev(2, 'status', { text: 'autre' }, 'other')), s1);
	const s2 = reduce(s1, { ...ev(0, 'mission.started', { title: 'Nouvelle', prompt: '', repo: '', branch: '', attachments: [] }, 'm2'), seq: 0 });
	assert.deepStrictEqual([s2.missionId, s2.title, s2.statusText], ['m2', 'Nouvelle', '']);
});

test('diff chunks merge by hunk; local accept / reject only touch decisions', () => {
	const line = (n: number, op: '+' | '-') => ({ op, n, text: `l${n}` });
	let state = reduceAll([
		start(),
		ev(1, 'diff.chunk', { path: 'a.ts', hunkId: 'h', header: '@@', lines: [line(1, '+')], final: false }),
	]);
	assert.strictEqual(isStreamingDiff(state), true);
	state = reduce(state, ev(2, 'diff.chunk', { path: 'a.ts', hunkId: 'h', header: '@@', lines: [line(2, '-')], final: true }));
	state = reduce(state, ev(3, 'diff.chunk', { path: 'a.ts', hunkId: 'k', header: '@@', lines: [line(9, '+')], final: true }));
	assert.deepStrictEqual([state.diffs[0].hunks.map(h => h.lines.length), isStreamingDiff(state)], [[2, 1], false]);
	state = reduce(state, { type: 'local.hunk', path: 'a.ts', hunkId: 'k', decision: 'rejected' });
	assert.deepStrictEqual(totalDiffStats(state), { added: 1, removed: 1 });
	state = reduce(state, { type: 'local.acceptAll' });
	assert.deepStrictEqual(state.diffs[0].hunks.map(h => h.decision), ['accepted', 'rejected']);
});

test('mission title is cut at 60 characters', () => {
	assert.strictEqual(missionTitle('', 'a'.repeat(100)).length, 60);
	assert.strictEqual(missionTitle('Court', 'long'), 'Court');
});

test('graph: center is the most modified file; layout is stable as nodes appear', () => {
	const events = fixture().events;
	const half = buildGraph(reduceAll(events.slice(0, 20)));
	const full = buildGraph(reduceAll(events));
	assert.deepStrictEqual(full.nodes.map(n => [n.label, n.kind, n.caption]), [
		['DossierChefAgenceModal.tsx', 'modified', ''],
		['CreationStagiaire.tsx', 'read', 'modèle copié'],
		['KYCVerification.tsx', 'read', 'style de référence'],
		['Inscription.tsx', 'read', 'consulté'],
		['react-dropzone', 'package', 'dépendance'],
		['tsc --noEmit', 'command', 'réussi'],
	]);
	assert.strictEqual(full.edges.filter(e => e.passive).length, 1);
	assert.ok(half.nodes.length < full.nodes.length);
	assert.deepStrictEqual(buildGraph(reduceAll(events)), full);
});

test('graph inspector: edits, repairs and type errors', () => {
	const state = reduceAll(fixture().events);
	assert.deepStrictEqual(inspectNode(state, 'src/components/agence/DossierChefAgenceModal.tsx'), { edits: 3, repairs: 1, typeErrors: 0, added: 38, removed: 12 });
	assert.strictEqual(typeErrorCount(initialState()), undefined);
});

test('bridge: agent calls become a valid, monotonic event stream that the reducer understands', async () => {
	const { MissionEmitter, insightOf, toolTarget } = await import('../protocol/bridge.ts');
	const out: CockpitEvent[] = [];
	let clock = Date.parse('2026-12-12T10:00:00.000Z');
	const m = new MissionEmitter(e => out.push(e), () => clock += 1000, 'm_test');
	m.start({ prompt: 'Ajouter un bouton', repo: 'r', branch: 'main', attachments: [] });
	m.assistantText('Le composant existe déjà dans Button.tsx. Je vais le réutiliser.', ['src/Button.tsx']);
	m.toolStarted('1', 'read_file', { path: 'src/Button.tsx' });
	m.toolFinished('1', true, 'lu');
	m.plan([{ step: 'Lire', status: 'completed' }, { step: 'Modifier', status: 'in_progress' }]);
	m.toolStarted('2', 'edit_file', { path: 'src/Button.tsx', old_string: 'a\nb', new_string: 'c' });
	m.toolFinished('2', false, 'Patch rejeté');
	m.toolStarted('3', 'edit_file', { path: 'src/Button.tsx', old_string: 'a\nb', new_string: 'c' });
	m.toolFinished('3', true, 'ok', 12);
	m.toolStarted('4', 'remember', { fact: 'x' }); // not a step: ignored
	m.toolStarted('5', 'run_command', { command: 'tsc --noEmit' });
	m.toolFinished('5', true, '0 erreur');
	m.finish('success', 'Terminé.');
	m.finish('failed', 'ignoré');
	assert.ok(out.every(isCockpitEvent));
	assert.deepStrictEqual(out.map(e => e.seq), out.map((_, i) => i));
	const state = reduceAll(out);
	assert.deepStrictEqual({
		status: state.status, phases: Object.values(state.phases).map(p => p.status), plan: planProgress(state), repairs: state.repairs.length,
		diff: totalDiffStats(state), startLine: state.diffs[0].hunks[0].lines[0].n, checks: state.checks.map(c => [c.name, c.status]), insight: state.insights[0].text, tools: state.tools.length,
	}, {
		status: 'success', phases: ['done', 'done', 'done', 'done'], plan: { done: 1, total: 2 }, repairs: 1, diff: { added: 1, removed: 2 }, startLine: 12,
		checks: [['tsc --noEmit', 'pass']], insight: 'Le composant existe déjà dans Button.tsx. Je vais le réutiliser.', tools: 4,
	});
	assert.deepStrictEqual(m.hunk('src/Button.tsx', 'h1'), { path: 'src/Button.tsx', hunkId: 'h1', oldText: 'a\nb', newText: 'c' });
	assert.strictEqual(insightOf('ok'), undefined);
	assert.strictEqual(toolTarget('search', { pattern: 'useDropzone', path: 'src' }), 'src');
});

test('phases follow the fixed order: jumped phases are skipped, a later read stays in the current phase', () => {
	const events: CockpitEvent[] = [];
	const m = new MissionEmitter(event => events.push(event), () => 0);
	m.start({ prompt: 'p', repo: 'r', branch: 'b', attachments: [] });
	m.toolStarted('1', 'read_file', { path: 'a.ts' });
	m.toolStarted('2', 'run_command', { command: 'git status --short' });
	m.toolStarted('3', 'run_command', { command: 'php artisan test --compact' });
	m.toolStarted('4', 'read_file', { path: 'b.ts' });
	const state = reduceAll(events);
	assert.deepStrictEqual({ phases: PHASES.map(p => state.phases[p].status), tools: state.tools.map(t => t.phase) }, { phases: ['done', 'skipped', 'skipped', 'active'], tools: ['explore', 'explore', 'verify', 'verify'] });
});

test('a command that changes the project belongs to Modifier, a check to Vérifier', () => {
	assert.deepStrictEqual(['php84 artisan make:model Bed -m', 'composer require spatie/laravel-permission', 'npm run types:check', 'php85 -l app/Models/Bed.php', 'ls app/Models'].map(c => toolPhase('command', c)), ['edit', 'edit', 'verify', 'verify', 'explore']);
});
