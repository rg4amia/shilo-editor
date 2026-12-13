/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { endsWithOffer, goAheadMessage, isGoAhead } from '../agent/goAhead.ts';
import { ExploreBudget } from '../agent/exploreBudget.ts';

test('short confirmations are recognized, questions and new requests are not', () => {
	const inputs = ['oui', 'Oui !', 'je valide', 'implementation reel', 'implémentation réelle', 'ok vas-y', 'D’accord, commence', 'go', 'oui pour le lot 3', 'continue', 'non', 'pas encore', 'oui mais pourquoi ?', 'ajoute une route /api/v1/beds', 'fais-moi un audit complet du lot 3 et du lot 4 avec la liste des fichiers', '/projet'];
	assert.deepStrictEqual(inputs.map(isGoAhead), [true, true, true, true, true, true, true, true, true, true, false, false, false, false, false, false]);
});

test('an answer ending with an offer or a validation request is detected', () => {
	assert.deepStrictEqual([
		endsWithOffer('## Plan\n1. A\n2. B\n\nSi tu veux, je peux maintenant **commencer l’implémentation réelle** par le lot 3.'),
		endsWithOffer('Plan prêt.\n\nVoulez-vous que je lance la migration ?'),
		endsWithOffer('Terminé : 4 fichiers modifiés, tests verts.'),
	], [true, true, false]);
});

test('the order sent to the model quotes the offer and the user words', () => {
	const message = goAheadMessage('je valide', 'Plan.\n\nSi tu veux, je peux commencer par la pharmacie.');
	assert.deepStrictEqual([message.includes('« Si tu veux, je peux commencer par la pharmacie. »'), message.endsWith('Message de l\'utilisateur : je valide')], [true, true]);
});

test('only a change to the project counts as an action', () => {
	const budget = new ExploreBudget();
	const before = budget.acted();
	budget.record('read_file', true, { path: 'a.php' });
	budget.record('run_command', true, { command: 'ls app' });
	const afterReads = budget.acted();
	budget.record('run_command', true, { command: 'php84 artisan make:model Bed -m' });
	assert.deepStrictEqual([before, afterReads, budget.acted()], [false, false, true]);
});
