import assert from 'node:assert/strict';
import { on } from 'node:events';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const origin = new URL(process.argv[2]);
const dist = process.argv[4] ?? fileURLToPath(new URL('../dist/', import.meta.url));

async function verify(path, file) {
    const response = await fetch(new URL(path, origin), {
        redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200, `GET ${path}`);
    if (path === '/') {
        assert.match(response.headers.get('content-type'), /^text\/html/);
        const route = process.argv[5];
        if (route) {
            assert.equal(response.headers.get('x-arcspool-route'), route === 'neonslaughter' ? route : null);
            assert.equal(response.headers.get('x-bruiseworks-route'), route === 'bruiseworks' ? 'current' : null);
        }
    }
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
    const ws = new WebSocket(socket, { origin: origin.origin });
    const messages = on(ws, 'message', { signal: AbortSignal.timeout(5000) });
    try {
        const hello = JSON.parse((await messages.next()).value[0]);
        assert.equal(hello.t, 'hello');
        assert.ok(typeof hello.id === 'string' && hello.id);
        const state = JSON.parse((await messages.next()).value[0]);
        assert.equal(state.t, 'state');
        assert.ok(Number.isInteger(state.tick));
        assert.ok(state.players.some((player) => player.id === hello.id), 'State omitted admitted player');
    } finally {
        ws.close();
        await messages.return();
    }
}

async function verifyUpgradeRoute() {
    const request = origin.protocol === 'https:' ? httpsRequest : httpRequest;
    await new Promise((resolve, reject) => {
        const probe = request(new URL('/socket', origin), {
            signal: AbortSignal.timeout(5000),
            headers: { Connection: 'Upgrade', Upgrade: 'websocket', Origin: origin.origin },
        }, async (response) => {
            try {
                assert.equal(response.statusCode, 400);
                const chunks = [];
                for await (const chunk of response) chunks.push(chunk);
                assert.equal(Buffer.concat(chunks).toString(), 'Missing or invalid Sec-WebSocket-Key header');
                resolve();
            } catch (error) {
                reject(error);
            }
        });
        probe.on('error', reject).end();
    });
}

async function verifyPaused() {
    const response = await fetch(new URL('/socket', origin), {
        redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('x-arcspool-admission'), 'paused');
    await response.body.cancel();
}

if (process.argv[3] === '--upgrade-only') {
    await verifyUpgradeRoute();
} else {
    await verifyAssets();
    if (process.argv[3] === '--gated') await verifyPaused();
    else if (process.argv[3] === '--no-admission') await verifyUpgradeRoute();
    else if (process.argv[3] !== '--assets-only') await verifyAdmission();
}
