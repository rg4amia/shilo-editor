/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isEnvironmentFailure, requiredPhpVersion, versionAtLeast } from '../agent/phpRuntime.ts';

test('the required PHP version comes from the platform check, else from composer.json', () => {
	assert.deepStrictEqual([
		requiredPhpVersion('if (!(PHP_VERSION_ID >= 80401)) {', '{"require":{"php":"^8.3"}}'),
		requiredPhpVersion(undefined, '{"require":{"php":"^8.3"}}'),
		requiredPhpVersion(undefined, '{"require":{"php":">=8.2.10 <9"}}'),
		requiredPhpVersion(undefined, 'pas du json'),
	], ['8.4.1', '8.3.0', '8.2.10', undefined]);
});

test('versions compare part by part', () => {
	assert.deepStrictEqual([versionAtLeast('8.2.28', '8.4.1'), versionAtLeast('8.4.1', '8.4.1'), versionAtLeast('8.4.10', '8.4.9'), versionAtLeast('8.5.0', '8.4.1')], [false, true, true, true]);
});

test('machine problems are told apart from code errors', () => {
	assert.deepStrictEqual([
		isEnvironmentFailure('PHP Fatal error:  Composer detected issues in your platform: Your Composer dependencies require a PHP version ">= 8.4.1".'),
		isEnvironmentFailure('SQLSTATE[HY000] [2002] Connection refused'),
		isEnvironmentFailure('Class "App\\Http\\Controllers\\Api\\V1\\FacilityController" does not exist'),
	], [true, true, false]);
});
