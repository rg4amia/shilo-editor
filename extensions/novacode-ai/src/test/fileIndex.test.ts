/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSensitivePath } from '../chat/contextBuilder.ts';
import { FileIndex } from '../index/fileIndex.ts';

test('finds files by name fragment, ranks exact names first and skips secrets', () => {
	const index = new FileIndex(isSensitivePath);
	index.replaceAll(['app/Http/Controllers/BookingMessageController.php', 'app/Http/Controllers/BookingController.php', 'app/Models/BookingMessage.php', '.env', 'config/keys/server.pem', 'README.md']);
	assert.deepStrictEqual(index.search('BookingMessage controller'), ['app/Http/Controllers/BookingMessageController.php']);
	assert.deepStrictEqual(index.search('bookingmessage'), ['app/Models/BookingMessage.php', 'app/Http/Controllers/BookingMessageController.php']);
	assert.deepStrictEqual([index.size, index.search('env'), index.search('pem')], [4, [], []]);
});

test('add/remove keep the index in sync and summary lists top folders', () => {
	const index = new FileIndex();
	index.replaceAll(['app/a.php', 'app/b.php', 'README.md']);
	index.add('routes/web.php');
	index.remove('app/b.php');
	assert.equal(index.summary(), '3 fichiers indexés. Dossiers principaux : app/ (1), (racine) (1), routes/ (1).');
});
