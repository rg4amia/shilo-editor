/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followUpsInput, localFollowUps, parseFollowUps } from '../chat/followUps.ts';

test('follow-ups are parsed strictly from the model reply', () => {
	const ok = '```json\n[{"label":"Nettoyer les lignes","prompt":"Donne-moi la commande SQL pour supprimer les lignes TS-003 à TS-005, sans la lancer."},{"label":" nettoyer  les lignes ","prompt":"doublon"},{"label":"","prompt":"x"},{"label":"Sans prompt"},{"label":"Retirer l\'alias","prompt":"Retire l\'alias PARAPUBLIQUE."}]\n```';
	assert.deepStrictEqual({
		valid: parseFollowUps(ok),
		empty: parseFollowUps('[]'),
		prose: parseFollowUps('Voici mes idées : aucune'),
		broken: parseFollowUps('[{"label": "a"'),
		notArray: parseFollowUps('{"label":"a","prompt":"b"}'),
		capped: parseFollowUps(JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ label: `Action ${i}`, prompt: `Fais ${i}` })))).length,
	}, {
		valid: [
			{ label: 'Nettoyer les lignes', prompt: 'Donne-moi la commande SQL pour supprimer les lignes TS-003 à TS-005, sans la lancer.' },
			{ label: 'Retirer l\'alias', prompt: 'Retire l\'alias PARAPUBLIQUE.' },
		],
		empty: [],
		prose: [],
		broken: [],
		notArray: [],
		capped: 4,
	});
});

test('the input keeps the end of a long answer', () => {
	const text = followUpsInput('Q', `${'a'.repeat(9000)}FIN`);
	assert.ok(text.endsWith('FIN') && text.length < 6000);
});

test('without the model, the next plan steps and the blocking point are proposed', () => {
	assert.deepStrictEqual(localFollowUps(['Lot 4 — créer un endpoint d\'agrégats API dédié et supprimer les placeholders'], 'Blocage restant : tsc signale des erreurs.').map(item => item.label), ['créer un endpoint d\'agrégats API dédié…', 'Corriger le blocage', 'Vérifier le travail']);
});
