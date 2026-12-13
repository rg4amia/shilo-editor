/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Skill suggestions by the model: while the user types, the model reads the prompt and the
// catalogue of skills (names and descriptions only) and names every skill that applies.
// No dependency on `vscode`. The reply is untrusted: only names of known skills are kept.

/** Most skills suggested for one prompt (the panel sends at most this many). */
export const MAX_SUGGESTED_SKILLS = 5;
const PROMPT_CHARS = 2000;
const DESCRIPTION_CHARS = 300;

export const SKILL_SUGGEST_PROMPT = [
	'Tu choisis les compétences (skills) utiles à un agent de programmation pour traiter la demande de l\'utilisateur.',
	'Tu reçois la demande puis le catalogue des compétences disponibles (nom : description).',
	`Retiens TOUTES les compétences qui aident vraiment pour cette demande (framework, type de tâche, tests, design, sécurité…), au plus ${MAX_SUGGESTED_SKILLS}, de la plus utile à la moins utile. N'en retiens aucune qui soit hors sujet.`,
	'Réponds UNIQUEMENT par un tableau JSON des noms exacts, par exemple ["laravel-best-practices","testing-best-practices"], ou [] si aucune ne convient.',
].join(' ');

/** User message for the model: the prompt, then one line per skill. */
export function skillSuggestInput(prompt: string, skills: readonly { readonly name: string; readonly description: string }[]): string {
	const catalogue = skills.map(skill => `- ${skill.name} : ${skill.description.replace(/\s+/g, ' ').trim().slice(0, DESCRIPTION_CHARS)}`).join('\n');
	return `Demande de l'utilisateur :\n${prompt.slice(0, PROMPT_CHARS)}\n\nCompétences disponibles :\n${catalogue}`;
}

/** Known skill names of the model reply (JSON array, possibly fenced), in order, deduplicated. Empty on any problem. */
export function parseSkillSuggestions(reply: string, known: readonly string[]): string[] {
	const start = reply.indexOf('[');
	const end = reply.lastIndexOf(']');
	if (start < 0 || end <= start) {
		return [];
	}
	let data: unknown;
	try {
		data = JSON.parse(reply.slice(start, end + 1));
	} catch {
		return [];
	}
	if (!Array.isArray(data)) {
		return [];
	}
	const names = new Set(known);
	const result: string[] = [];
	for (const item of data) {
		const name = typeof item === 'string' ? item.trim() : '';
		if (names.has(name) && !result.includes(name)) {
			result.push(name);
		}
	}
	return result.slice(0, MAX_SUGGESTED_SKILLS);
}

/** Model picks first, then the skills the user named explicitly that the model left out. */
export function mergeSkillSuggestions(model: readonly string[], explicit: readonly string[]): string[] {
	return [...new Set([...model, ...explicit])].slice(0, MAX_SUGGESTED_SKILLS);
}
