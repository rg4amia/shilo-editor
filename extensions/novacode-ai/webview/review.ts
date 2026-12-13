/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Review view: end card, honest checks, diff by hunk (accept / reject), follow-up chips.

import { type Hunk, diffStats, phasesDone } from '../src/state/reducer.ts';
import { PHASES } from '../src/protocol/events.ts';
import { basename } from '../src/state/graph.ts';
import { button, h, icon } from './dom.ts';
import { duration, plural } from './format.ts';
import type { Ctx, FollowUp } from './context.ts';
import { phaseBar } from './flux.ts';

/** « @@ -48,18 +52,44 @@ Zone de dépôt » → « Zone de dépôt »; headers without a title stay as they are. */
export function hunkLabel(hunk: Hunk): string {
	const title = /@@[^@]*@@\s*(?<title>.*)$/.exec(hunk.header)?.groups?.title.trim();
	return title || hunk.header || hunk.hunkId;
}

export function renderReview(ctx: Ctx, followUps: readonly FollowUp[]): HTMLElement {
	const { state } = ctx;
	if (state.status === 'idle') {
		return h('div', { class: 'sh-view' }, h('p', { class: 'sh-empty', text: 'Aucune mission pour le moment. Décrivez ce que Shilo doit faire.' }));
	}
	return h('div', { class: 'sh-view sh-review-view' },
		endCard(ctx),
		state.checks.length > 0 && checks(ctx),
		state.diffs.length > 0 && hunks(ctx),
		state.status !== 'running' && followUps.length > 0 && h('section', { class: 'sh-followups', attrs: { 'aria-label': 'Ensuite' } },
			h('div', { class: 'sh-label', text: 'ENSUITE ?' }),
			h('div', { class: 'sh-chips' }, ...followUps.map(item => button({ class: 'sh-chip sh-chip-button', text: item.label, attrs: { title: item.prompt }, onClick: () => ctx.sendText(item.prompt) })))));
}

function endCard(ctx: Ctx): HTMLElement {
	const { state } = ctx;
	const done = phasesDone(state);
	const tone = state.status === 'success' ? 'is-success' : state.status === 'running' ? 'is-running' : state.status === 'stopped' ? 'is-warn' : 'is-failed';
	const label = state.status === 'success' ? 'MISSION TERMINÉE' : state.status === 'running' ? 'MISSION EN COURS' : state.status === 'stopped' ? 'MISSION ARRÊTÉE' : 'MISSION ÉCHOUÉE';
	const finish = state.finish;
	return h('section', { class: `sh-card sh-endcard ${tone}`, attrs: { 'aria-label': 'Résultat de la mission' } },
		h('div', { class: 'sh-endcard-top' },
			h('span', { class: 'sh-endcard-mark' }, icon(state.status === 'success' ? 'check' : state.status === 'running' ? 'refresh' : 'alert', 22)),
			h('div', {},
				h('div', { class: 'sh-label sh-endcard-label', text: `${label} · ${done} / ${PHASES.length}` }),
				h('h2', { class: 'sh-endcard-title', text: state.title }))),
		phaseBar(ctx),
		finish?.summary && h('p', { class: 'sh-endcard-summary', text: finish.summary.length > 280 ? `${finish.summary.slice(0, 279).trimEnd()}… (réponse complète dans Flux)` : finish.summary }),
		finish && h('p', { class: 'sh-meta', text: `${plural(finish.stats.files, 'fichier', 'fichiers')} · +${finish.stats.added} −${finish.stats.removed} · ${duration(finish.stats.durationMs)}` }));
}

function checks(ctx: Ctx): HTMLElement {
	return h('section', { class: 'sh-card sh-checks', attrs: { 'aria-label': 'Vérifications' } },
		h('div', { class: 'sh-label', text: 'VÉRIFICATIONS' }),
		h('ul', { class: 'sh-check-list' }, ...ctx.state.checks.map(check =>
			h('li', { class: `sh-check is-${check.status}` },
				icon(check.status === 'pass' ? 'check' : check.status === 'warn' ? 'alert' : 'x', 16),
				h('span', { class: check.name.startsWith('tsc') ? 'sh-mono' : '', text: check.name }),
				h('span', { class: 'sh-spacer' }),
				check.durationMs !== undefined && h('span', { class: 'sh-meta', text: duration(check.durationMs) }),
				check.detail && h('span', { class: 'sh-sr', text: check.detail })))));
}

function hunks(ctx: Ctx): HTMLElement {
	const { state } = ctx;
	const card = h('section', { class: 'sh-card sh-hunks', attrs: { 'aria-label': 'Modifications à relire' } });
	for (const diff of state.diffs) {
		const stats = diffStats(diff);
		card.append(h('header', { class: 'sh-hunks-head' },
			button({ class: 'sh-file-link sh-mono', label: `Ouvrir ${diff.path}`, text: basename(diff.path), onClick: () => ctx.post({ type: 'openFile', path: diff.path }) }),
			h('span', { class: 'sh-add sh-mono', text: `+${stats.added}` }), h('span', { class: 'sh-del sh-mono', text: `−${stats.removed}` }), h('span', { class: 'sh-spacer' }),
			h('span', { class: 'sh-meta', text: plural(diff.hunks.length, 'bloc', 'blocs') })));
		for (const hunk of diff.hunks) {
			const counts = diffStats({ path: diff.path, hunks: [{ ...hunk, decision: 'pending' }] });
			const label = hunkLabel(hunk);
			card.append(h('div', { class: `sh-hunk is-${hunk.decision}` },
				h('span', { class: 'sh-hunk-label', text: label }),
				h('span', { class: 'sh-spacer' }),
				h('span', { class: 'sh-add sh-mono', text: `+${counts.added}` }), h('span', { class: 'sh-del sh-mono', text: `−${counts.removed}` }),
				button({ class: `sh-icon-btn sh-reject${hunk.decision === 'rejected' ? ' is-on' : ''}`, label: `Rejeter le bloc ${label}`, attrs: { 'aria-pressed': String(hunk.decision === 'rejected'), disabled: !hunk.final },
					onClick: () => { ctx.post({ type: 'rejectHunk', path: diff.path, hunkId: hunk.hunkId }); ctx.dispatchLocal({ type: 'local.hunk', path: diff.path, hunkId: hunk.hunkId, decision: 'rejected' }); } }, icon('x', 16)),
				button({ class: `sh-icon-btn sh-accept${hunk.decision === 'accepted' ? ' is-on' : ''}`, label: `Accepter le bloc ${label}`, attrs: { 'aria-pressed': String(hunk.decision === 'accepted'), disabled: !hunk.final },
					onClick: () => { ctx.post({ type: 'acceptHunk', path: diff.path, hunkId: hunk.hunkId }); ctx.dispatchLocal({ type: 'local.hunk', path: diff.path, hunkId: hunk.hunkId, decision: 'accepted' }); } }, icon('check', 16))));
		}
	}
	const pending = state.diffs.some(diff => diff.hunks.some(hunk => hunk.decision === 'pending'));
	const first = state.diffs[0];
	return h('div', { class: 'sh-review-actions-wrap' }, card,
		h('div', { class: 'sh-review-actions' },
			button({ class: 'sh-btn sh-btn-primary', text: 'Tout accepter', attrs: { disabled: !pending || state.status === 'running' }, onClick: () => { ctx.post({ type: 'acceptAll' }); ctx.dispatchLocal({ type: 'local.acceptAll' }); } }),
			button({ class: 'sh-btn', text: 'Ouvrir le diff', onClick: () => ctx.post({ type: 'openDiff', path: first.path }) })));
}
