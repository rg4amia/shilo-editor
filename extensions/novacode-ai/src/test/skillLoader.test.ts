/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { discoverSkills, loadSkillBody, parseFrontmatter, MAX_SKILL_FILE_BYTES } from '../skills/skillLoader.ts';

function makeRoot(files: Record<string, string>): string {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shilo-skills-'));
	for (const [rel, content] of Object.entries(files)) {
		fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
		fs.writeFileSync(path.join(root, rel), content);
	}
	return root;
}

const valid = (name: string) => `---\nname: ${name}\ndescription: Does ${name} things\n---\n# Body of ${name}\n`;

test('discovers valid skills, metadata only', async () => {
	const root = makeRoot({ 'alpha/SKILL.md': valid('alpha'), 'beta/SKILL.md': valid('beta') });
	const { skills, issues } = await discoverSkills(root);
	assert.deepEqual(skills.map(s => s.name), ['alpha', 'beta']);
	assert.equal(issues.length, 0);
	assert.equal(skills[0].description, 'Does alpha things');
});

test('loads body without frontmatter only on demand', async () => {
	const root = makeRoot({ 'alpha/SKILL.md': valid('alpha') });
	const [skill] = (await discoverSkills(root)).skills;
	assert.equal(await loadSkillBody(skill, root), '# Body of alpha\n');
});

test('reports invalid skills as issues', async () => {
	const root = makeRoot({
		'no-front/SKILL.md': '# nothing',
		'bad-name/SKILL.md': '---\nname: Bad_Name\ndescription: x\n---\n',
		'mismatch/SKILL.md': '---\nname: other\ndescription: x\n---\n',
		'no-desc/SKILL.md': '---\nname: no-desc\n---\n',
	});
	const { skills, issues } = await discoverSkills(root);
	assert.equal(skills.length, 0);
	assert.equal(issues.length, 4);
});

test('rejects oversized files without reading them as skills', async () => {
	const root = makeRoot({ 'big/SKILL.md': valid('big') + 'x'.repeat(MAX_SKILL_FILE_BYTES) });
	const { skills, issues } = await discoverSkills(root);
	assert.equal(skills.length, 0);
	assert.match(issues[0].message, /exceeds/);
});

test('ignores symlinked skill folders and files', async () => {
	const outside = makeRoot({ 'evil/SKILL.md': valid('evil') });
	const root = makeRoot({});
	fs.symlinkSync(path.join(outside, 'evil'), path.join(root, 'evil'));
	assert.equal((await discoverSkills(root)).skills.length, 0);
	fs.mkdirSync(path.join(root, 'linked'));
	fs.symlinkSync(path.join(outside, 'evil', 'SKILL.md'), path.join(root, 'linked', 'SKILL.md'));
	const { skills, issues } = await discoverSkills(root);
	assert.equal(skills.length, 0);
	assert.match(issues[0].message, /regular file/);
});

test('refuses to load a path outside the skills folder', async () => {
	const root = makeRoot({});
	const other = makeRoot({ 'x/SKILL.md': valid('x') });
	await assert.rejects(() => loadSkillBody({ name: 'x', description: 'd', filePath: path.join(other, 'x', 'SKILL.md') }, root));
});

test('parses folded block scalars and ignores nested keys', () => {
	const parsed = parseFrontmatter('---\nname: a\ndescription: >-\n  first line\n  second line\nmetadata:\n  author: x\nlicense: MIT\n---\nbody');
	assert.deepEqual(parsed?.fields, { name: 'a', description: 'first line second line', metadata: '', license: 'MIT' });
});

test('parses quoted frontmatter values', () => {
	const parsed = parseFrontmatter('---\nname: "a"\ndescription: \'b c\'\n---\nbody');
	assert.deepEqual(parsed?.fields, { name: 'a', description: 'b c' });
});

test('all bundled skills are valid and loadable', async () => {
	// `pnpm test` runs from the extension folder.
	const root = path.resolve('skills');
	const { skills, issues } = await discoverSkills(root);
	assert.deepEqual(issues, []);
	assert.equal(skills.length, 13);
	for (const skill of skills) {
		assert.ok((await loadSkillBody(skill, root)).length > 0, skill.name);
	}
});
