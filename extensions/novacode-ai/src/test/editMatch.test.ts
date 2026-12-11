/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyRanges, findEditRanges, matchLineEndings } from '../agent/editMatch.ts';

function edit(content: string, oldText: string, newText: string): { tier: string; count: number; result: string } | undefined {
	const found = findEditRanges(content, oldText);
	return found && { tier: found.tier, count: found.ranges.length, result: applyRanges(content, found.ranges, matchLineEndings(content, newText)) };
}

test('edit_file finds old_string with the most precise tier', () => {
	assert.deepStrictEqual({
		exact: edit('a = 1;\nb = 2;\n', 'b = 2;', 'b = 3;'),
		repeated: edit('x();\nx();\n', 'x();', 'y();'),
		typographic: edit('label: “Bonjour” — ok\n', 'label: "Bonjour" - ok', 'label: "Salut"'),
		trailingSpaces: edit('if (a) {   \n\treturn 1;\t\n}\n', 'if (a) {\n\treturn 1;\n}', 'if (a) {\n\treturn 2;\n}'),
		crlf: edit('one\r\ntwo\r\nthree\r\n', 'one\ntwo\n', 'uno\ndos\n'),
		crlfTrailingSpaces: edit('one  \r\ntwo\r\n', 'one\ntwo', '1\n2'),
		leadingIndentMatters: edit('\tfoo();\n', 'foo(); \n', 'bar();'),
		missing: edit('abc\n', 'xyz', 'q'),
		blank: edit('abc\n', '  \n', 'q'),
	}, {
		exact: { tier: 'exact', count: 1, result: 'a = 1;\nb = 3;\n' },
		repeated: { tier: 'exact', count: 2, result: 'y();\ny();\n' },
		typographic: { tier: 'unicode', count: 1, result: 'label: "Salut"\n' },
		trailingSpaces: { tier: 'lines', count: 1, result: 'if (a) {\n\treturn 2;\n}\n' },
		crlf: { tier: 'exact', count: 1, result: 'uno\r\ndos\r\nthree\r\n' },
		crlfTrailingSpaces: { tier: 'lines', count: 1, result: '1\r\n2\r\n' },
		leadingIndentMatters: undefined,
		missing: undefined,
		blank: undefined,
	});
});
