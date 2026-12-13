/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { earlierTurns } from '../chat/earlierTurns.ts';
import type { ChatMessage } from '../azureClient.ts';

test('the exchanges before the current prompt keep their final answer, tool calls and internal notes left out', () => {
	const history: ChatMessage[] = [
		{ role: 'user', content: '# Mission : backend' },
		{ role: 'assistant', content: 'Je regarde.', tool_calls: [{ id: 'a', type: 'function', function: { name: 'read_file', arguments: '{}' } }] },
		{ role: 'tool', content: 'contenu' },
		{ role: 'assistant', content: 'Plan du lot 3.' },
		{ role: 'user', content: 'Indication de l\'utilisateur en cours de mission (à prendre en compte, la tâche continue) :\nplus vite' },
		{ role: 'user', content: [{ type: 'text', text: 'je valide' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } }] },
		{ role: 'assistant', content: 'Nouveau plan.' },
		{ role: 'user', content: 'implementation reel' },
		{ role: 'assistant', content: 'En cours' },
	];
	assert.deepStrictEqual(earlierTurns(history), [
		{ prompt: '# Mission : backend', answer: 'Plan du lot 3.' },
		{ prompt: 'je valide', answer: 'Nouveau plan.' },
	]);
});
