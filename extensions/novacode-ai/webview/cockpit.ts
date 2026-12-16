/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// The cockpit: owns the state (pure reducer), the three views and the header. The panel script
// feeds it events; it renders at most once per animation frame.

import { type CockpitEvent, type Phase, type PlanStepPayload, type WebviewToExtension, isCockpitEvent } from '../src/protocol/events.ts';
import { initialState, reduce, reduceAll, type Action, type MissionState } from '../src/state/reducer.ts';
import { button, h, icon, replaceChildren } from './dom.ts';
import { clock } from './format.ts';
import { renderAnswer, renderEarlierTurns, renderMissionCard, renderNextTasks, renderPinnedPlan, renderRail, renderStatusLine, renderTranscript, renderUserBubble, type EarlierTurn } from './flux.ts';
import { renderGraphView, type GraphViewState } from './graph-view.ts';
import { renderReview } from './review.ts';
import type { Ctx, FollowUp } from './context.ts';

export type ViewName = 'flux' | 'graph' | 'review';
const VIEWS: readonly { id: ViewName; label: string }[] = [{ id: 'flux', label: 'Flux' }, { id: 'graph', label: 'Graphe' }, { id: 'review', label: 'Revue' }];
const REPLAY_SPEED = 4;
/** The panel keeps the last events so that the graph timeline can scrub and replay; older ones are dropped. */
const MAX_EVENTS = 5000;

export interface CockpitHost {
	post(message: WebviewToExtension): void;
	/** A message typed by a follow-up chip. */
	sendText(text: string): void;
	onHistory(): void;
	onNewMission(): void;
	/** The cockpit has a mission to show (or no longer has). */
	onActiveChange(active: boolean): void;
	/** Renders Markdown into `element` with the panel's renderer. */
	renderMarkdown?(element: HTMLElement, text: string): void;
}

export class Cockpit {
	private state: MissionState = initialState();
	private events: CockpitEvent[] = [];
	private view: ViewName = 'flux';
	private followUps: FollowUp[] = [];
	private readonly toggled = new Map<Phase, boolean>();
	private readonly seen = new Set<string>();
	private readonly selection: { nodeId: string | undefined } = { nodeId: undefined };
	private readonly replaying: { head: number | undefined } = { head: undefined };
	private readonly graphView: GraphViewState = { zoom: 1 };
	private frame = 0;
	private receivedAt = 0;
	private speed = 1;
	private clockTimer: number | undefined;
	private stick = true;
	private active = false;
	private readonly tabs = new Map<ViewName, HTMLButtonElement>();
	private readonly header: HTMLElement;
	private readonly main: HTMLElement;
	private fluxScroll: HTMLElement | undefined;
	/** Last rendered answer: the views re-render every frame, the Markdown is parsed once. */
	private answer: { text: string; element: HTMLElement } | undefined;
	/** The exchanges before the current mission. Built once per update: its open sections survive the frames. */
	private turns: { items: readonly EarlierTurn[]; element: HTMLElement | undefined } = { items: [], element: undefined };
	/** The plan of the conversation: it outlives each mission, unlike the mission's own plan. */
	private conversationPlan: PlanStepPayload[] = [];
	/** Permission mode of the composer: only the Plan mode shows the plan and the phases. */
	private planMode = false;

	constructor(headerRoot: HTMLElement, private readonly mainRoot: HTMLElement, private readonly host: CockpitHost) {
		this.header = this.buildHeader();
		headerRoot.replaceChildren(this.header);
		this.main = h('div', { class: 'sh-main', attrs: { role: 'tabpanel', tabindex: -1 } });
		mainRoot.replaceChildren(this.main);
		this.syncTabs();
	}

	get hasMission(): boolean {
		return this.state.status !== 'idle';
	}

	get isRunning(): boolean {
		return this.state.status === 'running';
	}

	/** Untrusted input (postMessage): anything that is not a valid event is ignored. */
	dispatch(raw: unknown): void {
		if (!isCockpitEvent(raw)) {
			return;
		}
		this.apply(raw);
		this.schedule();
	}

	/** Replaces the whole state (reload of a stored mission). */
	load(events: readonly CockpitEvent[]): void {
		this.events = events.slice(-MAX_EVENTS);
		this.state = reduceAll(this.events);
		this.receivedAt = performance.now();
		this.speed = 1;
		this.schedule();
	}

	reset(): void {
		this.state = initialState();
		this.events = [];
		this.toggled.clear();
		this.seen.clear();
		this.selection.nodeId = undefined;
		this.replaying.head = undefined;
		this.followUps = [];
		this.turns = { items: [], element: undefined };
		this.conversationPlan = [];
		this.view = 'flux';
		this.stick = true;
		this.syncTabs();
		this.schedule();
	}

	/** Untrusted input (postMessage): the earlier exchanges of the conversation. */
	setTurns(items: unknown): void {
		const valid = Array.isArray(items) ? items.filter((item): item is EarlierTurn => typeof item?.prompt === 'string' && typeof item?.answer === 'string') : [];
		this.turns = { items: valid, element: valid.length ? renderEarlierTurns(valid, (element, text) => this.renderInto(element, text)) : undefined };
		this.schedule();
	}

	/** Untrusted input (postMessage): the conversation plan, as `{ step, status: pending | in_progress | completed }`. */
	setPlan(steps: unknown): void {
		const valid = Array.isArray(steps) ? steps.filter((item): item is { step: string; status: string } => typeof item?.step === 'string' && typeof item?.status === 'string') : [];
		this.conversationPlan = valid.slice(0, 50).map((item, index) => ({ id: String(index), label: item.step.slice(0, 300), status: item.status === 'completed' ? 'done' : item.status === 'in_progress' ? 'doing' : 'todo' }));
		this.schedule();
	}

	/** The composer's permission mode (`plan`, `spec`, `ask`, `acceptEdits`, `full`). */
	setMode(mode: string): void {
		const planMode = mode === 'plan';
		if (planMode !== this.planMode) {
			this.planMode = planMode;
			this.schedule();
		}
	}

	setFollowUps(items: readonly FollowUp[]): void {
		this.followUps = items.filter(item => typeof item?.label === 'string' && typeof item?.prompt === 'string').slice(0, 4).map(item => ({ label: item.label.slice(0, 60), prompt: item.prompt.slice(0, 600) }));
		this.schedule();
	}

	/** Speed of the events clock: 1 for a live mission, 4 for a replay of a stored one. */
	setSpeed(speed: number): void {
		this.speed = speed;
	}

	showView(view: ViewName): void {
		this.view = view;
		this.syncTabs();
		this.schedule();
	}

	private apply(event: CockpitEvent): void {
		this.state = reduce(this.state, event);
		this.events.push(event);
		if (this.events.length > MAX_EVENTS) {
			this.events.splice(0, this.events.length - MAX_EVENTS);
		}
		this.receivedAt = performance.now();
		if (event.type === 'mission.started') {
			this.toggled.clear();
			this.seen.clear();
			this.selection.nodeId = undefined;
			this.replaying.head = undefined;
			this.followUps = [];
			this.stick = true;
		}
	}

	private liveMs(): number {
		return this.state.status === 'running' ? this.state.elapsedMs + (performance.now() - this.receivedAt) * this.speed : this.state.elapsedMs;
	}

	private context(): Ctx {
		return {
			state: this.state,
			post: message => this.host.post(message),
			liveMs: () => this.liveMs(),
			toggled: this.toggled,
			toggle: (phase, open) => { this.toggled.set(phase, open); this.schedule(); },
			seen: this.seen,
			dispatchLocal: action => { this.state = reduce(this.state, action as Action); this.schedule(); },
			selection: this.selection,
			select: nodeId => { this.selection.nodeId = nodeId; this.schedule(); },
			showView: view => this.showView(view),
			sendText: text => this.host.sendText(text),
			replay: () => this.replayTimeline(),
			replaying: this.replaying,
			markdown: text => this.markdown(text),
		};
	}

	private markdown(text: string): HTMLElement {
		if (this.answer?.text !== text) {
			const element = h('div', { class: 'sh-answer-body msg assistant' });
			this.renderInto(element, text);
			this.answer = { text, element };
		}
		return this.answer.element;
	}

	private renderInto(element: HTMLElement, text: string): void {
		if (this.host.renderMarkdown) {
			this.host.renderMarkdown(element, text);
		} else {
			element.textContent = text;
		}
	}

	private replayTimeline(): void {
		const total = this.state.elapsedMs;
		if (total <= 0) {
			return;
		}
		const started = performance.now();
		const step = (): void => {
			const head = (performance.now() - started) * REPLAY_SPEED;
			this.replaying.head = head >= total ? undefined : head;
			this.render();
			if (this.replaying.head !== undefined) {
				requestAnimationFrame(step);
			}
		};
		this.replaying.head = 0;
		requestAnimationFrame(step);
	}

	private schedule(): void {
		if (!this.frame) {
			this.frame = requestAnimationFrame(() => { this.frame = 0; this.render(); });
		}
	}

	private buildHeader(): HTMLElement {
		const tablist = h('div', { class: 'sh-tabs', attrs: { role: 'tablist', 'aria-label': 'Vues du cockpit' } });
		for (const { id, label } of VIEWS) {
			const tab = button({
				class: 'sh-tab', text: label, attrs: { role: 'tab', id: `sh-tab-${id}`, 'aria-selected': 'false', tabindex: -1 },
				onClick: () => this.showView(id),
				on: {
					keydown: event => {
						const index = VIEWS.findIndex(entry => entry.id === this.view);
						const next = event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? VIEWS.length - 1 : undefined;
						if (next !== undefined) {
							event.preventDefault();
							const target = VIEWS[(next + VIEWS.length) % VIEWS.length].id;
							this.showView(target);
							this.tabs.get(target)?.focus();
						}
					},
				},
			});
			this.tabs.set(id, tab);
			tablist.append(tab);
		}
		return h('header', { class: 'sh-header' },
			h('span', { class: 'sh-orb', attrs: { 'aria-hidden': 'true' } }),
			h('span', { class: 'sh-brand', text: 'Shilo' }),
			tablist,
			h('span', { class: 'sh-spacer' }),
			h('span', { class: 'sh-header-clock sh-mono', attrs: { hidden: true } }),
			button({ class: 'sh-icon-btn', label: 'Historique des conversations', onClick: () => this.host.onHistory() }, icon('history', 18)),
			button({ class: 'sh-icon-btn', label: 'Nouvelle mission', onClick: () => this.host.onNewMission() }, icon('plus', 18)));
	}

	private syncTabs(): void {
		for (const [id, tab] of this.tabs) {
			const selected = id === this.view;
			tab.setAttribute('aria-selected', String(selected));
			tab.tabIndex = selected ? 0 : -1;
			tab.classList.toggle('is-selected', selected);
		}
		this.main.setAttribute('aria-labelledby', `sh-tab-${this.view}`);
	}

	private render(): void {
		const active = this.state.status !== 'idle';
		if (active !== this.active) {
			this.active = active;
			this.host.onActiveChange(active);
		}
		const headerClock = this.header.querySelector<HTMLElement>('.sh-header-clock');
		if (headerClock) {
			headerClock.hidden = this.view === 'flux' || !active;
			headerClock.textContent = `${this.state.status === 'success' ? '✓ ' : ''}${clock(this.liveMs())}`;
		}
		if (!active) {
			replaceChildren(this.main);
			return;
		}
		const ctx = this.context();
		this.syncClockTimer();
		if (this.view === 'flux') {
			this.renderFlux(ctx);
		} else if (this.view === 'graph') {
			this.fluxScroll = undefined;
			const state = this.replaying.head === undefined ? this.state : reduceAll(this.events.filter(event => Date.parse(event.ts) - this.state.startedAtMs <= (this.replaying.head ?? 0) || event.type === 'mission.started'));
			replaceChildren(this.main, renderGraphView(ctx, state, this.events, this.graphView, () => this.schedule()));
		} else {
			this.fluxScroll = undefined;
			replaceChildren(this.main, renderReview(ctx, this.followUps));
		}
	}

	private renderFlux(ctx: Ctx): void {
		if (!this.fluxScroll || !this.main.contains(this.fluxScroll)) {
			this.fluxScroll = h('div', { class: 'sh-view sh-flux', on: { scroll: () => { const el = this.fluxScroll!; this.stick = el.scrollHeight - el.scrollTop - el.clientHeight < 48; } } });
			replaceChildren(this.main, this.fluxScroll);
		}
		this.fluxScroll.classList.toggle('is-transcript', !this.planMode);
		if (this.planMode) {
			replaceChildren(this.fluxScroll, renderPinnedPlan(this.conversationPlan.length ? this.conversationPlan : this.state.plan, this.state.status === 'running', () => this.schedule(), text => this.host.sendText(text)), this.turns.element, renderMissionCard(ctx), renderUserBubble(ctx), renderRail(ctx), renderAnswer(ctx), renderNextTasks(ctx, this.followUps), renderStatusLine(ctx));
		} else {
			// Outside the Plan mode: a plain transcript. The plan keeps guiding the agent, unseen.
			replaceChildren(this.fluxScroll, this.turns.element, renderUserBubble(ctx), renderTranscript(ctx), renderNextTasks(ctx, this.followUps), renderStatusLine(ctx));
		}
		if (this.stick && this.state.status === 'running') {
			this.fluxScroll.scrollTop = this.fluxScroll.scrollHeight;
		}
	}

	/** One-second tick for the chrono, only while the mission runs. */
	private syncClockTimer(): void {
		if (this.state.status === 'running' && this.clockTimer === undefined) {
			this.clockTimer = window.setInterval(() => {
				const live = this.state.status === 'running';
				for (const element of this.mainRoot.ownerDocument.querySelectorAll('.sh-chrono, .sh-header-clock')) {
					element.textContent = clock(this.liveMs());
				}
				if (!live && this.clockTimer !== undefined) {
					window.clearInterval(this.clockTimer);
					this.clockTimer = undefined;
				}
			}, 1000);
		} else if (this.state.status !== 'running' && this.clockTimer !== undefined) {
			window.clearInterval(this.clockTimer);
			this.clockTimer = undefined;
		}
	}
}
