/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/
// Turns what the agent loop does (tool calls, plan, usage, end of turn) into cockpit events.
// Pure: no `vscode`, the clock and the sink are injected. The same events feed the side panel
// and, later, the mobile gateway.
import { PHASES, PROTOCOL_VERSION } from "./events.js";
/** Tool name → cockpit kind; tools that are not reads, searches, edits or commands are not shown as steps. */
const KIND_OF_TOOL = {
    read_file: 'read', read_document: 'read', list_dir: 'search', find_files: 'search', search: 'search', graph_query: 'search',
    search_conversations: 'search', db_query: 'search', task: 'search',
    edit_file: 'edit', write_file: 'edit', create_document: 'edit', run_command: 'command',
};
const MAX_HUNK_LINES = 400;
const MAX_TARGET = 200;
const MAX_INSIGHT = 280;
/** The final answer is shown in full in the cockpit (questions, plan, report): only a runaway reply is cut. */
const MAX_SUMMARY = 20_000;
export function toolKind(name) {
    return KIND_OF_TOOL[name];
}
/** Commands that check the work: tests, type checks, linters, builds, route lists. */
const VERIFY_COMMAND = /\b(?:test|tests|phpunit|pest|vitest|jest|mocha|pytest|tsc|types?:check|typecheck|lint|eslint|oxlint|stylelint|phpstan|psalm|pint\s+--test|route:list|build|check|verify|php\d*\s+-l)\b/;
/** Commands that only read (listing, grep, git status/log/diff…): exploration. */
const READ_COMMAND = /^\s*(?:cd\s+\S+\s*&&\s*)?(?:ls|cat|head|tail|sed\s+-n|grep|rg|find|tree|wc|pwd|echo|printf|stat|which|git\s+(?:status|log|show|diff|ls-files|grep|blame|rev-parse))\b/;
/** The phase a tool call belongs to, before taking the current phase into account. */
export function toolPhase(kind, command = '') {
    if (kind === 'edit') {
        return 'edit';
    }
    if (kind !== 'command') {
        return 'explore';
    }
    if (VERIFY_COMMAND.test(command)) {
        return 'verify';
    }
    // Reading commands explore; the others (make:model, composer require, npm install…) change the project.
    return READ_COMMAND.test(command) ? 'explore' : 'edit';
}
function text(value) {
    return typeof value === 'string' ? value : '';
}
/** What the tool acts on: a path, a pattern, a command. */
export function toolTarget(name, args) {
    const list = (value) => Array.isArray(value) ? value.filter((v) => typeof v === 'string').join(' · ') : '';
    const value = text(args.path) || text(args.pattern) || text(args.command) || list(args.paths) || list(args.patterns) || list(args.queries) || text(args.query) || text(args.sql) || text(args.task) || name;
    return value.replace(/\s+/g, ' ').trim().slice(0, MAX_TARGET);
}
function baseName(path) {
    return path.slice(path.lastIndexOf('/') + 1);
}
/** « Shilo lit KYCVerification.tsx » — one short sentence in the present. */
export function statusFor(kind, target) {
    switch (kind) {
        case 'read': return `Shilo lit ${baseName(target)}`;
        case 'search': return `Shilo cherche ${target.length > 40 ? `${target.slice(0, 39)}…` : target}`;
        case 'edit': return `Shilo modifie ${baseName(target)}`;
        case 'command': return `Shilo exécute ${target.length > 40 ? `${target.slice(0, 39)}…` : target}`;
    }
}
/** The first two sentences of what the agent says before acting: its observation at this step. */
export function insightOf(reply) {
    const clean = reply.replace(/```[\s\S]*?```/g, ' ').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();
    if (clean.length < 12) {
        return undefined;
    }
    const sentences = clean.match(/(?:[^.!?…]|[.!?…](?!\s|$))+(?:[.!?…]+(?=\s|$)|$)/g) ?? [clean];
    let text = sentences[0].trim();
    if (sentences[1] && `${text} ${sentences[1].trim()}`.length <= MAX_INSIGHT) {
        text = `${text} ${sentences[1].trim()}`;
    }
    return text.length > MAX_INSIGHT ? `${text.slice(0, MAX_INSIGHT - 1).trimEnd()}…` : text;
}
export function planFromAgent(steps) {
    return steps.map((entry, index) => ({ id: `s${index + 1}`, label: entry.step, status: entry.status === 'completed' ? 'done' : entry.status === 'in_progress' ? 'doing' : 'todo' }));
}
export class MissionEmitter {
    seq = 0;
    phase;
    doneOnce = new Set();
    tools = new Map();
    /** Files the agent read or changed: an observation that names one of them links to it. */
    known = new Set();
    lastInsight = '';
    hunks = new Map();
    hunkCount = 0;
    added = 0;
    removed = 0;
    files = new Set();
    startedAt = 0;
    finished = false;
    missionId;
    sink;
    now;
    constructor(sink, now = Date.now, id) {
        this.sink = sink;
        this.now = now;
        this.missionId = id ?? `m_${this.now().toString(36)}`;
    }
    emit(type, payload) {
        const event = { v: PROTOCOL_VERSION, id: `evt_${this.seq.toString().padStart(4, '0')}`, missionId: this.missionId, seq: this.seq++, ts: new Date(this.now()).toISOString(), type, payload };
        this.sink(event);
    }
    start(info) {
        this.startedAt = this.now();
        this.emit('mission.started', { title: '', prompt: info.prompt.slice(0, 4000), repo: info.repo, branch: info.branch, attachments: info.attachments });
    }
    /**
     * Moves the mission forward to `phase`, in the fixed order Explorer → Plan → Modifier → Vérifier:
     * the current phase is closed and the ones jumped over are marked skipped. Never goes back.
     * Returns the phase the mission is in afterwards.
     */
    enter(phase) {
        const order = PHASES.indexOf(phase);
        const from = this.phase === undefined ? -1 : PHASES.indexOf(this.phase);
        if (from >= order) {
            return this.phase;
        }
        if (this.phase !== undefined) {
            this.emit('phase.changed', { phase: this.phase, status: 'done' });
            this.doneOnce.add(this.phase);
        }
        for (let i = from + 1; i < order; i++) {
            this.emit('phase.changed', { phase: PHASES[i], status: 'skipped' });
        }
        this.phase = phase;
        this.emit('phase.changed', { phase, status: 'active' });
        return phase;
    }
    plan(steps) {
        this.enter('plan');
        this.emit('plan.updated', { steps: planFromAgent(steps) });
    }
    /** The agent said something before calling tools: that is its observation at this step, whatever the phase. */
    assistantText(reply, upcoming = []) {
        const insight = insightOf(reply);
        if (!insight || insight === this.lastInsight) {
            return;
        }
        this.lastInsight = insight;
        const mentioned = [...this.known, ...upcoming].filter(path => insight.includes(path) || insight.includes(baseName(path)));
        this.emit('insight', { text: insight, refs: [...new Set(mentioned)] });
    }
    toolStarted(toolId, name, args) {
        const kind = toolKind(name);
        if (!kind) {
            return;
        }
        const target = toolTarget(name, args);
        // A tool belongs to the phase the mission is in: a read during the checks is part of the checks.
        const phase = this.enter(toolPhase(kind, name === 'run_command' ? text(args.command) : ''));
        this.tools.set(toolId, { kind, target, startedAt: this.now(), args });
        if (kind === 'read' || kind === 'edit') {
            this.known.add(target);
        }
        this.emit('tool.started', { toolId, kind, target, phase });
        this.emit('status', { text: statusFor(kind, target) });
    }
    /** `startLine`: line of the change in the file after the edit, when known (diff gutter). */
    toolFinished(toolId, ok, label, startLine) {
        const tool = this.tools.get(toolId);
        if (!tool) {
            return;
        }
        this.tools.delete(toolId);
        this.emit('tool.finished', { toolId, status: ok ? 'ok' : 'failed', durationMs: Math.max(0, this.now() - tool.startedAt), ...(ok ? { summary: label } : { error: label }) });
        if (ok && tool.kind === 'edit') {
            this.diff(tool.target, tool.args, startLine ?? 1);
        }
        if (ok && tool.kind === 'command') {
            this.emit('check.result', { name: tool.target, status: 'pass', durationMs: Math.max(0, this.now() - tool.startedAt), detail: label || undefined });
        }
        else if (!ok && tool.kind === 'command') {
            this.emit('check.result', { name: tool.target, status: 'fail', durationMs: Math.max(0, this.now() - tool.startedAt), detail: label || undefined });
        }
    }
    diff(path, args, startLine) {
        const oldText = typeof args.old_string === 'string' ? args.old_string : undefined;
        const newText = typeof args.new_string === 'string' ? args.new_string : typeof args.content === 'string' ? args.content : '';
        const lines = [];
        let n = startLine;
        for (const line of (oldText ?? '').split('\n')) {
            if (oldText !== undefined && lines.length < MAX_HUNK_LINES) {
                lines.push({ op: '-', n: n++, text: line });
                this.removed++;
            }
        }
        n = startLine;
        for (const line of newText.split('\n')) {
            if (lines.length < MAX_HUNK_LINES) {
                lines.push({ op: '+', n: n++, text: line });
                this.added++;
            }
        }
        const hunkId = `h${++this.hunkCount}`;
        this.hunks.set(`${path}\0${hunkId}`, { path, hunkId, oldText, newText });
        this.files.add(path);
        this.emit('diff.chunk', { path, hunkId, header: `@@ ${baseName(path)} @@`, lines, final: true });
    }
    hunk(path, hunkId) {
        return this.hunks.get(`${path}\0${hunkId}`);
    }
    hunksOf(path) {
        return [...this.hunks.values()].filter(record => record.path === path);
    }
    status(textValue) {
        this.emit('status', { text: textValue });
    }
    usage(tokens, contextPct) {
        this.emit('usage', { tokens, contextPct: Math.max(0, Math.min(100, Math.round(contextPct))) });
    }
    check(name, status, detail) {
        this.emit('check.result', { name, status, ...(detail ? { detail } : {}) });
    }
    /** End of the mission. Phases left open are closed; running tools are marked by the reducer. */
    finish(result, summary) {
        if (this.finished) {
            return;
        }
        this.finished = true;
        if (this.phase !== undefined && !this.doneOnce.has(this.phase) && result === 'success') {
            this.emit('phase.changed', { phase: this.phase, status: 'done' });
        }
        this.emit('mission.finished', { result, summary: summary.trim().slice(0, MAX_SUMMARY), stats: { files: this.files.size, added: this.added, removed: this.removed, durationMs: Math.max(0, this.now() - this.startedAt) } });
    }
    get isFinished() {
        return this.finished;
    }
}
