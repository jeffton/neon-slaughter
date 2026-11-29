import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createArcServer } from '../server/main.js';
import { Game } from '../server/game.js';
import { until } from './browser.mjs';
import { connectAttacker, stickArena } from './stick-death-fixture.mjs';

const driver = process.env.WPE_WEBDRIVER ?? 'http://127.0.0.1:19488';
const binary = process.env.WPE_BIN ?? '/usr/lib/wpe-webkit-2.0/MiniBrowser';
const output = process.env.QA_OUTPUT ?? 'test-results/wpe-touch-respawn';

async function request(method, path, body) {
  const response = await fetch(driver + path, { method, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  const { value } = await response.json();
  if (!response.ok) throw new Error(`${method} ${path}: ${JSON.stringify(value)}`);
  return value;
}

class TraceGame extends Game {
  commands = [];
  snapshots = [];
  input(id, value, tick) {
    this.commands.push({ id, tick, ...value });
    super.input(id, value, tick);
  }
  step() {
    const snapshot = super.step();
    this.snapshots.push(snapshot);
    return snapshot;
  }
}

const game = new TraceGame({ bots: 0, arena: stickArena });
const app = createArcServer({ game, dist: process.env.QA_DIST ?? 'dist' });
app.server.listen(0, '127.0.0.1');
await once(app.server, 'listening');
const host = `127.0.0.1:${app.server.address().port}`;
let session, enemy;
try {
  const { sessionId, capabilities } = await request('POST', '/session', { capabilities: { alwaysMatch: {
    'wpe:browserOptions': { binary, args: ['--automation', '--headless', '--size=390x640'] },
  } } });
  session = `/session/${sessionId}`;
  const call = (method, part, data) => request(method, session + part, data);
  const evaluate = (fn, ...args) => call('POST', '/execute/sync', { script: `return (${fn})(...arguments);`, args });
  const touch = (...actions) => call('POST', '/actions', { actions: [{ type: 'pointer', id: 'finger',
    parameters: { pointerType: 'touch' }, actions }] });
  const move = (x, y) => ({ type: 'pointerMove', duration: 0, x: Math.round(x), y: Math.round(y), origin: 'viewport' });
  const down = { type: 'pointerDown', button: 0 };
  const up = { type: 'pointerUp', button: 0 };
  const center = selector => evaluate(selector => {
    const element = document.querySelector(selector);
    if (element?.disabled) return null;
    const r = element.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  }, selector);
  await call('POST', '/url', { url: `http://${host}` });
  const play = await until('WPE title ready', () => center('#start'));
  const coarse = await evaluate(() => {
    const coarse = matchMedia('(pointer: coarse)').matches;
    if (!coarse) {
      const style = document.createElement('style');
      style.textContent = '#touch { display: block }';
      document.head.append(style);
    }
    window.stickPointers = [];
    const stick = document.querySelector('#stick');
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) stick.addEventListener(type, event => {
      window.stickPointers.push({ type, id: event.pointerId, trusted: event.isTrusted, device: event.pointerType });
    });
    return coarse;
  });
  await touch(move(...play), down, up);
  const id = await until('native touch Play joins the victim', () => game.players.keys().next().value);
  const player = () => game.players.get(id);
  await until('WPE player sends input', () => player().ack > 2);
  const oldLife = player().life;
  enemy = await connectAttacker(host, game, id);
  await enemy.fire(false);
  const [sx, sy] = await center('#stick');
  await touch(move(sx, sy), down, move(sx, sy - 38));
  await until('trusted stick holds forward against wall', () => game.commands.find(p => p.id === id && p.z > 0.55));
  const lethal = await enemy.fire(true);
  const spawn = await until('WPE retained active stick into authoritative fresh life', () => {
    const input = game.commands.find(p => p.id === id && p.life !== oldLife);
    return input && player().ack >= input.seq && input;
  });
  assert.ok(spawn.z > 0.55 && Math.abs(spawn.x) < 0.05);
  assert.deepEqual([spawn.yaw, spawn.pitch, spawn.fire, spawn.firePressed, spawn.jump], [0, 0, false, false, false]);
  const deaths = game.snapshots.filter(s => s.players.some(p => p.id === id && p.respawnAt));
  assert.equal(deaths.length, 14, 'real authoritative death duration');
  const liveDeathCommands = game.commands.filter(p => p.id === id && p.tick > deaths[0].tick && p.tick <= deaths.at(-1).tick);
  assert.deepEqual(liveDeathCommands, []);
  await touch(move(sx + 38, sy));
  const walked = await until('same native pointer steers the fresh life off the wall', () => player().x > 0.3 && player().x);
  await mkdir(output, { recursive: true });
  await writeFile(join(output, 'wpe-held-stick-after-respawn.png'), await call('GET', '/screenshot'), 'base64');
  const beforeRelease = player().ack;
  await touch(up);
  const neutral = await until('native release clears stick', () => game.commands.find(p => p.id === id && p.life === spawn.life &&
    p.seq > beforeRelease && p.x === 0 && p.z === 0));
  const pointers = await evaluate(() => window.stickPointers);
  assert.ok(pointers.every(p => p.trusted && p.device === 'touch' && p.id === pointers[0].id));
  assert.deepEqual(pointers.filter(p => p.type !== 'pointermove').map(p => p.type), ['pointerdown', 'pointerup']);
  const receipt = join(output, 'wpe-touch-respawn.json');
  await writeFile(receipt, JSON.stringify({ version: capabilities.browserVersion, coarse, lethal, deadTicks: deaths.length,
    oldLife, spawn, walked, neutral, pointers }, null, 2) + '\n');
  console.log(`PASS ${receipt}`);
} finally {
  enemy?.close();
  if (session) await request('DELETE', session);
  await app.close();
}
