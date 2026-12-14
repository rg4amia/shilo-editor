/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Event contract of the mission cockpit: single source of truth between the agent loop and every
// UI (side panel, future mobile gateway). Serializable, versioned, no dependency on `vscode`.

export const PROTOCOL_VERSION = 1;

export type Phase = 'explore' | 'plan' | 'edit' | 'verify';
export const PHASES: readonly Phase[] = ['explore', 'plan', 'edit', 'verify'];

export type ToolKind = 'read' | 'search' | 'edit' | 'command';
export type PlanStatus = 'todo' | 'doing' | 'done';
export type DiffOp = '+' | '-' | ' ';

export interface PlanStepPayload { readonly id: string; readonly label: string; readonly status: PlanStatus }
export interface DiffLine { readonly op: DiffOp; readonly n: number; readonly text: string }

export interface EventPayloads {
	'mission.started': { title: string; prompt: string; repo: string; branch: string; attachments: string[] };
	/** `skipped`: the mission went past this phase without needing it. */
	'phase.changed': { phase: Phase; status: 'active' | 'done' | 'skipped' };
	'plan.updated': { steps: PlanStepPayload[] };
	/** `phase`: the step of the mission the tool belongs to (derived from `kind` when absent). */
	'tool.started': { toolId: string; kind: ToolKind; target: string; phase?: Phase };
	'tool.finished': { toolId: string; status: 'ok' | 'failed'; durationMs: number; summary?: string; error?: string };
	'insight': { text: string; refs: string[] };
	'diff.chunk': { path: string; hunkId: string; header: string; lines: DiffLine[]; final: boolean };
	'status': { text: string };
	'check.result': { name: string; status: 'pass' | 'fail' | 'warn'; durationMs?: number; detail?: string };
	'usage': { tokens: number; contextPct: number };
	'mission.finished': { result: 'success' | 'failed' | 'stopped'; summary: string; stats: { files: number; added: number; removed: number; durationMs: number } };
	'pr.opened': { number: number; url: string; branch: string };
}

export type EventType = keyof EventPayloads;

export interface EventOf<T extends EventType> {
	readonly v: 1;
	readonly id: string;
	readonly missionId: string;
	readonly seq: number;
	/** ISO-8601 */
	readonly ts: string;
	readonly type: T;
	readonly payload: EventPayloads[T];
}

export type CockpitEvent = { [T in EventType]: EventOf<T> }[EventType];

export const EVENT_TYPES: readonly EventType[] = [
	'mission.started', 'phase.changed', 'plan.updated', 'tool.started', 'tool.finished', 'insight',
	'diff.chunk', 'status', 'check.result', 'usage', 'mission.finished', 'pr.opened',
];

/** Messages webview → extension. */
export type WebviewToExtension =
	| { type: 'send'; text: string; context: string[] }
	| { type: 'guide'; text: string }
	| { type: 'stop' }
	| { type: 'openFile'; path: string }
	| { type: 'openDiff'; path: string }
	| { type: 'acceptHunk'; path: string; hunkId: string }
	| { type: 'rejectHunk'; path: string; hunkId: string }
	| { type: 'acceptAll' }
	| { type: 'replay' };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every(isString);
const oneOf = <T extends string>(value: unknown, options: readonly T[]): value is T => options.includes(value as T);

const PAYLOAD_GUARDS: { [T in EventType]: (p: Record<string, unknown>) => boolean } = {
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
export function isCockpitEvent(value: unknown): value is CockpitEvent {
	if (!isRecord(value) || value.v !== PROTOCOL_VERSION || !isString(value.id) || !isString(value.missionId) || !isNumber(value.seq) || !isString(value.ts) || Number.isNaN(Date.parse(value.ts))) {
		return false;
	}
	return oneOf(value.type, EVENT_TYPES) && isRecord(value.payload) && PAYLOAD_GUARDS[value.type](value.payload);
}

/** Narrows an event to one type. */
export function isEventType<T extends EventType>(event: CockpitEvent, type: T): event is Extract<CockpitEvent, { type: T }> {
	return event.type === type;
}

/** Parses a jsonl document (one event per line); invalid lines are reported, not thrown. */
export function parseEventLines(text: string): { events: CockpitEvent[]; invalid: number[] } {
	const events: CockpitEvent[] = [];
	const invalid: number[] = [];
	text.split('\n').forEach((line, index) => {
		if (!line.trim()) {
			return;
		}
		try {
			const parsed: unknown = JSON.parse(line);
			if (isCockpitEvent(parsed)) {
				events.push(parsed);
				return;
			}
		} catch {
			// reported below
		}
		invalid.push(index + 1);
	});
	return { events, invalid };
}

/** Messages the webview may send; the extension validates them with this guard. */
export function isWebviewToExtension(value: unknown): value is WebviewToExtension {
	if (!isRecord(value) || !isString(value.type)) {
		return false;
	}
	switch (value.type) {
		case 'send': return isString(value.text) && isStringArray(value.context);
		case 'guide': return isString(value.text);
		case 'openFile': case 'openDiff': return isString(value.path);
		case 'acceptHunk': case 'rejectHunk': return isString(value.path) && isString(value.hunkId);
		case 'stop': case 'acceptAll': case 'replay': return true;
		default: return false;
	}
}
