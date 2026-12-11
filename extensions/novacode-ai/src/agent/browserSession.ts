/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Drives a headless Chromium-based browser over the DevTools protocol (no dependency): runs the
// steps of the `browser` tool, signs in with stored credentials and reports what happened.
// No dependency on `vscode`. Credentials are typed by this module only and never put in a report.

import { spawn, type ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import type { BrowserStep } from './browserSteps';
import { isLocalUrl } from './screenshot.ts';

export interface BrowserCredentials {
	readonly user: string;
	readonly password: string;
}

export interface BrowserReport {
	readonly ok: boolean;
	readonly text: string;
	/** PNG images (base64) taken by `screenshot` steps and on failure, at most {@link MAX_IMAGES}. */
	readonly images: string[];
	readonly passed: number;
	readonly failed: number;
}

const MAX_IMAGES = 3;
const MAX_PAGE_TEXT = 2500;
const MAX_ELEMENTS = 60;
const STEP_TIMEOUT_MS = 20_000;

const KEYS: Record<string, { code: string; keyCode: number; text?: string }> = {
	Enter: { code: 'Enter', keyCode: 13, text: '\r' },
	Tab: { code: 'Tab', keyCode: 9 },
	Escape: { code: 'Escape', keyCode: 27 },
	Backspace: { code: 'Backspace', keyCode: 8 },
	ArrowDown: { code: 'ArrowDown', keyCode: 40 },
	ArrowUp: { code: 'ArrowUp', keyCode: 38 },
	ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
	ArrowRight: { code: 'ArrowRight', keyCode: 39 },
};

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Minimal DevTools protocol client over the global WebSocket (Node 22+, Electron). */
class Cdp {
	private nextId = 1;
	private readonly pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
	private readonly listeners: ((method: string, params: Record<string, unknown>) => void)[] = [];

	private constructor(private readonly socket: WebSocket) {
		socket.addEventListener('message', event => {
			const message = JSON.parse(String(event.data)) as { id?: number; method?: string; params?: Record<string, unknown>; result?: unknown; error?: { message: string } };
			if (message.id !== undefined) {
				const waiting = this.pending.get(message.id);
				this.pending.delete(message.id);
				if (message.error) {
					waiting?.reject(new Error(message.error.message));
				} else {
					waiting?.resolve(message.result);
				}
			} else if (message.method) {
				for (const listener of this.listeners) {
					listener(message.method, message.params ?? {});
				}
			}
		});
		socket.addEventListener('close', () => {
			for (const waiting of this.pending.values()) {
				waiting.reject(new Error('Connexion au navigateur perdue.'));
			}
			this.pending.clear();
		});
	}

	static connect(url: string): Promise<Cdp> {
		return new Promise((resolve, reject) => {
			const socket = new WebSocket(url);
			socket.addEventListener('open', () => resolve(new Cdp(socket)), { once: true });
			socket.addEventListener('error', () => reject(new Error('Connexion au navigateur impossible.')), { once: true });
		});
	}

	on(listener: (method: string, params: Record<string, unknown>) => void): void {
		this.listeners.push(listener);
	}

	send<T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}, timeoutMs = STEP_TIMEOUT_MS): Promise<T> {
		const id = this.nextId++;
		return new Promise<T>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new Error(`Délai dépassé (${method}).`));
			}, timeoutMs);
			this.pending.set(id, {
				resolve: value => { clearTimeout(timer); resolve(value as T); },
				reject: error => { clearTimeout(timer); reject(error); },
			});
			this.socket.send(JSON.stringify({ id, method, params }));
		});
	}

	close(): void {
		this.socket.close();
	}
}

/** Page-side helpers shared by the evaluated snippets. */
const PAGE_HELPERS = `
const visible = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
const labelOf = el => (el.innerText || el.value || el.getAttribute('aria-label') || el.title || el.placeholder || '').replace(/\\s+/g, ' ').trim();
const INTERACTIVE = 'a,button,[role=button],[role=tab],[role=menuitem],[role=link],input[type=submit],input[type=button],summary,label';
function find(selector, text) {
	if (selector) { const all = [...document.querySelectorAll(selector)]; return all.find(visible) || all[0] || null; }
	const wanted = String(text).toLowerCase();
	const pool = [...document.querySelectorAll(INTERACTIVE + ',li,td,th,span,div,p,h1,h2,h3,h4')].filter(visible);
	const exact = pool.filter(el => labelOf(el).toLowerCase() === wanted);
	const partial = pool.filter(el => labelOf(el).toLowerCase().includes(wanted)).sort((a, b) => labelOf(a).length - labelOf(b).length);
	const interactive = list => list.find(el => el.matches(INTERACTIVE));
	return interactive(exact) || exact[0] || interactive(partial) || partial[0] || null;
}
const passwordField = () => [...document.querySelectorAll('input[type=password]')].find(visible) || null;
`;

export class BrowserSession {
	private readonly consoleErrors = new Set<string>();
	private readonly failedRequests = new Set<string>();
	private readonly secrets: string[] = [];

	private constructor(
		private readonly child: ChildProcess,
		private readonly cdp: Cdp,
		private readonly browserSocketUrl: string,
		private readonly credentialsFor: (origin: string) => Promise<BrowserCredentials | undefined>,
	) {
		cdp.on((method, params) => this.onEvent(method, params));
	}

	/** Starts the browser on a persistent profile and connects to its first page. Throws a readable error. */
	static async launch(binary: string, profileDir: string, credentialsFor: (origin: string) => Promise<BrowserCredentials | undefined>): Promise<BrowserSession> {
		await fs.promises.mkdir(profileDir, { recursive: true });
		const portFile = path.join(profileDir, 'DevToolsActivePort');
		await fs.promises.rm(portFile, { force: true });
		const child = spawn(binary, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profileDir}`, '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });
		let exited = false;
		child.on('exit', () => { exited = true; });
		child.on('error', () => { exited = true; });
		try {
			let port = '';
			let browserPath = '';
			for (let waited = 0; waited < 10_000 && !port; waited += 100) {
				if (exited) {
					throw new Error('Le navigateur s\'est fermé aussitôt : le navigateur de Shilo est peut-être déjà ouvert (quittez-le avec Cmd+Q).');
				}
				const portText = await fs.promises.readFile(portFile, 'utf8').catch(() => undefined);
				if (portText !== undefined) {
					[port, browserPath] = portText.split('\n').map(line => line.trim());
				}
				if (!port) {
					await sleep(100);
				}
			}
			if (!port) {
				throw new Error('Le navigateur n\'a pas démarré à temps.');
			}
			const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as { type: string; webSocketDebuggerUrl: string }[];
			const page = targets.find(target => target.type === 'page');
			if (!page) {
				throw new Error('Aucune page disponible dans le navigateur.');
			}
			const cdp = await Cdp.connect(page.webSocketDebuggerUrl);
			const session = new BrowserSession(child, cdp, `ws://127.0.0.1:${port}${browserPath}`, credentialsFor);
			await Promise.all([cdp.send('Page.enable'), cdp.send('Runtime.enable'), cdp.send('Network.enable'), cdp.send('Log.enable')]);
			await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
			return session;
		} catch (error) {
			child.kill();
			throw error;
		}
	}

	private onEvent(method: string, params: Record<string, unknown>): void {
		const add = (set: Set<string>, text: string) => {
			if (set.size < 10) {
				set.add(this.redact(text).replace(/\s+/g, ' ').slice(0, 200));
			}
		};
		if (method === 'Runtime.exceptionThrown') {
			const details = params.exceptionDetails as { text?: string; exception?: { description?: string } } | undefined;
			add(this.consoleErrors, details?.exception?.description ?? details?.text ?? 'Exception JavaScript');
		} else if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
			const args = (params.args as { value?: unknown; description?: string }[] | undefined) ?? [];
			add(this.consoleErrors, args.map(arg => String(arg.value ?? arg.description ?? '')).join(' '));
		} else if (method === 'Network.responseReceived') {
			const response = params.response as { url: string; status: number } | undefined;
			if (response && response.status >= 400 && !/favicon/.test(response.url)) {
				add(this.failedRequests, `${response.status} ${response.url}`);
			}
		} else if (method === 'Network.loadingFailed' && params.canceled !== true && params.errorText !== 'net::ERR_ABORTED') {
			add(this.failedRequests, `${String(params.errorText)}`);
		}
	}

	private redact(text: string): string {
		return this.secrets.reduce((value, secret) => secret ? value.split(secret).join('***') : value, text);
	}

	private async evaluate<T>(body: string): Promise<T> {
		const result = await this.cdp.send<{ result: { value?: T }; exceptionDetails?: { exception?: { description?: string }; text?: string } }>('Runtime.evaluate', {
			expression: `(async () => { ${PAGE_HELPERS}\n${body}\n})()`,
			returnByValue: true,
			awaitPromise: true,
		});
		if (result.exceptionDetails) {
			throw new Error((result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? 'Erreur dans la page').split('\n')[0]);
		}
		return result.result.value as T;
	}

	/** Waits for the page to be loaded and quiet. */
	private async settle(maxMs = 10_000): Promise<void> {
		await sleep(350);
		let complete = 0;
		for (let waited = 0; waited < maxMs && complete < 2; waited += 150) {
			try {
				complete = (await this.evaluate<string>('return document.readyState;')) === 'complete' ? complete + 1 : 0;
			} catch {
				complete = 0; // execution context destroyed by a navigation
			}
			await sleep(150);
		}
	}

	private async pageInfo(): Promise<{ url: string; title: string }> {
		return this.evaluate('return { url: location.href, title: document.title };');
	}

	private async goto(url: string): Promise<string> {
		const result = await this.cdp.send<{ errorText?: string }>('Page.navigate', { url });
		if (result.errorText) {
			throw new Error(`Navigation impossible (${result.errorText}) : le serveur est-il démarré ?`);
		}
		await this.settle(15_000);
		const info = await this.pageInfo();
		return `${info.url} — « ${info.title} »`;
	}

	private async pointOf(target: { selector?: string; text?: string }): Promise<{ x: number; y: number; label: string }> {
		const point = await this.evaluate<{ x: number; y: number; label: string } | null>(`
			const el = find(${JSON.stringify(target.selector ?? '')}, ${JSON.stringify(target.text ?? '')});
			if (!el) { return null; }
			el.scrollIntoView({ block: 'center', inline: 'center' });
			const r = el.getBoundingClientRect();
			return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), label: el.tagName.toLowerCase() + ' ' + labelOf(el).slice(0, 40) };`);
		if (!point) {
			throw new Error(`élément introuvable (${target.selector ?? `texte « ${target.text} »`}).`);
		}
		return point;
	}

	private async click(target: { selector?: string; text?: string }): Promise<string> {
		const point = await this.pointOf(target);
		for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
			await this.cdp.send('Input.dispatchMouseEvent', { type, x: point.x, y: point.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
		}
		await this.settle(8000);
		return point.label.trim();
	}

	private async press(key: string): Promise<void> {
		const info = KEYS[key];
		await this.cdp.send('Input.dispatchKeyEvent', { type: info.text ? 'keyDown' : 'rawKeyDown', key, code: info.code, windowsVirtualKeyCode: info.keyCode, text: info.text });
		await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: info.code, windowsVirtualKeyCode: info.keyCode });
	}

	private async type(selector: string, value: string, submit: boolean): Promise<string> {
		const kind = await this.evaluate<string | null>(`
			const el = find(${JSON.stringify(selector)}, '');
			if (!el) { return null; }
			el.scrollIntoView({ block: 'center' }); el.focus();
			if (typeof el.select === 'function') { el.select(); }
			return el.type || el.tagName.toLowerCase();`);
		if (kind === null) {
			throw new Error(`champ introuvable (${selector}).`);
		}
		if (kind === 'password') {
			this.secrets.push(value);
		}
		await this.cdp.send('Input.insertText', { text: value });
		if (submit) {
			await this.press('Enter');
			await this.settle(8000);
		}
		return kind === 'password' ? 'champ mot de passe rempli' : `${value.length} caractère(s) saisi(s)`;
	}

	private async waitFor(step: { selector?: string; text?: string; timeoutMs: number }): Promise<void> {
		const found = await this.poll(step, step.timeoutMs);
		if (!found) {
			throw new Error(`absent après ${step.timeoutMs} ms (${step.selector ?? `« ${step.text} »`}).`);
		}
	}

	private async poll(target: { selector?: string; text?: string }, timeoutMs: number): Promise<boolean> {
		const body = target.selector
			? `return !!find(${JSON.stringify(target.selector)}, '');`
			: `return document.body.innerText.toLowerCase().includes(${JSON.stringify((target.text ?? '').toLowerCase())});`;
		for (let waited = 0; waited <= timeoutMs; waited += 250) {
			try {
				if (await this.evaluate<boolean>(body)) {
					return true;
				}
			} catch {
				// context destroyed by a navigation: retry
			}
			await sleep(250);
		}
		return false;
	}

	private async pageText(): Promise<string> {
		return this.redact(await this.evaluate<string>('return document.body ? document.body.innerText : "";'));
	}

	private async snapshot(): Promise<string> {
		const data = await this.evaluate<{ url: string; title: string; text: string; elements: string[] }>(`
			const elements = [...document.querySelectorAll('a,button,input,select,textarea,[role=button],[role=tab],[role=link]')].filter(visible).slice(0, ${MAX_ELEMENTS}).map(el => {
				const tag = el.tagName.toLowerCase();
				const hint = el.id ? '#' + CSS.escape(el.id) : el.getAttribute('name') ? tag + '[name="' + el.getAttribute('name') + '"]' : '';
				const label = labelOf(el).slice(0, 60) || el.getAttribute('name') || '';
				const type = el.type && el.type !== 'submit' ? '(' + el.type + ')' : '';
				return tag + type + (label ? ' « ' + label + ' »' : '') + (hint ? ' ' + hint : '') + (el.href ? ' → ' + el.getAttribute('href').slice(0, 80) : '');
			});
			return { url: location.href, title: document.title, text: document.body.innerText.replace(/\\n{3,}/g, '\\n\\n').slice(0, ${MAX_PAGE_TEXT}), elements };`);
		return this.redact(`${data.url} — « ${data.title} »\nÉléments interactifs :\n${data.elements.map(element => `  - ${element}`).join('\n')}\nTexte visible :\n${data.text}`);
	}

	private async screenshot(fullPage: boolean): Promise<string> {
		const params: Record<string, unknown> = { format: 'png' };
		if (fullPage) {
			const metrics = await this.cdp.send<{ cssContentSize: { width: number; height: number } }>('Page.getLayoutMetrics');
			params.captureBeyondViewport = true;
			params.clip = { x: 0, y: 0, width: metrics.cssContentSize.width, height: Math.min(metrics.cssContentSize.height, 6000), scale: 1 };
		}
		return (await this.cdp.send<{ data: string }>('Page.captureScreenshot', params)).data;
	}

	/** Signs in on the current page with the credentials saved for its origin. */
	private async login(): Promise<string> {
		const state = await this.evaluate<{ origin: string; hasPassword: boolean }>('return { origin: location.origin, hasPassword: !!passwordField() };');
		if (!state.hasPassword) {
			return 'déjà connecté (aucun formulaire de connexion sur la page)';
		}
		if (!isLocalUrl(state.origin)) {
			throw new Error('connexion refusée : la page n\'est pas locale.');
		}
		const credentials = await this.credentialsFor(state.origin);
		if (!credentials) {
			throw new Error(`page de connexion détectée sur ${state.origin} mais aucun identifiant enregistré : l'utilisateur doit lancer /connexion ${state.origin}.`);
		}
		this.secrets.push(credentials.password, credentials.user);
		const focus = async (which: 'user' | 'password'): Promise<boolean> => this.evaluate<boolean>(`
			const pw = passwordField();
			let el = pw;
			if (${JSON.stringify(which)} === 'user') {
				const inputs = [...document.querySelectorAll('input')].filter(i => visible(i) && ['text', 'email', 'tel', 'number', ''].includes(i.type));
				const before = inputs.filter(i => !pw || (i.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING));
				el = (before.length ? before[before.length - 1] : inputs[0]) || null;
			}
			if (!el) { return false; }
			el.focus(); if (typeof el.select === 'function') { el.select(); }
			return true;`);
		if (await focus('user')) {
			await this.cdp.send('Input.insertText', { text: credentials.user });
		}
		await focus('password');
		await this.cdp.send('Input.insertText', { text: credentials.password });
		await this.press('Enter');
		await this.settle(10_000);
		if (await this.evaluate<boolean>('return !!passwordField();')) {
			await this.evaluate(`
				const pw = passwordField();
				const form = pw && pw.form;
				const button = form && form.querySelector('button[type=submit],input[type=submit],button:not([type])');
				if (button) { button.click(); }
				return true;`);
			await this.settle(10_000);
		}
		if (await this.evaluate<boolean>('return !!passwordField();')) {
			throw new Error('connexion refusée : le formulaire est toujours affiché (identifiants incorrects, double authentification ou captcha ?). Mettez à jour avec /connexion.');
		}
		return 'connecté';
	}

	/** Navigates and, when a login form shows up and credentials exist, signs in then returns to the target. */
	private async gotoWithLogin(url: string): Promise<string> {
		let summary = await this.goto(url);
		const needsLogin = await this.evaluate<boolean>('return !!passwordField();').catch(() => false);
		if (needsLogin) {
			const origin = new URL(url).origin;
			if (await this.credentialsFor(origin)) {
				await this.login();
				const info = await this.pageInfo();
				if (info.url.split('#')[0] !== url.split('#')[0] && !new URL(info.url).pathname.startsWith(new URL(url).pathname)) {
					summary = `${await this.goto(url)} (connexion automatique effectuée)`;
				} else {
					summary = `${info.url} — « ${info.title} » (connexion automatique effectuée)`;
				}
			}
		}
		return summary;
	}

	/** Runs the steps in order and stops at the first failure (with a screenshot of the failing page). */
	async run(steps: readonly BrowserStep[]): Promise<BrowserReport> {
		const lines: string[] = [];
		const images: string[] = [];
		let passed = 0;
		let failed = 0;
		const keep = (data: string) => { images.push(data); if (images.length > MAX_IMAGES) { images.shift(); } };
		for (let i = 0; i < steps.length; i++) {
			const step = steps[i];
			const name = `${i + 1}. ${step.action}`;
			try {
				let detail = '';
				switch (step.action) {
					case 'goto': detail = await this.gotoWithLogin(step.url); break;
					case 'login': detail = await this.login(); break;
					case 'click': detail = await this.click(step); break;
					case 'type': detail = await this.type(step.selector, step.text, step.submit); break;
					case 'press': await this.press(step.key); await this.settle(4000); detail = step.key; break;
					case 'wait_for': await this.waitFor(step); detail = 'trouvé'; break;
					case 'wait': await sleep(step.ms); detail = `${step.ms} ms`; break;
					case 'expect_text': {
						if (!await this.poll({ text: step.text }, 3000)) {
							throw new Error(`texte « ${step.text} » absent. Texte visible : ${(await this.pageText()).replace(/\s+/g, ' ').slice(0, 300)}`);
						}
						detail = `« ${step.text} » présent`;
						break;
					}
					case 'expect_no_text': {
						if ((await this.pageText()).toLowerCase().includes(step.text.toLowerCase())) {
							throw new Error(`texte « ${step.text} » présent alors qu'il ne devrait pas l'être.`);
						}
						detail = `« ${step.text} » absent`;
						break;
					}
					case 'expect_selector': {
						if (!await this.poll({ selector: step.selector }, 3000)) {
							throw new Error(`élément ${step.selector} absent.`);
						}
						detail = `${step.selector} présent`;
						break;
					}
					case 'snapshot': detail = `\n${await this.snapshot()}`; break;
					case 'screenshot': keep(await this.screenshot(step.fullPage)); detail = `capture jointe (${images.length})`; break;
					case 'viewport':
						await this.cdp.send('Emulation.setDeviceMetricsOverride', { width: step.width, height: step.height, deviceScaleFactor: 1, mobile: step.width < 700 });
						detail = `${step.width}×${step.height}`;
						break;
				}
				lines.push(`✓ ${name} ${this.redact(detail)}`.trim());
				passed++;
			} catch (error) {
				failed++;
				lines.push(`✗ ${name} : ${this.redact(error instanceof Error ? error.message : String(error))}`);
				try {
					keep(await this.screenshot(false));
					lines.push('  (capture de la page au moment de l\'échec jointe)');
				} catch {
					// the page is gone: nothing to show
				}
				lines.push(`  Étapes suivantes non exécutées (${steps.length - i - 1}).`);
				break;
			}
		}
		const info = await this.pageInfo().catch(() => undefined);
		const extra = [
			info ? `Page finale : ${info.url} — « ${info.title} »` : '',
			this.consoleErrors.size ? `Erreurs console (${this.consoleErrors.size}) :\n${[...this.consoleErrors].map(line => `  - ${line}`).join('\n')}` : '',
			this.failedRequests.size ? `Requêtes en échec (${this.failedRequests.size}) :\n${[...this.failedRequests].map(line => `  - ${line}`).join('\n')}` : '',
		].filter(Boolean);
		const verdict = failed === 0 ? `Résultat : ${passed}/${steps.length} étapes réussies.` : `Résultat : ÉCHEC, ${passed} étape(s) réussie(s), ${failed} en échec.`;
		return { ok: failed === 0, text: [verdict, ...lines, ...extra].join('\n'), images, passed, failed };
	}

	/** Closes the browser cleanly (so cookies reach the profile), killing it if it does not answer. */
	async close(): Promise<void> {
		try {
			const browser = await Cdp.connect(this.browserSocketUrl);
			await browser.send('Browser.close', {}, 3000).catch(() => undefined);
			browser.close();
		} catch {
			// fall through to kill
		}
		this.cdp.close();
		await Promise.race([new Promise<void>(resolve => this.child.once('exit', () => resolve())), sleep(3000)]);
		this.child.kill();
	}
}
