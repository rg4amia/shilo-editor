/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeSteps, parseBrowserSteps } from '../agent/browserSteps.ts';

test('browser steps are validated strictly', () => {
	const error = (value: unknown) => { const parsed = parseBrowserSteps(value); return parsed.ok ? 'ok' : parsed.error; };
	assert.deepStrictEqual({
		valid: error([{ action: 'goto', url: 'http://gestage.test/dmg' }, { action: 'click', text: 'Valider' }, { action: 'type', selector: '#email', text: 'a@b.c', submit: true }, { action: 'expect_text', text: 'Bienvenue' }, { action: 'screenshot' }]),
		remoteUrl: error([{ action: 'goto', url: 'https://example.com' }]),
		fileUrl: error([{ action: 'goto', url: 'file:///etc/passwd' }]),
		emptyClick: error([{ action: 'click' }]),
		badKey: error([{ action: 'press', key: 'F12' }]),
		unknown: error([{ action: 'eval', text: 'alert(1)' }]),
		empty: error([]),
		tooMany: error(Array.from({ length: 41 }, () => ({ action: 'snapshot' }))),
		notObject: error(['click']),
	}, {
		valid: 'ok',
		remoteUrl: 'Étape 1 : goto exige une URL locale (localhost, 127.0.0.1, *.test, *.local).',
		fileUrl: 'Étape 1 : goto exige une URL locale (localhost, 127.0.0.1, *.test, *.local).',
		emptyClick: 'Étape 1 : click exige selector ou text.',
		badKey: 'Étape 1 : press exige key parmi Enter, Tab, Escape, Backspace, ArrowDown, ArrowUp, ArrowLeft, ArrowRight.',
		unknown: 'Étape 1 : action inconnue (goto, login, click, type, press, wait_for, wait, expect_text, expect_no_text, expect_selector, snapshot, screenshot, viewport).',
		empty: 'steps doit être une liste de 1 à 40 étapes.',
		tooMany: 'steps doit être une liste de 1 à 40 étapes.',
		notObject: 'Étape 1 : objet attendu.',
	});
});

test('the approval summary never shows typed text', () => {
	const parsed = parseBrowserSteps([{ action: 'goto', url: 'http://gestage.test/login' }, { action: 'type', selector: 'input[type=password]', text: 'MonSecret!', submit: true }]);
	assert.ok(parsed.ok);
	const summary = describeSteps(parsed.steps);
	assert.deepStrictEqual({ leaks: summary.includes('MonSecret'), summary }, { leaks: false, summary: '1. goto http://gestage.test/login\n2. type input[type=password] ← (10 caractères) + Entrée' });
});
