/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/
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
/** Drawing grid: files read on the left, the modified file in the middle, packages and commands on the right. */
export const LAYOUT = { columnX: 190, row: 50, head: 26, gap: 14 };
const MAX_SHOWN = { read: 7, package: 3, command: 4 };
const GROUP_LABEL = { read: 'LUS', package: 'PACKAGES', command: 'COMMANDES' };
export function buildGraph(state) {
    const center = centerFile(state) ?? state.tools.find(tool => tool.kind === 'read')?.target;
    if (center === undefined) {
        return { groups: [], centerId: undefined, nodes: [], edges: [] };
    }
    const refs = state.insights.flatMap(insight => insight.refs);
    const drafts = { read: [], package: [], command: [] };
    const add = (kind, draft) => {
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
    const nodes = [{ id: center, label: basename(center), kind: 'modified', caption: '', x: 0, y: 0, passive: false }];
    const edges = [];
    const groups = [];
    const columns = [{ x: -LAYOUT.columnX, kinds: ['read'] }, { x: LAYOUT.columnX, kinds: ['package', 'command'] }];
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
