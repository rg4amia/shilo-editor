/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeAzureConfig, readAzureConfig } from '../azureConfig.ts';

const SECRET = 'sk-test-SECRET-VALUE-123';
const valid = {
	AZURE_OPENAI_API_KEY: SECRET,
	AZURE_OPENAI_URL: 'https://example.openai.azure.com/',
	AZURE_OPENAI_API_VERSION: '2024-10-21',
	AZURE_OPENAI_DEPLOYMENT: 'gpt-4o',
};

test('accepts a valid configuration', () => {
	const r = readAzureConfig(valid);
	assert.equal(r.ok, true);
});

test('reports all missing variables', () => {
	const r = readAzureConfig({});
	assert.equal(r.ok, false);
	if (!r.ok) { assert.equal(r.issues.length, 4); }
});

test('rejects non-HTTPS URL and credentials in URL', () => {
	assert.equal(readAzureConfig({ ...valid, AZURE_OPENAI_URL: 'http://x.example.com' }).ok, false);
	assert.equal(readAzureConfig({ ...valid, AZURE_OPENAI_URL: 'https://u:p@x.example.com' }).ok, false);
	assert.equal(readAzureConfig({ ...valid, AZURE_OPENAI_URL: 'not a url' }).ok, false);
});

test('rejects bad api version and deployment', () => {
	assert.equal(readAzureConfig({ ...valid, AZURE_OPENAI_API_VERSION: 'latest' }).ok, false);
	assert.equal(readAzureConfig({ ...valid, AZURE_OPENAI_DEPLOYMENT: '../etc' }).ok, false);
});

test('description never contains the API key', () => {
	assert.ok(!describeAzureConfig(readAzureConfig(valid)).includes(SECRET));
	const bad = readAzureConfig({ ...valid, AZURE_OPENAI_URL: `http://${SECRET}` });
	assert.ok(!describeAzureConfig(bad).includes(SECRET));
});
