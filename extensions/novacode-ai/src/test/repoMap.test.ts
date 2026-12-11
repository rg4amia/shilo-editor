/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRepoMap, extractSymbols, RepoMap } from '../index/repoMap.ts';

test('extracts top-level definitions of TypeScript, Python and Go files', () => {
	const ts = [
		'// export function commented() {}',
		'export interface User { id: string }',
		'export async function loadUser(id: string) {',
		'  return id;',
		'}',
		'export const formatName = (user: User): string => user.id;',
		'  if (something) {',
	].join('\n');
	assert.deepStrictEqual(extractSymbols('src/user.ts', ts), [
		'export interface User { id: string }',
		'export async function loadUser(id: string)',
		'export const formatName = (user: User): string => user.id',
	]);

	assert.deepStrictEqual(extractSymbols('app/main.py', 'class Repo:\n    async def load(self, name):\n        pass\n'), [
		'class Repo',
		'async def load(self, name)',
	]);
	assert.deepStrictEqual(extractSymbols('main.go', 'func (s *Server) Start(port int) error {\ntype Config struct {'), [
		'func (s *Server) Start(port int) error',
		'type Config struct',
	]);
	assert.deepStrictEqual(extractSymbols('README.md', '# Title\nfunction nope()'), []);
});

test('repo map puts files close to the question first and respects the budget', () => {
	const files = [
		{ path: 'src/billing/invoice.ts', symbols: ['export function createInvoice()'] },
		{ path: 'src/auth/login.ts', symbols: ['export async function login(email: string)'] },
		{ path: 'src/auth/session.ts', symbols: ['export class Session', 'export function refreshSession()'] },
	];
	const map = buildRepoMap(files, 'fix the login session', 500);
	assert.ok(map.startsWith('src/auth/'), map);
	assert.ok(map.includes('export async function login(email: string)'));
	assert.ok(map.indexOf('src/auth/login.ts') < map.indexOf('src/billing/invoice.ts'));

	const small = buildRepoMap(files, '', 500);
	assert.ok(small.length <= 500);
	assert.ok(buildRepoMap([], '').length === 0);
});

test('RepoMap reads at most 200 files and reuses symbols until they change', async () => {
	const readPaths: string[] = [];
	const map = new RepoMap(async path => {
		readPaths.push(path);
		return 'export class Client {}\n';
	});
	const many = Array.from({ length: 500 }, (_, i) => `src/file${i}.ts`);

	assert.match(await map.build(many, 'client', 4000), /src\/file0\.ts\n  export class Client/);
	assert.equal(readPaths.length, 200, 'only the best candidates are opened');

	await map.build(many, 'client', 2000);
	assert.equal(readPaths.length, 200, 'symbols are reused within the time to live');

	map.invalidate('src/file0.ts');
	await map.build(many, 'client', 2000);
	assert.equal(readPaths.length, 201, 'a changed file is read again');
});
