/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectLanguage, languageDirective } from '../chat/language.ts';

test('detectLanguage reads the prose, not the code', () => {
	assert.deepEqual([
		detectLanguage('Corrige la prime des stages école et le pointage du dernier mois'),
		detectLanguage('Fix the failing test in `app/Models/Stage.php` and run the suite'),
		detectLanguage('Arregla el error en el controlador, por favor'),
		detectLanguage('ok'),
		detectLanguage('```php\n$the = $and->is();\n```'),
	], ['français', 'anglais (English)', 'espagnol (español)', undefined, undefined]);
});

test('languageDirective keeps the language of the previous message on a short reply', () => {
	assert.match(languageDirective(['vas-y', 'Please add a test for the payment service and run it']), /réponds en anglais/);
	assert.match(languageDirective(['ok']), /langue du dernier message/);
});
