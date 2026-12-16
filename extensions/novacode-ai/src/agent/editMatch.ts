/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Tolerant matching for `edit_file`, adapted from opencode's edit tool: the exact text first,
// then with typographic characters normalized, then line by line ignoring trailing spaces.
// No dependency on `vscode`.

/** A range of characters in the file content, `end` excluded. */
export interface EditRange {
	readonly start: number;
	readonly end: number;
}

/** How `old_string` was found: as is, after normalizing typographic characters, or line by line ignoring trailing spaces. */
export type MatchTier = 'exact' | 'unicode' | 'lines';

export interface EditMatch {
	readonly tier: MatchTier;
	readonly ranges: readonly EditRange[];
}

/** Replaces typographic quotes, dashes and spaces with their ASCII form, one character for one, so offsets stay valid. */
export function normalizeForMatch(value: string): string {
	return value
		.replace(/[‘’‚‛]/g, '\'')
		.replace(/[“”„‟]/g, '"')
		.replace(/[‐-―−]/g, '-')
		.replace(/[  -   　]/g, ' ');
}

/** Non-overlapping occurrences of `search` in `content`. */
function occurrences(content: string, search: string): EditRange[] {
	const ranges: EditRange[] = [];
	for (let at = content.indexOf(search); at >= 0; at = content.indexOf(search, at + search.length)) {
		ranges.push({ start: at, end: at + search.length });
	}
	return ranges;
}

/** Runs of whole lines equal to the lines of `search`, ignoring trailing spaces, `\r` and typographic characters. */
function lineOccurrences(content: string, search: string): EditRange[] {
	const lf = search.replace(/\r\n/g, '\n');
	const trailingNewline = lf.endsWith('\n');
	const expected = (trailingNewline ? lf.slice(0, -1) : lf).split('\n').map(line => normalizeForMatch(line.trimEnd()));
	const lines = [...content.matchAll(/[^\n]*(?:\n|$)/g)].filter(match => match[0] !== '').map(match => {
		const newline = match[0].endsWith('\n');
		const text = newline ? match[0].slice(0, -1) : match[0];
		return { start: match.index, end: match.index + match[0].length, contentEnd: match.index + text.length - (text.endsWith('\r') ? 1 : 0), text: normalizeForMatch(text.trimEnd()), newline };
	});
	const ranges: EditRange[] = [];
	for (let i = 0; i + expected.length <= lines.length; i++) {
		const window = lines.slice(i, i + expected.length);
		const last = window[window.length - 1];
		if (window.every((line, k) => line.text === expected[k]) && (!trailingNewline || last.newline)) {
			ranges.push({ start: window[0].start, end: trailingNewline ? last.end : last.contentEnd });
			i += expected.length - 1;
		}
	}
	return ranges;
}

/** `text` with its line endings converted to `\r\n` when `content` uses them. */
export function matchLineEndings(content: string, text: string): string {
	return content.includes('\r\n') && !text.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text;
}

/** Where `oldText` is in `content`, using the most precise tier that finds it; undefined when it is nowhere. */
export function findEditRanges(content: string, oldText: string): EditMatch | undefined {
	if (!oldText.trim()) {
		return undefined;
	}
	const search = matchLineEndings(content, oldText);
	const exact = occurrences(content, search);
	if (exact.length) {
		return { tier: 'exact', ranges: exact };
	}
	const unicode = occurrences(normalizeForMatch(content), normalizeForMatch(search));
	if (unicode.length) {
		return { tier: 'unicode', ranges: unicode };
	}
	const lines = lineOccurrences(content, oldText);
	return lines.length ? { tier: 'lines', ranges: lines } : undefined;
}

/** `content` with every range replaced by `replacement`. Ranges must be sorted and not overlap. */
export function applyRanges(content: string, ranges: readonly EditRange[], replacement: string): string {
	let result = '';
	let cursor = 0;
	for (const range of ranges) {
		result += content.slice(cursor, range.start) + replacement;
		cursor = range.end;
	}
	return result + content.slice(cursor);
}

/** Words of a line, lower-cased: what two almost-identical lines share even when indentation or punctuation differ. */
function tokens(line: string): Set<string> {
	return new Set(normalizeForMatch(line).toLowerCase().split(/[^\p{L}\p{N}_$]+/u).filter(Boolean));
}

/**
 * The lines of `content` that look most like the first meaningful line of `oldText`, numbered, so a model whose
 * `old_string` matched nothing can copy the real text. Undefined when nothing looks alike.
 */
export function closestSnippet(content: string, oldText: string, context = 2): string | undefined {
	const wanted = oldText.split('\n').map(line => line.trim()).find(line => line.length > 2);
	if (!wanted) {
		return undefined;
	}
	const wantedTokens = tokens(wanted);
	if (wantedTokens.size === 0) {
		return undefined;
	}
	const lines = content.split('\n');
	let bestAt = -1;
	let bestScore = 0;
	lines.forEach((line, i) => {
		const lineTokens = tokens(line);
		let shared = 0;
		for (const token of wantedTokens) {
			shared += lineTokens.has(token) ? 1 : 0;
		}
		const score = shared / Math.max(wantedTokens.size, lineTokens.size);
		if (score > bestScore) {
			bestScore = score;
			bestAt = i;
		}
	});
	if (bestAt < 0 || bestScore < 0.5) {
		return undefined;
	}
	const from = Math.max(0, bestAt - context);
	const to = Math.min(lines.length, bestAt + context + 1);
	return lines.slice(from, to).map((line, i) => `${from + i + 1}\t${line.replace(/\r$/, '').slice(0, 200)}`).join('\n');
}
