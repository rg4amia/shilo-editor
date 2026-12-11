/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildUserContent, classifyAttachment, imageFromDataUrl, truncateAttachmentText, MAX_ATTACHMENT_TEXT_CHARS, MAX_IMAGE_BYTES } from '../chat/attachments.ts';

test('classifies attachments by extension', () => {
	assert.deepStrictEqual(
		['a.PNG', 'b.pdf', 'c.xlsx', 'd.php', 'e.zip', 'Makefile'].map(classifyAttachment),
		['image', 'document', 'document', 'text', undefined, 'text']);
});

test('inlines text, adds images only for the current turn', () => {
	const files = [
		{ id: '1', name: 'notes.md', kind: 'text' as const, size: 5, text: 'hello' },
		{ id: '2', name: 'shot.png', kind: 'image' as const, size: 9, dataUrl: 'data:image/png;base64,AAAA' },
	];
	const turn = buildUserContent('résume', files, true);
	const history = buildUserContent('résume', files, false);
	assert.deepStrictEqual(
		{
			turn: Array.isArray(turn) ? turn.map(p => p.type) : 'string',
			history: typeof history === 'string' ? history.includes('Pièce jointe : notes.md') && history.includes('shot.png') && history.endsWith('résume') : 'array',
		},
		{ turn: ['text', 'image_url'], history: true });
});

test('long attachment text is truncated', () => {
	assert.match(truncateAttachmentText('x'.repeat(MAX_ATTACHMENT_TEXT_CHARS + 5)), /tronqué, 5 caractères/);
});

test('pasted screenshots are validated and named safely', () => {
	const png = 'data:image/png;base64,iVBORw0KGgo=';
	const tooBig = `data:image/png;base64,${'A'.repeat(Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 8)}`;
	const result = [
		imageFromDataUrl('1', 'capture.png', png),
		imageFromDataUrl('2', '../../etc/<x>.jpg', png),
		imageFromDataUrl('3', undefined, 'data:image/svg+xml;base64,PHN2Zz4='),
		imageFromDataUrl('4', 'x.png', 'data:image/png;base64,not base64!'),
		imageFromDataUrl('5', 'x.png', tooBig),
	].map(a => a && { name: a.name, kind: a.kind, size: a.size });
	assert.deepStrictEqual(result, [
		{ name: 'capture.png', kind: 'image', size: 8 },
		{ name: 'etcx.png', kind: 'image', size: 8 },
		undefined,
		undefined,
		undefined,
	]);
});
