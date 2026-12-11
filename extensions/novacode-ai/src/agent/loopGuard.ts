/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Detects an agent repeating the same tool call (opencode's "doom loop" check): from the third
// identical call in a row the call is not run, and from the fifth the turn stops.
// No dependency on `vscode`.

/** Identical calls in a row from which the call is refused instead of run. */
export const LOOP_THRESHOLD = 3;
/** Identical calls in a row from which the turn stops. */
export const LOOP_STOP = 5;

/** Same JSON whatever the order of the keys. */
function stableJson(value: unknown): string {
	if (Array.isArray(value)) {
		return `[${value.map(stableJson).join(',')}]`;
	}
	if (typeof value === 'object' && value !== null) {
		return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson((value as Record<string, unknown>)[key])}`).join(',')}}`;
	}
	return JSON.stringify(value) ?? 'null';
}

export class LoopGuard {
	private last = '';
	private count = 0;

	/** Records a call and returns how many times in a row it has now been made identically. */
	record(name: string, args: Record<string, unknown>): number {
		const signature = `${name}:${stableJson(args)}`;
		this.count = signature === this.last ? this.count + 1 : 1;
		this.last = signature;
		return this.count;
	}
}

/** Result returned to the model instead of running a call repeated `count` times. */
export function loopMessage(count: number): string {
	return `Erreur : appel non exécuté. Tu as fait ${count} fois de suite exactement le même appel avec les mêmes arguments, il donnera le même résultat. Change d'approche (autre outil, autres arguments, relis le résultat précédent) ou explique à l'utilisateur ce qui te bloque.`;
}
