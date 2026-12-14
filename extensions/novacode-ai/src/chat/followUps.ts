/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Follow-up actions proposed after each answer: prompt for the model and strict parsing of its reply.
// No dependency on `vscode`. The model output is untrusted: it is only ever shown as text and sent
// back as a normal user message when the user clicks it.

export interface FollowUp {
	/** Short button text. */
	readonly label: string;
	/** Full message sent when the button is clicked (shown as tooltip). */
	readonly prompt: string;
}

export const MAX_FOLLOW_UPS = 4;
const MAX_LABEL_CHARS = 40;
const MAX_PROMPT_CHARS = 400;
/** Characters of the question and of the answer given to the model that proposes follow-ups. */
const QUESTION_CHARS = 1500;
const ANSWER_CHARS = 4000;

export const FOLLOW_UPS_PROMPT = [
	'Tu proposes les prochaines actions utiles à l\'utilisateur d\'un agent de programmation, juste après une réponse.',
	`Donne 2 à ${MAX_FOLLOW_UPS} tâches concrètes, différentes, qui prolongent directement CETTE réponse (par exemple : la prochaine étape du plan, appliquer un correctif évoqué, exécuter un plan proposé, annuler ou nettoyer un effet de bord, ajouter ou lancer des tests, vérifier un point resté incertain ou « non vérifié »). Pas d'action générique ni déjà faite.`,
	'S\'il reste des étapes au plan, la première tâche est la prochaine étape à faire.',
	'Réponds UNIQUEMENT par un tableau JSON : [{"label":"2 à 4 mots","prompt":"message complet, autonome, rédigé comme l\'utilisateur le dirait à l\'agent"}].',
	'Même langue que l\'utilisateur. Si aucune suite utile n\'existe (simple salutation, question fermée), réponds [].',
].join(' ');

/** User message handed to the model that proposes follow-ups. */
export function followUpsInput(question: string, answer: string, remainingSteps: readonly string[] = []): string {
	const plan = remainingSteps.length ? `\n\nÉtapes du plan restant à faire :\n${remainingSteps.slice(0, 8).map(step => `- ${step}`).join('\n')}` : '';
	return `Demande de l'utilisateur :\n${question.slice(0, QUESTION_CHARS)}\n\nRéponse de l'agent :\n${answer.slice(-ANSWER_CHARS)}${plan}`;
}

/** Valid follow-ups of a model reply (JSON array, possibly fenced), deduplicated and bounded. Empty on any problem. */
export function parseFollowUps(reply: string): FollowUp[] {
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
	const seen = new Set<string>();
	const result: FollowUp[] = [];
	for (const item of data) {
		const label = typeof (item as { label?: unknown } | null)?.label === 'string' ? (item as { label: string }).label.replace(/\s+/g, ' ').trim() : '';
		const prompt = typeof (item as { prompt?: unknown } | null)?.prompt === 'string' ? (item as { prompt: string }).prompt.trim() : '';
		const key = label.toLowerCase();
		if (!label || !prompt || label.length > MAX_LABEL_CHARS || prompt.length > MAX_PROMPT_CHARS || seen.has(key)) {
			continue;
		}
		seen.add(key);
		result.push({ label, prompt });
		if (result.length === MAX_FOLLOW_UPS) {
			break;
		}
	}
	return result;
}

/**
 * Follow-ups known without the model: the next steps of the plan, then the blocking point or the
 * « prochaine action » the answer ends with.
 */
export function localFollowUps(remainingSteps: readonly string[], answer: string): FollowUp[] {
	const items: FollowUp[] = remainingSteps.slice(0, 2).map(step => ({ label: shortLabel(step), prompt: `Continue le plan : passe à l'étape « ${step} » et exécute-la maintenant (code, tests), puis coche-la avec update_plan.` }));
	const blocked = /bloqu|blocage|non vérifié|échou|erreur|prochaine (?:action|étape)/i.test(answer);
	if (blocked) {
		items.push({ label: 'Corriger le blocage', prompt: 'Corrige le blocage restant signalé dans ta dernière réponse, relance les vérifications concernées, puis dis-moi ce qui est vert et ce qui ne l\'est pas.' });
	}
	items.push({ label: 'Vérifier le travail', prompt: 'Relance les tests et vérifications ciblés sur les fichiers modifiés et résume ce qui passe et ce qui échoue, sans rien modifier.' });
	return items.slice(0, MAX_FOLLOW_UPS);
}

/** First words of a step, for a chip. */
function shortLabel(step: string): string {
	const text = step.replace(/^lot\s*\d+\s*[—-]\s*/i, '').trim();
	return text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text;
}
