/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectHiccup, recoveryMessage, resolveEffort } from '../agent/modelGuards.ts';
import { announcesAction } from '../agent/goAhead.ts';
import { closestSnippet } from '../agent/editMatch.ts';

test('detectHiccup flags cut-off, filtered and empty answers only', () => {
	assert.deepStrictEqual({
		cutWithCall: detectHiccup('length', '', 1),
		cutText: detectHiccup('length', 'abc', 0),
		filtered: detectHiccup('content_filter', '', 0),
		empty: detectHiccup('stop', '  \n', 0),
		emptyNoReason: detectHiccup(undefined, '', 0),
		normalText: detectHiccup('stop', 'Terminé.', 0),
		normalCall: detectHiccup('tool_calls', '', 2),
	}, {
		cutWithCall: 'truncated',
		cutText: 'truncated',
		filtered: 'filtered',
		empty: 'empty',
		emptyNoReason: 'empty',
		normalText: undefined,
		normalCall: undefined,
	});
	assert.ok(recoveryMessage('truncated').includes('PAS été exécuté'));
});

test('closestSnippet shows the real lines when indentation or spacing was wrong', () => {
	const content = 'function a() {\n\tconst total = price * qty;\n\treturn total;\n}\n';
	assert.deepStrictEqual({
		wrongIndent: closestSnippet(content, 'const total = price*qty ;\nreturn total;'),
		nothingAlike: closestSnippet(content, 'import { zzz } from "nowhere";'),
		blank: closestSnippet(content, '   \n'),
	}, {
		wrongIndent: '1\tfunction a() {\n2\t\tconst total = price * qty;\n3\t\treturn total;\n4\t}',
		nothingAlike: undefined,
		blank: undefined,
	});
});

test('resolveEffort respects the user and spares non-reasoning deployments', () => {
	assert.deepStrictEqual({
		explicit: resolveEffort('high', 'gpt-5.4-mini', false),
		firstRound: resolveEffort('default', 'gpt-5.4-mini', true),
		laterRound: resolveEffort('default', 'gpt-5.4-mini', false),
		oSeries: resolveEffort('default', 'o3-mini', true),
		gpt4o: resolveEffort('default', 'gpt-4o', true),
		gpt4oExplicit: resolveEffort('low', 'gpt-4o', true),
	}, {
		explicit: 'high',
		firstRound: 'medium',
		laterRound: 'low',
		oSeries: 'medium',
		gpt4o: undefined,
		gpt4oExplicit: 'low',
	});
});

test('announcesAction spots a promise with no tool call, not a question or a summary', () => {
	assert.deepStrictEqual({
		promise: announcesAction('J\'ai lu le fichier.\n\nJe vais maintenant corriger la fonction.'),
		accent: announcesAction('Parfait, je vais créer le composant.'),
		english: announcesAction('Let me update the config.'),
		question: announcesAction('Je vais corriger ça, tu veux que je commence ?'),
		summary: announcesAction('J\'ai corrigé la fonction et lancé les tests : tout passe.'),
		empty: announcesAction(''),
	}, {
		promise: true,
		accent: true,
		english: true,
		question: false,
		summary: false,
		empty: false,
	});
});
