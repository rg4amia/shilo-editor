/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConcurrencyLimit, FileClaims } from '../agent/parallel.ts';

test('no more than the limit run at the same time, and every task ends', async () => {
	const limit = new ConcurrencyLimit(() => 2);
	let running = 0;
	let peak = 0;
	const results = await Promise.all([1, 2, 3, 4, 5].map(n => limit.run(async () => {
		running++;
		peak = Math.max(peak, running);
		await new Promise(resolve => setTimeout(resolve, 5));
		running--;
		return n;
	})));
	const failed = await limit.run(async () => { throw new Error('x'); }).catch(() => 'rejected');
	const after = await limit.run(async () => 'still runs');
	assert.deepStrictEqual({ results, peak, failed, after }, { results: [1, 2, 3, 4, 5], peak: 2, failed: 'rejected', after: 'still runs' });
});

test('a file belongs to the first worker that edits it until that worker ends', () => {
	const claims = new FileClaims();
	const steps = [
		claims.claim('app/A.php', 'worker#1'),
		claims.claim('./app/A.php', 'worker#2'),
		claims.claim('app/A.php', 'worker#1'),
		claims.claim('app/B.php', 'worker#2'),
	];
	claims.release('worker#1');
	steps.push(claims.claim('app/A.php', 'worker#2'));
	assert.deepStrictEqual(steps, [undefined, 'worker#1', undefined, undefined, undefined]);
});
