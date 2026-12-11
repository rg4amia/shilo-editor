/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expandSlashPrompt, extractMentions, SLASH_COMMANDS } from '../chat/chatOptions.ts';

test('prompt slash commands expand, panel commands and plain text do not', () => {
	const review = expandSlashPrompt('/review focus on security');
	assert.deepStrictEqual({
		review: review?.name,
		precision: review?.prompt.endsWith('Précision de l\'utilisateur : focus on security'),
		init: expandSlashPrompt('/init')?.name,
		panel: expandSlashPrompt('/compact'),
		text: expandSlashPrompt('bonjour /review'),
		unique: new Set(SLASH_COMMANDS.map(c => c.name)).size === SLASH_COMMANDS.length,
	}, { review: 'review', precision: true, init: 'init', panel: undefined, text: undefined, unique: true });
});

test('@ mentions are extracted with optional line ranges; emails and escapes are ignored', () => {
	assert.deepStrictEqual(
		extractMentions('Regarde @src/app.ts et @lib/util.py#L10-20, puis @.github/workflows/ci.yml. Écris à a@b.com ou @../secret'),
		[
			{ path: 'src/app.ts' },
			{ path: 'lib/util.py', startLine: 10, endLine: 20 },
			{ path: '.github/workflows/ci.yml' },
		]);
});
