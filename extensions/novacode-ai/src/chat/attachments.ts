/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Chat attachments: classification, limits and message building. No dependency on `vscode`.

import type { ContentPart } from '../azureClient';

export type AttachmentKind = 'text' | 'document' | 'image';

export interface Attachment {
	readonly id: string;
	readonly name: string;
	readonly kind: AttachmentKind;
	readonly size: number;
	/** Extracted or raw text (text and document kinds). */
	readonly text?: string;
	/** `data:` URL (image kind). */
	readonly dataUrl?: string;
}

export const MAX_ATTACHMENTS = 5;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_ATTACHMENT_TEXT_CHARS = 60_000;

const DOCUMENT_EXT = new Set(['.docx', '.pdf', '.xlsx']);
const IMAGE_MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const BINARY_EXT = new Set(['.zip', '.gz', '.tar', '.exe', '.dmg', '.bin', '.mp3', '.mp4', '.mov', '.pptx', '.doc', '.xls', '.ppt', '.sqlite', '.db', '.psd', '.ico', '.woff', '.woff2', '.ttf', '.so', '.dylib', '.class', '.jar']);

function extension(name: string): string {
	const dot = name.lastIndexOf('.');
	return dot < 0 ? '' : name.slice(dot).toLowerCase();
}

export function imageMime(name: string): string | undefined {
	return IMAGE_MIME[extension(name)];
}

/** Returns undefined for formats that cannot be attached (known binaries). Unknown extensions are tried as text. */
export function classifyAttachment(name: string): AttachmentKind | undefined {
	const ext = extension(name);
	if (IMAGE_MIME[ext]) {
		return 'image';
	}
	if (DOCUMENT_EXT.has(ext)) {
		return 'document';
	}
	return BINARY_EXT.has(ext) ? undefined : 'text';
}

export function truncateAttachmentText(text: string): string {
	return text.length > MAX_ATTACHMENT_TEXT_CHARS ? `${text.slice(0, MAX_ATTACHMENT_TEXT_CHARS)}\n[… tronqué, ${text.length - MAX_ATTACHMENT_TEXT_CHARS} caractères omis]` : text;
}

/**
 * Builds the user message content. Text attachments are inlined before the question.
 * Images become `image_url` parts only when `withImages` is true (they are not kept in history).
 */
export function buildUserContent(question: string, attachments: readonly Attachment[], withImages: boolean): string | ContentPart[] {
	const blocks = attachments
		.filter(a => a.text !== undefined)
		.map(a => `Pièce jointe : ${a.name}\n\`\`\`\n${a.text}\n\`\`\``);
	const skipped = attachments.filter(a => a.kind === 'image' && !withImages).map(a => a.name);
	if (skipped.length) {
		blocks.push(`[Image(s) jointe(s) lors d'un échange précédent : ${skipped.join(', ')}]`);
	}
	const text = blocks.length ? `${blocks.join('\n\n')}\n\n---\n${question}` : question;
	const images = withImages ? attachments.filter(a => a.kind === 'image' && a.dataUrl) : [];
	if (images.length === 0) {
		return text;
	}
	return [{ type: 'text', text }, ...images.map((a): ContentPart => ({ type: 'image_url', image_url: { url: a.dataUrl! } }))];
}

const PASTED_IMAGE = /^data:(?<mime>image\/(?:png|jpeg|gif|webp));base64,(?<data>[A-Za-z0-9+/]+={0,2})$/;
const MIME_EXT: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' };

/**
 * Validates an image pasted or dropped in the webview (untrusted `data:` URL).
 * Returns undefined when the format is not an allowed image or exceeds MAX_IMAGE_BYTES.
 */
export function imageFromDataUrl(id: string, name: unknown, dataUrl: unknown): Attachment | undefined {
	if (typeof dataUrl !== 'string' || dataUrl.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 64) {
		return undefined;
	}
	const match = PASTED_IMAGE.exec(dataUrl);
	if (!match?.groups) {
		return undefined;
	}
	const data = match.groups.data;
	const size = Math.floor(data.length * 3 / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
	if (size === 0 || size > MAX_IMAGE_BYTES) {
		return undefined;
	}
	const ext = MIME_EXT[match.groups.mime];
	const base = typeof name === 'string' ? name.replace(/[^\w.\- ]+/g, '').replace(/^[.\s]+/, '').trim().slice(0, 80) : '';
	const safeName = base && imageMime(base) === match.groups.mime ? base : `${base.replace(/\.[^.]*$/, '') || 'capture'}${ext}`;
	return { id, name: safeName, kind: 'image', size, dataUrl };
}
