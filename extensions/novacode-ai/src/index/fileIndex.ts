/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// In-memory index of the project's files (relative paths) with fuzzy search and a short
// project map. No dependency on `vscode`.

export const INDEX_EXCLUDE_GLOB = '**/{node_modules,.git,vendor,dist,out,build,storage,graphify-out,.next,.venv,__pycache__,coverage}/**';
export const MAX_INDEXED_FILES = 50_000;

function basename(p: string): string {
	return p.slice(p.lastIndexOf('/') + 1);
}

function isSubsequence(needle: string, haystack: string): boolean {
	let i = 0;
	for (let j = 0; j < haystack.length && i < needle.length; j++) {
		if (haystack[j] === needle[i]) {
			i++;
		}
	}
	return i === needle.length;
}

/** Score (higher is better), or 0 when the path does not match every query term. */
export function scorePath(relativePath: string, query: string): number {
	const path = relativePath.toLowerCase();
	const name = basename(path);
	const stem = name.replace(/\.[^.]*$/, '');
	let total = 0;
	for (const term of query.toLowerCase().split(/\s+/).filter(Boolean)) {
		if (name === term || stem === term) {
			total += 100;
		} else if (name.startsWith(term)) {
			total += 70;
		} else if (name.includes(term)) {
			total += 50;
		} else if (path.includes(term)) {
			total += 30;
		} else if (isSubsequence(term, name)) {
			total += 10;
		} else {
			return 0;
		}
	}
	return total - Math.min(path.length / 100, 5);
}

export class FileIndex {
	private readonly files = new Set<string>();
	private readonly isExcluded: (relativePath: string) => boolean;

	/** @param isExcluded paths for which this returns true (e.g. secrets) are never indexed. */
	constructor(isExcluded: (relativePath: string) => boolean = () => false) {
		this.isExcluded = isExcluded;
	}

	/** Replaces the whole index. Sensitive files (.env, keys) are never indexed. */
	replaceAll(paths: readonly string[]): void {
		this.files.clear();
		for (const p of paths.slice(0, MAX_INDEXED_FILES)) {
			this.add(p);
		}
	}

	add(relativePath: string): void {
		const normalized = relativePath.replace(/\\/g, '/');
		if (!this.isExcluded(normalized) && this.files.size < MAX_INDEXED_FILES) {
			this.files.add(normalized);
		}
	}

	remove(relativePath: string): void {
		this.files.delete(relativePath.replace(/\\/g, '/'));
	}

	get size(): number {
		return this.files.size;
	}

	/** Every indexed path, in no particular order. */
	all(): string[] {
		return [...this.files];
	}

	search(query: string, limit = 20): string[] {
		const scored: { path: string; score: number }[] = [];
		for (const path of this.files) {
			const score = scorePath(path, query);
			if (score > 0) {
				scored.push({ path, score });
			}
		}
		return scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, limit).map(e => e.path);
	}

	/** Short map for the system prompt: file count and the busiest top-level folders. */
	summary(maxFolders = 12): string {
		if (this.files.size === 0) {
			return '';
		}
		const counts = new Map<string, number>();
		for (const path of this.files) {
			const slash = path.indexOf('/');
			const top = slash < 0 ? '(racine)' : `${path.slice(0, slash)}/`;
			counts.set(top, (counts.get(top) ?? 0) + 1);
		}
		const folders = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, maxFolders).map(([name, n]) => `${name} (${n})`);
		return `${this.files.size} fichiers indexés. Dossiers principaux : ${folders.join(', ')}.`;
	}
}
