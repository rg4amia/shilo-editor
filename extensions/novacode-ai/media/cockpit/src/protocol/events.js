/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/
// Event contract of the mission cockpit: single source of truth between the agent loop and every
// UI (side panel, future mobile gateway). Serializable, versioned, no dependency on `vscode`.
export const PROTOCOL_VERSION = 1;
export const PHASES = ['explore', 'plan', 'edit', 'verify'];
export const EVENT_TYPES = [
    'mission.started', 'phase.changed', 'plan.updated', 'tool.started', 'tool.finished', 'insight',
    'diff.chunk', 'status', 'check.result', 'usage', 'mission.finished', 'pr.opened',
];
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value) => typeof value === 'string';
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isStringArray = (value) => Array.isArray(value) && value.every(isString);
const oneOf = (value, options) => options.includes(value);
const PAYLOAD_GUARDS = {
    'mission.started': p => isString(p.title) && isString(p.prompt) && isString(p.repo) && isString(p.branch) && isStringArray(p.attachments),
    'phase.changed': p => oneOf(p.phase, PHASES) && oneOf(p.status, ['active', 'done', 'skipped']),
    'plan.updated': p => Array.isArray(p.steps) && p.steps.every(s => isRecord(s) && isString(s.id) && isString(s.label) && oneOf(s.status, ['todo', 'doing', 'done'])),
    'tool.started': p => isString(p.toolId) && oneOf(p.kind, ['read', 'search', 'edit', 'command']) && isString(p.target) && (p.phase === undefined || oneOf(p.phase, PHASES)),
    'tool.finished': p => isString(p.toolId) && oneOf(p.status, ['ok', 'failed']) && isNumber(p.durationMs) && (p.summary === undefined || isString(p.summary)) && (p.error === undefined || isString(p.error)),
    'insight': p => isString(p.text) && isStringArray(p.refs),
    'diff.chunk': p => isString(p.path) && isString(p.hunkId) && isString(p.header) && typeof p.final === 'boolean'
        && Array.isArray(p.lines) && p.lines.every(l => isRecord(l) && oneOf(l.op, ['+', '-', ' ']) && isNumber(l.n) && isString(l.text)),
    'status': p => isString(p.text),
    'check.result': p => isString(p.name) && oneOf(p.status, ['pass', 'fail', 'warn']) && (p.durationMs === undefined || isNumber(p.durationMs)) && (p.detail === undefined || isString(p.detail)),
    'usage': p => isNumber(p.tokens) && isNumber(p.contextPct),
    'mission.finished': p => oneOf(p.result, ['success', 'failed', 'stopped']) && isString(p.summary) && isRecord(p.stats)
        && isNumber(p.stats.files) && isNumber(p.stats.added) && isNumber(p.stats.removed) && isNumber(p.stats.durationMs),
    'pr.opened': p => isNumber(p.number) && isString(p.url) && isString(p.branch),
};
/** Validates an untrusted value (postMessage, jsonl line, gateway frame) as an event of this protocol. */
export function isCockpitEvent(value) {
    if (!isRecord(value) || value.v !== PROTOCOL_VERSION || !isString(value.id) || !isString(value.missionId) || !isNumber(value.seq) || !isString(value.ts) || Number.isNaN(Date.parse(value.ts))) {
        return false;
    }
    return oneOf(value.type, EVENT_TYPES) && isRecord(value.payload) && PAYLOAD_GUARDS[value.type](value.payload);
}
/** Narrows an event to one type. */
export function isEventType(event, type) {
    return event.type === type;
}
/** Parses a jsonl document (one event per line); invalid lines are reported, not thrown. */
export function parseEventLines(text) {
    const events = [];
    const invalid = [];
    text.split('\n').forEach((line, index) => {
        if (!line.trim()) {
            return;
        }
        try {
            const parsed = JSON.parse(line);
            if (isCockpitEvent(parsed)) {
                events.push(parsed);
                return;
            }
        }
        catch {
            // reported below
        }
        invalid.push(index + 1);
    });
    return { events, invalid };
}
/** Messages the webview may send; the extension validates them with this guard. */
export function isWebviewToExtension(value) {
    if (!isRecord(value) || !isString(value.type)) {
        return false;
    }
    switch (value.type) {
        case 'send': return isString(value.text) && isStringArray(value.context);
        case 'guide': return isString(value.text);
        case 'openFile':
        case 'openDiff': return isString(value.path);
        case 'acceptHunk':
        case 'rejectHunk': return isString(value.path) && isString(value.hunkId);
        case 'stop':
        case 'acceptAll':
        case 'replay': return true;
        default: return false;
    }
}
