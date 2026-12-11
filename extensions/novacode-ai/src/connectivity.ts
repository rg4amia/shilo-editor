/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Waits for the network to come back after a connection loss. No dependency on the `vscode` module.
import * as net from 'net';
import type { CancellationLike } from './azureClient';

/** Answers whether `host:port` accepts a TCP connection right now. */
export type ReachabilityProbe = (host: string, port: number) => Promise<boolean>;

export interface WaitOptions {
	/** Give up after this long. */
	readonly maxWaitMs: number;
	/** Delay between two probes. Default 5 s. */
	readonly intervalMs?: number;
	/** Injected for tests; defaults to a TCP connection attempt. */
	readonly probe?: ReachabilityProbe;
	/** Called before each wait with the time already spent waiting. */
	readonly onWaiting?: (elapsedMs: number) => void;
}

const PROBE_TIMEOUT_MS = 5_000;

/** TCP port of an endpoint URL (443 for https, 80 for http when none is given). */
export function endpointPort(url: URL): number {
	return url.port ? Number(url.port) : url.protocol === 'http:' ? 80 : 443;
}

/** Tries a TCP connection (DNS resolution included), closed as soon as it opens. */
export function tcpProbe(host: string, port: number): Promise<boolean> {
	return new Promise(resolve => {
		const socket = net.connect({ host, port });
		const finish = (ok: boolean) => {
			socket.destroy();
			resolve(ok);
		};
		socket.setTimeout(PROBE_TIMEOUT_MS, () => finish(false));
		socket.once('connect', () => finish(true));
		socket.once('error', () => finish(false));
	});
}

/**
 * Resolves `true` as soon as `host:port` is reachable again, `false` when `maxWaitMs` elapsed or the
 * token is cancelled. Probes right away, then every `intervalMs`.
 */
export async function waitForReachable(host: string, port: number, token: CancellationLike, options: WaitOptions): Promise<boolean> {
	const probe = options.probe ?? tcpProbe;
	const interval = options.intervalMs ?? 5_000;
	const start = Date.now();
	while (!token.isCancellationRequested) {
		if (await probe(host, port)) {
			return true;
		}
		const elapsed = Date.now() - start;
		if (elapsed >= options.maxWaitMs || token.isCancellationRequested) {
			return false;
		}
		options.onWaiting?.(elapsed);
		await pause(Math.min(interval, options.maxWaitMs - elapsed), token);
	}
	return false;
}

/** Waits `ms`, ending early (without error) when the token is cancelled. */
function pause(ms: number, token: CancellationLike): Promise<void> {
	return new Promise(resolve => {
		const timer = setTimeout(() => { subscription.dispose(); resolve(); }, ms);
		const subscription = token.onCancellationRequested(() => {
			clearTimeout(timer);
			subscription.dispose();
			resolve();
		});
	});
}
