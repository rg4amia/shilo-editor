/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Repository map, as in Aider: a compact list of the project's files with their main
// definitions (classes, functions, types…), ranked against the question and cut to a budget
// of characters. It gives the model an outline of the code without reading every file.
// No dependency on `vscode`.

/** A file of the map: its path and the definitions found in it. */
export interface RepoMapFile {
	/** Path relative to the project root, with `/`. */
	readonly path: string;
	readonly symbols: readonly string[];
}

const DEFAULT_MAP_CHARS = 4_000;
const MAX_SYMBOLS_PER_FILE = 40;
/** Files in the map, once ranked and cut to the budget. */
const MAX_FILES_IN_MAP = 100;
/** Files opened per build: keeps the map fast on a big project. */
const MAX_READ_FILES = 200;
const MAX_SIGNATURE_CHARS = 140;

/** Extensions whose definitions are extracted. Other files are left out of the map. */
const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|pyi|go|rs|java|cs|kt|kts|swift|rb|php|scala|dart|lua|ex|exs|vue|svelte)$/i;

/** Declaration patterns of each language, by file extension. */
const DECLARATIONS: readonly [RegExp, readonly RegExp[]][] = [
	[/\.(?:[cm]?[jt]sx?|vue|svelte)$/, [
		/^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:class|interface|type|enum|function|namespace)\s+[A-Za-z_$][\w$]*/,
		/^(?:export\s+)?(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>/,
	]],
	[/\.(?:py|pyi|ex|exs|lua)$/, [
		/^(?:async\s+)?def\s+[A-Za-z_]\w*\s*\(|^class\s+[A-Za-z_]\w*/,
	]],
	[/\.go$/, [/^func\s+(?:\([^)]*\)\s*)?[A-Za-z_]\w*\s*[([]|^type\s+[A-Za-z_]\w*/]],
	[/\.rs$/, [/^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+"[^"]+"\s+)?(?:fn|struct|enum|trait|impl|mod)\b[^;{]*/]],
	[/\.(?:java|cs|kt|kts|swift|scala|dart)$/, [
		/^(?:(?:public|private|protected|internal|static|final|abstract|sealed|partial|open|data|override|suspend|inline|export)\s+)*(?:class|interface|enum|record|struct|trait|object)\s+[A-Za-z_]\w*[^{;]*/,
		/^(?:(?:public|private|protected|internal|static|final|abstract|open|override|suspend|inline|tailrec|operator)\s+)*fun\s+[A-Za-z_]\w*\s*\([^)]*/,
	]],
	[/\.php$/, [/^(?:(?:abstract|final|public|private|protected|static)\s+)*(?:class|interface|trait|enum|function)\s+[A-Za-z_]\w*/]],
	[/\.rb$/, [/^(?:def|class|module)\s+[\w:?!]+/]],
];

/** Declaration lines of `path`, cleaned and limited. */
export function extractSymbols(filePath: string, content: string): string[] {
	const patterns = DECLARATIONS.find(([extension]) => extension.test(filePath))?.[1];
	if (!patterns) {
		return [];
	}
	const symbols: string[] = [];
	const seen = new Set<string>();
	for (const raw of content.split('\n')) {
		const line = raw.trim();
		if (!line || /^(\/\/|#|\*|\/\*)/.test(line) || !patterns.some(pattern => pattern.test(line))) {
			continue;
		}
		const symbol = line
			.replace(/\s+/g, ' ')
			.replace(/\s*[:{]\s*$/, '')
			.replace(/\s*;?\s*$/, '')
			.slice(0, MAX_SIGNATURE_CHARS);
		if (!seen.has(symbol)) {
			seen.add(symbol);
			symbols.push(symbol);
		}
		if (symbols.length >= MAX_SYMBOLS_PER_FILE) {
			break;
		}
	}
	return symbols;
}

/** Words of `text`, split on case changes and punctuation, without short words. */
function words(text: string): string[] {
	return [...new Set(text
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.toLowerCase()
		.split(/[^a-z0-9_]+/)
		.filter(word => word.length >= 3))];
}

/** Root files that usually describe the project and its entry points. */
const IMPORTANT_FILES = new Set(['readme.md', 'package.json', 'pyproject.toml', 'cargo.toml', 'go.mod', 'composer.json', 'gemfile', 'makefile']);
const IMPORTANT_STEMS = new Set(['index', 'main', 'app', 'server', 'extension', 'cli', 'agent']);

function fileScore(path: string, symbols: readonly string[], questionTerms: readonly string[]): number {
	const lower = path.toLowerCase();
	const name = lower.slice(lower.lastIndexOf('/') + 1);
	const stem = name.replace(/\.[^.]*$/, '');
	let score = Math.min(symbols.length, 20) / 5;
	if (IMPORTANT_FILES.has(name) || IMPORTANT_STEMS.has(stem)) {
		score += 12;
	}
	score += Math.max(0, 6 - path.split('/').length);
	const symbolText = symbols.join(' ').toLowerCase();
	for (const term of questionTerms) {
		if (name.includes(term)) {
			score += 10;
		} else if (lower.includes(term)) {
			score += 5;
		}
		if (symbolText.includes(term)) {
			score += 3;
		}
	}
	return score;
}

/** Files kept for the question, best matches first, then cut at `maxChars`. */
function renderMap(files: readonly RepoMapFile[], questionTerms: readonly string[], maxChars: number): string {
	const ranked = files
		.filter(file => file.symbols.length > 0)
		.map(file => ({ ...file, score: fileScore(file.path, file.symbols, questionTerms) }))
		.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
	const blocks: string[] = [];
	let used = 0;
	for (const { path, symbols } of ranked.slice(0, MAX_FILES_IN_MAP)) {
		const block = `${path}\n${symbols.map(symbol => `  ${symbol}`).join('\n')}`;
		if (used + block.length + 1 > maxChars) {
			if (blocks.length === 0) {
				blocks.push(block.slice(0, maxChars));
			}
			break;
		}
		blocks.push(block);
		used += block.length + 1;
	}
	return blocks.join('\n');
}

/**
 * Compact map of `files`: one line per file then its main definitions, best matches for
 * `question` first, cut at `maxChars`. Empty when no definition was found.
 */
export function buildRepoMap(files: readonly RepoMapFile[], question = '', maxChars = DEFAULT_MAP_CHARS): string {
	return renderMap(files, words(question), maxChars);
}

/** Reads the files on demand and keeps their symbols for a short time. */
export class RepoMap {
	private readonly cache = new Map<string, { readonly at: number; readonly symbols: readonly string[] }>();
	private readonly read: (relativePath: string) => Promise<string | undefined>;
	private readonly ttlMs: number;
	private readonly now: () => number;

	/**
	 * @param read returns the content of a file relative to the project root, or undefined when
	 *             it cannot be read (binary, removed, too large).
	 * @param ttlMs how long the symbols of a file are reused.
	 * @param now injected clock, for tests.
	 */
	constructor(read: (relativePath: string) => Promise<string | undefined>, ttlMs = 60_000, now: () => number = Date.now) {
		this.read = read;
		this.ttlMs = ttlMs;
		this.now = now;
	}

	/** Forgets one file (changed, created or deleted), or all of them. */
	invalidate(relativePath?: string): void {
		if (relativePath) {
			this.cache.delete(relativePath.replace(/\\/g, '/'));
		} else {
			this.cache.clear();
		}
	}

	/**
	 * Map of `paths` for `question`, cut at `maxChars`. Only the `MAX_READ_FILES` best candidates
	 * are opened, so a big project does not slow the chat down.
	 */
	async build(paths: readonly string[], question: string, maxChars: number): Promise<string> {
		const questionTerms = words(question);
		const candidates = [...new Set(paths)]
			.filter(path => CODE_FILE.test(path))
			.sort((a, b) => fileScore(b, [], questionTerms) - fileScore(a, [], questionTerms) || a.localeCompare(b))
			.slice(0, MAX_READ_FILES);

		const files = await Promise.all(candidates.map(async path => this.symbolsOf(path)));
		return renderMap(files.filter((file): file is RepoMapFile => !!file), questionTerms, maxChars);
	}

	private async symbolsOf(path: string): Promise<RepoMapFile | undefined> {
		const cached = this.cache.get(path);
		if (cached && this.now() - cached.at < this.ttlMs) {
			return { path, symbols: cached.symbols };
		}
		const content = await this.read(path).catch(() => undefined);
		if (content === undefined) {
			this.cache.delete(path);
			return undefined;
		}
		const symbols = extractSymbols(path, content);
		this.cache.set(path, { at: this.now(), symbols });
		return { path, symbols };
	}
}
