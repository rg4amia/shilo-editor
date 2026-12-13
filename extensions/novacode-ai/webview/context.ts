/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { type WebviewToExtension, type Phase } from '../src/protocol/events.ts';
import type { MissionState } from '../src/state/reducer.ts';

/** A suggested next message: short chip text and the full message it sends. */
export interface FollowUp {
	readonly label: string;
	readonly prompt: string;
}

/** What every component needs: the state, a way to talk to the extension, and view-local UI state. */
export interface Ctx {
	readonly state: MissionState;
	post(message: WebviewToExtension): void;
	/** Mission clock in ms, extrapolated between events while the mission runs. */
	liveMs(): number;
	/** Phases the user opened or closed by hand (true = open). */
	readonly toggled: Map<Phase, boolean>;
	toggle(phase: Phase, open: boolean): void;
	/** Elements already shown once: the appearance animation only plays the first time. */
	readonly seen: Set<string>;
	/** Called by local actions (accept / reject a hunk). */
	dispatchLocal(action: { type: 'local.hunk'; path: string; hunkId: string; decision: 'accepted' | 'rejected' } | { type: 'local.acceptAll' }): void;
	/** Select a graph node. */
	readonly selection: { nodeId: string | undefined };
	select(nodeId: string | undefined): void;
	showView(view: 'flux' | 'graph' | 'review'): void;
	/** Text for the composer (follow-up chips). */
	sendText(text: string): void;
	/** Start the timeline replay at 4x. */
	replay(): void;
	readonly replaying: { head: number | undefined };
	/** The agent's Markdown answer rendered like in the conversation (same renderer as the panel). */
	markdown(text: string): HTMLElement;
}

/** Marks an element as new once: returns the class that plays the appearance animation. */
export function rise(ctx: Ctx, key: string): string {
	if (ctx.seen.has(key)) {
		return '';
	}
	ctx.seen.add(key);
	return ' sh-rise';
}
