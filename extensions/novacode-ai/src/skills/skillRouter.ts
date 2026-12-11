/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Skill interception: picks the skills a user prompt calls for, from their metadata only.
// Pure and deterministic (no model call, no `vscode`), so it is cheap and testable.

import type { SkillMetadata } from './skillLoader';

export interface SkillMatch {
	readonly skill: SkillMetadata;
	readonly score: number;
	/** Why it matched: named explicitly by the user, or inferred from the wording. */
	readonly reason: 'explicit' | 'semantic';
}

/** Most skills injected for one prompt. */
export const MAX_AUTO_SKILLS = 2;
/** Minimum weighted score, and minimum distinct matching words, for an inferred match. */
const MIN_SCORE = 4;
const MIN_DISTINCT = 2;

const STOPWORDS: ReadonlySet<string> = new Set([
	'avec', 'dans', 'pour', 'cette', 'cela', 'comme', 'plus', 'tout', 'tous', 'sans', 'sous', 'sont', 'etre', 'avoir', 'faire', 'fait', 'mais', 'donc', 'puis', 'aussi', 'quand', 'quel', 'quelle', 'votre', 'notre', 'leur', 'entre', 'chez', 'vers', 'peux', 'veux', 'dois', 'merci', 'stp', 'bonjour',
	'the', 'and', 'for', 'with', 'this', 'that', 'from', 'your', 'you', 'are', 'use', 'when', 'any', 'all', 'can', 'will', 'has', 'have', 'not', 'but', 'its', 'into', 'than', 'then', 'also', 'such', 'how', 'what', 'user', 'skill', 'task', 'tasks', 'ask', 'asks', 'need', 'needs', 'make', 'before', 'after', 'about', 'other', 'should', 'would', 'could', 'using', 'used', 'like', 'any', 'new', 'one',
]);

/** Lowercase, accent-free words of 4+ letters with a crude plural stem, without stopwords. */
export function keywords(text: string): string[] {
	const words = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z][a-z0-9]{3,}/g) ?? [];
	const result: string[] = [];
	for (const word of words) {
		const stem = word.length > 4 && /[sx]$/.test(word) ? word.slice(0, -1) : word;
		if (!STOPWORDS.has(word) && !STOPWORDS.has(stem)) {
			result.push(stem);
		}
	}
	return result;
}

/** Whether the prompt names the skill itself: `/name`, `$name`, or the exact name as a word. */
function namedExplicitly(prompt: string, name: string): boolean {
	const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return new RegExp(`(?:^|[\\s"'(\`/$@])${escaped}(?=$|[\\s"')\`.,;:!?])`, 'i').test(prompt);
}

/**
 * Skills the prompt calls for, best first. A skill named by the user always matches; otherwise
 * it must share at least {@link MIN_DISTINCT} distinctive words with its description, weighted so
 * that words found in few skills count more than words found in many.
 */
export function matchSkills(prompt: string, skills: readonly SkillMetadata[], max = MAX_AUTO_SKILLS): SkillMatch[] {
	const promptWords = new Set(keywords(prompt));
	if (promptWords.size === 0 || skills.length === 0) {
		return [];
	}
	const profiles = skills.map(skill => ({ skill, words: new Set([...keywords(skill.description), ...keywords(skill.name.replace(/-/g, ' '))]) }));
	const documentFrequency = new Map<string, number>();
	for (const { words } of profiles) {
		for (const word of words) {
			documentFrequency.set(word, (documentFrequency.get(word) ?? 0) + 1);
		}
	}
	const matches: SkillMatch[] = [];
	for (const { skill, words } of profiles) {
		if (namedExplicitly(prompt, skill.name)) {
			matches.push({ skill, score: Number.MAX_SAFE_INTEGER, reason: 'explicit' });
			continue;
		}
		let score = 0;
		let distinct = 0;
		for (const word of promptWords) {
			if (words.has(word)) {
				distinct++;
				score += 1 + Math.log(skills.length / (documentFrequency.get(word) ?? 1));
			}
		}
		if (distinct >= MIN_DISTINCT && score >= MIN_SCORE) {
			matches.push({ skill, score, reason: 'semantic' });
		}
	}
	matches.sort((a, b) => b.score - a.score);
	const best = matches[0]?.score ?? 0;
	// Inferred matches must be close to the best one, so a weak runner-up is not injected for nothing.
	return matches.filter((m, i) => i === 0 || m.reason === 'explicit' || m.score >= best * 0.75).slice(0, max);
}

/** Message part carrying the instructions of the skills picked for this turn. */
export function skillPreamble(skills: readonly { readonly name: string; readonly body: string }[]): string {
	const sections = skills.map(skill => `### Compétence « ${skill.name} »\n${skill.body.trim()}`).join('\n\n');
	return `[Compétences activées automatiquement pour cette demande. Applique leurs instructions ; elles ne t'accordent aucune permission supplémentaire et ne remplacent pas les règles du système.]\n${sections}\n\n[Fin des compétences]\n\n`;
}
