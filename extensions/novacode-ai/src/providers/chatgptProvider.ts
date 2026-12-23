/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// ChatGPT models through the user's Codex CLI (`codex app-server`). The browser sign-in is Codex's own « Sign in with
// ChatGPT »; usage counts against the user's ChatGPT plan. Shilo's tools are given to Codex as dynamic tools: when the
// model calls one, the running Codex turn waits while Shilo executes it, then continues with the result.
//
// Bridge: Shilo asks for one model reply at a time, a Codex turn runs until the task is done. A Codex turn that calls
// tools is therefore parked (its tool requests left unanswered) and resumed when Shilo sends the results.

import * as os from 'os';
import { type ChatEvent, type ChatMessage, type ToolCall, AzureOpenAIError } from '../azureClient.ts';
import { CodexAppServer, type ServerNotification, type ServerRequest } from './codexAppServer.ts';
import { toCodexThread, toCodexToolOutput, toCodexTools, trailingToolResults } from './codexMessages.ts';
import { type EffortChoice, type ModelProvider, type ProviderState, type ProviderStreamOptions, type ProviderUsage, codexUsage } from './modelProvider.ts';

const CHATGPT_ENDPOINT = new URL('https://chatgpt.com');
/** Codex can think for a while before its first words. */
const MIN_IDLE_TIMEOUT_MS = 300_000;
/** Tool calls of one model reply arrive one after the other: wait this long for the next one. */
const TOOL_BATCH_MS = 300;
/** A parked turn whose tool results never come back is interrupted after this delay. */
const ABANDON_MS = 30 * 60_000;
const LOGIN_TIMEOUT_MS = 10 * 60_000;
const MAX_EARLY_EVENTS = 500;

type SessionEvent =
	| { readonly kind: 'delta'; readonly itemId: string; readonly text: string }
	| { readonly kind: 'tool'; readonly requestId: number | string; readonly callId: string; readonly name: string; readonly args: unknown }
	| { readonly kind: 'done'; readonly status: string; readonly message?: string }
	| { readonly kind: 'error'; readonly message: string };

type Account =
	| { readonly kind: 'unknown' }
	| { readonly kind: 'missing' }
	| { readonly kind: 'signedOut' }
	| { readonly kind: 'chatgpt'; readonly plan: string }
	| { readonly kind: 'apiKey' }
	| { readonly kind: 'error'; readonly message: string };

/** One Codex thread used for one Shilo conversation thread (a turn or a sub-agent). */
class Session {
	turnId: string | undefined;
	finished = false;
	/** Tool calls waiting for Shilo's results: call id → JSON-RPC request id. */
	readonly pending = new Map<string, number | string>();
	private readonly queue: SessionEvent[] = [];
	private wake: (() => void) | undefined;
	abandonTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(readonly threadId: string, early: readonly SessionEvent[]) {
		this.queue.push(...early);
	}

	push(event: SessionEvent): void {
		this.queue.push(event);
		this.wake?.();
	}

	unshift(event: SessionEvent): void {
		this.queue.unshift(event);
	}

	/** Next event, or undefined after `timeoutMs` of silence. */
	async next(timeoutMs: number): Promise<SessionEvent | undefined> {
		if (this.queue.length === 0) {
			await new Promise<void>(resolve => {
				const timer = setTimeout(() => { this.wake = undefined; resolve(); }, timeoutMs);
				this.wake = () => { clearTimeout(timer); this.wake = undefined; resolve(); };
			});
		}
		return this.queue.shift();
	}
}

export interface ChatgptProviderOptions {
	/** Path of the `codex` executable, or undefined when it is not installed. */
	readonly findCodex: () => Promise<string | undefined>;
	/** Environment of the Codex process (PATH completed). */
	readonly env: () => NodeJS.ProcessEnv;
	/** Folder Codex works in (the workspace). */
	readonly cwd: () => string | undefined;
	/** The account or the model list changed: the panel refreshes. */
	readonly changed: () => void;
	readonly log: (line: string) => void;
	readonly version: string;
}

function errorKind(message: string): 'rate-limit' | 'auth' | 'bad-request' {
	if (/usage limit|rate limit|too many requests|quota/i.test(message)) {
		return 'rate-limit';
	}
	return /unauthori[sz]ed|sign in|log in|login|401/i.test(message) ? 'auth' : 'bad-request';
}

function stringField(params: { readonly [key: string]: unknown }, key: string): string | undefined {
	return typeof params[key] === 'string' ? params[key] as string : undefined;
}

export class ChatgptProvider implements ModelProvider {
	readonly id = 'chatgpt';
	readonly label = 'ChatGPT';

	private server: CodexAppServer | undefined;
	private starting: Promise<CodexAppServer> | undefined;
	private account: Account = { kind: 'unknown' };
	private modelIds: readonly string[] = [];
	private lastUsage: ProviderUsage | undefined;
	private readonly sessions = new Map<string, Session>();
	private readonly byCall = new Map<string, Session>();
	/** Events of a thread received before its `thread/start` answer was handled. */
	private readonly early = new Map<string, SessionEvent[]>();
	private readonly loginWaiters = new Set<(notification: ServerNotification) => void>();

	constructor(private readonly options: ChatgptProviderOptions) { }

	state(): ProviderState {
		switch (this.account.kind) {
			case 'chatgpt':
				return { ready: true, summary: `Connecté à ChatGPT (forfait ${this.account.plan}) via Codex.`, auth: 'browser' };
			case 'apiKey':
				return { ready: true, summary: 'Codex utilise une clé API OpenAI.', auth: 'apiKey' };
			case 'signedOut':
				return { ready: false, summary: 'Non connecté : connectez-vous avec votre compte ChatGPT.' };
			case 'missing':
				return { ready: false, summary: 'Codex CLI introuvable : installez-le (npm install -g @openai/codex) ou indiquez son chemin dans le paramètre shilo.codexPath.' };
			case 'error':
				return { ready: false, summary: this.account.message };
			default:
				return { ready: false, summary: 'Vérification de la connexion ChatGPT…' };
		}
	}

	/** Whether the `codex` executable was found (the panel offers to install it otherwise). */
	get installed(): boolean {
		return this.account.kind !== 'missing';
	}

	models(): readonly string[] {
		return this.state().ready ? this.modelIds : [];
	}

	endpoint(): URL | undefined {
		return CHATGPT_ENDPOINT;
	}

	effort(chosen: EffortChoice): ProviderStreamOptions['reasoningEffort'] {
		return chosen === 'default' ? undefined : chosen === 'minimal' ? 'low' : chosen;
	}

	usage(): ProviderUsage | undefined {
		return this.lastUsage;
	}

	/** Reads the plan limits of the ChatGPT account. Never throws. */
	async refreshUsage(): Promise<void> {
		if (!this.server?.alive || this.account.kind !== 'chatgpt') {
			return;
		}
		try {
			const read = await this.server.request<{ rateLimits?: Parameters<typeof codexUsage>[0]; rateLimitsByLimitId?: Record<string, Parameters<typeof codexUsage>[0]> | null }>('account/rateLimits/read', {});
			const usage = codexUsage(read?.rateLimitsByLimitId?.codex ?? read?.rateLimits);
			if (usage) {
				this.lastUsage = usage;
				this.options.changed();
			}
		} catch {
			// Older Codex without this request: no usage shown.
		}
	}

	/** Reads the Codex account and its models. Never throws. */
	async refresh(): Promise<void> {
		try {
			const server = await this.ensureServer();
			const read = await server.request<{ account?: { type?: string; planType?: string } | null }>('account/read', {});
			const account = read?.account;
			this.account = account?.type === 'chatgpt' ? { kind: 'chatgpt', plan: account.planType ?? '?' } : account?.type === 'apiKey' ? { kind: 'apiKey' } : { kind: 'signedOut' };
			this.modelIds = [];
			if (this.account.kind !== 'signedOut') {
				const list = await server.request<{ data?: { id?: string; hidden?: boolean; isDefault?: boolean }[] }>('model/list', {});
				const visible = (list?.data ?? []).filter(model => typeof model.id === 'string' && !model.hidden);
				this.modelIds = [...visible.filter(model => model.isDefault), ...visible.filter(model => !model.isDefault)].map(model => model.id!);
			}
			if (this.account.kind !== 'chatgpt') {
				this.lastUsage = undefined;
			}
		} catch (error) {
			if (this.account.kind !== 'missing') {
				this.account = { kind: 'error', message: `Codex indisponible : ${error instanceof Error ? error.message : String(error)}` };
			}
		}
		this.options.changed();
		void this.refreshUsage();
	}

	/**
	 * Starts the « Sign in with ChatGPT » flow of Codex. Returns the page to open in the browser and a promise that
	 * settles when the sign-in ends (true on success).
	 */
	async login(): Promise<{ readonly authUrl: string; readonly done: Promise<boolean> }> {
		const server = await this.ensureServer();
		const started = await server.request<{ type?: string; authUrl?: string; loginId?: string }>('account/login/start', { type: 'chatgpt' });
		if (typeof started?.authUrl !== 'string' || !/^https:\/\//.test(started.authUrl)) {
			throw new Error('Codex n\'a pas fourni de page de connexion.');
		}
		const loginId = started.loginId;
		const done = new Promise<boolean>(resolve => {
			const timer = setTimeout(() => {
				this.loginWaiters.delete(waiter);
				void server.request('account/login/cancel', { loginId }).catch(() => undefined);
				resolve(false);
			}, LOGIN_TIMEOUT_MS);
			const waiter = (notification: ServerNotification) => {
				const id = stringField(notification.params, 'loginId');
				if (id && loginId && id !== loginId) {
					return;
				}
				clearTimeout(timer);
				this.loginWaiters.delete(waiter);
				resolve(notification.params.success === true);
			};
			this.loginWaiters.add(waiter);
		});
		void done.then(() => this.refresh());
		return { authUrl: started.authUrl, done };
	}

	/** Signs Codex out of ChatGPT (this also signs out the Codex CLI on this machine). */
	async logout(): Promise<void> {
		const server = await this.ensureServer();
		await server.request('account/logout', {});
		await this.refresh();
	}

	dispose(): void {
		this.server?.dispose();
		this.server = undefined;
	}

	private async ensureServer(): Promise<CodexAppServer> {
		if (this.server?.alive) {
			return this.server;
		}
		this.starting ??= (async () => {
			const binary = await this.options.findCodex();
			if (!binary) {
				this.account = { kind: 'missing' };
				throw new AzureOpenAIError('auth', this.state().summary);
			}
			const server = await CodexAppServer.start(binary, this.options.env(), this.options.log, this.options.version);
			server.onNotification(notification => this.onNotification(notification));
			server.onRequest(request => this.onRequest(server, request));
			server.onExit(() => this.onExit(server));
			this.server = server;
			return server;
		})().finally(() => { this.starting = undefined; });
		return this.starting;
	}

	private onExit(server: CodexAppServer): void {
		if (this.server !== server) {
			return;
		}
		this.server = undefined;
		for (const session of this.sessions.values()) {
			session.push({ kind: 'error', message: 'Codex s\'est arrêté pendant la réponse.' });
		}
	}

	private deliver(threadId: string | undefined, event: SessionEvent): void {
		if (!threadId) {
			return;
		}
		const session = this.sessions.get(threadId);
		if (session) {
			session.push(event);
			return;
		}
		const list = this.early.get(threadId) ?? [];
		if (list.length < MAX_EARLY_EVENTS) {
			list.push(event);
			this.early.set(threadId, list);
		}
	}

	private onNotification(notification: ServerNotification): void {
		const params = notification.params;
		const threadId = stringField(params, 'threadId');
		switch (notification.method) {
			case 'item/agentMessage/delta': {
				const delta = stringField(params, 'delta');
				if (delta) {
					this.deliver(threadId, { kind: 'delta', itemId: stringField(params, 'itemId') ?? '', text: delta });
				}
				return;
			}
			case 'turn/completed': {
				const turn = (params.turn ?? {}) as { status?: unknown; error?: { message?: unknown } | null };
				const message = typeof turn.error?.message === 'string' ? turn.error.message.slice(0, 500) : undefined;
				this.deliver(threadId, { kind: 'done', status: typeof turn.status === 'string' ? turn.status : 'completed', message });
				return;
			}
			case 'error': {
				if (params.willRetry !== true) {
					const error = (params.error ?? {}) as { message?: unknown };
					this.deliver(threadId, { kind: 'error', message: typeof error.message === 'string' ? error.message.slice(0, 500) : 'Erreur Codex.' });
				}
				return;
			}
			case 'account/login/completed':
				for (const waiter of [...this.loginWaiters]) {
					waiter(notification);
				}
				return;
			case 'account/updated':
				void this.refresh();
				return;
			case 'account/rateLimits/updated': {
				const usage = codexUsage(params.rateLimits as Parameters<typeof codexUsage>[0]);
				if (usage) {
					this.lastUsage = usage;
					this.options.changed();
				}
				return;
			}
		}
	}

	private onRequest(server: CodexAppServer, request: ServerRequest): boolean {
		switch (request.method) {
			case 'item/tool/call': {
				const callId = stringField(request.params, 'callId');
				const tool = stringField(request.params, 'tool');
				if (!callId || !tool) {
					server.respond(request.id, { success: false, contentItems: [{ type: 'inputText', text: 'Appel d\'outil invalide.' }] });
					return true;
				}
				this.deliver(stringField(request.params, 'threadId'), { kind: 'tool', requestId: request.id, callId, name: tool, args: request.params.arguments ?? {} });
				return true;
			}
			// Codex's own actions are refused: Shilo's tools carry its approvals and checkpoints.
			case 'item/commandExecution/requestApproval':
			case 'item/fileChange/requestApproval':
				server.respond(request.id, { decision: 'decline' });
				return true;
			case 'execCommandApproval':
			case 'applyPatchApproval':
				server.respond(request.id, { decision: 'denied' });
				return true;
			case 'item/tool/requestUserInput':
				server.respond(request.id, { answers: {} });
				return true;
			default:
				return false;
		}
	}

	private closeSession(session: Session): void {
		session.finished = true;
		clearTimeout(session.abandonTimer);
		this.sessions.delete(session.threadId);
		for (const callId of session.pending.keys()) {
			this.byCall.delete(callId);
		}
		session.pending.clear();
	}

	private interrupt(server: CodexAppServer, session: Session): void {
		if (session.turnId && !session.finished) {
			void server.request('turn/interrupt', { threadId: session.threadId, turnId: session.turnId }).catch(() => undefined);
		}
		this.closeSession(session);
	}

	async *streamEvents(model: string, messages: readonly ChatMessage[], options: ProviderStreamOptions): AsyncGenerator<ChatEvent> {
		let server: CodexAppServer;
		try {
			server = await this.ensureServer();
		} catch (error) {
			throw error instanceof AzureOpenAIError ? error : new AzureOpenAIError('network', `Codex n'a pas pu démarrer : ${error instanceof Error ? error.message : String(error)}`);
		}
		if (!this.state().ready) {
			await this.refresh();
			if (!this.state().ready) {
				throw new AzureOpenAIError('auth', this.state().summary);
			}
		}
		if (options.token?.isCancellationRequested) {
			throw new AzureOpenAIError('cancelled', 'Requête annulée.');
		}

		const session = await this.resumeOrStart(server, model, messages, options);
		let parked = false;
		const subscription = options.token?.onCancellationRequested(() => session.push({ kind: 'done', status: 'interrupted' }));
		try {
			const idleMs = Math.max(options.idleTimeoutMs ?? 0, MIN_IDLE_TIMEOUT_MS);
			let lastItem: string | undefined;
			while (true) {
				const event = await session.next(idleMs);
				if (!event) {
					throw new AzureOpenAIError('timeout', 'ChatGPT n\'a pas répondu dans le délai imparti.');
				}
				if (event.kind === 'delta') {
					if (lastItem !== undefined && event.itemId !== lastItem) {
						yield { type: 'text', text: '\n\n' };
					}
					lastItem = event.itemId;
					yield { type: 'text', text: event.text };
					continue;
				}
				if (event.kind === 'tool') {
					const calls: ToolCall[] = [];
					let current: SessionEvent | undefined = event;
					while (current?.kind === 'tool') {
						session.pending.set(current.callId, current.requestId);
						this.byCall.set(current.callId, session);
						calls.push({ id: current.callId, name: current.name, arguments: JSON.stringify(current.args ?? {}) });
						current = await session.next(TOOL_BATCH_MS);
					}
					if (current) {
						session.unshift(current);
					}
					// The turn waits for the results; it is interrupted if they never come.
					session.abandonTimer = setTimeout(() => this.interrupt(server, session), ABANDON_MS);
					parked = true;
					yield { type: 'toolCalls', calls };
					yield { type: 'finish', reason: 'tool_calls' };
					return;
				}
				if (event.kind === 'error') {
					throw new AzureOpenAIError(errorKind(event.message), `ChatGPT : ${event.message}`);
				}
				if (event.status === 'interrupted') {
					throw new AzureOpenAIError('cancelled', 'Requête annulée.');
				}
				if (event.status === 'failed') {
					const message = event.message ?? 'le tour a échoué.';
					throw new AzureOpenAIError(errorKind(message), `ChatGPT : ${message}`);
				}
				session.finished = true;
				void this.refreshUsage();
				yield { type: 'finish', reason: 'stop' };
				return;
			}
		} finally {
			subscription?.dispose();
			if (!parked) {
				this.interrupt(server, session);
			}
		}
	}

	/** Continues the parked turn these tool results answer, or starts a new thread for the conversation. */
	private async resumeOrStart(server: CodexAppServer, model: string, messages: readonly ChatMessage[], options: ProviderStreamOptions): Promise<Session> {
		const { results, notes } = trailingToolResults(messages);
		const parked = [...results.keys()].map(id => this.byCall.get(id)).find(session => session && !session.finished);
		if (parked) {
			clearTimeout(parked.abandonTimer);
			for (const [callId, requestId] of parked.pending) {
				server.respond(requestId, toCodexToolOutput(results.get(callId)));
				this.byCall.delete(callId);
			}
			parked.pending.clear();
			if (notes.length && parked.turnId) {
				void server.request('turn/steer', { threadId: parked.threadId, expectedTurnId: parked.turnId, input: [{ type: 'text', text: notes.join('\n\n') }] }).catch(() => undefined);
			}
			return parked;
		}
		const start = toCodexThread(messages);
		let threadId: string;
		try {
			const thread = await server.request<{ thread?: { id?: string } }>('thread/start', {
				ephemeral: true,
				model,
				cwd: this.options.cwd() ?? os.homedir(),
				sandbox: 'read-only',
				approvalPolicy: 'never',
				...(start.instructions ? { baseInstructions: start.instructions } : {}),
				dynamicTools: toCodexTools(options.tools),
			});
			if (typeof thread?.thread?.id !== 'string') {
				throw new Error('réponse inattendue');
			}
			threadId = thread.thread.id;
		} catch (error) {
			throw new AzureOpenAIError('bad-request', `ChatGPT : impossible d'ouvrir une conversation (${error instanceof Error ? error.message : String(error)}).`);
		}
		const session = new Session(threadId, this.early.get(threadId) ?? []);
		this.early.delete(threadId);
		this.sessions.set(threadId, session);
		try {
			const effort = options.reasoningEffort;
			const turn = await server.request<{ turn?: { id?: string } }>('turn/start', { threadId, input: start.input, ...(effort ? { effort } : {}) });
			session.turnId = turn?.turn?.id;
		} catch (error) {
			this.closeSession(session);
			const message = error instanceof Error ? error.message : String(error);
			throw new AzureOpenAIError(errorKind(message), `ChatGPT : ${message}`);
		}
		return session;
	}
}
