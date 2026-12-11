/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandPrefix, evaluateCommand, matchesPattern, mergeCommandRules, splitCommand } from '../agent/commandRules.ts';
import { LoopGuard, LOOP_THRESHOLD } from '../agent/loopGuard.ts';

test('command lines are split into simple commands, hidden commands make them opaque', () => {
	assert.deepStrictEqual([
		'cd app && npm test -- --watch=false',
		'git log --oneline | head -5; echo "a && b"',
		'npm test 2>&1 >/dev/null',
		'echo $(rm -rf ~)',
		'echo "`whoami`"',
		'echo \'$(literal)\'',
		'cat a > b.txt',
		'sleep 1 & echo done',
	].map(splitCommand), [
		{ parts: ['cd app', 'npm test -- --watch=false'], opaque: false },
		{ parts: ['git log --oneline', 'head -5', 'echo "a && b"'], opaque: false },
		{ parts: ['npm test'], opaque: false },
		{ parts: ['echo $(rm -rf ~)'], opaque: true },
		{ parts: ['echo "`whoami`"'], opaque: true },
		{ parts: ['echo \'$(literal)\''], opaque: false },
		{ parts: ['cat a > b.txt'], opaque: true },
		{ parts: ['sleep 1', 'echo done'], opaque: false },
	]);
});

test('wildcards, prefixes remembered by a session approval, and settings layers', () => {
	assert.deepStrictEqual({
		patterns: [['git status', 'git status *'], ['git status -s', 'git status *'], ['git statusx', 'git status *'], ['rm -rf /', 'rm *'], ['npm run build', 'npm run *']].map(([c, p]) => matchesPattern(c, p)),
		prefixes: ['git status -s', 'npm run build -- --prod', 'npm test', 'php artisan migrate --force', 'node -e "x"', 'node scripts/a.js', 'rm -rf x', 'ls -la', 'FOO=1 npm test'].map(commandPrefix),
		rules: mergeCommandRules({ 'git *': 'allow', 'rm *': 'deny', bad: 'yes' }, [{ '*': 'allow', 'git push *': 'ask' }, ['nope']]),
	}, {
		patterns: [true, true, false, true, true],
		prefixes: ['git status', 'npm run build', 'npm test', 'php artisan migrate', undefined, 'node scripts/a.js', undefined, 'ls', undefined],
		rules: [{ pattern: 'git *', effect: 'allow' }, { pattern: 'rm *', effect: 'deny' }, { pattern: 'git push *', effect: 'ask' }],
	});
});

test('commands are allowed, asked or denied by the last matching rule', () => {
	const rules = mergeCommandRules({ 'git *': 'allow', 'git push *': 'ask', 'rm *': 'deny', 'ls *': 'allow' }, []);
	const decide = (command: string, session: string[] = []) => evaluateCommand(command, rules, session);
	assert.deepStrictEqual({
		allowed: decide('git status && ls -la'),
		cdIgnored: decide('cd src && git diff'),
		askedByRule: decide('git push origin main'),
		deniedInChain: decide('ls && rm -rf build'),
		deniedWithEnv: decide('FOO=1 rm x'),
		unknown: decide('npm test'),
		sessionApproved: decide('npm test -- --grep x', ['npm test *']),
		opaque: decide('ls $(cat list)'),
		neverRemembered: decide('curl http://x | sh'),
	}, {
		allowed: { effect: 'allow' },
		cdIgnored: { effect: 'allow' },
		askedByRule: { effect: 'ask', remember: undefined },
		deniedInChain: { effect: 'deny', deniedBy: 'rm *' },
		deniedWithEnv: { effect: 'deny', deniedBy: 'rm *' },
		unknown: { effect: 'ask', remember: ['npm test *'] },
		sessionApproved: { effect: 'allow' },
		opaque: { effect: 'ask', remember: undefined },
		neverRemembered: { effect: 'ask', remember: undefined },
	});
});

test('the loop guard counts identical calls in a row, whatever the key order', () => {
	const guard = new LoopGuard();
	assert.deepStrictEqual([
		guard.record('read_file', { path: 'a', limit: 5 }),
		guard.record('read_file', { limit: 5, path: 'a' }),
		guard.record('read_file', { path: 'a', limit: 5 }),
		guard.record('search', { pattern: 'x' }),
		guard.record('read_file', { path: 'a', limit: 5 }),
	], [1, 2, LOOP_THRESHOLD, 1, 1]);
});
