/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Steps of the `browser` tool: types, strict validation of the model's arguments and a short
// human description used in the approval dialog. No dependency on `vscode` or Node APIs.

import { isLocalUrl } from './screenshot.ts';

export const MAX_BROWSER_STEPS = 40;
export const MAX_WAIT_MS = 20_000;

export type BrowserStep =
	| { readonly action: 'goto'; readonly url: string }
	| { readonly action: 'login' }
	| { readonly action: 'click'; readonly selector?: string; readonly text?: string }
	| { readonly action: 'type'; readonly selector: string; readonly text: string; readonly submit: boolean }
	| { readonly action: 'press'; readonly key: string }
	| { readonly action: 'wait_for'; readonly selector?: string; readonly text?: string; readonly timeoutMs: number }
	| { readonly action: 'wait'; readonly ms: number }
	| { readonly action: 'expect_text'; readonly text: string }
	| { readonly action: 'expect_no_text'; readonly text: string }
	| { readonly action: 'expect_selector'; readonly selector: string }
	| { readonly action: 'snapshot' }
	| { readonly action: 'screenshot'; readonly fullPage: boolean }
	| { readonly action: 'viewport'; readonly width: number; readonly height: number };

export const BROWSER_ACTIONS: readonly BrowserStep['action'][] = ['goto', 'login', 'click', 'type', 'press', 'wait_for', 'wait', 'expect_text', 'expect_no_text', 'expect_selector', 'snapshot', 'screenshot', 'viewport'];
export const BROWSER_KEYS: readonly string[] = ['Enter', 'Tab', 'Escape', 'Backspace', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'];

export type ParsedSteps = { readonly ok: true; readonly steps: BrowserStep[] } | { readonly ok: false; readonly error: string };

function text(raw: Record<string, unknown>, key: string, max = 500): string | undefined {
	const value = raw[key];
	return typeof value === 'string' && value.length > 0 && value.length <= max ? value : undefined;
}

function number(raw: Record<string, unknown>, key: string, min: number, max: number, fallback?: number): number | undefined {
	const value = raw[key];
	if (value === undefined) {
		return fallback;
	}
	return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : undefined;
}

/** Validates the `steps` argument of the `browser` tool. The model output is untrusted. */
export function parseBrowserSteps(value: unknown): ParsedSteps {
	if (!Array.isArray(value) || value.length === 0 || value.length > MAX_BROWSER_STEPS) {
		return { ok: false, error: `steps doit être une liste de 1 à ${MAX_BROWSER_STEPS} étapes.` };
	}
	const steps: BrowserStep[] = [];
	for (let i = 0; i < value.length; i++) {
		const raw = value[i] as Record<string, unknown> | null;
		const fail = (message: string): ParsedSteps => ({ ok: false, error: `Étape ${i + 1} : ${message}` });
		if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
			return fail('objet attendu.');
		}
		const action = raw.action;
		switch (action) {
			case 'goto': {
				const url = text(raw, 'url', 2000);
				if (!url || !isLocalUrl(url)) {
					return fail('goto exige une URL locale (localhost, 127.0.0.1, *.test, *.local).');
				}
				steps.push({ action, url });
				break;
			}
			case 'login':
			case 'snapshot':
				steps.push({ action });
				break;
			case 'click': {
				const selector = text(raw, 'selector');
				const label = text(raw, 'text');
				if (!selector && !label) {
					return fail('click exige selector ou text.');
				}
				steps.push({ action, selector, text: label });
				break;
			}
			case 'type': {
				const selector = text(raw, 'selector');
				const typed = typeof raw.text === 'string' && raw.text.length <= 2000 ? raw.text : undefined;
				if (!selector || typed === undefined) {
					return fail('type exige selector et text.');
				}
				steps.push({ action, selector, text: typed, submit: raw.submit === true });
				break;
			}
			case 'press': {
				const key = text(raw, 'key', 20);
				if (!key || !BROWSER_KEYS.includes(key)) {
					return fail(`press exige key parmi ${BROWSER_KEYS.join(', ')}.`);
				}
				steps.push({ action, key });
				break;
			}
			case 'wait_for': {
				const selector = text(raw, 'selector');
				const label = text(raw, 'text');
				const timeoutMs = number(raw, 'timeout_ms', 500, MAX_WAIT_MS, 8000);
				if ((!selector && !label) || timeoutMs === undefined) {
					return fail('wait_for exige selector ou text (timeout_ms optionnel).');
				}
				steps.push({ action, selector, text: label, timeoutMs });
				break;
			}
			case 'wait': {
				const ms = number(raw, 'ms', 0, 5000);
				if (ms === undefined) {
					return fail('wait exige ms (0 à 5000).');
				}
				steps.push({ action, ms });
				break;
			}
			case 'expect_text':
			case 'expect_no_text': {
				const label = text(raw, 'text');
				if (!label) {
					return fail(`${action} exige text.`);
				}
				steps.push({ action, text: label });
				break;
			}
			case 'expect_selector': {
				const selector = text(raw, 'selector');
				if (!selector) {
					return fail('expect_selector exige selector.');
				}
				steps.push({ action, selector });
				break;
			}
			case 'screenshot':
				steps.push({ action, fullPage: raw.full_page === true });
				break;
			case 'viewport': {
				const width = number(raw, 'width', 200, 3000);
				const height = number(raw, 'height', 200, 4000);
				if (width === undefined || height === undefined || raw.width === undefined || raw.height === undefined) {
					return fail('viewport exige width et height.');
				}
				steps.push({ action, width, height });
				break;
			}
			default:
				return fail(`action inconnue (${BROWSER_ACTIONS.join(', ')}).`);
		}
	}
	return { ok: true, steps };
}

/** One line per step for the approval dialog and the activity row. Typed text is never shown. */
export function describeSteps(steps: readonly BrowserStep[]): string {
	return steps.map((step, i) => {
		const detail = step.action === 'goto' ? step.url
			: step.action === 'click' ? (step.selector ?? `« ${step.text} »`)
				: step.action === 'type' ? `${step.selector} ← (${step.text.length} caractères)${step.submit ? ' + Entrée' : ''}`
					: step.action === 'press' ? step.key
						: step.action === 'wait_for' ? (step.selector ?? `« ${step.text} »`)
							: step.action === 'wait' ? `${step.ms} ms`
								: step.action === 'expect_text' || step.action === 'expect_no_text' ? `« ${step.text} »`
									: step.action === 'expect_selector' ? step.selector
										: step.action === 'viewport' ? `${step.width}×${step.height}`
											: '';
		return `${i + 1}. ${step.action}${detail ? ` ${detail}` : ''}`;
	}).join('\n');
}
