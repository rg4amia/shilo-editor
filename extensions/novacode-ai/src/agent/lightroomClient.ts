/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Sends one request to the Shilo Lightroom Classic plugin through the exchange folders and waits
// for its answer. File only: no port, no network. No dependency on `vscode`.

import * as fs from 'fs';
import * as path from 'path';
import { isStatusFresh, parseStatus, decodeResponse, encodeRequest, REQUEST_TIMEOUT_MS, type LightroomAction, type LightroomPaths, type LightroomRequest, type LightroomStatus } from './lightroomBridge.ts';

export interface LightroomPayload {
	readonly settings?: Record<string, number>;
	readonly preset?: string;
	readonly historyName?: string;
	readonly exportRoot?: string;
	readonly expectedPhotoCount?: number;
	readonly expectedCatalog?: string;
	readonly folder?: string;
}

export interface LightroomReply {
	readonly ok: boolean;
	readonly error?: string;
	readonly data?: Record<string, unknown>;
}

export interface LightroomConnection {
	readonly connected: boolean;
	readonly status?: LightroomStatus;
}

const NOT_CONNECTED = 'Lightroom Classic n\'est pas connecté. Ouvre Lightroom Classic et vérifie que le plugin « Shilo » est activé (Fichier > Gestionnaire de modules complémentaires > Shilo.lrplugin, dans extensions/novacode-ai/lightroom). Ensuite relance la demande.';

let counter = 0;

function requestId(): string {
	counter = (counter + 1) % 1_000_000;
	return `req-${Date.now().toString(36)}-${counter.toString(36)}`;
}

function sleep(ms: number): Promise<void> {
	return new Promise(resolve => setTimeout(resolve, ms));
}

async function writeAtomic(file: string, text: string): Promise<void> {
	const temp = `${file}.tmp`;
	await fs.promises.writeFile(temp, text, 'utf8');
	await fs.promises.rename(temp, file);
}

/** Reads the plugin heartbeat and says whether Lightroom Classic is listening now. */
export async function readStatus(paths: LightroomPaths, nowSeconds = Date.now() / 1000): Promise<LightroomConnection> {
	const raw = await fs.promises.readFile(paths.status, 'utf8').catch(() => undefined);
	const status = raw ? parseStatus(raw) : undefined;
	return { connected: isStatusFresh(status, nowSeconds), ...(status ? { status } : {}) };
}

/** Sends a request to the plugin and waits for `outbox/<id>.json` (or the timeout). */
export async function sendLightroomRequest(paths: LightroomPaths, action: LightroomAction, payload: LightroomPayload = {}, options: { readonly timeoutMs?: number; readonly pollMs?: number; readonly nowSeconds?: number } = {}): Promise<LightroomReply> {
	const connection = await readStatus(paths, options.nowSeconds);
	if (!connection.connected) {
		return { ok: false, error: NOT_CONNECTED };
	}
	const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
	const pollMs = options.pollMs ?? 150;
	const id = requestId();
	await fs.promises.mkdir(paths.inbox, { recursive: true });
	await fs.promises.mkdir(paths.outbox, { recursive: true });
	const requestFile = path.join(paths.inbox, `${id}.json`);
	const responseFile = path.join(paths.outbox, `${id}.json`);
	const request: LightroomRequest = { id, action, ...payload };
	await writeAtomic(requestFile, encodeRequest(request));
	const deadline = Date.now() + timeoutMs;
	try {
		while (Date.now() < deadline) {
			const raw = await fs.promises.readFile(responseFile, 'utf8').catch(() => undefined);
			if (raw) {
				await fs.promises.unlink(responseFile).catch(() => undefined);
				const response = decodeResponse(raw);
				if (!response) {
					return { ok: false, error: 'Réponse illisible du plugin Lightroom.' };
				}
				const { ok, error, data } = response;
				return ok ? { ok: true, data } : { ok: false, error: error ?? 'Le plugin Lightroom a refusé la demande.' };
			}
			await sleep(pollMs);
		}
		return { ok: false, error: `Lightroom Classic n'a pas répondu dans les ${Math.round(timeoutMs / 1000)} s. Vérifie que Lightroom est ouvert et que la photo est sélectionnée, puis réessaie.` };
	} finally {
		await fs.promises.unlink(requestFile).catch(() => undefined);
	}
}
