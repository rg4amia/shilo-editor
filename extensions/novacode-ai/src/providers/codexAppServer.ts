/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// JSON-RPC client of `codex app-server` (one JSON message per line on stdio). The ChatGPT sign-in, its tokens and their
// refresh stay inside Codex: Shilo never sees them. No dependency on `vscode`.

import { type ChildProcessWithoutNullStreams, spawn } from 'child_process';

type Params = { readonly [key: string]: unknown };

export interface ServerRequest {
	readonly id: number | string;
	readonly method: string;
	readonly params: Params;
}

export interface ServerNotification {
	readonly method: string;
	readonly params: Params;
}

/**
 * Codex features turned off: Shilo runs the agent loop, so the model must act only through Shilo's tools
 * (approvals, checkpoints, file claims), never through Codex's own shell, patches, plugins or sub-agents.
 */
export const DISABLED_FEATURES: readonly string[] = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'multi_agent', 'memories', 'browser_use', 'computer_use', 'in_app_browser', 'image_generation', 'goals', 'hooks'];
/** Kept off even with an older Codex that rejects some of the names above. */
const ESSENTIAL_DISABLED: readonly string[] = ['shell_tool', 'unified_exec'];

const REQUEST_TIMEOUT_MS = 60_000;
const MAX_LINE_CHARS = 32 * 1024 * 1024;

export class CodexRpcError extends Error {
	constructor(message: string, readonly code?: number) {
		super(message);
		this.name = 'CodexRpcError';
	}
}

export class CodexAppServer {
	private nextId = 1;
	private buffer = '';
	private exited = false;
	private readonly pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
	private readonly notificationListeners = new Set<(notification: ServerNotification) => void>();
	private readonly requestListeners = new Set<(request: ServerRequest) => boolean>();
	private readonly exitListeners = new Set<() => void>();

	private constructor(private readonly child: ChildProcessWithoutNullStreams, private readonly log: (line: string) => void) {
		child.stdout.setEncoding('utf8');
		child.stdout.on('data', (chunk: string) => this.read(chunk));
		child.stderr.on('data', () => { /* Codex logs: not needed, may mention local paths */ });
		child.on('exit', () => this.closed('Codex s\'est arrêté.'));
		child.on('error', () => this.closed('Codex n\'a pas pu démarrer.'));
		child.stdin.on('error', () => { /* process exited */ });
	}

	/** Starts `codex app-server` and completes the handshake. */
	static async start(binary: string, env: NodeJS.ProcessEnv, log: (line: string) => void, clientVersion: string): Promise<CodexAppServer> {
		for (const disabled of [DISABLED_FEATURES, ESSENTIAL_DISABLED]) {
			const child = spawn(binary, ['app-server', ...disabled.flatMap(name => ['--disable', name])], { env, stdio: ['pipe', 'pipe', 'pipe'] });
			const server = new CodexAppServer(child, log);
			try {
				await server.request('initialize', { clientInfo: { name: 'shilo', title: 'Shilo', version: clientVersion }, capabilities: { experimentalApi: true } }, 30_000);
				server.notify('initialized');
				return server;
			} catch (error) {
				server.dispose();
				if (disabled === ESSENTIAL_DISABLED) {
					throw error;
				}
				log('Codex app-server : nouvel essai avec moins d\'options (version de Codex plus ancienne ?).');
			}
		}
		throw new CodexRpcError('Codex n\'a pas pu démarrer.');
	}

	get alive(): boolean {
		return !this.exited;
	}

	request<T = unknown>(method: string, params: Params = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
		if (this.exited) {
			return Promise.reject(new CodexRpcError('Codex n\'est plus disponible.'));
		}
		const id = this.nextId++;
		return new Promise<T>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new CodexRpcError(`Codex n'a pas répondu (${method}).`));
			}, timeoutMs);
			this.pending.set(id, { resolve: value => resolve(value as T), reject, timer });
			this.write({ id, method, params });
		});
	}

	notify(method: string, params?: Params): void {
		this.write(params ? { method, params } : { method });
	}

	respond(id: number | string, result: unknown): void {
		this.write({ id, result });
	}

	respondError(id: number | string, message: string): void {
		this.write({ id, error: { code: -32601, message } });
	}

	onNotification(listener: (notification: ServerNotification) => void): { dispose(): void } {
		this.notificationListeners.add(listener);
		return { dispose: () => this.notificationListeners.delete(listener) };
	}

	/** The listener returns true when it answered the request. Unanswered requests are refused. */
	onRequest(listener: (request: ServerRequest) => boolean): { dispose(): void } {
		this.requestListeners.add(listener);
		return { dispose: () => this.requestListeners.delete(listener) };
	}

	onExit(listener: () => void): { dispose(): void } {
		this.exitListeners.add(listener);
		return { dispose: () => this.exitListeners.delete(listener) };
	}

	dispose(): void {
		if (!this.exited) {
			this.child.kill();
		}
		this.closed('Codex arrêté.');
	}

	private write(message: object): void {
		if (!this.exited) {
			this.child.stdin.write(JSON.stringify(message) + '\n');
		}
	}

	private read(chunk: string): void {
		this.buffer += chunk;
		if (this.buffer.length > MAX_LINE_CHARS) {
			this.log('Codex app-server : message trop volumineux, connexion fermée.');
			this.dispose();
			return;
		}
		let newline: number;
		while ((newline = this.buffer.indexOf('\n')) >= 0) {
			const line = this.buffer.slice(0, newline).trim();
			this.buffer = this.buffer.slice(newline + 1);
			if (line) {
				this.dispatch(line);
			}
		}
	}

	private dispatch(line: string): void {
		let message: { id?: number | string; method?: string; params?: Params; result?: unknown; error?: { message?: unknown; code?: unknown } };
		try {
			message = JSON.parse(line);
		} catch {
			return;
		}
		if (message.method === undefined && typeof message.id === 'number') {
			const waiting = this.pending.get(message.id);
			if (waiting) {
				this.pending.delete(message.id);
				clearTimeout(waiting.timer);
				if (message.error) {
					waiting.reject(new CodexRpcError(typeof message.error.message === 'string' ? message.error.message.slice(0, 300) : 'Erreur Codex.', typeof message.error.code === 'number' ? message.error.code : undefined));
				} else {
					waiting.resolve(message.result);
				}
			}
			return;
		}
		if (typeof message.method !== 'string') {
			return;
		}
		const params = message.params && typeof message.params === 'object' ? message.params : {};
		if (message.id !== undefined) {
			const request: ServerRequest = { id: message.id, method: message.method, params };
			let answered = false;
			for (const listener of [...this.requestListeners]) {
				answered = listener(request) || answered;
				if (answered) {
					break;
				}
			}
			if (!answered) {
				this.respondError(message.id, 'Non pris en charge par Shilo.');
			}
			return;
		}
		for (const listener of [...this.notificationListeners]) {
			listener({ method: message.method, params });
		}
	}

	private closed(reason: string): void {
		if (this.exited) {
			return;
		}
		this.exited = true;
		for (const [, waiting] of this.pending) {
			clearTimeout(waiting.timer);
			waiting.reject(new CodexRpcError(reason));
		}
		this.pending.clear();
		for (const listener of [...this.exitListeners]) {
			listener();
		}
	}
}
