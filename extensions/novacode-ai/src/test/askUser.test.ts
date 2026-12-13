/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatAskAnswers, parseAskAnswers, parseAskQuestions, parseToolCall, toolsForMode } from '../agent/toolDefs.ts';

const questions = parseAskQuestions([
	{ question: 'Installer Sanctum ?', options: [{ label: 'Oui', description: 'API par jeton' }, { label: 'Non' }, { label: 'Oui' }, { label: '' }] },
	{ question: 'Paquets', options: [{ label: 'reverb' }, { label: 'activitylog' }], multiple: true },
	{ question: 'Base de données', options: [{ label: 'SQLite' }, { label: 'PostgreSQL' }] },
])!;

test('ask_user questions are validated and options deduplicated', () => {
	assert.deepStrictEqual(questions.map(q => ({ id: q.id, labels: q.options.map(o => o.label), multiple: q.multiple })), [
		{ id: 'q1', labels: ['Oui', 'Non'], multiple: false },
		{ id: 'q2', labels: ['reverb', 'activitylog'], multiple: true },
		{ id: 'q3', labels: ['SQLite', 'PostgreSQL'], multiple: false },
	]);
	assert.deepStrictEqual([parseAskQuestions([]), parseAskQuestions('x'), parseAskQuestions([{ question: '', options: [] }])], [undefined, undefined, undefined]);
});

test('ask_user answers keep only known options and read as one line per question', () => {
	const answers = parseAskAnswers(questions, [
		{ id: 'q1', choices: ['Oui', 'Non'] },
		{ id: 'q2', choices: ['reverb', 'inventé', 'activitylog'], other: '  plus tard  ' },
		{ id: 'q9', choices: ['SQLite'] },
	])!;
	assert.strictEqual(formatAskAnswers(questions, answers), [
		'Réponses de l\'utilisateur :',
		'- Installer Sanctum ?\n  → Oui',
		'- Paquets\n  → reverb + activitylog + « plus tard »',
		'- Base de données\n  → sans réponse : à toi de choisir l\'option la plus prudente et de le signaler',
	].join('\n'));
});

test('ask_user is offered in every mode and parses as a tool call', () => {
	assert.deepStrictEqual({
		modes: (['plan', 'spec', 'ask', 'full'] as const).map(mode => toolsForMode(mode).some(t => t.function.name === 'ask_user')),
		ok: parseToolCall('ask_user', JSON.stringify({ questions: [] })).ok,
	}, { modes: [true, true, true, true], ok: true });
});
