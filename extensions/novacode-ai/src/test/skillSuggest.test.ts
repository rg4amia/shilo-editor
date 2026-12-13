/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeSkillSuggestions, parseSkillSuggestions, skillSuggestInput } from '../skills/skillSuggest.ts';

const known = ['laravel-best-practices', 'testing-best-practices', 'design-system', 'security-review', 'debugging', 'pest'];

test('model skill suggestions keep only known names, in order, bounded', () => {
	assert.deepStrictEqual([
		parseSkillSuggestions('```json\n["testing-best-practices", "inventée", "laravel-best-practices", "testing-best-practices"]\n```', known),
		parseSkillSuggestions('[]', known),
		parseSkillSuggestions('pas de JSON', known),
		parseSkillSuggestions('[{"name":"pest"}]', known),
		parseSkillSuggestions(JSON.stringify(known), known).length,
	], [['testing-best-practices', 'laravel-best-practices'], [], [], [], 5]);
});

test('explicit names are added after the model picks; the catalogue lists names and descriptions', () => {
	assert.deepStrictEqual({
		merged: mergeSkillSuggestions(['pest'], ['debugging', 'pest']),
		input: skillSuggestInput('Ajoute des tests', [{ name: 'pest', description: 'Tests  Pest\nPHP' }]),
	}, {
		merged: ['pest', 'debugging'],
		input: 'Demande de l\'utilisateur :\nAjoute des tests\n\nCompétences disponibles :\n- pest : Tests Pest PHP',
	});
});
