/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Helpers for sub-agents running side by side: a concurrency limit (so parallel workers do not hit
// the Azure rate limit all at once) and per-file claims (so two workers never edit the same file).
// No dependency on `vscode`.

/** Lets at most `limit` tasks run at the same time; the others wait their turn, in order. */
export class ConcurrencyLimit {
	private running = 0;
	private readonly waiting: (() => void)[] = [];
	private readonly limit: () => number;

	/** `limit` is read each time a task starts, so a settings change applies right away. */
	constructor(limit: () => number) {
		this.limit = limit;
	}

	async run<T>(task: () => Promise<T>): Promise<T> {
		if (this.running >= Math.max(1, this.limit())) {
			await new Promise<void>(resolve => this.waiting.push(resolve));
		} else {
			this.running++;
		}
		try {
			return await task();
		} finally {
			const next = this.waiting.shift();
			if (next) {
				next(); // the slot passes directly to the next task
			} else {
				this.running--;
			}
		}
	}
}

/** Files being changed by a worker: a file belongs to the first worker that edits it until that worker ends. */
export class FileClaims {
	private readonly owners = new Map<string, string>();

	/** Claims `file` for `worker`; returns the other worker holding it, or undefined when the claim succeeded. */
	claim(file: string, worker: string): string | undefined {
		const key = file.replace(/\\/g, '/').replace(/^\.\//, '');
		const owner = this.owners.get(key);
		if (owner !== undefined && owner !== worker) {
			return owner;
		}
		this.owners.set(key, worker);
		return undefined;
	}

	/** Releases every file held by `worker`. */
	release(worker: string): void {
		for (const [file, owner] of this.owners) {
			if (owner === worker) {
				this.owners.delete(file);
			}
		}
	}
}
