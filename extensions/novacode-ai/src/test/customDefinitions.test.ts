/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { readMarkdownDefinitions } from '../skills/skillLoader.ts';
import { expandCustomCommand, toCustomCommands } from '../chat/customCommands.ts';
import { parseAgentTools, subAgentNeedsApproval, subAgentTools, toSubAgents } from '../agent/agentDefs.ts';

function withFiles<T>(files: Record<string, string>, run: (dir: string) => Promise<T>): Promise<T> {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shilo-defs-'));
	for (const [name, content] of Object.entries(files)) {
		fs.writeFileSync(path.join(dir, name), content);
	}
	return run(dir).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

test('custom commands expand their arguments, skip built-in names and attach a delegation', async () => {
	const commands = await withFiles({
		'component.md': '---\ndescription: Crée un composant\nargument-hint: <nom> <dossier>\n---\nCrée le composant $1 dans $2. Contexte : $ARGUMENTS',
		'audit.md': '# Audit de sécurité\nAudite le projet.',
		'deep-review.md': '---\ndescription: Revue approfondie\nagent: reviewer\n---\nRevois les changements.',
		'review.md': 'Masque la commande intégrée.',
		'Bad Name.md': 'ignoré',
		'empty.md': '---\ndescription: vide\n---\n',
	}, async dir => toCustomCommands(await readMarkdownDefinitions(dir), new Set(['review'])));
	assert.deepStrictEqual({
		menu: commands.map(c => [c.name, c.description, c.argumentHint ?? '']),
		positional: expandCustomCommand('/component "Mon Bouton" src/ui', commands)?.prompt,
		appended: expandCustomCommand('/audit les routes API', commands)?.prompt,
		delegated: expandCustomCommand('/deep-review', commands)?.prompt.startsWith('Délègue cette tâche au sous-agent « reviewer »'),
		unknown: expandCustomCommand('/nope', commands),
	}, {
		menu: [['audit', 'Audit de sécurité', ''], ['component', 'Crée un composant', '<nom> <dossier>'], ['deep-review', 'Revue approfondie', '']],
		positional: 'Crée le composant Mon Bouton dans src/ui. Contexte : "Mon Bouton" src/ui',
		appended: '# Audit de sécurité\nAudite le projet.\n\nPrécision de l\'utilisateur : les routes API',
		delegated: true,
		unknown: undefined,
	});
});

test('sub-agents read their tools, steps and model, and never exceed the permission mode', async () => {
	const agents = await withFiles({
		'reviewer.md': '---\nname: reviewer\ndescription: Revue de code\ntools: Read, Grep, Glob\nmodel: gpt-5-mini\n---\nTu fais des revues.',
		'fixer.md': '---\ndescription: Corrige les tests\ntools: [read_file, edit_file, run_command, task]\nsteps: 99\n---\nTu corriges.',
		'nodesc.md': 'Pas de description : ignoré.',
	}, async dir => toSubAgents(await readMarkdownDefinitions(dir)));
	const byName = Object.fromEntries(agents.map(agent => [agent.name, agent]));
	const tools = (name: string, mode: 'plan' | 'ask') => subAgentTools(byName[name], mode).map(tool => tool.function.name);
	assert.deepStrictEqual({
		names: agents.map(agent => agent.name),
		reviewer: { tools: byName.reviewer.tools, model: byName.reviewer.model, steps: byName.reviewer.steps },
		fixerSteps: byName.fixer.steps,
		fixerAsk: tools('fixer', 'ask'),
		fixerPlan: tools('fixer', 'plan'),
		exploreAsk: tools('explore', 'ask').includes('edit_file') || tools('explore', 'ask').includes('task'),
		approvals: [subAgentNeedsApproval(byName.fixer, 'ask'), subAgentNeedsApproval(byName.fixer, 'full'), subAgentNeedsApproval(byName.reviewer, 'ask')],
		parsing: [parseAgentTools('*')?.includes('run_command'), parseAgentTools('Unknown, Thing'), parseAgentTools(undefined)],
	}, {
		names: ['fixer', 'reviewer', 'explore', 'worker'],
		reviewer: { tools: ['read_file', 'read_document', 'search', 'find_files'], model: 'gpt-5-mini', steps: 12 },
		fixerSteps: 50,
		fixerAsk: ['read_file', 'edit_file', 'run_command'],
		fixerPlan: ['read_file'],
		exploreAsk: false,
		approvals: [true, false, false],
		parsing: [true, undefined, undefined],
	});
});

test('the built-in worker writes in parallel: no commands when only commands would ask for approval', () => {
	const worker = toSubAgents([]).find(agent => agent.name === 'worker')!;
	const has = (mode: 'acceptEdits' | 'full' | 'plan', tool: string) => subAgentTools(worker, mode).some(t => t.function.name === tool);
	assert.deepStrictEqual({
		acceptEdits: [has('acceptEdits', 'edit_file'), has('acceptEdits', 'run_command'), subAgentNeedsApproval(worker, 'acceptEdits')],
		full: [has('full', 'edit_file'), has('full', 'run_command'), subAgentNeedsApproval(worker, 'full')],
		plan: [has('plan', 'edit_file'), has('plan', 'read_file')],
	}, { acceptEdits: [true, false, false], full: [true, true, false], plan: [false, true] });
});
