/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Local link to Lightroom Classic: shared protocol of the Shilo Lightroom plugin
// (`lightroom/Shilo.lrplugin`). The plugin polls ~/.shilo/lightroom/inbox, applies the develop
// settings and writes its answer in ~/.shilo/lightroom/outbox. No network, no open port.

import * as path from 'path';

export const LIGHTROOM_VERSION = '1.2.0';
export const MAX_SETTINGS = 30;
/** The plugin writes `status.json` about once a second while it runs. */
export const STATUS_MAX_AGE_SECONDS = 5;
export const REQUEST_TIMEOUT_MS = 15_000;
export const BATCH_TIMEOUT_MS = 30 * 60 * 1000;

export type LightroomAction = 'status' | 'selection' | 'apply' | 'presets' | 'preset' | 'catalog' | 'folders' | 'batch';
export const LIGHTROOM_ACTIONS: readonly LightroomAction[] = ['status', 'selection', 'apply', 'presets', 'preset', 'catalog', 'folders', 'batch'];

export interface LightroomPaths {
	readonly dir: string;
	readonly inbox: string;
	readonly outbox: string;
	readonly status: string;
}

/** Exchange folders: ~/.shilo/lightroom/inbox, ~/.shilo/lightroom/outbox and status.json. */
export function lightroomPaths(home: string): LightroomPaths {
	const dir = path.join(home, '.shilo', 'lightroom');
	return { dir, inbox: path.join(dir, 'inbox'), outbox: path.join(dir, 'outbox'), status: path.join(dir, 'status.json') };
}

export interface SettingSpec { readonly min: number; readonly max: number }

/** Develop settings accepted from the model: Lightroom SDK keys (Camera Raw) and their bounds. */
export const DEVELOP_SETTINGS: Readonly<Record<string, SettingSpec>> = {
	Exposure2012: { min: -5, max: 5 },
	Contrast2012: { min: -100, max: 100 },
	Highlights2012: { min: -100, max: 100 },
	Shadows2012: { min: -100, max: 100 },
	Whites2012: { min: -100, max: 100 },
	Blacks2012: { min: -100, max: 100 },
	Clarity2012: { min: -100, max: 100 },
	Dehaze: { min: -100, max: 100 },
	Texture: { min: -100, max: 100 },
	Vibrance: { min: -100, max: 100 },
	Saturation: { min: -100, max: 100 },
	Temperature: { min: 2000, max: 50000 },
	Tint: { min: -150, max: 150 },
	Sharpness: { min: 0, max: 150 },
	LuminanceSmoothing: { min: 0, max: 100 },
	ColorNoiseReduction: { min: 0, max: 100 },
	PostCropVignetteAmount: { min: -100, max: 100 },
};

/** One line for the tool description: `Exposure2012 (-5..5), ...`. */
export function settingsHelp(): string {
	return Object.entries(DEVELOP_SETTINGS).map(([key, spec]) => `${key} (${spec.min}..${spec.max})`).join(', ');
}

export type SettingsResult =
	| { readonly ok: true; readonly settings: Record<string, number> }
	| { readonly ok: false; readonly error: string };

/** Validates and bounds the settings written by the model (untrusted output). */
export function validateDevelopSettings(value: unknown): SettingsResult {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return { ok: false, error: 'settings doit être un objet { NomDuReglage: nombre }.' };
	}
	const entries = Object.entries(value as Record<string, unknown>);
	if (entries.length === 0) {
		return { ok: false, error: 'settings est vide : indique au moins un réglage.' };
	}
	if (entries.length > MAX_SETTINGS) {
		return { ok: false, error: `settings contient au plus ${MAX_SETTINGS} réglages.` };
	}
	const settings: Record<string, number> = {};
	for (const [key, raw] of entries) {
		const spec = DEVELOP_SETTINGS[key];
		if (!spec) {
			return { ok: false, error: `Réglage inconnu : ${key}. Clés acceptées : ${Object.keys(DEVELOP_SETTINGS).join(', ')}.` };
		}
		if (typeof raw !== 'number' || !Number.isFinite(raw)) {
			return { ok: false, error: `${key} doit être un nombre.` };
		}
		if (raw < spec.min || raw > spec.max) {
			return { ok: false, error: `${key} doit être entre ${spec.min} et ${spec.max}.` };
		}
		settings[key] = Math.round(raw * 100) / 100;
	}
	return { ok: true, settings };
}

export interface LightroomRequest {
	readonly id: string;
	readonly action: LightroomAction;
	readonly settings?: Record<string, number>;
	readonly preset?: string;
	readonly historyName?: string;
	readonly exportRoot?: string;
	readonly expectedPhotoCount?: number;
	readonly expectedCatalog?: string;
	/** Chemin (ou nom unique) d'un dossier du catalogue ; absent = tout le catalogue. */
	readonly folder?: string;
}

export function encodeRequest(request: LightroomRequest): string {
	return JSON.stringify(request);
}

export interface LightroomResponse {
	readonly ok: boolean;
	readonly error?: string;
	readonly data: Record<string, unknown>;
}

export function decodeResponse(raw: string): LightroomResponse | undefined {
	try {
		const value = JSON.parse(raw) as unknown;
		if (typeof value !== 'object' || value === null || Array.isArray(value)) {
			return undefined;
		}
		const { ok, error, ...data } = value as Record<string, unknown>;
		if (typeof ok !== 'boolean') {
			return undefined;
		}
		return { ok, ...(typeof error === 'string' ? { error } : {}), data };
	} catch {
		return undefined;
	}
}

export interface LightroomStatus {
	readonly version?: string;
	readonly time: number;
	readonly catalog?: string;
}

export function parseStatus(raw: string): LightroomStatus | undefined {
	try {
		const value = JSON.parse(raw) as unknown;
		if (typeof value !== 'object' || value === null || Array.isArray(value)) {
			return undefined;
		}
		const record = value as Record<string, unknown>;
		if (typeof record.time !== 'number' || !Number.isFinite(record.time)) {
			return undefined;
		}
		return {
			time: record.time,
			...(typeof record.version === 'string' ? { version: record.version } : {}),
			...(typeof record.catalog === 'string' ? { catalog: record.catalog } : {}),
		};
	} catch {
		return undefined;
	}
}

/** Status written recently (the plugin is running), in epoch seconds. */
export function isStatusFresh(status: LightroomStatus | undefined, nowSeconds: number, maxAgeSeconds = STATUS_MAX_AGE_SECONDS): boolean {
	if (!status) {
		return false;
	}
	const age = nowSeconds - status.time;
	return age >= -1 && age <= maxAgeSeconds;
}
