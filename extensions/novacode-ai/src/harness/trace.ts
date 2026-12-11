/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Harness observability: every stage of a run (tool call, verification, gate, routing) is
// appended to `.shilo/traces/<session>.jsonl` so a run can be inspected and audited.
// Never records secrets: arguments are truncated and values of sensitive keys redacted.

import * as fs from 'node:fs';
import * as path from 'node:path';

export type TraceStage = 'run' | 'context' | 'tool' | 'validation' | 'gate' | 'routing' | 'end';

export interface TraceEvent {
	readonly stage: TraceStage;
	readonly name: string;
	readonly detail?: string;
	readonly ok?: boolean;
}

/** Folder of the traces, relative to the project root. The agent never reads it back: it is for humans. */
export const TRACE_DIR = '.shilo/traces';

/** Whether a project-relative path is inside the trace folder. */
export function isTracePath(relativePath: string): boolean {
	const normalized = relativePath.replace(/\\/g, '/').replace(/^\.\//, '');
	return normalized === TRACE_DIR || normalized.startsWith(`${TRACE_DIR}/`);
}

const MAX_DETAIL_CHARS = 300;
const SENSITIVE = /(?:password|passwd|secret|token|api[_-]?key|authorization|bearer)\s*[:=]\s*\S+/gi;

/** Truncates and redacts a detail string. */
export function sanitizeDetail(detail: string): string {
	const redacted = detail.replace(SENSITIVE, match => `${match.split(/[:=]/)[0]}=[redacted]`);
	return redacted.length > MAX_DETAIL_CHARS ? `${redacted.slice(0, MAX_DETAIL_CHARS)}…` : redacted;
}

/** Appends one JSON line to the trace of a session. Never rejects: observability must not break a run. */
export async function appendTrace(root: string, sessionId: string, event: TraceEvent, now: () => Date = () => new Date()): Promise<void> {
	if (!/^[a-z0-9]+$/i.test(sessionId)) {
		return;
	}
	try {
		const dir = path.join(root, TRACE_DIR);
		await fs.promises.mkdir(dir, { recursive: true });
		const line = JSON.stringify({ t: now().toISOString(), ...event, detail: event.detail === undefined ? undefined : sanitizeDetail(event.detail) });
		await fs.promises.appendFile(path.join(dir, `${sessionId}.jsonl`), `${line}\n`);
	} catch {
		// best effort
	}
}
