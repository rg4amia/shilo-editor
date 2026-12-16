/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Flux view: mission card, user bubble, workflow rail, status line; or, outside the Plan mode, a
// linear transcript (text, tool, result, diff) in the order things happened.

import { type Phase, type PlanStepPayload, type ToolKind, PHASES } from '../src/protocol/events.ts';
import { type FileDiff, type Repair, type ToolRecord, changedFiles, diffStats, isStreamingDiff, phaseMeta, planProgress } from '../src/state/reducer.ts';
import { basename, isPackageRef } from '../src/state/graph.ts';
import { button, h, icon, replaceChildren } from './dom.ts';
import { clock, duration, plural, tokens } from './format.ts';
import { rise, type Ctx, type FollowUp } from './context.ts';

const PHASE_LABEL: Record<Phase, string> = { explore: 'Explorer', plan: 'Plan', edit: 'Modifier', verify: 'Vérifier' };
const MAX_PILLS = 24;
/** While a patch streams, the card follows the tail of the change (as in the mockup); once done it shows more. */
const LIVE_DIFF_LINES = 6;
const DONE_DIFF_LINES = 40;
/** Journal lines shown per phase; older ones fold into a counter so a long mission stays fluent. */
const MAX_JOURNAL = 14;
const VERB: Record<ToolKind, string> = { read: 'Lecture', search: 'Recherche', edit: 'Modification', command: 'Commande' };
/** Transcript tool names: short, like the tool rows of a terminal agent. */
const TOOL_NAME: Record<ToolKind, string> = { read: 'Lire', search: 'Rechercher', edit: 'Modifier', command: 'Bash' };
/** Transcript entries shown; older ones fold into a counter. */
const MAX_TRANSCRIPT = 160;

export function renderMissionCard(ctx: Ctx): HTMLElement {
	const { state } = ctx;
	const repairs = state.repairs.length;
	const files = new Set([...changedFiles(state), ...state.tools.filter(tool => (tool.kind === 'read' || tool.kind === 'edit') && tool.status !== 'failed').map(tool => tool.target)]).size;
	return h('section', { class: 'sh-card sh-mission', attrs: { 'aria-label': 'Mission' } },
		h('div', { class: 'sh-label sh-mission-line' },
			h('span', { class: 'sh-accent', text: 'MISSION' }),
			h('span', { class: 'sh-dot-sep', text: '·' }),
			h('span', { class: 'sh-chrono', text: clock(ctx.liveMs()) }),
			h('span', { class: 'sh-spacer' }),
			h('span', { class: 'sh-lower', text: tokens(state.usage.tokens) })),
		h('h1', { class: 'sh-mission-title', text: state.title }),
		phaseBar(ctx),
		h('div', { class: 'sh-phase-names', attrs: { 'aria-hidden': 'true' } }, ...PHASES.map(phase => h('span', { class: `sh-phase-name is-${state.phases[phase].status}`, text: PHASE_LABEL[phase] }))),
		h('div', { class: 'sh-chips' },
			state.branch && h('span', { class: 'sh-chip' }, icon('branch', 13), state.branch),
			h('span', { class: 'sh-chip', text: plural(files, 'fichier', 'fichiers') }),
			repairs > 0 && h('span', { class: 'sh-chip sh-chip-warn', text: plural(repairs, 'auto-réparation', 'auto-réparations') })));
}

export function phaseBar(ctx: Ctx): HTMLElement {
	const bar = h('div', { class: 'sh-phasebar', attrs: { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 4, 'aria-valuenow': PHASES.filter(p => ctx.state.phases[p].status === 'done' || ctx.state.phases[p].status === 'skipped').length, 'aria-label': 'Phases de la mission' } });
	for (const phase of PHASES) {
		bar.append(h('span', { class: `sh-phasebar-seg is-${ctx.state.phases[phase].status}` }));
	}
	return bar;
}

// ---------- earlier exchanges ----------

/** One exchange before the current mission (sent by the extension). */
export interface EarlierTurn {
	readonly prompt: string;
	readonly answer: string;
}

/** First line of a prompt, for a folded exchange. */
function headline(prompt: string): string {
	const line = prompt.split('\n').map(part => part.replace(/^#+\s*/, '').trim()).find(Boolean) ?? '';
	return line.length > 110 ? `${line.slice(0, 109)}…` : line;
}

/**
 * The conversation before the current mission, folded: each exchange shows its prompt in full and
 * its answer, rendered as Markdown the first time it is opened.
 */
export function renderEarlierTurns(turns: readonly EarlierTurn[], markdown: (element: HTMLElement, text: string) => void): HTMLElement {
	const list = h('ol', { class: 'sh-turn-list' });
	turns.forEach((turn, index) => {
		const body = h('div', { class: 'sh-turn-body' },
			h('div', { class: 'sh-user' }, h('p', { class: 'sh-user-text', text: turn.prompt })));
		const answer = h('div', { class: 'sh-answer-body msg assistant' });
		let rendered = false;
		const item = h('details', {
			class: 'sh-turn',
			on: {
				toggle: () => {
					if (!rendered && item.open && turn.answer) {
						rendered = true;
						markdown(answer, turn.answer);
					}
				},
			},
		},
			h('summary', { class: 'sh-turn-summary' }, h('span', { class: 'sh-turn-index sh-mono', text: String(index + 1) }), h('span', { class: 'sh-turn-title', text: headline(turn.prompt) })),
			body);
		if (turn.answer) {
			body.append(h('div', { class: 'sh-answer' }, h('div', { class: 'sh-label', text: 'Réponse' }), answer));
		}
		list.append(h('li', undefined, item));
	});
	return h('details', { class: 'sh-turns' },
		h('summary', { class: 'sh-turns-summary' },
			h('span', { class: 'sh-label', text: plural(turns.length, 'échange précédent', 'échanges précédents') }),
			h('span', { class: 'sh-turns-first', text: headline(turns[0].prompt) })),
		list);
}

export function renderUserBubble(ctx: Ctx): HTMLElement | undefined {
	const { state } = ctx;
	if (!state.prompt) {
		return undefined;
	}
	return h('div', { class: `sh-user${rise(ctx, 'user')}` },
		h('p', { class: 'sh-user-text', text: state.prompt }),
		...state.attachments.map(name => h('span', { class: 'sh-attachment' }, h('span', { class: 'sh-thumb' }, icon('image', 14)), h('span', { class: 'sh-mono', text: name }))));
}

// ---------- workflow rail ----------

export function renderRail(ctx: Ctx): HTMLElement {
	const rail = h('ol', { class: 'sh-rail', attrs: { 'aria-label': 'Déroulé de la mission' } });
	for (const phase of PHASES) {
		rail.append(renderPhase(ctx, phase));
	}
	return rail;
}

function isOpen(ctx: Ctx, phase: Phase): boolean {
	const manual = ctx.toggled.get(phase);
	if (manual !== undefined) {
		return manual;
	}
	const status = ctx.state.phases[phase].status;
	if (status === 'pending' || status === 'skipped') {
		return false;
	}
	// A finished mission folds its phases: the review view is the place for the result.
	return status === 'active' || ctx.state.status === 'running';
}

function phaseMetaText(ctx: Ctx, phase: Phase): string {
	const { state } = ctx;
	const meta = phaseMeta(state, phase);
	const status = state.phases[phase].status;
	if (status === 'pending') {
		return 'en attente';
	}
	if (status === 'skipped') {
		return 'non nécessaire';
	}
	const parts: string[] = [];
	if (phase === 'plan') {
		const progress = planProgress(state);
		parts.push(`${progress.done} / ${progress.total}`, state.status === 'running' && progress.done < progress.total ? 'mis à jour en direct' : 'terminé');
		return parts.join(' · ');
	}
	if (status === 'active') {
		parts.push('en cours');
	}
	if (meta.durationMs !== undefined) {
		parts.push(duration(meta.durationMs));
	}
	if (phase === 'explore') {
		if (meta.reads) { parts.push(plural(meta.reads, 'lecture', 'lectures')); }
		if (meta.searches) { parts.push(plural(meta.searches, 'recherche', 'recherches')); }
	} else if (phase === 'edit' && status === 'done') {
		parts.push(plural(changedFiles(state).length, 'fichier', 'fichiers'));
	} else if (phase === 'verify' && meta.commands) {
		parts.push(plural(meta.commands, 'commande', 'commandes'));
	}
	return parts.join(' · ');
}

function renderPhase(ctx: Ctx, phase: Phase): HTMLElement {
	const status = ctx.state.phases[phase].status;
	const open = isOpen(ctx, phase);
	const bodyId = `sh-phase-${phase}`;
	const node = h('span', { class: 'sh-node-dot', attrs: { 'aria-hidden': 'true' } }, (status === 'done' || status === 'skipped') && icon('check', 14));
	const closed = status === 'pending' || status === 'skipped';
	const head = button({
		class: 'sh-phase-head', label: undefined, attrs: { 'aria-expanded': open, 'aria-controls': bodyId, disabled: closed },
		onClick: () => ctx.toggle(phase, !open),
	}, h('span', { class: 'sh-phase-title', text: PHASE_LABEL[phase] }), h('span', { class: 'sh-meta', text: phaseMetaText(ctx, phase) }),
	!closed && h('span', { class: `sh-fold${open ? ' is-open' : ''}` }, icon('chevron', 14)));
	const body = h('div', { class: 'sh-phase-body', attrs: { id: bodyId, hidden: !open } });
	if (open) {
		replaceChildren(body, ...phaseBody(ctx, phase));
	}
	return h('li', { class: `sh-phase is-${status}${rise(ctx, `phase-${phase}-${status === 'pending' ? 'p' : 'a'}`)}`, attrs: { 'aria-current': status === 'active' ? 'step' : undefined } },
		h('span', { class: 'sh-node' }, node), h('div', { class: 'sh-phase-main' }, head, body));
}

function phaseBody(ctx: Ctx, phase: Phase): (HTMLElement | false | undefined)[] {
	switch (phase) {
		case 'explore': return exploreBody(ctx);
		case 'plan': return [journal(ctx, 'plan'), renderPlan(ctx)];
		case 'edit': return editBody(ctx);
		case 'verify': return [journal(ctx, 'verify')];
	}
}

// ---------- journal: what the agent does (actions) and what it notices (observations), step by step ----------

type JournalItem = { readonly t: number; readonly tool: ToolRecord; readonly insight?: undefined } | { readonly t: number; readonly insight: { text: string; refs: readonly string[] }; readonly tool?: undefined };

function toolRow(ctx: Ctx, tool: ToolRecord): HTMLElement {
	// A read or search that finds nothing is exploration, not a failure: neutral, not red.
	const missing = tool.status === 'failed' && (tool.kind === 'read' || tool.kind === 'search') && /introuvable|not found|n'existe pas|absent/i.test(tool.error ?? '');
	const mark = missing ? icon('minus', 14) : tool.status === 'running' ? h('span', { class: 'sh-spinner', attrs: { 'aria-hidden': 'true' } })
		: tool.status === 'repaired' ? icon('refresh', 14)
		: tool.status === 'ok' ? icon('check', 14)
		: tool.status === 'cancelled' ? icon('minus', 14) : icon('x', 14);
	const isPath = tool.kind === 'read' || tool.kind === 'edit';
	const target = isPath ? basename(tool.target) : tool.target;
	const result = tool.status === 'running' ? 'en cours' : tool.status === 'cancelled' ? 'interrompu' : tool.error ?? tool.summary ?? '';
	return h('div', { class: `sh-act is-${missing ? 'missing' : tool.status}${rise(ctx, `tool-${tool.toolId}`)}` },
		h('span', { class: 'sh-act-mark' }, mark),
		h('div', { class: 'sh-act-main' },
			h('div', { class: 'sh-act-line' }, h('span', { class: 'sh-act-verb', text: VERB[tool.kind] }), isPath
				? button({ class: 'sh-act-link sh-mono', label: `Ouvrir ${tool.target}`, text: target, attrs: { title: tool.target }, onClick: () => ctx.post({ type: 'openFile', path: tool.target }) })
				: h('span', { class: 'sh-act-target sh-mono', text: target, attrs: { title: tool.target } }),
			h('span', { class: 'sh-spacer' }),
			tool.durationMs !== undefined && h('span', { class: 'sh-meta', text: duration(tool.durationMs) })),
			result && h('div', { class: 'sh-act-result', text: result })));
}

function observationRow(ctx: Ctx, insight: { text: string }, key: string): HTMLElement {
	return h('div', { class: `sh-observation${rise(ctx, key)}` },
		h('span', { class: 'sh-label', text: 'OBSERVATION' }),
		h('p', { class: 'sh-observation-text', text: insight.text }));
}

/** Actions and observations of one phase in the order they happened; the latest lines only. */
export function journal(ctx: Ctx, phase: Phase): HTMLElement | false {
	const { state } = ctx;
	const items: JournalItem[] = [
		...state.tools.filter(tool => tool.phase === phase).map((tool): JournalItem => ({ t: tool.startedAt, tool })),
		...state.insights.filter(insight => insight.phase === phase).map((insight): JournalItem => ({ t: insight.t, insight })),
	].sort((a, b) => a.t - b.t);
	if (items.length === 0) {
		return false;
	}
	const shown = items.slice(-MAX_JOURNAL);
	const older = items.length - shown.length;
	return h('div', { class: 'sh-journal', attrs: { role: 'list', 'aria-label': `Actions et observations : ${PHASE_LABEL[phase]}` } },
		older > 0 && h('div', { class: 'sh-meta sh-journal-older', text: plural(older, 'étape plus ancienne', 'étapes plus anciennes') }),
		...shown.map(item => h('div', { attrs: { role: 'listitem' } }, item.tool ? toolRow(ctx, item.tool) : observationRow(ctx, item.insight, `obs-${phase}-${item.t}`))));
}

function exploreBody(ctx: Ctx): (HTMLElement | false | undefined)[] {
	const { state } = ctx;
	const insight = state.insights.filter(entry => entry.phase === 'explore').at(-1);
	const edited = new Set(changedFiles(state));
	const pills: { label: string; path: string; kind: 'modified' | 'read' | 'package' }[] = [];
	const add = (path: string, kind: 'modified' | 'read' | 'package'): void => {
		if (!pills.some(pill => pill.path === path)) {
			pills.push({ label: kind === 'package' ? path : basename(path), path, kind });
		}
	};
	state.tools.filter(tool => tool.phase === 'explore' && tool.kind === 'read').forEach(tool => add(tool.target, edited.has(tool.target) ? 'modified' : 'read'));
	edited.forEach(path => add(path, 'modified'));
	(insight?.refs ?? []).filter(isPackageRef).forEach(name => add(name, 'package'));
	// Modified first (they matter most), then packages, then the files that were only read.
	const order = { modified: 0, package: 1, read: 2 };
	pills.sort((a, b) => order[a.kind] - order[b.kind]);
	const shown = pills.slice(0, MAX_PILLS);
	return [
		journal(ctx, 'explore'),
		shown.length > 0 && h('div', { class: 'sh-pills', attrs: { role: 'list' } },
			...shown.map(pill => {
				const content = [h('span', { class: `sh-pill-dot is-${pill.kind}`, attrs: { 'aria-hidden': 'true' } }), pill.label];
				return pill.kind === 'package'
					? h('span', { class: 'sh-pill sh-mono', attrs: { role: 'listitem' } }, ...content)
					: h('span', { attrs: { role: 'listitem' } }, button({ class: 'sh-pill sh-mono', label: `Ouvrir ${pill.path}`, attrs: { title: pill.path }, onClick: () => ctx.post({ type: 'openFile', path: pill.path }) }, ...content));
			}),
			pills.length > shown.length && h('span', { class: 'sh-pill sh-mono', text: `+${pills.length - shown.length}` })),
	];
}

// ---------- plan pinned at the top of the flux ----------

/** Whether the pinned plan shows its steps (the header with the progress always stays). */
let pinnedPlanOpen = true;

/**
 * The plan of the conversation (it outlives each mission), pinned at the top of the flux while it
 * scrolls: the progress of the whole work stays in view, also between missions.
 */
export function renderPinnedPlan(steps: readonly PlanStepPayload[], running: boolean, rerender: () => void, onContinue?: (text: string) => void): HTMLElement | undefined {
	if (!steps.length) {
		return undefined;
	}
	const done = steps.filter(step => step.status === 'done').length;
	const total = steps.length;
	const now = steps.find(step => step.status === 'doing') ?? steps.find(step => step.status !== 'done');
	const state = done === total ? 'terminé' : running ? '' : `${total - done} à faire`;
	const head = button({
		class: 'sh-pin-head',
		label: pinnedPlanOpen ? 'Replier le plan' : 'Déplier le plan',
		attrs: { 'aria-expanded': String(pinnedPlanOpen) },
		onClick: () => { pinnedPlanOpen = !pinnedPlanOpen; rerender(); },
	},
		icon('chevron', 14),
		h('span', { class: 'sh-label', text: 'Plan' }),
		h('span', { class: 'sh-pin-now', text: !pinnedPlanOpen && now ? now.label : '' }),
		h('span', { class: `sh-pin-count sh-mono${done === total ? ' is-done' : ''}`, text: state ? `${done}/${total} · ${state}` : `${done}/${total}` }));
	const track = h('div', { class: 'sh-pin-track', attrs: { role: 'progressbar', 'aria-label': 'Avancement du plan', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': done } },
		h('div', { class: 'sh-pin-bar', css: { transform: `scaleX(${done / total})` } }));
	// Once the agent stopped with steps left, one click resumes the plan from its next step.
	const next = !running && onContinue ? steps.find(step => step.status !== 'done') : undefined;
	const resume = next && h('div', { class: 'sh-pin-actions' },
		button({
			class: 'sh-pin-continue',
			label: `Continuer le plan : ${next.label}`,
			attrs: { title: next.label },
			onClick: () => onContinue!(`Continue le plan : passe à l'étape « ${next.label} » et exécute-la maintenant (code, tests), puis coche-la avec update_plan.`),
		}, icon('chevron', 14), h('span', { text: 'Continuer' })),
		h('span', { class: 'sh-pin-next', text: next.label }));
	return h('section', { class: `sh-pin${pinnedPlanOpen ? '' : ' is-collapsed'}${done === total ? ' is-complete' : ''}`, attrs: { 'aria-label': 'Plan de la conversation' } },
		head, track, pinnedPlanOpen && planList(steps, running), resume);
}

function renderPlan(ctx: Ctx): HTMLElement {
	return planList(ctx.state.plan, true);
}

/** The steps of a plan; once the agent stopped, a step left « doing » is shown as waiting. */
function planList(steps: readonly PlanStepPayload[], running: boolean): HTMLElement {
	const list = h('ul', { class: 'sh-plan' });
	for (const raw of steps) {
		const step = !running && raw.status === 'doing' ? { ...raw, status: 'todo' as const } : raw;
		list.append(h('li', { class: `sh-plan-step is-${step.status}` },
			h('span', { class: 'sh-plan-mark', attrs: { 'aria-hidden': 'true' } }, step.status === 'done' && icon('check', 14)),
			h('span', { class: 'sh-plan-label', text: step.label }),
			h('span', { class: 'sh-sr', text: step.status === 'done' ? ' (fait)' : step.status === 'doing' ? ' (en cours)' : ' (à faire)' })));
	}
	return list;
}

function failureReason(repair: Repair): string {
	return repair.reason.split(/[:.]/)[0].trim();
}

function repairBanner(repair: Repair): HTMLElement {
	const text = repair.kind === 'edit' ? `${failureReason(repair)}, relu puis réappliqué` : `${failureReason(repair)}, nouvelle tentative réussie`;
	return h('div', { class: 'sh-banner', attrs: { role: 'status' } }, icon('refresh', 16), h('span', { class: 'sh-banner-text', text }), h('span', { class: 'sh-label', text: 'AUTO' }));
}

function editBody(ctx: Ctx): (HTMLElement | false | undefined)[] {
	const { state } = ctx;
	const repairs = state.repairs.filter(repair => repair.kind === 'edit');
	return [
		...repairs.slice(-1).map(repairBanner),
		journal(ctx, 'edit'),
		...state.diffs.map(diff => renderDiffCard(ctx, diff)),
		state.diffs.length === 0 && state.phases.edit.status === 'active' && h('p', { class: 'sh-muted', text: 'Préparation du patch…' }),
	];
}

export function renderDiffCard(ctx: Ctx, diff: FileDiff): HTMLElement {
	const stats = diffStats(diff);
	const streaming = isStreamingDiff(ctx.state);
	const all = diff.hunks.filter(hunk => hunk.decision !== 'rejected').flatMap(hunk => hunk.lines);
	const hidden = Math.max(0, all.length - (streaming ? LIVE_DIFF_LINES : DONE_DIFF_LINES));
	const lines = all.slice(hidden);
	const code = h('div', { class: 'sh-diff-code sh-mono', attrs: { role: 'group', 'aria-label': `Modifications de ${basename(diff.path)}`, tabindex: 0 } });
	if (hidden > 0) {
		code.append(h('div', { class: 'sh-diff-line is-ctx', text: `… ${plural(hidden, 'ligne masquée', 'lignes masquées')}` }));
	}
	lines.forEach((line, index) => {
		const last = streaming && index === lines.length - 1;
		code.append(h('div', { class: `sh-diff-line is-${line.op === '+' ? 'add' : line.op === '-' ? 'del' : 'ctx'}` },
			h('span', { class: 'sh-diff-gutter', text: `${line.op === ' ' ? '' : line.op}${line.n}` }),
			h('span', { class: 'sh-diff-text', text: line.text }),
			last && h('span', { class: 'sh-cursor', attrs: { 'aria-hidden': 'true' } })));
	});
	return h('article', { class: `sh-card sh-diff${rise(ctx, `diff-${diff.path}`)}` },
		h('header', { class: 'sh-diff-head' }, icon('file', 15), h('span', { class: 'sh-mono sh-diff-name', text: basename(diff.path), attrs: { title: diff.path } }),
			h('span', { class: 'sh-add sh-mono', text: `+${stats.added}` }), h('span', { class: 'sh-del sh-mono', text: `−${stats.removed}` }), h('span', { class: 'sh-spacer' }),
			button({ class: 'sh-link', label: `Ouvrir le diff de ${basename(diff.path)}`, text: 'Ouvrir', onClick: () => ctx.post({ type: 'openDiff', path: diff.path }) })),
		code,
		streaming && h('div', { class: 'sh-shimmer-bar', attrs: { 'aria-hidden': 'true' } }));
}

/** The agent's final answer in full (report, plan, questions): what the conversation view would show. */
/** The next tasks proposed after a finished mission: one click sends the full prompt. */
export function renderNextTasks(ctx: Ctx, followUps: readonly FollowUp[]): HTMLElement | undefined {
	if (ctx.state.status === 'running' || !followUps.length) {
		return undefined;
	}
	return h('section', { class: 'sh-followups sh-next', attrs: { 'aria-label': 'Tâches proposées' } },
		h('div', { class: 'sh-label', text: 'PROCHAINE TÂCHE ?' }),
		h('div', { class: 'sh-chips' }, ...followUps.map(item => button({ class: 'sh-chip sh-chip-button', text: item.label, attrs: { title: item.prompt }, onClick: () => ctx.sendText(item.prompt) }))));
}

export function renderAnswer(ctx: Ctx): HTMLElement | undefined {
	const { state } = ctx;
	const text = state.status !== 'running' ? state.finish?.summary : undefined;
	if (!text) {
		return undefined;
	}
	return h('section', { class: `sh-card sh-answer${rise(ctx, 'answer')}`, attrs: { 'aria-label': 'Réponse de Shilo' } },
		h('div', { class: 'sh-label', text: 'RÉPONSE' }),
		ctx.markdown(text));
}

export function renderStatusLine(ctx: Ctx): HTMLElement {
	const { state } = ctx;
	const text = state.statusText || (state.status === 'running' ? 'Shilo travaille' : '');
	return h('div', { class: `sh-status${state.status === 'running' ? ' is-live' : ''}`, attrs: { role: 'status', 'aria-live': 'polite' } },
		h('span', { class: 'sh-dots', attrs: { 'aria-hidden': 'true' } }, h('i'), h('i'), h('i')),
		h('span', { class: 'sh-status-text', text: state.status === 'running' && !/[….!?]$/.test(text) ? `${text}…` : text }),
		state.status === 'running' && h('span', { class: 'sh-chrono sh-meta sh-mono', text: clock(ctx.liveMs()) }),
		state.status === 'running' && h('span', { class: 'sh-hint', text: '⌘. pour piloter' }));
}

// ---------- transcript (outside the Plan mode) ----------

type TranscriptItem = { readonly t: number; readonly tool: ToolRecord } | { readonly t: number; readonly text: string; readonly key: string };

/** One tool as a transcript row: dot, tool name, target, then its result under a corner. */
function transcriptTool(ctx: Ctx, tool: ToolRecord, diff: FileDiff | undefined): HTMLElement {
	const isPath = tool.kind === 'read' || tool.kind === 'edit';
	const failed = tool.status === 'failed' || tool.status === 'cancelled';
	const result = tool.status === 'running' ? 'en cours…' : tool.status === 'cancelled' ? 'interrompu' : tool.error ?? tool.summary ?? '';
	const target = tool.kind === 'command'
		? h('code', { class: 'sh-tx-cmd sh-mono', text: tool.target })
		: isPath
			? button({ class: 'sh-tx-link sh-mono', label: `Ouvrir ${tool.target}`, text: tool.target, attrs: { title: tool.target }, onClick: () => ctx.post({ type: 'openFile', path: tool.target }) })
			: h('span', { class: 'sh-tx-arg sh-mono', text: tool.target, attrs: { title: tool.target } });
	return h('div', { class: `sh-tx-item is-tool is-${failed ? 'failed' : tool.status}${rise(ctx, `tx-tool-${tool.toolId}`)}` },
		h('span', { class: 'sh-tx-dot', attrs: { 'aria-hidden': 'true' } }),
		h('div', { class: 'sh-tx-body' },
			h('div', { class: 'sh-tx-head' },
				h('span', { class: 'sh-tx-name', text: TOOL_NAME[tool.kind] }),
				tool.kind !== 'command' && target,
				h('span', { class: 'sh-spacer' }),
				tool.durationMs !== undefined && h('span', { class: 'sh-meta', text: duration(tool.durationMs) })),
			tool.kind === 'command' && target,
			result && h('div', { class: 'sh-tx-out' }, h('span', { class: 'sh-tx-corner', text: '⎿', attrs: { 'aria-hidden': 'true' } }), h('span', { class: 'sh-tx-out-text', text: result })),
			diff && renderDiffCard(ctx, diff)));
}

/**
 * The mission as a conversation transcript: what the agent said, each tool with its result, each
 * diff under the edit that made it, then the answer. No phases and no plan: the plan still guides
 * the agent, it is just not shown outside the Plan mode.
 */
export function renderTranscript(ctx: Ctx): HTMLElement {
	const { state } = ctx;
	const items: TranscriptItem[] = [
		...state.tools.map((tool): TranscriptItem => ({ t: tool.startedAt, tool })),
		...state.insights.map((insight, index): TranscriptItem => ({ t: insight.t, text: insight.text, key: `tx-obs-${index}` })),
	].sort((a, b) => a.t - b.t);
	// A file's diff goes under the last edit of that file.
	const lastEdit = new Map<string, string>();
	for (const tool of state.tools) {
		if (tool.kind === 'edit' && tool.status !== 'failed') {
			lastEdit.set(tool.target, tool.toolId);
		}
	}
	const diffs = new Map(state.diffs.map(diff => [diff.path, diff]));
	const shown = items.slice(-MAX_TRANSCRIPT);
	const list = h('div', { class: 'sh-tx', attrs: { role: 'log', 'aria-label': 'Déroulé' } });
	if (items.length > shown.length) {
		list.append(h('div', { class: 'sh-meta sh-tx-older', text: `… ${plural(items.length - shown.length, 'étape antérieure', 'étapes antérieures')}` }));
	}
	for (const item of shown) {
		if ('tool' in item) {
			const diff = lastEdit.get(item.tool.target) === item.tool.toolId ? diffs.get(item.tool.target) : undefined;
			list.append(transcriptTool(ctx, item.tool, diff));
		} else {
			list.append(h('div', { class: `sh-tx-item is-text${rise(ctx, item.key)}` },
				h('span', { class: 'sh-tx-dot', attrs: { 'aria-hidden': 'true' } }),
				h('div', { class: 'sh-tx-body' }, h('p', { class: 'sh-tx-text', text: item.text }))));
		}
	}
	// Diffs without a matching edit row (a stored mission, a command that changed files).
	const placed = new Set(state.tools.filter(tool => lastEdit.get(tool.target) === tool.toolId).map(tool => tool.target));
	for (const diff of state.diffs.filter(entry => !placed.has(entry.path))) {
		list.append(h('div', { class: 'sh-tx-item is-tool is-ok' }, h('span', { class: 'sh-tx-dot', attrs: { 'aria-hidden': 'true' } }), h('div', { class: 'sh-tx-body' }, renderDiffCard(ctx, diff))));
	}
	const answer = state.status !== 'running' ? state.finish?.summary : undefined;
	if (answer) {
		list.append(h('section', { class: `sh-tx-item is-answer${rise(ctx, 'tx-answer')}`, attrs: { 'aria-label': 'Réponse de Shilo' } },
			h('span', { class: 'sh-tx-dot', attrs: { 'aria-hidden': 'true' } }),
			h('div', { class: 'sh-tx-body' }, ctx.markdown(answer))));
	}
	return list;
}
