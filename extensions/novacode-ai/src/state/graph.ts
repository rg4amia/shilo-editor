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
	/** Position in the unit square centered on 0: x and y in [-1, 1], y down. */
	readonly x: number;
	readonly y: number;
	/** True when the agent looked at it without using it: drawn dashed and gray. */
	readonly passive: boolean;
}

export interface GraphEdge {
	readonly from: string;
	readonly to: string;
	readonly passive: boolean;
}

export interface Graph {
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

const BASE_RADIUS = 0.85;
const RING_STEP = 0.2;
const MAX_PER_KIND = 12;

/** Angles in degrees (0 = right, 90 = down) in which the nodes of each category are placed, in order. */
const SLOTS: Readonly<Record<Exclude<GraphNodeKind, 'modified'>, readonly number[]>> = {
	read: [-150, -30, 155, -90, 25, -165, -15, 180, 0],
	package: [30, 12, 48, 0, 65],
	command: [90, 108, 72, 126, 54],
};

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

function place(kind: Exclude<GraphNodeKind, 'modified'>, index: number): { x: number; y: number } {
	const slots = SLOTS[kind];
	const angle = slots[index % slots.length] * Math.PI / 180;
	const radius = BASE_RADIUS + Math.floor(index / slots.length) * RING_STEP;
	// rounded so that the same input gives byte-identical output
	return { x: Math.round(Math.cos(angle) * radius * 1000) / 1000, y: Math.round(Math.sin(angle) * radius * 1000) / 1000 };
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

export function buildGraph(state: MissionState): Graph {
	const center = centerFile(state) ?? state.tools.find(tool => tool.kind === 'read')?.target;
	if (center === undefined) {
		return { centerId: undefined, nodes: [], edges: [] };
	}
	const nodes: GraphNode[] = [{ id: center, label: basename(center), kind: 'modified', caption: '', x: 0, y: 0, passive: false }];
	const edges: GraphEdge[] = [];
	const counts = { read: 0, package: 0, command: 0 };
	const refs = state.insights.flatMap(insight => insight.refs);
	const add = (kind: Exclude<GraphNodeKind, 'modified'>, id: string, label: string, caption: string, passive: boolean): void => {
		if (nodes.some(node => node.id === id) || counts[kind] >= MAX_PER_KIND) {
			return;
		}
		nodes.push({ id, label, kind, caption, passive, ...place(kind, counts[kind]++) });
		edges.push({ from: id, to: center, passive });
	};

	let referenced = 0;
	for (const tool of state.tools) {
		if (tool.kind === 'read' && tool.target !== center) {
			const used = refs.includes(tool.target);
			add('read', tool.target, basename(tool.target), used ? (referenced++ === 0 ? 'modèle copié' : 'style de référence') : 'consulté', !used);
		}
	}
	const packages = [...refs.filter(isPackageRef), ...importedPackages(state)];
	for (const name of packages) {
		add('package', `pkg:${name}`, name, 'dépendance', false);
	}
	for (const tool of state.tools) {
		if (tool.kind === 'command') {
			const caption = tool.status === 'running' ? 'à venir' : tool.status === 'ok' ? 'réussi' : tool.status === 'cancelled' ? 'interrompu' : 'échec';
			add('command', `cmd:${tool.target}`, tool.target, caption, false);
		}
	}
	return { centerId: center, nodes, edges };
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
