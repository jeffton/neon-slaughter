import assert from 'node:assert/strict';
import { on } from 'node:events';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const origin = new URL(process.argv[2]);
const dist = fileURLToPath(new URL('../dist/', import.meta.url));

async function verify(path, file) {
    const response = await fetch(new URL(path, origin), {
        redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200, `GET ${path}`);
    if (path === '/') assert.match(response.headers.get('content-type'), /^text\/html/);
    const content = Buffer.from(await response.arrayBuffer());
    assert.equal(Buffer.compare(content, await readFile(file)), 0, `Byte mismatch at ${path}`);
}

async function verifyAssets() {
    await verify('/', join(dist, 'index.html'));
    const entries = await readdir(dist, { recursive: true });
    for (const entry of entries.sort()) {
        const file = join(dist, entry);
        if (!(await stat(file)).isFile()) continue;
        const path = '/' + relative(dist, file).split('/').map(encodeURIComponent).join('/');
        await verify(path, file);
    }
}

async function verifyAdmission() {
    const socket = new URL('/socket', origin);
    socket.protocol = origin.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(socket);
    const messages = on(ws, 'message', { signal: AbortSignal.timeout(5000) });
    try {
        const hello = JSON.parse((await messages.next()).value[0].data);
        assert.equal(hello.t, 'hello');
        assert.ok(typeof hello.id === 'string' && hello.id);
        const state = JSON.parse((await messages.next()).value[0].data);
        assert.equal(state.t, 'state');
        assert.ok(Number.isInteger(state.tick));
        assert.ok(state.players.some((player) => player.id === hello.id), 'State omitted admitted player');
    } finally {
        ws.close();
        await messages.return();
    }
}

await verifyAssets();
if (process.argv[3] !== '--assets-only') await verifyAdmission();
