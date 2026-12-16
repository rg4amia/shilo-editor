/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Safeguards for the weak spots of small models (gpt-5.x-mini): cut-off answers and empty answers.
// No dependency on `vscode`.

/** Rounds a turn may spend recovering from a cut-off or empty answer before giving up. */
export const MAX_RECOVERY_ROUNDS = 2;

export type ModelHiccup = 'truncated' | 'empty' | 'filtered';

/**
 * Spots an answer that cannot be trusted as it is. A cut-off answer may carry tool arguments that stop mid-JSON;
 * an empty answer (no text, no tool call) is not a finished task.
 */
export function detectHiccup(finishReason: string | undefined, reply: string, callCount: number): ModelHiccup | undefined {
	if (finishReason === 'length') {
		return 'truncated';
	}
	if (finishReason === 'content_filter') {
		return 'filtered';
	}
	return callCount === 0 && reply.trim() === '' ? 'empty' : undefined;
}

/** Message sent back to the model to recover from `hiccup`. */
export function recoveryMessage(hiccup: ModelHiccup): string {
	switch (hiccup) {
		case 'truncated':
			return '[Système] Ta réponse a été coupée avant la fin (limite de longueur) : l\'appel d\'outil n\'a PAS été exécuté. Recommence en plus petit : pour un gros fichier, écris-le en plusieurs fois (write_file puis edit_file), et lis les fichiers par tranches (offset/limit).';
		case 'filtered':
			return '[Système] Ta réponse a été bloquée par le filtre de contenu du service. Reformule plus sobrement et poursuis la tâche.';
		case 'empty':
			return '[Système] Ta dernière réponse était vide. Si la tâche est terminée, résume ce qui a été fait ; sinon, appelle l\'outil qu\'il faut pour continuer.';
	}
}
