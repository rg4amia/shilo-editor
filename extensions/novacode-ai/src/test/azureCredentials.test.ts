/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { azureSources, cleanFields, mergeAzureEnv } from '../azureCredentials.ts';
import { readAzureConfig } from '../azureConfig.ts';

const env = { AZURE_OPENAI_URL: 'https://env.openai.azure.com', AZURE_OPENAI_API_KEY: 'env-key', AZURE_OPENAI_API_VERSION: '2024-10-21' };

test('saved values win over the environment, empty ones fall back to it', () => {
	const fields = cleanFields({ url: ' https://saved.openai.azure.com ', apiVersion: '', deployment: 'gpt-4o', other: 'x' });
	assert.deepStrictEqual({
		merged: mergeAzureEnv(env, fields, undefined),
		sources: azureSources(env, fields, undefined),
	}, {
		merged: { AZURE_OPENAI_API_KEY: 'env-key', AZURE_OPENAI_URL: 'https://saved.openai.azure.com', AZURE_OPENAI_API_VERSION: '2024-10-21', AZURE_OPENAI_DEPLOYMENT: 'gpt-4o' },
		sources: { AZURE_OPENAI_API_KEY: 'env', AZURE_OPENAI_URL: 'saved', AZURE_OPENAI_API_VERSION: 'env', AZURE_OPENAI_DEPLOYMENT: 'saved' },
	});
});

test('a configuration typed entirely in the panel is valid without any environment variable', () => {
	const result = readAzureConfig(mergeAzureEnv({}, cleanFields({ url: 'https://r.openai.azure.com', apiVersion: '2024-12-01-preview', deployment: 'gpt-5.4-mini' }), 'secret'));
	assert.equal(result.ok, true);
});

test('non-string fields are ignored and a bare host gets HTTPS', () => {
	assert.deepStrictEqual([cleanFields({ url: 42, deployment: null }), cleanFields({ url: 'r.openai.azure.com' }).url], [{ url: undefined, apiVersion: undefined, deployment: undefined }, 'https://r.openai.azure.com']);
});
