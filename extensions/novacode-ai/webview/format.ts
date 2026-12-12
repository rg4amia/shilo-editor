/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

/** 102_000 → « 01:42 » */
export function clock(ms: number): string {
	const total = Math.max(0, Math.floor(ms / 1000));
	return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** 38_000 → « 38 s »; 125_000 → « 2 min 5 s » */
export function duration(ms: number): string {
	if (ms > 0 && ms < 1000) {
		return '< 1 s';
	}
	const total = Math.max(0, Math.round(ms / 1000));
	return total < 60 ? `${total} s` : `${Math.floor(total / 60)} min ${total % 60} s`;
}

/** 29_900 → « 29.9k tok » */
export function tokens(count: number): string {
	return `${count >= 1000 ? `${(count / 1000).toFixed(1)}k` : count} tok`;
}

export function plural(count: number, one: string, many: string): string {
	return `${count} ${count > 1 ? many : one}`;
}
