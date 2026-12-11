/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Context mentions inspired by Cline: `@problems` (editor diagnostics), `@terminal` (output of
// the last command), `@git-changes` (uncommitted diff) and `@url https://…` (web page text).
// No dependency on `vscode`; chatView.ts fills each mention with real data.

export type ContextMentionName = 'problems' | 'terminal' | 'git-changes' | 'url';

const MENTION_HELP: Readonly<Record<ContextMentionName, string>> = {
	problems: 'erreurs et avertissements du projet',
	terminal: 'sortie de la dernière commande',
	'git-changes': 'modifications git non commitées',
	url: 'texte d\'une page web',
};

/** The sentence that lists the context mentions in the system prompt, built from the registry. */
export function contextMentionHelp(): string {
	return CONTEXT_MENTION_NAMES
		.map(name => name === 'url' ? `@url <adresse> (${MENTION_HELP.url})` : `@${name} (${MENTION_HELP[name]})`)
		.join(', ');
}

export interface ContextMention {
	readonly name: ContextMentionName;
	readonly url?: string;
}

/** Names accepted after `@`; they are not file paths. */
export const CONTEXT_MENTION_NAMES: readonly ContextMentionName[] = ['problems', 'terminal', 'git-changes', 'url'];

/** Most page source bytes downloaded for `@url`; the rest of the page is not read. */
export const MAX_URL_BYTES = 200_000;

/** Most characters attached for `@url`, after HTML removal. */
export const MAX_URL_CHARS = 40_000;

const MENTION = /(?:^|[\s(])@(?:(?<name>problems|terminal|git-changes)\b|url\s+(?<url>https?:\/\/[^\s<>"'`]+))/gi;

function mentionKey(mention: ContextMention): string {
	return mention.url ? `url:${mention.url}` : mention.name;
}

/** Joins mention lists in order, without duplicates. */
export function mergeContextMentions(...lists: readonly (readonly ContextMention[])[]): ContextMention[] {
	const found = new Map<string, ContextMention>();
	for (const list of lists) {
		for (const mention of list) {
			found.set(mentionKey(mention), mention);
		}
	}
	return [...found.values()];
}

/** Context mentions written in `text`, in order, without duplicates. */
export function extractContextMentions(text: string): ContextMention[] {
	const mentions: ContextMention[] = [];
	for (const match of text.matchAll(MENTION)) {
		const name = match.groups?.name;
		const url = match.groups?.url;
		const mention: ContextMention | undefined = url ? { name: 'url', url } : name ? { name: name as ContextMentionName } : undefined;
		if (mention) {
			mentions.push(mention);
		}
	}
	return mergeContextMentions(mentions);
}

export interface ContextCommand {
	/** Context mentions asked for by the command, in order, without duplicates. */
	readonly mentions: ContextMention[];
	/** Arguments that name neither a mention nor a valid address. */
	readonly unknown: string[];
}

const URL_ARGUMENT = /^https?:\/\/[^\s<>"'`]+$/i;

/**
 * Reads the arguments of `/context`: `/context problems terminal git-changes url https://…`.
 * Names are case-insensitive. Returns undefined when `text` is not the `/context` command.
 */
export function parseContextCommand(text: string): ContextCommand | undefined {
	const match = /^\s*\/context(?:\s+([\s\S]*))?$/i.exec(text);
	if (!match) {
		return undefined;
	}
	const mentions: ContextMention[] = [];
	const unknown: string[] = [];
	const tokens = (match[1] ?? '').split(/\s+/).filter(Boolean);
	for (let index = 0; index < tokens.length; index++) {
		const token = tokens[index];
		const name = token.toLowerCase();
		if (name === 'url') {
			const address = tokens[index + 1];
			if (address && URL_ARGUMENT.test(address)) {
				mentions.push({ name: 'url', url: address });
				index++;
			} else {
				unknown.push(`${token} (adresse http(s) attendue)`);
			}
		} else if (name === 'problems' || name === 'terminal' || name === 'git-changes') {
			mentions.push({ name });
		} else {
			unknown.push(token);
		}
	}
	return { mentions: mergeContextMentions(mentions), unknown };
}

/** The part of a web response needed to read its body with a size limit. */
export interface LimitedBodySource {
	readonly body?: ReadableStream<Uint8Array> | null;
	arrayBuffer?(): Promise<ArrayBuffer>;
}

/**
 * Reads a response body and stops after `maxBytes`, so a big page is never fully downloaded.
 * `truncated` says the response was longer than the limit.
 */
export async function readLimitedBody(source: LimitedBodySource, maxBytes = MAX_URL_BYTES): Promise<{ text: string; truncated: boolean }> {
	const chunks: Uint8Array[] = [];
	let size = 0;
	let truncated = false;
	if (source.body) {
		const reader = source.body.getReader();
		try {
			for (;;) {
				const { done, value } = await reader.read();
				if (done) {
					break;
				}
				if (!value || value.byteLength === 0) {
					continue;
				}
				const room = maxBytes - size;
				if (value.byteLength > room) {
					chunks.push(value.subarray(0, Math.max(room, 0)));
					size = maxBytes;
					truncated = true;
					break;
				}
				chunks.push(value);
				size += value.byteLength;
			}
		} finally {
			if (truncated) {
				await reader.cancel().catch(() => undefined);
			}
		}
	} else {
		const all = new Uint8Array(source.arrayBuffer ? await source.arrayBuffer() : new ArrayBuffer(0));
		truncated = all.byteLength > maxBytes;
		chunks.push(all.subarray(0, maxBytes));
		size = Math.min(all.byteLength, maxBytes);
	}
	const bytes = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return { text: new TextDecoder().decode(bytes), truncated };
}

const ENTITIES: Record<string, string> = {
	amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', copy: '©', reg: '®',
	agrave: 'à', acirc: 'â', aelig: 'æ', ccedil: 'ç', eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', icirc: 'î', iuml: 'ï', ocirc: 'ô', oelig: 'œ', ugrave: 'ù', ucirc: 'û', uuml: 'ü', euro: '€', deg: '°', laquo: '«', raquo: '»', middot: '·', times: '×', divide: '÷', plusmn: '±', sup2: '²', sup3: '³', frac12: '½', frac14: '¼', frac34: '¾',
};

/** Plain text of an HTML page: scripts and styles removed, tags stripped, entities decoded. */
export function htmlToText(html: string): string {
	return html
		.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
		.replace(/<!--[\s\S]*?-->/g, ' ')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, code: string) => {
			if (code.startsWith('#')) {
				const value = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
				return Number.isFinite(value) && value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : all;
			}
			return ENTITIES[code.toLowerCase()] ?? all;
		})
		.replace(/[ \t\f\v]+/g, ' ')
		.replace(/ *\n */g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}
