/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/
const BASE_RADIUS = 0.85;
const RING_STEP = 0.2;
const MAX_PER_KIND = 12;
/** Angles in degrees (0 = right, 90 = down) in which the nodes of each category are placed, in order. */
const SLOTS = {
    read: [-150, -30, 155, -90, 25, -165, -15, 180, 0],
    package: [30, 12, 48, 0, 65],
    command: [90, 108, 72, 126, 54],
};
export function basename(path) {
    return path.slice(path.lastIndexOf('/') + 1);
}
/** A package reference: no path separator and no extension, or a scoped name (`@scope/name`). */
export function isPackageRef(ref) {
    if (ref.startsWith('@')) {
        return /^@[\w.-]+\/[\w.-]+$/.test(ref);
    }
    return !ref.includes('/') && !/\.[a-z0-9]{1,5}$/i.test(ref) && /^[\w.-]+$/.test(ref);
}
function importedPackages(state) {
    const found = [];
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
function place(kind, index) {
    const slots = SLOTS[kind];
    const angle = slots[index % slots.length] * Math.PI / 180;
    const radius = BASE_RADIUS + Math.floor(index / slots.length) * RING_STEP;
    // rounded so that the same input gives byte-identical output
    return { x: Math.round(Math.cos(angle) * radius * 1000) / 1000, y: Math.round(Math.sin(angle) * radius * 1000) / 1000 };
}
/** The file changed the most: the center of the graph. */
export function centerFile(state) {
    const score = new Map();
    for (const diff of state.diffs) {
        const lines = diff.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0);
        score.set(diff.path, (score.get(diff.path) ?? 0) + 1000 + lines);
    }
    for (const tool of state.tools) {
        if (tool.kind === 'edit' && tool.status !== 'failed') {
            score.set(tool.target, (score.get(tool.target) ?? 0) + 1);
        }
    }
    let best;
    for (const [path, value] of score) {
        if (best === undefined || value > (score.get(best) ?? 0)) {
            best = path;
        }
    }
    return best;
}
export function buildGraph(state) {
    const center = centerFile(state) ?? state.tools.find(tool => tool.kind === 'read')?.target;
    if (center === undefined) {
        return { centerId: undefined, nodes: [], edges: [] };
    }
    const nodes = [{ id: center, label: basename(center), kind: 'modified', caption: '', x: 0, y: 0, passive: false }];
    const edges = [];
    const counts = { read: 0, package: 0, command: 0 };
    const refs = state.insights.flatMap(insight => insight.refs);
    const add = (kind, id, label, caption, passive) => {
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
export function typeErrorCount(state) {
    const tsc = [...state.tools].reverse().find(tool => tool.kind === 'command' && /\btsc\b/.test(tool.target) && tool.status !== 'running');
    if (!tsc) {
        return undefined;
    }
    const reported = /(?<count>\d+)\s+erreur/i.exec(tsc.summary ?? '')?.groups?.count;
    return reported !== undefined ? Number(reported) : tsc.status === 'ok' ? 0 : undefined;
}
export function inspectNode(state, nodeId) {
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
