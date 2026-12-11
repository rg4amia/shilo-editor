/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDbCommand, connectionFromEnv, parseEnv, readOnlyViolation } from '../agent/dbQuery.ts';
import { findBrowser, isLocalUrl } from '../agent/screenshot.ts';

test('only single read-only statements are accepted', () => {
	const verdicts = [
		'SELECT * FROM contrats_pae WHERE id = 1 LIMIT 5;',
		'select 1; drop table users',
		'DELETE FROM users',
		'SELECT * FROM t INTO OUTFILE \'/tmp/x\'',
		'SELECT \'a; DROP TABLE x\' AS v',
		'SELECT 1 /* hidden */',
		'WITH a AS (SELECT 1) SELECT * FROM a',
		'SELECT SLEEP(10)',
		'SHOW COLUMNS FROM contrats_pae',
	].map(sql => readOnlyViolation(sql) === undefined);
	assert.deepStrictEqual(verdicts, [true, false, false, false, true, false, true, false, true]);
});

test('connection comes from a Laravel .env and the password stays out of the arguments', () => {
	const env = parseEnv('# c\nDB_CONNECTION=mysql\nDB_HOST="127.0.0.1"\nDB_PORT=8889\nDB_DATABASE=gestage # base\nDB_USERNAME=root\nDB_PASSWORD=\'s3cret\'\n');
	const connection = connectionFromEnv(env);
	assert.ok(connection);
	const command = buildDbCommand(connection, '/usr/bin/mysql', 'SELECT 1;');
	assert.deepStrictEqual({ connection, hasPasswordArg: command.args.some(a => a.includes('s3cret')), env: command.env, last: command.args.slice(-2) }, {
		connection: { driver: 'mysql', host: '127.0.0.1', port: '8889', database: 'gestage', user: 'root', password: 's3cret' },
		hasPasswordArg: false,
		env: { MYSQL_PWD: 's3cret' },
		last: ['-e', 'SELECT 1'],
	});
});

test('screenshots are limited to local pages', () => {
	assert.deepStrictEqual(
		['http://gestage.test/dmg', 'http://localhost:8888/x', 'https://example.com', 'file:///etc/passwd', 'nope'].map(isLocalUrl),
		[true, true, false, false, false]);
	assert.equal(findBrowser(file => file.endsWith('Chromium')), '/Applications/Chromium.app/Contents/MacOS/Chromium');
});
