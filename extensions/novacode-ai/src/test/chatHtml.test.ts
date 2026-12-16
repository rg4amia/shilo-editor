/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildChatHtml, buildCsp } from '../chat/chatHtml.ts';

test('CSP forbids eval, remote content and network access', () => {
	const csp = buildCsp('vscode-webview://x', 'NONCE');
	assert.match(csp, /default-src 'none'/);
	assert.match(csp, /script-src 'nonce-NONCE'/);
	assert.match(csp, /connect-src 'none'/);
	assert.ok(!csp.includes('unsafe-eval'));
	assert.ok(!csp.includes('unsafe-inline'));
	assert.ok(!/https?:/.test(csp));
});

test('every script and style tag carries the nonce, no inline handlers, no innerHTML', () => {
	const html = buildChatHtml('vscode-webview://x', 'NONCE');
	for (const tag of html.match(/<(script|style)\b[^>]*>/g) ?? []) {
		assert.match(tag, /nonce="NONCE"/);
	}
	assert.ok(!/\son[a-z]+=/i.test(html), 'no inline event handlers');
	assert.ok(!html.includes('innerHTML'));
	assert.ok(!html.includes('eval('));
});

test('panel never references the API key value', () => {
	const html = buildChatHtml('vscode-webview://x', 'NONCE');
	assert.ok(!/sk-[A-Za-z0-9]/.test(html));
});

test('every element the panel script looks up by id exists in the markup', () => {
	const html = buildChatHtml('vscode-webview://x', 'NONCE');
	const ids = new Set([...html.matchAll(/\sid="(?<id>[\w-]+)"/g)].map(m => m.groups!.id));
	const used = [...new Set([...html.matchAll(/\$\('(?<id>[\w-]+)'\)/g)].map(m => m.groups!.id))];
	assert.deepStrictEqual(used.filter(id => !ids.has(id)), []);
});

test('panel glyph keeps the exact geometry of media/brand/shilo-glyph.svg', () => {
	const shapes = (svg: string) => [...svg.matchAll(/\s(?<name>d|cx|cy|r|stroke-width)="(?<value>[^"]+)"/g)].map(m => `${m.groups!.name}=${m.groups!.value.replace(/\s+/g, ' ')}`);
	const asset = readFileSync('media/brand/shilo-glyph.svg', 'utf8'); // tests run from the extension folder
	const glyph = /<template id="glyphTpl">(?<svg>[\s\S]*?)<\/template>/.exec(buildChatHtml('vscode-webview://x', 'NONCE'))!.groups!.svg;
	assert.deepStrictEqual(shapes(glyph), shapes(asset));
});

test('panel script is valid JavaScript and offers the skill picker', () => {
	const html = buildChatHtml('vscode-webview:', 'nonce', []);
	const script = [...html.matchAll(/<script nonce="nonce">([\s\S]*?)<\/script>/g)].map(match => match[1]).join('\n');
	assert.doesNotThrow(() => new Function(script));
	assert.deepStrictEqual(['id="skillBtn"', 'id="skillChips"', 'noSkills'].map(part => html.includes(part)), [true, true, true]);
});

test('approvals are shown in the panel\'s own approval screen, docked above the composer', () => {
	const html = buildChatHtml('vscode-webview:', 'nonce', []);
	assert.deepStrictEqual(['id="approvalDock"', "case 'approval':", "case 'approvalClosed':", "type: 'approvalAnswer'", "type: 'approvalDiff'", html.indexOf('id="approvalDock"') < html.indexOf('id="composer"')].map(part => part === true || (typeof part === 'string' && html.includes(part))), [true, true, true, true, true, true]);
});

test('cockpit page: stylesheets and module come from the media folder, CSP allows fonts and modules only from cspSource', () => {
	const html = buildChatHtml('vscode-webview://x', 'NONCE', [], { mediaUri: 'vscode-webview://x/media', theme: 'vscode' });
	const csp = buildCsp('vscode-webview://x', 'NONCE');
	assert.deepStrictEqual({
		theme: html.includes('data-shilo-theme="vscode"'),
		links: [...html.matchAll(/<link rel="stylesheet" href="(?<href>[^"]+)">/g)].map(m => m.groups!.href),
		module: /<script type="module" nonce="NONCE" src="vscode-webview:\/\/x\/media\/cockpit\/webview\/main\.js">/.test(html),
		fonts: csp.includes('font-src vscode-webview://x'),
		remote: /https?:/.test(html.replace(/https?:\/\/(www\.w3\.org)[^"']*/g, '')),
	}, {
		theme: true,
		links: ['vscode-webview://x/media/tokens.css', 'vscode-webview://x/media/motion.css', 'vscode-webview://x/media/cockpit.css'],
		module: true, fonts: true, remote: false,
	});
});
