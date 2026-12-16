/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// A short « oui » / « je valide » / « vas-y » after a plan or an offer means: do it now.
// Alone, such a message is ambiguous to the model, which tends to present the plan again;
// these helpers turn it into an explicit order. Pure helpers, no dependency on `vscode`.

/** Longest message still read as a plain confirmation. */
const MAX_GO_AHEAD_CHARS = 80;
const MAX_GO_AHEAD_WORDS = 10;

/** Confirmation words and phrases, without accents and in lower case. */
const GO_AHEAD = /^(?:(?:oui|ouais|yes|yep|ok|okay|d'?accord|dac|parfait|super|top|tres bien|bien|go|allez|allons-y|on y va|vas-y|vas y|valide|je valide|c'?est valide|c'?est bon|ca marche|banco|confirme|je confirme|fais-le|fais le|fait le|fais|lance|lance-toi|commence|demarre|continue|poursuis|enchaine|execute|implemente|implementer|implementation|implementation reelle?|passe a l'implementation|code|code-le|applique|applique-le|realise|on commence|let'?s go)\b[\s,.!:;-]*)+/u;

/** A confirmation also counts when it ends with one of these words (« oui pour le lot 3 », « ok, commence par la pharmacie »). */
const STRONG_START = /^(?:oui|ok|okay|d'?accord|go|vas-y|je valide|valide|c'?est bon|implemente|implementation|commence|lance|fais-le|continue|execute|applique)\b/u;

/** Wording of an answer that ends by offering or asking to go on. */
const OFFER = /(?:si tu veux|si vous voulez|si vous le souhaitez|si tu le souhaites|je peux (?:maintenant|ensuite|commencer|passer|enchainer|attaquer)|veux-tu|voulez-vous|souhaites-tu|souhaitez-vous|dois-je|on (?:y va|commence)|valides?-tu|validez-vous|a valider|ton accord|votre accord|ta validation|votre validation|\?\s*$)/u;

/** Lower case, no accents, typographic apostrophes made plain. */
function normalize(text: string): string {
	return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, '\'').toLowerCase().trim();
}

/** Whether `text` is a short confirmation (« oui », « je valide », « implementation reel », « ok vas-y »). */
export function isGoAhead(text: string): boolean {
	const plain = normalize(text);
	if (!plain || plain.length > MAX_GO_AHEAD_CHARS || plain.split(/\s+/).length > MAX_GO_AHEAD_WORDS || plain.startsWith('/')) {
		return false;
	}
	const match = GO_AHEAD.exec(plain);
	if (match && match[0].trim().length === plain.replace(/[\s,.!:;-]+$/u, '').length) {
		return true;
	}
	return STRONG_START.test(plain) && !plain.includes('?') && !/\b(?:pas|non|ne|n')\b/u.test(plain);
}

/** Whether an answer ends by offering to go on or asking for a validation. */
export function endsWithOffer(reply: string): boolean {
	return OFFER.test(normalize(lastParagraph(reply)));
}

/** The last non-empty paragraph of a reply. */
function lastParagraph(reply: string): string {
	const paragraphs = reply.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
	return paragraphs[paragraphs.length - 1] ?? '';
}

/** The order sent to the model instead of the bare confirmation (the conversation still shows what the user typed). */
export function goAheadMessage(typed: string, previousReply: string): string {
	const offer = lastParagraph(previousReply).replace(/\s+/g, ' ').slice(0, 400);
	return [
		`[Validation de l'utilisateur] Il répond « ${typed.trim()} » à ta proposition${offer ? ` : « ${offer} »` : ''}.`,
		'C\'est son accord : passe à l\'exécution MAINTENANT, en commençant par la première étape du plan que tu as présenté.',
		'Ne présente pas de nouveau plan, ne redemande pas de validation, ne relis que les fichiers que tu vas modifier, puis écris le code (edit_file, write_file) et lance les tests ciblés.',
		'Si une décision bloque vraiment, pose-la avec ask_user puis continue avec la réponse.',
		'',
		`Message de l'utilisateur : ${typed.trim()}`,
	].join('\n');
}

/** Sent once when a validated turn ends without having written anything. */
export const NO_ACTION_PROMPT = '[Exécution attendue] L\'utilisateur a validé ta proposition mais tu n\'as encore rien écrit dans le projet. Ne refais pas de plan : commence l\'implémentation maintenant avec edit_file ou write_file. Si un blocage réel t\'en empêche (accord nécessaire pour installer un paquet, information manquante), pose la question avec ask_user au lieu de répondre en texte.';

/** Last paragraph of a reply that says what the agent is about to do (« Je vais modifier… », « Let me fix… ») without asking anything. */
const ANNOUNCES_ACTION = /^(?:(?:maintenant|ensuite|donc|alors|ok|d'accord|parfait|bien)[\s,:-]+)?(?:je vais|je m'en occupe|je commence|je procede|je passe a|je lance|j'applique|je corrige|je modifie|je cree|j'ecris|je mets a jour|on va|let me|i'll|i will|i'm going to)\b/u;

/**
 * Whether a reply ends by announcing an action instead of doing it. Small models often write « Je vais corriger le
 * fichier » and stop; with no tool call the turn would end with nothing done.
 */
export function announcesAction(reply: string): boolean {
	const last = normalize(lastParagraph(reply));
	return last.length > 0 && !last.includes('?') && ANNOUNCES_ACTION.test(last);
}

/** Sent once when a reply announced an action without making any tool call. */
export const ANNOUNCED_NOT_DONE_PROMPT = '[Exécution attendue] Tu viens d\'annoncer une action mais tu n\'as appelé aucun outil, donc rien n\'a été fait. Fais-la maintenant avec l\'outil adapté (read_file, edit_file, write_file, run_command…). Si la tâche est en réalité terminée, dis-le clairement sans annoncer de nouvelle action.';
