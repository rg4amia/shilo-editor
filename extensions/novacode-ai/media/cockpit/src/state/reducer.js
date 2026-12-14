/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/
// Pure reducer of the mission cockpit: events in, state out. No clock, no I/O, no `vscode`:
// every time comes from the event timestamps, so replaying a jsonl gives the same state.
import { PHASES } from "../protocol/events.js";
/** A failure followed by a success on the same target within this delay is an auto-repair. */
export const REPAIR_WINDOW_MS = 60_000;
const PENDING = { status: 'pending' };
export function initialState() {
    return {
        missionId: undefined, status: 'idle', title: '', prompt: '', repo: '', branch: '', attachments: [],
        startedAtMs: 0, elapsedMs: 0, explicitPhases: false,
        phases: { explore: PENDING, plan: PENDING, edit: PENDING, verify: PENDING },
        plan: [], tools: [], repairs: [], insights: [], diffs: [], checks: [], statusText: '',
        usage: { tokens: 0, contextPct: 0 }, timeline: [], pr: undefined, finish: undefined, lastSeq: -1,
    };
}
/** The phase the mission is in: the active one, else the last one finished. */
export function currentPhase(state) {
    const active = PHASES.filter(phase => state.phases[phase].status === 'active');
    if (active.length) {
        return active[active.length - 1];
    }
    return [...PHASES].reverse().find(phase => state.phases[phase].status === 'done') ?? 'explore';
}
/** Phase of a tool when no phase.changed says otherwise: read / search → explore, edit → edit, command → verify. */
export function phaseOfTool(kind) {
    return kind === 'edit' ? 'edit' : kind === 'command' ? 'verify' : 'explore';
}
/** « Ajouter le dropzone au modal… » → short mission title (≤ 60 characters). */
export function missionTitle(title, prompt) {
    const text = (title.trim() || prompt.trim()).replace(/\s+/g, ' ');
    return text.length <= 60 ? text : `${text.slice(0, 59).trimEnd()}…`;
}
export function isLocal(action) {
    return action.type.startsWith('local.');
}
function setPhases(state, change) {
    const phases = { ...state.phases };
    change(phases);
    return { ...state, phases };
}
/** Marks `phase` active and, in derived mode, the earlier ones done. */
function activate(state, phase, t) {
    const index = PHASES.indexOf(phase);
    return setPhases(state, phases => {
        PHASES.forEach((name, i) => {
            const current = phases[name];
            if (i < index && current.status !== 'done' && (current.status === 'active' || hasActivity(state, name))) {
                phases[name] = { status: 'done', startedAt: current.startedAt ?? t, endedAt: t };
            }
        });
        const target = phases[phase];
        if (target.status !== 'active') {
            phases[phase] = { status: 'active', startedAt: target.startedAt ?? t };
        }
    });
}
function hasActivity(state, phase) {
    return phase === 'plan' ? state.plan.length > 0 : state.tools.some(tool => tool.phase === phase);
}
function countDiff(lines) {
    let added = 0, removed = 0;
    for (const line of lines) {
        if (line.op === '+') {
            added++;
        }
        else if (line.op === '-') {
            removed++;
        }
    }
    return { added, removed };
}
/** +N −N of a file, over its hunks that were not rejected. */
export function diffStats(diff) {
    let added = 0, removed = 0;
    for (const hunk of diff.hunks) {
        if (hunk.decision !== 'rejected') {
            const counts = countDiff(hunk.lines);
            added += counts.added;
            removed += counts.removed;
        }
    }
    return { added, removed };
}
/** True while a diff chunk is still being streamed (drives the blinking cursor). */
export function isStreamingDiff(state) {
    return state.status === 'running' && state.diffs.some(diff => diff.hunks.some(hunk => !hunk.final));
}
/** Distinct files touched by an edit or a diff. */
export function changedFiles(state) {
    const files = new Set(state.diffs.map(diff => diff.path));
    state.tools.filter(tool => tool.kind === 'edit' && tool.status !== 'failed').forEach(tool => files.add(tool.target));
    return [...files];
}
function applyLocal(state, action) {
    if (action.type === 'local.acceptAll') {
        return { ...state, diffs: state.diffs.map(diff => ({ ...diff, hunks: diff.hunks.map(hunk => hunk.decision === 'pending' ? { ...hunk, decision: 'accepted' } : hunk) })) };
    }
    return {
        ...state,
        diffs: state.diffs.map(diff => diff.path !== action.path ? diff : { ...diff, hunks: diff.hunks.map(hunk => hunk.hunkId === action.hunkId ? { ...hunk, decision: action.decision } : hunk) }),
    };
}
function tick(state, event, t, extra) {
    return { ...state, timeline: [...state.timeline, { seq: event.seq, t, type: event.type, ...extra }] };
}
/** Pure reducer: the same events always give the same state. */
export function reduce(state, action) {
    if (isLocal(action)) {
        return applyLocal(state, action);
    }
    const event = action;
    if (event.type === 'mission.started') {
        const p = event.payload;
        const startedAtMs = Date.parse(event.ts);
        return tick({
            ...initialState(), missionId: event.missionId, status: 'running', title: missionTitle(p.title, p.prompt), prompt: p.prompt, repo: p.repo, branch: p.branch,
            attachments: p.attachments, startedAtMs, lastSeq: event.seq,
        }, event, 0, { label: 'Mission démarrée' });
    }
    // Events of another mission, duplicates and out-of-order events are ignored.
    if (event.missionId !== state.missionId || event.seq <= state.lastSeq) {
        return state;
    }
    const t = Math.max(0, Date.parse(event.ts) - state.startedAtMs);
    const base = { ...state, lastSeq: event.seq, elapsedMs: Math.max(state.elapsedMs, t) };
    switch (event.type) {
        case 'phase.changed': {
            const { phase, status } = event.payload;
            let next = { ...base, explicitPhases: true };
            if (status === 'active') {
                next = setPhases(next, phases => {
                    phases[phase] = { status: 'active', startedAt: phases[phase].startedAt ?? t };
                });
            }
            else if (status === 'skipped') {
                next = setPhases(next, phases => {
                    phases[phase] = { status: 'skipped' };
                });
            }
            else {
                next = setPhases(next, phases => {
                    phases[phase] = { status: 'done', startedAt: phases[phase].startedAt ?? t, endedAt: t };
                });
            }
            return tick(next, event, t, { label: `${phase} ${status}` });
        }
        case 'plan.updated': {
            let next = { ...base, plan: event.payload.steps };
            if (!next.explicitPhases && next.phases.plan.status === 'pending' && next.phases.edit.status === 'pending' && next.phases.verify.status === 'pending') {
                next = activate(next, 'plan', t);
            }
            return tick(next, event, t, { label: 'Plan mis à jour' });
        }
        case 'tool.started': {
            const p = event.payload;
            const phase = p.phase ?? phaseOfTool(p.kind);
            const record = { toolId: p.toolId, kind: p.kind, target: p.target, phase, status: 'running', startedAt: t };
            let next = { ...base, tools: [...base.tools.filter(tool => tool.toolId !== p.toolId), record] };
            if (!next.explicitPhases) {
                next = activate(next, phase, t);
            }
            return tick(next, event, t, { kind: p.kind, label: p.target });
        }
        case 'tool.finished': {
            const p = event.payload;
            const current = base.tools.find(tool => tool.toolId === p.toolId);
            if (!current) {
                return base;
            }
            const finished = { ...current, status: p.status, finishedAt: t, durationMs: p.durationMs, summary: p.summary, error: p.error };
            let tools = base.tools.map(tool => tool.toolId === p.toolId ? finished : tool);
            let repairs = base.repairs;
            if (p.status === 'ok') {
                // A failure on the same target within the window, not yet repaired, is now an auto-repair.
                const failed = [...tools].reverse().find(tool => tool.toolId !== p.toolId && tool.status === 'failed' && tool.kind === current.kind && tool.target === current.target
                    && tool.finishedAt !== undefined && t - tool.finishedAt <= REPAIR_WINDOW_MS);
                if (failed) {
                    tools = tools.map(tool => tool.toolId === failed.toolId ? { ...tool, status: 'repaired', repairedBy: p.toolId } : tool);
                    repairs = [...repairs, { target: current.target, kind: current.kind, failedToolId: failed.toolId, fixedToolId: p.toolId, reason: failed.error ?? failed.summary ?? 'échec' }];
                }
            }
            return tick({ ...base, tools, repairs }, event, t, { kind: current.kind, failed: p.status === 'failed', label: p.summary ?? current.target });
        }
        case 'insight':
            return tick({ ...base, insights: [...base.insights, { text: event.payload.text, refs: event.payload.refs, phase: currentPhase(base), t }] }, event, t, { label: event.payload.text });
        case 'diff.chunk': {
            const p = event.payload;
            const hunk = (previous) => ({
                hunkId: p.hunkId, header: p.header || previous?.header || '', lines: [...(previous?.lines ?? []), ...p.lines], final: p.final, decision: previous?.decision ?? 'pending',
            });
            const file = base.diffs.find(diff => diff.path === p.path);
            const diffs = file
                ? base.diffs.map(diff => diff.path !== p.path ? diff : {
                    ...diff,
                    hunks: diff.hunks.some(h => h.hunkId === p.hunkId) ? diff.hunks.map(h => h.hunkId === p.hunkId ? hunk(h) : h) : [...diff.hunks, hunk()],
                })
                : [...base.diffs, { path: p.path, hunks: [hunk()] }];
            let next = { ...base, diffs };
            if (!next.explicitPhases) {
                next = activate(next, 'edit', t);
            }
            return tick(next, event, t, { kind: 'edit', label: p.path });
        }
        case 'status':
            return { ...base, statusText: event.payload.text };
        case 'check.result': {
            const p = event.payload;
            const checks = [...base.checks.filter(check => check.name !== p.name), { name: p.name, status: p.status, durationMs: p.durationMs, detail: p.detail }];
            return tick({ ...base, checks }, event, t, { failed: p.status === 'fail', label: p.name });
        }
        case 'usage':
            return { ...base, usage: { tokens: event.payload.tokens, contextPct: event.payload.contextPct } };
        case 'mission.finished': {
            const p = event.payload;
            let next = { ...base, status: p.result, finish: p, statusText: '' };
            next = {
                ...next,
                tools: next.tools.map(tool => tool.status === 'running' ? { ...tool, status: 'cancelled' } : tool),
                diffs: next.diffs.map(diff => ({ ...diff, hunks: diff.hunks.map(hunk => ({ ...hunk, final: true })) })),
            };
            if (p.result === 'success') {
                next = setPhases(next, phases => {
                    PHASES.forEach(name => {
                        phases[name] = { status: 'done', startedAt: phases[name].startedAt ?? t, endedAt: phases[name].endedAt ?? t };
                    });
                });
            }
            return tick(next, event, t, { failed: p.result === 'failed', label: p.summary });
        }
        case 'pr.opened':
            return tick({ ...base, pr: { number: event.payload.number, url: event.payload.url, branch: event.payload.branch } }, event, t, { label: `PR #${event.payload.number}` });
    }
}
export function reduceAll(events, from = initialState()) {
    return events.reduce(reduce, from);
}
export function phaseMeta(state, phase) {
    const tools = state.tools.filter(tool => tool.phase === phase);
    const info = state.phases[phase];
    const end = info.endedAt ?? (info.status === 'active' ? state.elapsedMs : undefined);
    return {
        durationMs: info.startedAt !== undefined && end !== undefined ? end - info.startedAt : undefined,
        reads: tools.filter(tool => tool.kind === 'read').length,
        searches: tools.filter(tool => tool.kind === 'search').length,
        edits: tools.filter(tool => tool.kind === 'edit').length,
        commands: tools.filter(tool => tool.kind === 'command').length,
    };
}
/** « 1 / 3 » of the plan; only plan.updated feeds it. */
export function planProgress(state) {
    return { done: state.plan.filter(step => step.status === 'done').length, total: state.plan.length };
}
/** Number of phases done, for « 4 / 4 ». */
export function phasesDone(state) {
    return PHASES.filter(phase => state.phases[phase].status === 'done' || state.phases[phase].status === 'skipped').length;
}
export function totalDiffStats(state) {
    return state.diffs.reduce((sum, diff) => {
        const stats = diffStats(diff);
        return { added: sum.added + stats.added, removed: sum.removed + stats.removed };
    }, { added: 0, removed: 0 });
}
