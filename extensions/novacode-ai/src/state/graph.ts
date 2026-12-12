/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Impact graph of a mission, derived from the cockpit state. Pure: a hand-made radial layout whose
// positions depend only on (category, order of first appearance), so a node never moves when others appear.

import type { MissionState } from './reducer.ts';

export type GraphNodeKind = 'modified' | 'read' | 'package' | 'command';

export interface GraphNode {
	readonly id: string;
	readonly label: string;
	readonly kind: GraphNodeKind;
	/** Short caption under the node (« modèle copié », « dépendance »…). */
	readonly caption: string;
	/** Center of the node in drawing units (y down); the modified file is at x = 0. */
	readonly x: number;
	readonly y: number;
	/** « +N autres »: stands for nodes that are not drawn. */
	readonly more?: boolean;
	/** True when the agent looked at it without using it: drawn dashed and gray. */
	readonly passive: boolean;
}

export interface GraphEdge {
	readonly from: string;
	readonly to: string;
	readonly passive: boolean;
}

/** Title of a column group (« LUS · 12 »). */
export interface GraphGroup {
	readonly kind: Exclude<GraphNodeKind, 'modified'>;
	readonly label: string;
	readonly x: number;
	readonly y: number;
}

export interface Graph {
	readonly groups: readonly GraphGroup[];
	readonly centerId: string | undefined;
	readonly nodes: readonly GraphNode[];
	readonly edges: readonly GraphEdge[];
}

export interface NodeInspection {
	readonly edits: number;
	readonly repairs: number;
	readonly typeErrors: number | undefined;
	readonly added: number;
	readonly removed: number;
}

export function basename(path: string): string {
	return path.slice(path.lastIndexOf('/') + 1);
}

/** A package reference: no path separator and no extension, or a scoped name (`@scope/name`). */
export function isPackageRef(ref: string): boolean {
	if (ref.startsWith('@')) {
		return /^@[\w.-]+\/[\w.-]+$/.test(ref);
	}
	return !ref.includes('/') && !/\.[a-z0-9]{1,5}$/i.test(ref) && /^[\w.-]+$/.test(ref);
}

function importedPackages(state: MissionState): string[] {
	const found: string[] = [];
	for (const diff of state.diffs) {
		for (const hunk of diff.hunks) {
			for (const line of hunk.lines) {
				const match = line.op === '+' ? /\bfrom\s+['"](?<name>[^'"./][^'"]*)['"]/.exec(line.text) : null;
				const name = match?.groups?.name;
				if (name && name !== 'react') {
					found.push(name);
				}
			}
		}
	}
	return found;
}

/** The file changed the most: the center of the graph. */
export function centerFile(state: MissionState): string | undefined {
	const score = new Map<string, number>();
	for (const diff of state.diffs) {
		const lines = diff.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0);
		score.set(diff.path, (score.get(diff.path) ?? 0) + 1000 + lines);
	}
	for (const tool of state.tools) {
		if (tool.kind === 'edit' && tool.status !== 'failed') {
			score.set(tool.target, (score.get(tool.target) ?? 0) + 1);
		}
	}
	let best: string | undefined;
	for (const [path, value] of score) {
		if (best === undefined || value > (score.get(best) ?? 0)) {
			best = path;
		}
	}
	return best;
}

/** Drawing grid: files read on the left, the modified file in the middle, packages and commands on the right. */
export const LAYOUT = { columnX: 190, row: 50, head: 26, gap: 14 } as const;
const MAX_SHOWN: Readonly<Record<Exclude<GraphNodeKind, 'modified'>, number>> = { read: 7, package: 3, command: 4 };
const GROUP_LABEL: Readonly<Record<Exclude<GraphNodeKind, 'modified'>, string>> = { read: 'LUS', package: 'PACKAGES', command: 'COMMANDES' };

export function buildGraph(state: MissionState): Graph {
	const center = centerFile(state) ?? state.tools.find(tool => tool.kind === 'read')?.target;
	if (center === undefined) {
		return { groups: [], centerId: undefined, nodes: [], edges: [] };
	}
	const refs = state.insights.flatMap(insight => insight.refs);
	type Draft = { id: string; label: string; caption: string; passive: boolean };
	const drafts: Record<Exclude<GraphNodeKind, 'modified'>, Draft[]> = { read: [], package: [], command: [] };
	const add = (kind: Exclude<GraphNodeKind, 'modified'>, draft: Draft): void => {
		if (draft.id !== center && !drafts[kind].some(entry => entry.id === draft.id)) {
			drafts[kind].push(draft);
		}
	};
	let referenced = 0;
	for (const tool of state.tools) {
		if (tool.kind === 'read' && tool.target !== center && !drafts.read.some(entry => entry.id === tool.target)) {
			const used = refs.includes(tool.target);
			add('read', { id: tool.target, label: basename(tool.target), caption: used ? (referenced++ === 0 ? 'modèle copié' : 'style de référence') : 'consulté', passive: !used });
		}
	}
	for (const name of [...refs.filter(isPackageRef), ...importedPackages(state)]) {
		add('package', { id: `pkg:${name}`, label: name, caption: 'dépendance', passive: false });
	}
	for (const tool of state.tools) {
		if (tool.kind === 'command') {
			const caption = tool.status === 'running' ? 'en cours' : tool.status === 'ok' ? 'réussi' : tool.status === 'cancelled' ? 'interrompu' : tool.status === 'repaired' ? 'réparé' : 'échec';
			add('command', { id: `cmd:${tool.target}`, label: tool.target, caption, passive: false });
		}
	}
	// What was used comes first; commands: the latest ones matter most.
	drafts.read.sort((a, b) => Number(a.passive) - Number(b.passive));
	drafts.command.reverse();

	const nodes: GraphNode[] = [{ id: center, label: basename(center), kind: 'modified', caption: '', x: 0, y: 0, passive: false }];
	const edges: GraphEdge[] = [];
	const groups: GraphGroup[] = [];
	const columns: { x: number; kinds: Exclude<GraphNodeKind, 'modified'>[] }[] = [{ x: -LAYOUT.columnX, kinds: ['read'] }, { x: LAYOUT.columnX, kinds: ['package', 'command'] }];
	for (const column of columns) {
		const blocks = column.kinds.filter(kind => drafts[kind].length > 0).map(kind => {
			const all = drafts[kind];
			const shown = all.slice(0, MAX_SHOWN[kind]);
			const hidden = all.length - shown.length;
			return { kind, all: all.length, shown, hidden, rows: shown.length + (hidden > 0 ? 1 : 0) };
		});
		const height = blocks.reduce((sum, block) => sum + LAYOUT.head + block.rows * LAYOUT.row, 0) + Math.max(0, blocks.length - 1) * LAYOUT.gap;
		let top = -height / 2;
		for (const block of blocks) {
			groups.push({ kind: block.kind, label: `${GROUP_LABEL[block.kind]} · ${block.all}`, x: column.x, y: top + LAYOUT.head / 2 });
			top += LAYOUT.head;
			block.shown.forEach((draft, index) => {
				nodes.push({ ...draft, kind: block.kind, x: column.x, y: top + index * LAYOUT.row + LAYOUT.row / 2 });
				edges.push({ from: draft.id, to: center, passive: draft.passive });
			});
			if (block.hidden > 0) {
				nodes.push({ id: `more:${block.kind}`, label: `+${block.hidden} autres`, kind: block.kind, caption: '', x: column.x, y: top + block.shown.length * LAYOUT.row + LAYOUT.row / 2, passive: true, more: true });
			}
			top += block.rows * LAYOUT.row + LAYOUT.gap;
		}
	}
	return { groups, centerId: center, nodes, edges };
}

/** Type errors reported by a `tsc` command; undefined when none ran. */
export function typeErrorCount(state: MissionState): number | undefined {
	const tsc = [...state.tools].reverse().find(tool => tool.kind === 'command' && /\btsc\b/.test(tool.target) && tool.status !== 'running');
	if (!tsc) {
		return undefined;
	}
	const reported = /(?<count>\d+)\s+erreur/i.exec(tsc.summary ?? '')?.groups?.count;
	return reported !== undefined ? Number(reported) : tsc.status === 'ok' ? 0 : undefined;
}

export function inspectNode(state: MissionState, nodeId: string): NodeInspection {
	const diff = state.diffs.find(file => file.path === nodeId);
	const hunks = diff?.hunks.length ?? 0;
	const lines = diff?.hunks.flatMap(hunk => hunk.lines) ?? [];
	const editTools = state.tools.filter(tool => tool.kind === 'edit' && tool.target === nodeId && tool.status !== 'failed').length;
	return {
		edits: Math.max(hunks, editTools),
		repairs: state.repairs.filter(repair => repair.target === nodeId).length,
		typeErrors: typeErrorCount(state),
		added: lines.filter(line => line.op === '+').length,
		removed: lines.filter(line => line.op === '-').length,
	};
}
