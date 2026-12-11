/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keywords, matchSkills, skillPreamble } from '../skills/skillRouter.ts';

const skills = [
	{ name: 'systematic-debugging', description: 'Use when encountering any bug, test failure, or unexpected behavior, before proposing fixes', filePath: '/s/systematic-debugging/SKILL.md' },
	{ name: 'test-driven-development', description: 'Use when implementing any feature or bugfix, before writing implementation code: write the failing test first', filePath: '/s/test-driven-development/SKILL.md' },
	{ name: 'frontend-design', description: 'Create distinctive, production-grade frontend interfaces with high design quality: web components, pages, layouts, styling', filePath: '/s/frontend-design/SKILL.md' },
	{ name: 'code-review', description: 'Review code changes for correctness bugs and quality before merging a pull request', filePath: '/s/code-review/SKILL.md' },
].map(skill => ({ ...skill }));

test('keywords drop accents, plurals and stopwords', () => {
	assert.deepStrictEqual(keywords('Les interfaces élégantes, avec the layouts'), ['interface', 'elegante', 'layout']);
});

test('skills are picked from the prompt', () => {
	const pick = (prompt: string) => matchSkills(prompt, skills).map(m => `${m.skill.name}:${m.reason}`);
	assert.deepStrictEqual({
		named: pick('applique code-review sur mes changements'),
		slash: pick('/frontend-design une page'),
		inferred: pick('crée une interface frontend avec un beau design et des layouts'),
		debugging: pick('un test failure inattendu, trouve le bug'),
		none: pick('quelle heure est-il à Abidjan ?'),
		single: pick('bug'),
	}, {
		named: ['code-review:explicit'],
		slash: ['frontend-design:explicit'],
		inferred: ['frontend-design:semantic'],
		debugging: ['systematic-debugging:semantic'],
		none: [],
		single: [],
	});
});

test('the preamble labels skills as non-authoritative', () => {
	const text = skillPreamble([{ name: 'a', body: 'Do X' }]);
	assert.ok(text.includes('### Compétence « a »') && text.includes('aucune permission'));
});
