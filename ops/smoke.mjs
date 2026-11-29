import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';

const origin = new URL(process.argv[2]);
const page = await fetch(origin, { signal: AbortSignal.timeout(5000) });
assert.equal(page.status, 200);
assert.match(page.headers.get('content-type'), /^text\/html/);
const expected = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
assert.equal(await page.text(), expected, 'Served HTML differs from staged build');

const socket = new URL('/socket', origin);
socket.protocol = origin.protocol === 'https:' ? 'wss:' : 'ws:';
const ws = new WebSocket(socket);
try {
    const [message] = await once(ws, 'message', { signal: AbortSignal.timeout(5000) });
    const payload = JSON.parse(message.data);
    assert.equal(payload.t, 'hello');
    assert.ok(payload.id);
} finally {
    ws.close();
}
