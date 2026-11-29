import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { WebSocket } from 'ws';
import { createArcServer } from '../server/main.js';
import { Game } from '../server/game.js';
import { openClient, startTouch, until } from './browser.mjs';
import { layout } from './controls.mjs';

const output = process.env.QA_OUTPUT ?? 'test-results/touch-respawn';
const center = box => [box.x + box.width / 2, box.y + box.height / 2];
const arena = {
  boxes: [{ x: 0, y: -1, z: 0, w: 24, h: 2, d: 24 }, { x: 0, y: 1.5, z: -5.82, w: 24, h: 3, d: 1 }],
  spawns: [{ x: 0, y: 0, z: -5, yaw: 0 }, { x: 0, y: 0, z: 0, yaw: 0 }],
  pads: [], navNodes: [],
};
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--enable-unsafe-swiftshader'] });

async function run(kind) {
  const game = new Game({ bots: 0, arena });
  const app = createArcServer({ game, dist: process.env.QA_DIST ?? 'dist' });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const host = `127.0.0.1:${app.server.address().port}`;
  const victim = await openClient(browser, `http://${host}`, kind, { width: 390, height: 620 }, { mobile: true });
  let enemy;
  try {
    await victim.go();
    const initial = await until('mobile in the match', () => victim.player()?.ack && victim.player());
    const touch = startTouch(victim);
    const { stick, jump } = await layout(victim.page, true);
    const [sx, sy] = center(stick);
    enemy = new WebSocket(`ws://${host}/socket`);
    let enemyId;
    enemy.on('message', data => {
      const msg = JSON.parse(data);
      if (msg.t === 'hello') enemyId = msg.id;
    });
    await until('second actual WebSocket entered', () => enemyId && victim.player(enemyId));
    game.players.get(enemyId).weapon = 'lance';
    let seq = 0;
    const send = fire => enemy.send(JSON.stringify({ t: 'input', seq: ++seq, life: game.players.get(enemyId).life,
      yaw: 0, pitch: 0, x: 0, z: 0, jump: false, fire }));
    async function fire(kill) {
      await until('attacker has recharged', () => game.tick >= game.players.get(enemyId).readyAt);
      const event = game.event;
      send(true);
      const shot = await until('lance hits over real match transport', () => game.shots.find(s => s.id > event &&
        s.player === enemyId && s.hit === victim.id && s.kill === kill));
      send(false);
      return shot;
    }
    await fire(false);
    await touch('touchStart', 1, sx, sy);
    await touch('touchMove', 1, sx, sy - 38);
    await until('walking touch pressed into wall', () => victim.inputs.at(-1).z > 0.55);
    await touch('touchStart', 2, 240, 280);

    let delaySpawn = true;
    victim.skipSnapshot = state => delaySpawn && state.players.some(p => p.id === victim.id && p.life !== initial.life);
    const lethal = await fire(true);
    await victim.page.waitForFunction(() => document.querySelector('#health').textContent === '0');
    const oldCount = victim.inputs.length;
    const dead = victim.player();
    const first = victim.snapshots.find(state => state.players.some(p => p.id === victim.id && p.respawnAt));
    assert.ok(dead.respawnAt - first.tick >= 12 && dead.respawnAt - first.tick <= 14);
    if (kind === 'redirect') await touch('touchMove', 1, sx + 38, sy);
    if (kind === 'release') await touch('touchEnd', 1);
    await touch('touchMove', 2, 266, 294);
    await touch('touchEnd', 2);
    await touch('touchStart', 4, 275, 264);
    await touch('touchEnd', 4);
    await touch('touchStart', 3, ...center(jump));
    await touch('touchEnd', 3);
    assert.equal(victim.inputs.length, oldCount, 'client sends no input while it observes death');
    delaySpawn = false;
    const firstFresh = await until('fresh spawn command', () => victim.inputs.slice(oldCount).find(i => i.life !== initial.life));
    assert.deepEqual([firstFresh.yaw, firstFresh.pitch, firstFresh.fire, firstFresh.firePressed, firstFresh.jump],
      [0, 0, false, false, false], 'old aim, tap and jump never leak');
    if (kind === 'release') assert.deepEqual([firstFresh.x, firstFresh.z], [0, 0]);
    else if (kind === 'redirect') assert.ok(firstFresh.x > 0.55 && Math.abs(firstFresh.z) < 0.05);
    else assert.ok(firstFresh.z > 0.55 && Math.abs(firstFresh.x) < 0.05);
    if (kind === 'redirect') {
      await until('authoritative new life moves with finger still down', () => victim.player().x > 0.3);
      await victim.page.screenshot({ path: join(output, 'held-stick-after-respawn.png') });
    }
    if (kind !== 'release') await touch('touchEnd', 1);
    const neutral = await until('released walking stick becomes neutral', () => {
      const input = victim.inputs.at(-1);
      return input.life === firstFresh.life && input.seq > firstFresh.seq && input.x === 0 && input.z === 0 && input;
    });
    await until('server accepts neutral input', () => victim.player().ack >= neutral.seq);
    assert.deepEqual(victim.errors, []);
    return { kind, lethal, previousLife: initial.life, deadTicks: dead.respawnAt - first.tick, firstFresh, neutral };
  } finally {
    enemy?.terminate();
    await victim.context.close();
    await app.close();
  }
}

try {
  await mkdir(output, { recursive: true });
  const result = [];
  for (const kind of ['held', 'redirect', 'release']) result.push(await run(kind));
  await writeFile(join(output, 'touch-respawn.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(`PASS ${join(output, 'touch-respawn.json')}`);
} finally {
  await browser.close();
}
