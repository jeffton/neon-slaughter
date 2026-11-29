import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createArcServer } from '../server/main.js';
import { Game } from '../server/game.js';
import { until } from './browser.mjs';
import { canvasTouchProof, touchOwnership } from './touch.mjs';

const driver = process.env.WPE_WEBDRIVER ?? 'http://127.0.0.1:19488';
const binary = process.env.WPE_BIN ?? '/usr/lib/wpe-webkit-2.0/MiniBrowser';
const dist = resolve(process.env.QA_DIST ?? 'dist');
const dir = resolve(process.env.QA_OUTPUT ?? 'test-results/wpe-touch');
await mkdir(dir, { recursive: true });

async function request(method, path, body) {
  const response = await fetch(driver + path, { method, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  const { value } = await response.json();
  if (!response.ok) throw new Error(`${method} ${path}: ${JSON.stringify(value)}`);
  return value;
}

class ObservedGame extends Game {
  constructor() { super({ bots: 0 }); }
  snapshots = [];
  commands = [];
  input(id, value, receivedTick) {
    this.commands.push(value);
    super.input(id, value, receivedTick);
  }
  step() {
    const state = super.step();
    this.snapshots.push(state);
    return state;
  }
}

async function orientation(viewport) {
  const game = new ObservedGame();
  const app = createArcServer({ game, dist });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  let endpoint;
  try {
    const { sessionId, capabilities } = await request('POST', '/session', { capabilities: { alwaysMatch: {
      'wpe:browserOptions': { binary, args: ['--automation', '--headless', `--size=${viewport.width}x${viewport.height}`] },
    } } });
    endpoint = `/session/${sessionId}`;
    const call = (method, part, data) => request(method, endpoint + part, data);
    const page = { evaluate: (fn, arg) => call('POST', '/execute/sync', { script: `return (${fn})(...arguments);`,
      args: arg === undefined ? [] : [arg] }) };
    const touch = (type, id, x, y) => {
      const move = { type: 'pointerMove', duration: type === 'touchMove' ? 100 : 0, x, y, origin: 'viewport' };
      const actions = type === 'touchStart' ? [move, { type: 'pointerDown', button: 0 }] :
        type === 'touchMove' ? [move] : [{ type: 'pointerUp', button: 0 }];
      return call('POST', '/actions', { actions: [{ type: 'pointer', id: `finger-${id}`, parameters: { pointerType: 'touch' }, actions }] });
    };
    await call('POST', '/window/rect', viewport);
    await call('POST', '/url', { url: `http://127.0.0.1:${app.server.address().port}` });
    const actual = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, coarse: matchMedia('(pointer: coarse)').matches }));
    assert.equal(actual.width < actual.height, viewport.width < viewport.height, `requested WPE orientation; got ${actual.width}×${actual.height}`);
    await page.evaluate(() => {
      window.wpePointers = [];
      for (const event of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) window.addEventListener(event, e => {
        if (e.pointerType === 'touch') window.wpePointers.push([event, e.pointerId, e.isTrusted, e.clientX, e.clientY]);
      }, true);
    });
    const play = await until('real WebKit title loaded', async () => page.evaluate(() => {
      const button = document.querySelector('#start');
      if (button?.disabled) return null;
      const r = button.getBoundingClientRect();
      return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)];
    }));
    await touch('touchStart', 1, ...play);
    await touch('touchEnd', 1);
    const client = { page, snapshots: game.snapshots, inputs: game.commands, get last() { return this.snapshots.at(-1); },
      player() { return this.last?.players.find(p => p.id === this.id); } };
    client.id = await until('real trusted Play enters native match', () => game.players.keys().next().value);
    await until('real browser receives and ACKs match input', () => client.player()?.ack > 4);
    async function capture(_, name) {
      await writeFile(join(dir, `${name}.png`), await call('GET', '/screenshot'), 'base64');
    }
    try {
      const activeMedia = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
      const ownership = activeMedia ? await touchOwnership(client, capture, touch) : await canvasTouchProof(client, touch);
      if (!activeMedia) {
        const x = Math.floor(actual.width * 0.22), y = Math.floor(actual.height * 0.28);
        for (const id of [1, 2, 3]) await touch('touchStart', id, x + id * 37, y);
        for (const id of [3, 2, 1]) await touch('touchEnd', id);
        await capture(client, `wpe-canvas-${actual.width}x${actual.height}`);
      }
      const pointers = await page.evaluate(() => window.wpePointers);
      assert.ok(pointers.length > 0 && pointers.every(([, , trusted]) => trusted), 'all recorded touch pointers are trusted');
      const active = new Set();
      let overlap = 0;
      for (const [event, id] of pointers) {
        if (event === 'pointerdown') active.add(id);
        if (event === 'pointerup' || event === 'pointercancel') active.delete(id);
        overlap = Math.max(overlap, active.size);
      }
      if (activeMedia) assert.ok(overlap >= 3, `three trusted WPE pointers overlap; observed ${overlap}`);
      return { version: capabilities.browserVersion, actual, overlap, touchHud: activeMedia, ownership };
    } catch (error) {
      await capture(client, `wpe-failure-${actual.width}x${actual.height}`);
      console.error('Trusted WPE events:', await page.evaluate(() => window.wpePointers));
      throw error;
    }
  } finally {
    if (endpoint) await request('DELETE', endpoint);
    await app.close();
  }
}

const pairs = [];
for (const size of [{ width: 390, height: 640 }, { width: 640, height: 360 }]) pairs.push(await orientation(size));
const receipt = join(dir, 'wpe-touch.json');
await writeFile(receipt, JSON.stringify({ pairs }, null, 2));
console.log(`PASS ${receipt}`);
