/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Graph view: impact graph (SVG, radial layout computed in src/state/graph.ts), legend, inspector, session timeline.

import type { CockpitEvent } from '../src/protocol/events.ts';
import type { MissionState, TimelineTick } from '../src/state/reducer.ts';
import { buildGraph, inspectNode, type Graph, type GraphNode } from '../src/state/graph.ts';
import { button, h, icon, s } from './dom.ts';
import { clock, plural } from './format.ts';
import type { Ctx } from './context.ts';

const SCALE_X = 210;
const SCALE_Y = 120;
const CHAR_WIDTH = 6.6;

export interface GraphViewState {
	zoom: number;
}

export function renderGraphView(ctx: Ctx, state: MissionState, events: readonly CockpitEvent[], view: GraphViewState, rerender: () => void): HTMLElement {
	const graph = buildGraph(state);
	const selected = ctx.selection.nodeId && graph.nodes.some(node => node.id === ctx.selection.nodeId) ? ctx.selection.nodeId : graph.centerId;
	return h('div', { class: 'sh-view sh-graph-view' },
		h('div', { class: 'sh-graph-head' },
			h('h2', { class: 'sh-h2', text: 'Impact de la mission' }),
			h('span', { class: 'sh-badge', text: 'Modifier' }),
			h('span', { class: 'sh-spacer' }),
			h('span', { class: 'sh-meta', text: `${plural(graph.nodes.length, 'nœud', 'nœuds')} · ${plural(graph.edges.length, 'lien', 'liens')}` })),
		graph.nodes.length === 0
			? h('p', { class: 'sh-empty', text: 'Le graphe apparaît dès que Shilo lit ou modifie un fichier.' })
			: canvas(ctx, graph, selected, view, rerender),
		legend(),
		selected && inspector(ctx, state, graph, selected),
		timeline(ctx, state, events, rerender));
}

function nodePosition(node: GraphNode): { x: number; y: number } {
	return { x: node.x * SCALE_X, y: node.y * SCALE_Y };
}

function nodeWidth(node: GraphNode): number {
	return Math.min(190, node.label.length * CHAR_WIDTH + 28);
}

function canvas(ctx: Ctx, graph: Graph, selected: string | undefined, view: GraphViewState, rerender: () => void): HTMLElement {
	const svg = s('svg', { class: 'sh-graph-svg', viewBox: '-250 -160 500 320', role: 'group', 'aria-label': 'Graphe d\'impact de la mission' });
	const world = s('g', { transform: `scale(${view.zoom})` });
	const byId = new Map(graph.nodes.map(node => [node.id, node]));
	for (const edge of graph.edges) {
		const from = byId.get(edge.from), to = byId.get(edge.to);
		if (from && to) {
			const a = nodePosition(from), b = nodePosition(to);
			world.append(s('line', { class: `sh-edge${edge.passive ? ' is-passive' : ''} is-${from.kind}`, x1: a.x, y1: a.y, x2: b.x, y2: b.y }));
		}
	}
	for (const node of graph.nodes) {
		const { x, y } = nodePosition(node);
		const width = nodeWidth(node);
		const height = node.kind === 'modified' ? 34 : 26;
		const group = s('g', {
			class: `sh-gnode is-${node.kind}${node.passive ? ' is-passive' : ''}${node.id === selected ? ' is-selected' : ''}`, transform: `translate(${x} ${y})`,
			role: 'button', tabindex: 0, 'aria-label': `${node.label}${node.caption ? `, ${node.caption}` : ''}`, 'aria-pressed': String(node.id === selected),
		});
		group.append(s('rect', { x: -width / 2, y: -height / 2, width, height, rx: node.kind === 'modified' ? 10 : 8 }));
		const label = s('text', { class: 'sh-gnode-label', x: 0, y: 4, 'text-anchor': 'middle' });
		label.textContent = node.label;
		group.append(label);
		if (node.caption) {
			const caption = s('text', { class: 'sh-gnode-caption', x: 0, y: height / 2 + 13, 'text-anchor': 'middle' });
			caption.textContent = node.caption;
			group.append(caption);
		}
		const choose = (): void => ctx.select(node.id);
		group.addEventListener('click', choose);
		group.addEventListener('keydown', event => {
			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				choose();
			}
		});
		world.append(group);
	}
	svg.append(world);
	const zoom = (delta: number): void => {
		view.zoom = Math.min(1.6, Math.max(0.7, Math.round((view.zoom + delta) * 10) / 10));
		rerender();
	};
	return h('div', { class: 'sh-card sh-graph-canvas' },
		h('div', { class: 'sh-radar', attrs: { 'aria-hidden': 'true' } }),
		svg,
		h('div', { class: 'sh-zoom' },
			button({ class: 'sh-icon-btn', label: 'Zoom avant', onClick: () => zoom(0.1) }, icon('plus', 16)),
			button({ class: 'sh-icon-btn', label: 'Zoom arrière', onClick: () => zoom(-0.1) }, icon('minus', 16))));
}

function legend(): HTMLElement {
	const item = (cls: string, text: string): HTMLElement => h('span', { class: 'sh-legend-item' }, h('span', { class: `sh-legend-dot ${cls}`, attrs: { 'aria-hidden': 'true' } }), text);
	return h('div', { class: 'sh-legend' }, item('is-modified', 'Modifié'), item('is-read', 'Lu'), item('is-package', 'Package'), item('is-command', 'Commande'), h('span', { class: 'sh-legend-item' }, h('span', { class: 'sh-legend-dash', attrs: { 'aria-hidden': 'true' } }), 'Consulté sans effet'));
}

function preserved(state: MissionState): string {
	const names = state.checks.filter(check => check.status === 'pass' && /conserv/i.test(check.name))
		.map(check => check.name.replace(/\s+conserv\S*$/i, '').replace(/\s+et reset/i, ', reset').trim());
	return names.length ? `Conservé : ${names.join(', ')}.` : '';
}

function inspector(ctx: Ctx, state: MissionState, graph: Graph, nodeId: string): HTMLElement {
	const node = graph.nodes.find(candidate => candidate.id === nodeId);
	if (!node) {
		return h('div');
	}
	const isFile = node.kind === 'modified' || node.kind === 'read';
	const stats = inspectNode(state, nodeId);
	const tile = (value: string, label: string, tone = ''): HTMLElement => h('div', { class: 'sh-tile' }, h('div', { class: `sh-tile-value ${tone}`, text: value }), h('div', { class: 'sh-tile-label', text: label }));
	return h('section', { class: 'sh-card sh-inspector', attrs: { 'aria-label': `Inspecteur : ${node.label}` } },
		h('header', { class: 'sh-inspector-head' }, h('h3', { class: 'sh-mono sh-inspector-title', text: node.label }), h('span', { class: 'sh-spacer' }),
			node.kind === 'modified' && state.diffs.some(diff => diff.path === nodeId)
				? button({ class: 'sh-link', label: `Voir le diff de ${node.label}`, text: 'Voir le diff →', onClick: () => ctx.post({ type: 'openDiff', path: nodeId }) })
				: isFile ? button({ class: 'sh-link', label: `Ouvrir ${node.label}`, text: 'Ouvrir →', onClick: () => ctx.post({ type: 'openFile', path: nodeId }) }) : false),
		node.kind === 'modified'
			? h('div', { class: 'sh-tiles' },
				tile(String(stats.edits), plural(stats.edits, 'modification', 'modifications').replace(/^\d+ /, '')),
				tile(String(stats.repairs), stats.repairs > 1 ? 'auto-réparées' : 'auto-réparée', stats.repairs ? 'sh-warn' : ''),
				tile(stats.typeErrors === undefined ? '—' : String(stats.typeErrors), 'erreur de type', stats.typeErrors === 0 ? 'sh-ok' : stats.typeErrors ? 'sh-del' : ''))
			: h('p', { class: 'sh-muted', text: node.caption || 'Élément de contexte de la mission.' }),
		node.kind === 'modified' && preserved(state) && h('p', { class: 'sh-preserved', text: preserved(state) }));
}

// ---------- timeline ----------

const TICK_TONE: Record<string, string> = { read: 'is-read', search: 'is-read', edit: 'is-edit', command: 'is-command' };

function tickTone(tick: TimelineTick): string {
	if (tick.failed) {
		return 'is-warn';
	}
	if (tick.kind) {
		return TICK_TONE[tick.kind];
	}
	return tick.type === 'insight' ? 'is-package' : tick.type === 'plan.updated' ? 'is-package' : tick.type === 'check.result' ? 'is-command' : 'is-edit';
}

function timeline(ctx: Ctx, state: MissionState, events: readonly CockpitEvent[], rerender: () => void): HTMLElement {
	const total = Math.max(1, state.elapsedMs);
	const full = ctx.state.timeline;
	const head = ctx.replaying.head === undefined ? total : Math.min(total, ctx.replaying.head);
	const interesting = full.filter(tick => tick.type !== 'usage' && tick.type !== 'status');
	const failedTick = interesting.find(tick => tick.failed);
	const track = h('div', { class: 'sh-track' },
		h('div', { class: 'sh-track-fill', css: { width: `${(head / total) * 100}%` } }),
		...interesting.map(tick => h('span', { class: `sh-tick ${tickTone(tick)}`, css: { left: `${(tick.t / total) * 100}%` }, attrs: { title: `${clock(tick.t)} ${tick.label}` } })),
		h('span', { class: 'sh-playhead', css: { left: `${(head / total) * 100}%` }, attrs: { 'aria-hidden': 'true' } }));
	const slider = h('input', {
		class: 'sh-scrub', attrs: { type: 'range', min: 0, max: Math.round(total), step: 250, value: Math.round(head), 'aria-label': 'Position dans la session', 'aria-valuetext': clock(head) },
		on: { input: event => { ctx.replaying.head = Number((event.target as HTMLInputElement).value); rerender(); } },
	});
	return h('section', { class: 'sh-card sh-timeline', attrs: { 'aria-label': 'Timeline de la session' } },
		h('header', { class: 'sh-timeline-head' }, h('h3', { class: 'sh-h3', text: 'Timeline de la session' }), h('span', { class: 'sh-spacer' }),
			button({ class: 'sh-btn sh-btn-accent', label: 'Rejouer la session à 4 fois la vitesse', onClick: () => ctx.replay(), attrs: { disabled: events.length === 0 } }, icon('play', 13), 'Rejouer')),
		h('div', { class: 'sh-track-wrap' }, track, slider),
		h('div', { class: 'sh-track-labels sh-mono' }, h('span', { text: '00:00' }),
			failedTick && h('span', { class: 'sh-warn', text: `${clock(failedTick.t)} ${failedTick.label.toLowerCase().includes('rejet') ? 'patch rejeté' : 'échec'}` }),
			h('span', { text: clock(total) })));
}
