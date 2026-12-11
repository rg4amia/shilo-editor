/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Builds the project context attached to a chat message. No dependency on `vscode`.

export const MAX_FILE_CHARS = 24_000;
export const MAX_GRAPH_CHARS = 6_000;

export interface FileContext {
	/** Workspace-relative path (never absolute). */
	readonly relativePath: string;
	readonly languageId: string;
	readonly content: string;
	/** Selected text, when the user has a selection. */
	readonly selection?: string;
}

export interface ContextParts {
	readonly file?: FileContext;
	/** File content already compressed by rtk, if available. */
	readonly compressedContent?: string;
	/** Excerpt of the graphify knowledge graph relevant to the question. */
	readonly graphExcerpt?: string;
}

export interface BuiltContext {
	readonly text: string;
	/** Human-readable summary shown to the user before sending. */
	readonly summary: string;
}

function truncate(text: string, max: number): { text: string; truncated: boolean } {
	return text.length > max ? { text: text.slice(0, max), truncated: true } : { text, truncated: false };
}

const SECRET_FILE = /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|pfx)|id_(rsa|ed25519)|credentials(\.json)?|secrets?\..*)$/i;

/** Files that commonly hold secrets are never attached. */
export function isSensitivePath(relativePath: string): boolean {
	return SECRET_FILE.test(relativePath.replace(/\\/g, '/'));
}

const SHILO_OUTPUT = /^(?:\.\/)?\.shilo\/(?:traces|tool-output)(?:\/|$)/;

/** Shilo's own run logs and saved tool outputs: never project sources, never attached as context. */
export function isShiloOutputPath(relativePath: string): boolean {
	return SHILO_OUTPUT.test(relativePath.replace(/\\/g, '/'));
}

export function buildContext(parts: ContextParts, question: string): BuiltContext {
	const sections: string[] = [];
	const summary: string[] = [];
	const { file } = parts;
	if (file && !isSensitivePath(file.relativePath)) {
		const body = truncate(parts.compressedContent ?? file.content, MAX_FILE_CHARS);
		const lines = file.content.split('\n').length;
		sections.push(`Fichier actif : ${file.relativePath} (${file.languageId})\n\`\`\`${file.languageId}\n${body.text}\n\`\`\`${body.truncated ? '\n[contenu tronqué]' : ''}`);
		summary.push(`${file.relativePath} (${lines} lignes${parts.compressedContent ? ', compressé par rtk' : ''}${body.truncated ? ', tronqué' : ''})`);
		if (file.selection) {
			const selection = truncate(file.selection, MAX_FILE_CHARS / 2);
			sections.push(`Sélection de l'utilisateur :\n\`\`\`${file.languageId}\n${selection.text}\n\`\`\``);
			summary.push(`sélection (${file.selection.split('\n').length} lignes)`);
		}
	}
	if (parts.graphExcerpt?.trim()) {
		const graph = truncate(parts.graphExcerpt.trim(), MAX_GRAPH_CHARS);
		sections.push(`Relations du projet (graphe graphify) :\n${graph.text}`);
		summary.push('graphe graphify');
	}
	const text = sections.length ? `${sections.join('\n\n')}\n\n---\nQuestion :\n${question}` : question;
	return { text, summary: summary.join(' · ') };
}
