/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Flux view: mission card, user bubble, workflow rail, status line.

import { type Phase, PHASES } from '../src/protocol/events.ts';
import { type FileDiff, type Repair, type ToolRecord, changedFiles, diffStats, isStreamingDiff, phaseMeta, planProgress } from '../src/state/reducer.ts';
import { basename, isPackageRef } from '../src/state/graph.ts';
import { button, h, icon, replaceChildren } from './dom.ts';
import { clock, duration, plural, tokens } from './format.ts';
import { rise, type Ctx } from './context.ts';

const PHASE_LABEL: Record<Phase, string> = { explore: 'Explorer', plan: 'Plan', edit: 'Modifier', verify: 'Vérifier' };
const MAX_PILLS = 24;
/** While a patch streams, the card follows the tail of the change (as in the mockup); once done it shows more. */
const LIVE_DIFF_LINES = 6;
const DONE_DIFF_LINES = 40;
const MAX_COMMANDS = 8;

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
	const bar = h('div', { class: 'sh-phasebar', attrs: { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 4, 'aria-valuenow': PHASES.filter(p => ctx.state.phases[p].status === 'done').length, 'aria-label': 'Phases de la mission' } });
	for (const phase of PHASES) {
		bar.append(h('span', { class: `sh-phasebar-seg is-${ctx.state.phases[phase].status}` }));
	}
	return bar;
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
	if (status === 'pending') {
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
	const node = h('span', { class: 'sh-node-dot', attrs: { 'aria-hidden': 'true' } }, status === 'done' && icon('check', 14));
	const head = button({
		class: 'sh-phase-head', label: undefined, attrs: { 'aria-expanded': open, 'aria-controls': bodyId, disabled: status === 'pending' },
		onClick: () => ctx.toggle(phase, !open),
	}, h('span', { class: 'sh-phase-title', text: PHASE_LABEL[phase] }), h('span', { class: 'sh-meta', text: phaseMetaText(ctx, phase) }),
	status !== 'pending' && h('span', { class: `sh-fold${open ? ' is-open' : ''}` }, icon('chevron', 14)));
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
		case 'plan': return [renderPlan(ctx)];
		case 'edit': return editBody(ctx);
		case 'verify': return verifyBody(ctx);
	}
}

function exploreBody(ctx: Ctx): (HTMLElement | false | undefined)[] {
	const { state } = ctx;
	const insight = state.insights.at(-1);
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
		insight && h('p', { class: 'sh-insight', text: insight.text }),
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

function renderPlan(ctx: Ctx): HTMLElement {
	const list = h('ul', { class: 'sh-plan' });
	for (const step of ctx.state.plan) {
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

function failureRow(tool: ToolRecord): HTMLElement {
	return h('div', { class: 'sh-failure' }, icon('x', 14), h('span', { class: 'sh-mono', text: `${basename(tool.target)} — ${tool.error ?? 'échec'}` }));
}

function editBody(ctx: Ctx): (HTMLElement | false | undefined)[] {
	const { state } = ctx;
	const repairs = state.repairs.filter(repair => repair.kind === 'edit');
	const failures = state.tools.filter(tool => tool.phase === 'edit' && tool.status === 'failed');
	return [
		...repairs.slice(-1).map(repairBanner),
		...failures.slice(-3).map(failureRow),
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

function verifyBody(ctx: Ctx): HTMLElement[] {
	const commands = ctx.state.tools.filter(tool => tool.kind === 'command').slice(-MAX_COMMANDS);
	return commands.map(tool => {
		const mark = tool.status === 'running' ? h('span', { class: 'sh-spinner', attrs: { 'aria-hidden': 'true' } })
			: tool.status === 'ok' || tool.status === 'repaired' ? icon('check', 14) : icon('x', 14);
		return h('div', { class: `sh-command is-${tool.status}` }, mark, h('span', { class: 'sh-mono sh-command-text', text: tool.target }),
			h('span', { class: 'sh-meta', text: tool.status === 'running' ? 'en cours' : tool.durationMs !== undefined ? duration(tool.durationMs) : '' }),
			tool.status === 'failed' && tool.error && h('span', { class: 'sh-meta sh-del', text: tool.error }));
	});
}

export function renderStatusLine(ctx: Ctx): HTMLElement {
	const { state } = ctx;
	const text = state.statusText || (state.status === 'running' ? 'Shilo travaille' : '');
	return h('div', { class: `sh-status${state.status === 'running' ? ' is-live' : ''}`, attrs: { role: 'status', 'aria-live': 'polite' } },
		h('span', { class: 'sh-dots', attrs: { 'aria-hidden': 'true' } }, h('i'), h('i'), h('i')),
		h('span', { class: 'sh-status-text', text }),
		state.status === 'running' && h('span', { class: 'sh-hint', text: '⌘. pour piloter' }));
}
