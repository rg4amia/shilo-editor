/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectHiccup, recoveryMessage } from '../agent/modelGuards.ts';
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
