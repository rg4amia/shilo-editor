/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// The PHP binary a project needs: the system `php` is often older than what Composer requires
// (Herd, Homebrew and Valet install `php84`, `php8.4`…). Pure helpers, no dependency on `vscode`.

/** Binaries tried in order: the default one first, then the newest versioned ones. */
export const PHP_CANDIDATES: readonly string[] = ['php', 'php85', 'php8.5', 'php84', 'php8.4', 'php83', 'php8.3', 'php82', 'php8.2', 'php81', 'php8.1'];

/**
 * Minimum PHP version of the project, `major.minor.patch`: from Composer's generated platform check
 * (exact, it reflects the installed dependencies), else from `require.php` of composer.json.
 */
export function requiredPhpVersion(platformCheck: string | undefined, composerJson: string | undefined): string | undefined {
	const id = /PHP_VERSION_ID\s*>=\s*(?<id>\d{5,6})/.exec(platformCheck ?? '')?.groups?.id;
	if (id) {
		const value = Number(id);
		return `${Math.floor(value / 10000)}.${Math.floor(value / 100) % 100}.${value % 100}`;
	}
	let constraint: unknown;
	try {
		constraint = (JSON.parse(composerJson ?? '') as { require?: Record<string, unknown> }).require?.php;
	} catch {
		return undefined;
	}
	const lowest = typeof constraint === 'string' ? /(?<major>\d+)\.(?<minor>\d+)(?:\.(?<patch>\d+))?/.exec(constraint)?.groups : undefined;
	return lowest ? `${lowest.major}.${lowest.minor}.${lowest.patch ?? '0'}` : undefined;
}

/** Whether `version` (e.g. `8.2.28`) is at least `minimum` (e.g. `8.4.1`). */
export function versionAtLeast(version: string, minimum: string): boolean {
	const a = version.split('.').map(part => Number.parseInt(part, 10) || 0);
	const b = minimum.split('.').map(part => Number.parseInt(part, 10) || 0);
	for (let i = 0; i < 3; i++) {
		if ((a[i] ?? 0) !== (b[i] ?? 0)) {
			return (a[i] ?? 0) > (b[i] ?? 0);
		}
	}
	return true;
}

/**
 * Whether a failed command failed because of the machine (wrong PHP, missing extension, database
 * or cache server down), not because of the code: the agent cannot fix that by editing files.
 */
export function isEnvironmentFailure(output: string): boolean {
	return /Composer detected issues in your platform|Your Composer dependencies require a PHP version|requires? (?:the )?ext-|could not find driver|Connection refused|SQLSTATE\[HY000\] \[2002\]|php_network_getaddresses|No such file or directory.*\.sock/i.test(output);
}
