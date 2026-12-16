/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Language of the user's message, so that the answer follows it even though the system prompt is
// written in French. No dependency on `vscode`. A cheap stop-word vote: code, paths and identifiers
// carry no stop words, so they do not tilt the result.

/** A language Shilo recognizes: its name as written in the directive given to the model. */
interface Language {
	readonly name: string;
	readonly words: ReadonlySet<string>;
}

const LANGUAGES: readonly Language[] = [
	{ name: 'français', words: new Set(['le', 'la', 'les', 'des', 'du', 'un', 'une', 'et', 'est', 'pour', 'dans', 'pas', 'que', 'qui', 'sur', 'avec', 'ne', 'au', 'aux', 'ce', 'cette', 'il', 'je', 'tu', 'nous', 'vous', 'mon', 'mes', 'sont', 'fait', 'faire', 'quand', 'plus', 'peux', 'peut', 'ajoute', 'corrige', 'pourquoi', 'comment', 'quoi', 'où', 'mais', 'aussi', 'encore', 'puis']) },
	{ name: 'anglais (English)', words: new Set(['the', 'and', 'is', 'are', 'to', 'of', 'in', 'for', 'with', 'on', 'this', 'that', 'it', 'not', 'be', 'can', 'you', 'we', 'my', 'please', 'add', 'fix', 'why', 'how', 'what', 'when', 'where', 'should', 'does', 'do', 'make', 'use', 'from', 'into', 'have', 'has', 'but', 'also', 'then']) },
	{ name: 'espagnol (español)', words: new Set(['el', 'los', 'las', 'del', 'una', 'y', 'es', 'para', 'con', 'por', 'que', 'no', 'en', 'como', 'pero', 'esto', 'este', 'esta', 'puedes', 'hacer', 'agrega', 'arregla', 'porque', 'qué', 'cómo', 'también', 'cuando', 'donde']) },
	{ name: 'portugais (português)', words: new Set(['o', 'os', 'as', 'do', 'da', 'dos', 'das', 'um', 'uma', 'e', 'é', 'para', 'com', 'não', 'em', 'que', 'como', 'mas', 'isso', 'este', 'esta', 'você', 'fazer', 'adiciona', 'corrige', 'porque', 'também', 'quando', 'onde']) },
	{ name: 'allemand (Deutsch)', words: new Set(['der', 'die', 'das', 'und', 'ist', 'nicht', 'mit', 'für', 'auf', 'ein', 'eine', 'ich', 'du', 'wir', 'sie', 'es', 'zu', 'von', 'bitte', 'warum', 'wie', 'was', 'auch', 'aber', 'wenn', 'kannst']) },
];

/** Minimum stop words before the vote is trusted; below it the message is too short or only code. */
const MIN_VOTES = 2;

/** Drops fenced code, inline code, URLs and paths: they are not the user's language. */
function prose(text: string): string {
	return text
		.replace(/```[\s\S]*?```/g, ' ')
		.replace(/`[^`\n]*`/g, ' ')
		.replace(/\bhttps?:\/\/\S+/g, ' ')
		.replace(/\S*[\\/]\S*/g, ' ');
}

/** Name of the language of `text`, or undefined when no language clearly dominates. */
export function detectLanguage(text: string): string | undefined {
	const words = prose(text).toLowerCase().match(/[\p{L}']+/gu) ?? [];
	const scores = LANGUAGES.map(language => ({ language, score: words.filter(word => language.words.has(word.replace(/^[a-z]'/, ''))).length }));
	scores.sort((a, b) => b.score - a.score);
	const [best, second] = scores;
	if (best.score < MIN_VOTES || best.score <= (second?.score ?? 0)) {
		return undefined;
	}
	return best.language.name;
}

/**
 * The directive placed last in the system prompt: the answer language, decided per message.
 * `messages` are the user's messages, most recent first: a short reply (« ok », « vas-y ») keeps the
 * language of the message before it.
 */
export function languageDirective(messages: readonly string[]): string {
	const language = messages.slice(0, 6).map(detectLanguage).find(Boolean);
	const rule = 'Tout ce que tu écris pour l\'utilisateur (phrases entre les outils, questions, réponse finale) est dans cette langue, même si ce prompt système, le code ou les fichiers sont dans une autre. Seuls le code, les chemins, les commandes et les citations exactes restent tels quels.';
	return language
		? `## Langue de réponse\nLe dernier message de l'utilisateur est en ${language} : réponds en ${language}. ${rule}`
		: `## Langue de réponse\nRéponds dans la langue du dernier message de l'utilisateur. ${rule}`;
}
