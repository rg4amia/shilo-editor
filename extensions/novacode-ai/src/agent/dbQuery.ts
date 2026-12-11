/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Read-only database access for the agent: connection settings read from the project's `.env`
// (Laravel style), SQL validation and CLI invocation. No dependency on `vscode`.
// The password is passed through the environment of the child process, never to the model.

export type DbDriver = 'mysql' | 'pgsql';

export interface DbConnection {
	readonly driver: DbDriver;
	readonly host: string;
	readonly port: string;
	readonly database: string;
	readonly user: string;
	readonly password: string;
}

export interface DbCommand {
	readonly binary: string;
	readonly args: readonly string[];
	readonly env: Record<string, string>;
}

/** Parses `KEY=value` lines of a `.env` file (quotes removed, comments ignored). */
export function parseEnv(text: string): Record<string, string> {
	const env: Record<string, string> = {};
	for (const line of text.split(/\r?\n/)) {
		const match = /^\s*(?:export\s+)?(?<key>[A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?<value>.*?)\s*$/.exec(line);
		if (!match?.groups) {
			continue;
		}
		let value = match.groups.value;
		const quote = value[0];
		if ((quote === '"' || quote === '\'') && value.lastIndexOf(quote) > 0) {
			value = value.slice(1, value.lastIndexOf(quote));
		} else {
			value = value.replace(/\s+#.*$/, '');
		}
		env[match.groups.key] = value;
	}
	return env;
}

/** Connection described by a Laravel-style `.env`, or undefined when there is none usable. */
export function connectionFromEnv(env: Record<string, string>): DbConnection | undefined {
	const kind = (env.DB_CONNECTION ?? '').toLowerCase();
	const driver: DbDriver | undefined = kind === 'mysql' || kind === 'mariadb' ? 'mysql' : kind === 'pgsql' || kind === 'postgres' ? 'pgsql' : undefined;
	if (!driver || !env.DB_DATABASE) {
		return undefined;
	}
	return {
		driver,
		host: env.DB_HOST || '127.0.0.1',
		port: env.DB_PORT || (driver === 'mysql' ? '3306' : '5432'),
		database: env.DB_DATABASE,
		user: env.DB_USERNAME || (driver === 'mysql' ? 'root' : 'postgres'),
		password: env.DB_PASSWORD ?? '',
	};
}

const FORBIDDEN = /\b(?:insert|update|delete|drop|alter|create|truncate|grant|revoke|replace|call|load|set|lock|unlock|handler|rename|merge|copy|vacuum|do|execute|prepare|sleep|benchmark|pg_sleep|outfile|dumpfile)\b/i;

/** Removes string literals and quoted identifiers so keyword checks only see SQL syntax. */
function stripLiterals(sql: string): string {
	return sql.replace(/'(?:[^'\\]|\\.|'')*'|"(?:[^"\\]|\\.|"")*"|`[^`]*`/g, '\'\'');
}

/** Returns an error message when the statement is not a single read-only query, otherwise undefined. */
export function readOnlyViolation(sql: string): string | undefined {
	const trimmed = sql.trim().replace(/;+\s*$/, '');
	if (!trimmed) {
		return 'Requête vide.';
	}
	if (trimmed.length > 5000) {
		return 'Requête trop longue (5000 caractères maximum).';
	}
	const syntax = stripLiterals(trimmed);
	if (/\/\*|--|#/.test(syntax)) {
		return 'Les commentaires SQL sont interdits.';
	}
	if (syntax.includes(';')) {
		return 'Une seule instruction à la fois.';
	}
	if (!/^\s*\(?\s*(?:select|show|describe|desc|explain|with)\b/i.test(syntax)) {
		return 'Seules les requêtes de lecture sont autorisées (SELECT, SHOW, DESCRIBE, EXPLAIN, WITH).';
	}
	const forbidden = FORBIDDEN.exec(syntax);
	if (forbidden) {
		return `Mot-clé interdit en lecture seule : ${forbidden[0].toUpperCase()}.`;
	}
	if (/\bfor\s+(?:update|share)\b|\binto\b/i.test(syntax)) {
		return 'FOR UPDATE / INTO sont interdits en lecture seule.';
	}
	return undefined;
}

/** CLI invocation running `sql` read-only: session set read-only, password through the environment. */
export function buildDbCommand(connection: DbConnection, binary: string, sql: string): DbCommand {
	const statement = sql.trim().replace(/;+\s*$/, '');
	if (connection.driver === 'mysql') {
		return {
			binary,
			args: ['--batch', '--protocol=TCP', `--host=${connection.host}`, `--port=${connection.port}`, `--user=${connection.user}`, '--init-command=SET SESSION TRANSACTION READ ONLY', '--default-character-set=utf8mb4', connection.database, '-e', statement],
			env: { MYSQL_PWD: connection.password },
		};
	}
	return {
		binary,
		args: ['--no-psqlrc', '--csv', '-h', connection.host, '-p', connection.port, '-U', connection.user, '-d', connection.database, '-c', statement],
		env: { PGPASSWORD: connection.password, PGOPTIONS: '-c default_transaction_read_only=on' },
	};
}

/** Short description of the connection for the model, without the password. */
export function describeConnection(connection: DbConnection): string {
	return `${connection.driver} ${connection.user}@${connection.host}:${connection.port}/${connection.database}`;
}
