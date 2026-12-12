import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, webkit } from 'playwright';
import { createArcServer } from '../server/main.js';
import { Game } from '../server/game.js';
import { arenaById } from '../shared/arena.js';
import { until } from './browser.mjs';
import { layout } from './controls.mjs';
import { member, openPeer } from './match-wire.mjs';

const output = process.env.QA_OUTPUT ?? 'test-results/haptics';
const baseline = Boolean(process.env.QA_EXPECT_BASELINE);
const dist = resolve(process.env.QA_DIST ?? 'dist');

function instruments() {
  const calls = [];
  function pad(index) {
    return {
      index, id: 'Pro Controller Extended Gamepad', mapping: 'standard', connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false })),
      vibrationActuator: {
        effects: ['dual-rumble'],
        async playEffect(type, options) {
          calls.push({ index, type, ...options, at: performance.now() });
          return 'complete';
        },
        async reset() { calls.push({ index, type: 'reset' }); return 'complete'; },
      },
    };
  }
  const idle = pad(0);
  const player = pad(2);
  Object.defineProperties(navigator, {
    getGamepads: { value: () => [idle, null, player.connected ? player : null] },
    vibrate: { value: duration => { calls.push({ type: 'phone', duration }); return true; } },
  });
  window.probe = {
    calls,
    button(index, value) {
      Object.assign(player.buttons[index], { pressed: value > 0.5, touched: value > 0, value });
    },
    connect(connected) {
      player.connected = connected;
      const type = connected ? 'gamepadconnected' : 'gamepaddisconnected';
      dispatchEvent(Object.assign(new Event(type), { gamepad: player }));
    },
  };
}

async function play(browser, engine) {
  const spawns = [{ x: -7, y: 0, z: -12.5, yaw: Math.PI }, { x: -7, y: 0, z: -8.7, yaw: 0 }];
  const game = new Game({ bots: 0, arena: { ...arenaById('dispatch'), spawns, pads: [] } });
  const app = createArcServer({ game, dist });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const host = '127.0.0.1:' + app.server.address().port;
  const page = await browser.newPage({ viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(instruments);
  const calls = () => page.evaluate(() => probe.calls);
  const button = (i, value) => page.evaluate(([i, v]) => probe.button(i, v), [i, value]);
  const hud = async visible => {
    await page.locator('#stick').waitFor({ state: visible ? 'visible' : 'hidden' });
    assert.equal(await page.locator('#jump').isVisible(), visible);
    if (engine === 'chromium') await layout(page, visible);
  };
  const capture = name => page.screenshot({ path: join(output, engine + '-' + name + '.png') });
  let peer;
  try {
    await page.goto('http://' + host);
    await page.locator('#start:enabled').waitFor();
    assert.equal(game.players.size, 0);
    await button(9, 1);
    const { id } = await until('controller starts game', () => [...game.players.values()].find(p => p.ack > 4));
    await button(9, 0);
    await page.locator('#overlay').waitFor({ state: 'hidden' });
    await capture('controller');
    await hud(baseline);
    assert.deepEqual(await calls(), []);
    peer = await openPeer('ws://' + host, 'Peer');
    await until('peer joins', () => member(peer));
    peer.send({
      t: 'input', seq: 1, life: member(peer).life, roomId: game.roomId, arenaEpoch: game.arenaEpoch,
      x: 0, z: 0, yaw: member(peer).yaw, pitch: 0, jump: false, fire: false, firePressed: true,
    });
    await until('remote shot hits local player', () => game.players.get(id).hp < 100);
    await page.waitForFunction(hp => Number(document.querySelector('#health').textContent) === hp, game.players.get(id).hp);
    const damage = await calls();
    assert.equal(damage.length, baseline ? 0 : 1);
    if (!baseline) await page.waitForFunction(() => {
      const first = probe.calls[0];
      return performance.now() >= first.at + first.duration;
    });
    await button(7, 0.8);
    await until('held trigger scores one frag', () => game.players.get(id).kills === 1);
    await button(7, 0);
    await page.waitForFunction(() => document.querySelector('#kills').textContent === '1');
    const fight = await calls();
    console.log(engine, 'combat', fight);
    if (baseline) return;
    const pulses = fight.filter(c => c.type === 'dual-rumble');
    assert.equal(pulses.length, 3, 'one incoming hit, one burst onset, one frag');
    assert.ok(pulses.every(p => p.index === 2), 'only the pad that played');
    assert.ok(pulses[0].strongMagnitude > pulses[1].strongMagnitude);
    assert.ok(pulses[2].duration > pulses[1].duration);
    assert.ok(!fight.some(c => c.type === 'phone'));
    await until('ready again', () => game.tick >= game.players.get(id).readyAt && !member(peer).respawnAt);
    await page.touchscreen.tap(420, 190);
    await hud(true);
    await capture('touch');
    await until('accepted touch fire vibrates device', async () => (await calls()).some(c => c.type === 'phone' && c.duration));
    assert.ok((await calls()).some(c => c.type === 'reset' && c.index === 2));
    await page.keyboard.press('Space');
    await hud(false);
    await page.touchscreen.tap(420, 190);
    await hud(true);
    await button(8, 1);
    await hud(false);
    await page.locator('#scoreboard').waitFor({ state: 'visible' });
    await button(8, 0);
    await page.evaluate(() => probe.connect(false));
    await hud(true);
    await page.evaluate(() => probe.connect(true));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await hud(true);
    await button(7, 1);
    await hud(false);
    await until('reconnected pad rumbles', async () => (await calls()).filter(c => c.type === 'dual-rumble').length > pulses.length);
    await button(7, 0);
    await page.setViewportSize({ width: 393, height: 695 });
    await hud(false);
    await capture('portrait');
    assert.equal(game.players.size, 2);
    assert.ok(game.players.has(id));
  } finally {
    await peer?.close();
    await page.close();
    await app.close();
    assert.deepEqual(errors, []);
  }
}

await mkdir(output, { recursive: true });
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(engine === chromium ? { args: ['--enable-unsafe-swiftshader'] } : {});
  try {
    await play(browser, engine.name());
    console.log('PASS', engine.name(), browser.version());
  } finally {
    await browser.close();
  }
}
