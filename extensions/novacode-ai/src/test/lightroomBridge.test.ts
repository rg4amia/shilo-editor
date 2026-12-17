import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { decodeResponse, DEVELOP_SETTINGS, encodeRequest, isStatusFresh, lightroomPaths, parseStatus, validateDevelopSettings } from '../agent/lightroomBridge.ts';
import { readStatus, sendLightroomRequest } from '../agent/lightroomClient.ts';

function tempPaths() {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), 'shilo-lightroom-'));
	return lightroomPaths(home);
}

function writeStatus(paths: ReturnType<typeof lightroomPaths>, timeSeconds: number): void {
	fs.mkdirSync(paths.dir, { recursive: true });
	fs.writeFileSync(paths.status, JSON.stringify({ plugin: 'shilo-lightroom', version: '1.0.0', time: timeSeconds }));
}

test('validateDevelopSettings accepte, borne et arrondit les réglages connus', () => {
	const ok = validateDevelopSettings({ Exposure2012: 0.456, Temperature: 5500, Vibrance: 12.345 });
	assert.equal(ok.ok, true);
	if (ok.ok) {
		assert.deepEqual(ok.settings, { Exposure2012: 0.46, Temperature: 5500, Vibrance: 12.35 });
	}
	assert.ok(DEVELOP_SETTINGS.Exposure2012.max === 5);
	for (const bad of [{}, { Exposure2012: 9 }, { Foo: 1 }, { Exposure2012: 'x' }, [], null]) {
		assert.equal(validateDevelopSettings(bad).ok, false);
	}
});

test('encodeRequest / decodeResponse font l’aller-retour JSON', () => {
	const raw = encodeRequest({ id: 'req-1', action: 'apply', settings: { Exposure2012: 0.5 }, historyName: 'Shilo : plus clair' });
	const parsed = JSON.parse(raw) as { action: string; settings: { Exposure2012: number } };
	assert.equal(parsed.action, 'apply');
	assert.equal(parsed.settings.Exposure2012, 0.5);
	const response = decodeResponse('{"ok":true,"photo":{"fileName":"a.jpg"}}');
	assert.deepEqual(response, { ok: true, data: { photo: { fileName: 'a.jpg' } } });
	assert.deepEqual(decodeResponse('{"ok":false,"error":"Aucune photo"}'), { ok: false, error: 'Aucune photo', data: {} });
	assert.equal(decodeResponse('pas du json'), undefined);
	assert.equal(decodeResponse('{"photo":1}'), undefined);
	const batch = JSON.parse(encodeRequest({
		id: 'req-2',
		action: 'batch',
		settings: { Exposure2012: 0.5 },
		exportRoot: '/Users/test/Pictures/Shilo-Export',
	})) as { action: string; exportRoot: string };
	assert.equal(batch.action, 'batch');
	assert.equal(batch.exportRoot, '/Users/test/Pictures/Shilo-Export');
});

test('parseStatus et fraîcheur du signe de vie', () => {
	const status = parseStatus('{"plugin":"shilo-lightroom","time":1000,"version":"1.0.0"}');
	assert.equal(status?.time, 1000);
	assert.equal(parseStatus('{"x":1}'), undefined);
	assert.equal(isStatusFresh(status, 1002), true);
	assert.equal(isStatusFresh(status, 1020), false);
	assert.equal(isStatusFresh(undefined, 1000), false);
});

test('sans statut frais, la demande échoue avec un message clair', async () => {
	const paths = tempPaths();
	const before = await readStatus(paths);
	assert.equal(before.connected, false);
	const reply = await sendLightroomRequest(paths, 'selection');
	assert.equal(reply.ok, false);
	assert.match(reply.error ?? '', /pas connecté/);
	writeStatus(paths, Math.floor(Date.now() / 1000) - 60);
	assert.equal((await readStatus(paths)).connected, false);
});

test('une demande apply reçoit la réponse du plugin et nettoie les fichiers', async () => {
	const paths = tempPaths();
	writeStatus(paths, Math.floor(Date.now() / 1000));
	fs.mkdirSync(paths.inbox, { recursive: true });
	fs.mkdirSync(paths.outbox, { recursive: true });
	const timer = setInterval(() => {
		for (const name of fs.readdirSync(paths.inbox).filter(file => file.endsWith('.json'))) {
			const request = JSON.parse(fs.readFileSync(path.join(paths.inbox, name), 'utf8')) as { id: string; action: string; settings?: Record<string, number> };
			fs.unlinkSync(path.join(paths.inbox, name));
			if (request.action === 'apply' && request.settings?.Exposure2012 === 0.5) {
				fs.writeFileSync(path.join(paths.outbox, `${request.id}.json`), JSON.stringify({ ok: true, photo: { fileName: 'photo.jpg', settings: request.settings } }));
			}
		}
	}, 20);
	try {
		const reply = await sendLightroomRequest(paths, 'apply', { settings: { Exposure2012: 0.5 }, historyName: 'Shilo' }, { timeoutMs: 3000, pollMs: 20 });
		assert.equal(reply.ok, true);
		assert.equal((reply.data?.photo as { fileName: string }).fileName, 'photo.jpg');
	} finally {
		clearInterval(timer);
	}
	assert.deepEqual(fs.readdirSync(paths.inbox), []);
	assert.deepEqual(fs.readdirSync(paths.outbox), []);
});

test('une demande sans réponse expire et retire la demande', async () => {
	const paths = tempPaths();
	writeStatus(paths, Math.floor(Date.now() / 1000));
	const reply = await sendLightroomRequest(paths, 'selection', {}, { timeoutMs: 250, pollMs: 20 });
	assert.equal(reply.ok, false);
	assert.match(reply.error ?? '', /pas répondu/);
	assert.deepEqual(fs.readdirSync(paths.inbox), []);
});
