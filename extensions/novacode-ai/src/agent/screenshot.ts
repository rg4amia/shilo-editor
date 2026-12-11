/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Visual feedback: screenshot of a local page taken with a headless Chromium-based browser.
// No dependency on `vscode`.

import * as fs from 'fs';

const BROWSER_CANDIDATES: readonly string[] = [
	'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
	'/Applications/Chromium.app/Contents/MacOS/Chromium',
	'/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
	'/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
	'/usr/bin/google-chrome',
	'/usr/bin/chromium',
	'/usr/bin/chromium-browser',
	'/usr/bin/microsoft-edge',
];

/** First installed Chromium-based browser, if any. */
export function findBrowser(exists: (file: string) => boolean = fs.existsSync): string | undefined {
	return BROWSER_CANDIDATES.find(exists);
}

/** Only pages served from the developer's machine can be captured (no arbitrary web access). */
export function isLocalUrl(value: string): boolean {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return false;
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		return false;
	}
	const host = url.hostname.toLowerCase();
	return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost') || host.endsWith('.test') || host.endsWith('.local');
}

/** Arguments opening a visible window on `url` with the persistent profile, so the user can sign in once. */
export function loginArgs(url: string, userDataDir: string): string[] {
	return ['--no-first-run', '--no-default-browser-check', `--user-data-dir=${userDataDir}`, '--window-size=1100,800', url];
}

/** Headless browser arguments writing a PNG of `url` to `target`. */
export function screenshotArgs(url: string, target: string, userDataDir: string, fullPage: boolean): string[] {
	return [
		'--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
		`--user-data-dir=${userDataDir}`, `--window-size=1280,${fullPage ? 2400 : 900}`, '--virtual-time-budget=6000',
		`--screenshot=${target}`, url,
	];
}
