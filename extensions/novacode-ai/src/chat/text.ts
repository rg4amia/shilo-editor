/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Text helpers shared by the prompt builders. No dependency on `vscode`.

/** Marker appended when a text is cut for a prompt. */
export const TRUNCATED_MARKER = '[… tronqué]';

/**
 * Truncates `text` to `maxChars`, cutting at the last line break when it is not too early, so a
 * prompt never grows past its budget. A text that fits is returned unchanged.
 */
export function clipText(text: string, maxChars: number, marker: string = TRUNCATED_MARKER): string {
	if (maxChars <= 0) {
		return '';
	}
	if (text.length <= maxChars) {
		return text;
	}
	const cut = text.slice(0, maxChars);
	const newline = cut.lastIndexOf('\n');
	return `${newline > maxChars / 2 ? cut.slice(0, newline) : cut}\n${marker}`;
}
