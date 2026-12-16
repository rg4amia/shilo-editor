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

/** Deployments that accept `reasoning_effort` (o-series, gpt-5 family); others would refuse the parameter. */
export function isReasoningDeployment(deployment: string): boolean {
	return /^(?:o\d|gpt-5)/i.test(deployment.trim());
}

/**
 * Effort sent to the service. An explicit choice of the user always wins. With « default », a reasoning deployment
 * thinks a little on the first round of a turn (understanding the task, planning) and stays quick on the following
 * tool rounds; a deployment without reasoning gets no parameter at all.
 */
export function resolveEffort(chosen: string, deployment: string, firstRound: boolean): 'minimal' | 'low' | 'medium' | 'high' | undefined {
	if (chosen === 'minimal' || chosen === 'low' || chosen === 'medium' || chosen === 'high') {
		return chosen;
	}
	if (!isReasoningDeployment(deployment)) {
		return undefined;
	}
	return firstRound ? 'medium' : 'low';
}
