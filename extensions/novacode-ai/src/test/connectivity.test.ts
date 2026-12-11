/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as net from 'node:net';
import { endpointPort, tcpProbe, waitForReachable } from '../connectivity.ts';

const never = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() { } }) };

test('waits until the endpoint answers again, or gives up after the allowed time', async () => {
	let calls = 0;
	const waits: number[] = [];
	const back = await waitForReachable('h', 443, never, { maxWaitMs: 1000, intervalMs: 1, probe: async () => ++calls >= 3, onWaiting: () => waits.push(calls) });
	const gaveUp = await waitForReachable('h', 443, never, { maxWaitMs: 20, intervalMs: 5, probe: async () => false });
	const noWait = await waitForReachable('h', 443, never, { maxWaitMs: 0, probe: async () => false });
	assert.deepStrictEqual({ back, calls, waits, gaveUp, noWait, ports: [endpointPort(new URL('https://a.b')), endpointPort(new URL('http://a.b')), endpointPort(new URL('https://a.b:8443'))] },
		{ back: true, calls: 3, waits: [1, 2], gaveUp: false, noWait: false, ports: [443, 80, 8443] });
});

test('the TCP probe sees an open port and a closed one', async () => {
	const server = net.createServer(socket => socket.destroy());
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
	const port = (server.address() as net.AddressInfo).port;
	const open = await tcpProbe('127.0.0.1', port);
	await new Promise<void>(resolve => server.close(() => resolve()));
	const closed = await tcpProbe('127.0.0.1', port);
	assert.deepStrictEqual({ open, closed }, { open: true, closed: false });
});
