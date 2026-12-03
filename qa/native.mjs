import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { arenaById } from '../shared/arena.js';
const arena = arenaById('dispatch');
import { Game } from '../server/game.js';
import { createArcServer } from '../server/main.js';
import { distance, openClient, startFault, startTouch, until } from './browser.mjs';
import { controller, desktop, layout, movement } from './controls.mjs';
import { mobile, touchCombat, touchOwnership } from './touch.mjs';
import { runVisuals } from './visual.mjs';
import { gameplayPresentation, menuPresentation, presentation, presentationName, runPresentation, score } from './presentation.mjs';
import { runMotion } from './motion.mjs';
import { runAway } from './away.mjs';
import { runCorpse } from './corpse.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = resolve(process.env.QA_OUTPUT ?? join(root, 'test-results', 'native'));
const dist = resolve(process.env.QA_DIST ?? join(dir, 'dist'));
const clients = [];
const servers = [];
const results = {
  git: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  mode: {
    presentation: presentationName, presentationOnly: Boolean(process.env.QA_PRESENTATION_ONLY),
    motionOnly: Boolean(process.env.QA_MOTION_ONLY), bobOnly: Boolean(process.env.QA_BOB_ONLY),
    awayOnly: Boolean(process.env.QA_AWAY_ONLY), corpseOnly: Boolean(process.env.QA_CORPSE_ONLY),
    corpseReducedOnly: Boolean(process.env.QA_CORPSE_REDUCED_ONLY),
    video: Boolean(process.env.QA_VIDEO),
    visual: Boolean(process.env.QA_VISUALS), poses: Boolean(process.env.QA_VISUAL_POSES),
    weapon: process.env.QA_WEAPON, weaponPoses: Boolean(process.env.QA_WEAPON_POSES), touchOnly: Boolean(process.env.QA_TOUCH_COMBAT_ONLY),
    touchOwnershipOnly: Boolean(process.env.QA_TOUCH_OWNERSHIP_ONLY),
    artOnly: Boolean(process.env.QA_ART_ONLY), combatOnly: Boolean(process.env.QA_COMBAT_ONLY),
  },
  screenshots: [],
};
const desk = { width: 960, height: 540 };
const phone = { width: 390, height: 640 };
let stage = 'build and launch';
let browser;

async function createOrigin(game = new Game({ random: () => 0 }), options) {
  const app = createArcServer({ game, dist, ...options });
  servers.push(app);
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  return `http://127.0.0.1:${app.server.address().port}`;
}

async function cuttableOrigin(game = new Game({ random: () => 0 }), options) {
  const sockets = new Map();
  const join = game.join.bind(game);
  let upgradeSocket;
  game.join = (id, profile) => {
    join(id, profile);
    sockets.set(id, upgradeSocket);
  };
  const origin = await createOrigin(game, options);
  servers.at(-1).server.prependListener('upgrade', (_request, socket) => {
    upgradeSocket = socket;
  });
  return { origin, drop(id) { sockets.get(id).destroy(); } };
}

async function client(origin, name, viewport, mobile = false) {
  const options = { mobile, videoDir: process.env.QA_VIDEO ? join(dir, 'video') : undefined };
  const c = await openClient(browser, origin, name, viewport, options);
  clients.push(c);
  return c;
}

async function capture(c, name, options) {
  const file = join(dir, `${name}.png`);
  await c.page.screenshot({ path: file, ...options, timeout: 30_000 });
  results.screenshots.push(file);
  return file;
}

async function runDefaultMatch() {
  const { origin, drop } = await cuttableOrigin(undefined, { transport: { now: () => 1 } });
  const a = await client(origin, 'solo-and-desktop', desk);
  const b = await client(origin, 'mobile-peer', phone, true);
  await b.page.goto(origin);
  await menuPresentation(b.page);
  stage = 'native solo bots / menu is not a participant';
  await a.go();
  const bots = await until('two bots populate a one-human match', () => {
    const list = a.last.players.filter(p => p.bot);
    return a.last.players.length === 3 && list.length === 2 && list;
  });
  const moved = await until('bot walks in same life', () => bots.find(bot => {
    const p = a.player(bot.id);
    return bot.life === p.life && distance(bot, p) > 1;
  }));
  assert.equal(b.joins.length, 0, 'title page is not a match participant');
  await capture(a, 'solo-bots');
  results.solo = { bots: bots.map(b => b.id), movingBot: moved.id };
  stage = 'two isolated clients / desktop native inputs';
  const displayName = 'Mobile Scout';
  const name = b.page.getByRole('textbox', { name: 'Player name' });
  if (presentation.brandedStartOnly) {
    await name.fill(displayName);
    assert.equal(b.joins.length, 0, 'editing the player name does not join');
  }
  await b.page.locator('#start').tap();
  await until('mobile joins on Play', () => b.player());
  await a.page.bringToFront();
  if (await a.page.locator('#overlay').isVisible()) await a.go();
  await until('both peers see the same two humans and no bots', () => a.player(b.id) && b.player(a.id) &&
    a.last.players.length === 2 && b.last.players.length === 2);
  assert.notEqual(a.id, b.id);
  if (presentation.brandedStartOnly) {
    assert.equal(a.player(b.id).name, displayName, 'peer receives the chosen display name');
    assert.equal(b.player().name, displayName, 'player receives the chosen display name');
  }
  const peerIds = [a.id, b.id];
  await gameplayPresentation(a.page, false, a.player().kills, a.player().deaths);
  results.desktop = await desktop(a, capture);
  stage = 'native pointer unlock / neutral modal / controller-only resume';
  await a.page.evaluate(() => document.exitPointerLock());
  await menuPresentation(a.page, 'resume');
  const pausedSeq = a.inputs.at(-1).seq;
  await a.pad([0.75, 0, 0, 0], { 7: 1 });
  const paused = await until('real advance while modal visible', () => a.inputs.at(-1).seq > pausedSeq + 8 && a.inputs.at(-1));
  assert.deepEqual([paused.x, paused.z, paused.fire, paused.jump], [0, 0, false, false], 'resume modal holds gameplay input neutral');
  await a.pad(undefined, { 9: 1 });
  await a.page.locator('#overlay').waitFor({ state: 'hidden' });
  assert.equal(await a.page.evaluate(() => document.pointerLockElement), null, 'controller alone resumes without pointer lock');
  await a.pad();
  stage = 'simulated standard controller';
  results.controller = await controller(a);
  stage = 'portrait and landscape native touch';
  await b.page.bringToFront();
  results.touch = await mobile(b, capture);
  assert.deepEqual([a.id, b.id], peerIds, 'ordinary desktop, controller and touch never reconnect');
  stage = 'real browser main-thread stall holds connection';
  const stallAck = b.player().ack;
  for (let i = 0; i < 3; i++) {
    await b.page.evaluate(() => {
      const end = performance.now() + 180;
      while (performance.now() < end) {}
    });
    await until('mobile continues ACKs after browser stall', () => b.id === peerIds[1] && b.player()?.ack > stallAck + i * 3);
  }
  assert.deepEqual([a.id, b.id], peerIds, 'browser stalls never disconnect either player');
  assert.ok(!b.closes.some(close => close.code === 1008), 'client stalls never hit server input policy');
  results.stall = { milliseconds: 180, repeats: 3, id: b.id, beforeAck: stallAck, afterAck: b.player().ack };
  stage = 'application WebSocket frame loss, delay, reconnect';
  const { stick } = await layout(b.page, true);
  const cx = stick.x + stick.width / 2;
  const cy = stick.y + stick.height / 2;
  const touch = startTouch(b);
  const fault = startFault(b);
  const tick = b.last.tick;
  const ack = b.player().ack;
  const original = b.player();
  const { x, z } = movement(original);
  await touch('touchStart', 1, cx, cy);
  await touch('touchMove', 1, cx + x * 30, cy - z * 30);
  await until('impaired connection keeps ticking and acknowledges real commands', () =>
    b.last.tick > tick + 75 && b.player().ack > ack + 30 && fault.dropped.in > 0 && fault.dropped.out > 0);
  const impairedMeters = distance(original, b.player());
  assert.ok(impairedMeters > 0.55, 'impaired inputs still move player in the authoritative arena');
  b.fault = undefined;
  const before = b.inputs.at(-1).seq;
  await touch('touchEnd', 1);
  const neutral = await until('post-fault neutral command transmitted', () => {
    const cmd = b.inputs.at(-1);
    return cmd.seq > before && cmd.x === 0 && cmd.z === 0 && cmd;
  });
  const sent = neutral.seq;
  await until('normal exchange recovers', () => b.player().ack >= sent && a.player(b.id).ack >= sent);
  const oldId = b.id;
  drop(oldId);
  await until('desktop sees old client leave', () => !a.player(oldId));
  await until('same mobile page reconnects with one fresh participant on both sockets', () =>
    b.id !== oldId && a.player(b.id) && b.player() && b.player(a.id) && !b.player(oldId));
  assert.equal(b.player().kills, 0);
  assert.equal(b.player().deaths, 0);
  await score(b.page, 0, 0);
  results.net = { delayMsEachDirection: fault.delay, dropped: fault.dropped, initialAck: ack, restoredAck: sent,
    oldId, reconnectedId: b.id, impairedMeters };
  stage = 'Escape leaves the match / remaining peer regains bots';
  await a.page.bringToFront();
  await a.page.keyboard.press('Escape');
  await a.page.locator('#overlay').waitFor({ state: 'visible' });
  await until('Escape removed desktop and solo bots returned', () => !b.player(a.id) && b.last.players.filter(p => p.bot).length === 2);
  if (presentation.brandedStartOnly) {
    assert.equal(b.player().name, displayName, 'display name survives the reconnect');
    const joins = b.joins.length;
    await b.page.reload();
    await menuPresentation(b.page);
    assert.equal(await name.inputValue(), displayName, 'chosen display name survives a reload');
    assert.equal(b.joins.length, joins, 'loading saved name does not enter a match');
  }
  await a.context.close();
  await b.context.close();
}

async function runTouchCombat() {
  stage = 'native touchscreen / centered authoritative hits on both halves';
  const spawns = [
    { x: -7, y: 0, z: -12.5, yaw: Math.PI },
    { x: -7, y: 0, z: -8.7, yaw: 0 },
  ];
  const origin = await createOrigin(new Game({ bots: 0, arena: { ...arena, spawns, pads: [] } }));
  const shooter = await client(origin, 'touch-shooter', phone, true);
  const victim = await client(origin, 'touch-target', phone, true);
  await victim.go();
  await shooter.page.goto(origin);
  const victimHp = victim.player().hp;
  const play = shooter.page.locator('#start');
  await until('touch menu finishes loading', () => play.isEnabled());
  const invert = shooter.page.getByRole('checkbox', { name: 'Invert Y' });
  const invertLabel = shooter.page.locator('.invert-option');
  await invertLabel.tap();
  assert.equal(await invert.isChecked(), true, 'menu tap toggles Invert Y');
  await invertLabel.tap();
  assert.equal(await invert.isChecked(), false, 'test restores original aim direction');
  assert.equal(shooter.joins.length, 0, 'menu setting tap does not join');
  await play.tap();
  await until('touch joins and sends neutral input', () => shooter.player()?.ack > 4);
  assert.equal(shooter.inputs.some(input => input.fire || input.firePressed), false, 'menu and join taps do not fire');
  assert.equal(shooter.player(victim.id).hp, victimHp);
  results.touchCombat = await touchCombat(shooter, victim, capture);
  await shooter.context.close();
  await victim.context.close();
}

async function runTouchOwnership() {
  const pairs = [];
  for (const size of [phone, { width: 640, height: 360 }]) {
    const origin = await createOrigin(new Game({ bots: 0, random: () => 0 }));
    const c = await client(origin, `touch-ownership-${size.width}`, size, true);
    await c.go();
    await until('touch player settled and sending commands', () => c.player()?.grounded && c.player()?.ack > 4);
    pairs.push(await touchOwnership(c, capture));
    await c.context.close();
  }
  return pairs;
}

async function runArt() {
  const views = [
    { name: 'floor', pose: { x: -2, y: 0, z: 12 }, aim: [-0.25, 0.15] },
    { name: 'underpass', pose: { x: 0, y: 0, z: 3.3 }, travel: [['w', p => p.z < -2.5 && p.y < 0.05]] },
    { name: 'gallery', pose: { x: -13, y: 3, z: 5.8 }, aim: [-0.99, 0.06] },
    { name: 'gallery-crossing', pose: { x: -13, y: 3, z: 0 }, aim: [-Math.PI / 2, 0],
      travel: [['w', p => p.x > -5 && p.y > 2.9]] },
    { name: 'switch-room-side-exit', pose: { x: 7, y: 0, z: 10.35 }, travel: [['a', p => p.x < 3.7]] },
    { name: 'switch-room-rear-exit', pose: { x: 7, y: 0, z: 10.8 }, travel: [['s', p => p.z > 14.2]] },
    { name: 'service-corridor', pose: { x: 17.7, y: 0, z: 2 }, aim: [1.14, 0.03] },
  ];
  for (const { name, pose, aim, travel } of views) {
    stage = 'actual first-person arena: ' + name;
    const origin = await createOrigin(new Game({ bots: 0, arena: { ...arena, spawns: [{ ...pose, yaw: aim?.[0] ?? 0 }] } }));
    const a = await client(origin, 'art-' + name, desk);
    await a.go();
    await a.page.waitForFunction(() => document.pointerLockElement === document.querySelector('canvas'));
    await until('fixed pose stabilized', () => a.player().ack > 4 && a.player().grounded);
    if (aim?.[1]) {
      await a.page.mouse.move(480, 270);
      const seq = a.inputs.at(-1).seq;
      const current = await until('mouse baseline received', () => {
        const command = a.inputs.at(-1);
        return command.seq > seq + 2 && command;
      });
      await a.page.mouse.move(480 - (aim[0] - current.yaw) / 0.0025, 270 - (aim[1] - current.pitch) / 0.0025);
      await until('perspective reached', () => {
        const { yaw, pitch } = a.inputs.at(-1);
        return Math.abs(pitch - aim[1]) < 0.035 && Math.abs(yaw - aim[0]) < 0.035;
      });
    }
    await capture(a, 'arena-' + name);
    if (travel) {
      for (const [key, reached] of travel) {
        await a.page.keyboard.down(key);
        await until(`walk through ${name} with ${key}`, () => reached(a.player()));
        await a.page.keyboard.up(key);
      }
      await capture(a, 'arena-' + name + '-walk');
    }
    await a.context.close();
  }
}

async function runCombatMatch() {
  const effectsRange = process.env.QA_EFFECTS_RANGE;
  if (effectsRange) assert.ok(['close', 'normal'].includes(effectsRange), 'known effects encounter range');
  const fixedSpawns = [
    { x: -7, y: 0, z: effectsRange === 'normal' ? -14.4 : effectsRange === 'close' ? -11.2 : -12.5, yaw: Math.PI },
    { x: -7, y: 0, z: effectsRange ? -10 : -8.7, yaw: 0 },
  ];
  const origin = await createOrigin(new Game({ bots: 0, arena: { ...arena, spawns: fixedSpawns } }));
  const a = await client(origin, 'combat-a', desk);
  const b = await client(origin, 'combat-b', phone, true);
  if (presentation.separateScore) await a.page.addInitScript(() => {
    window.nativePadDigits = [];
    const original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (value, ...args) {
      if (/^\d+$/.test(String(value)) && this.canvas.width === 128 && this.canvas.height === 64) {
        window.nativePadDigits.push(value);
      }
      return original.call(this, value, ...args);
    };
  });
  stage = 'fixed spawn lane / real pickup, shot and two-peer score';
  await b.page.goto(origin);
  await b.pad(undefined, { 9: 1 });
  await until('controller alone enters a fresh match', () => b.player());
  await b.pad();
  await a.go();
  const first = a.player();
  const victimLife = b.player().life;
  await a.page.waitForFunction(() => document.pointerLockElement === document.querySelector('canvas'));
  if (!effectsRange) await a.pad([0, -0.27, 0, 0]);
  const taken = await until('browser player collects FAN from inbound pad', () => {
    const pad = a.last.pickups.find(p => p.id === 'inbound');
    return !pad.active && a.player().weapon === 'fan' && pad;
  });
  await a.pad();
  await until('shooter settles before target', () => a.inputs.at(-1).z === 0 && a.player().ack > 10);
  const encounterMeters = distance(a.player(), b.player());
  assert.ok(a.player().z - b.player().z > 0.6, 'target remains in front of shooter');
  await a.page.waitForFunction(() => document.querySelector('#weapon').textContent.trim().toUpperCase() === 'FAN');
  await capture(a, 'combat-encounter');
  await a.page.mouse.down();
  const kill = await until('same browser fires, kills peer, and scores', () => a.last.shots.find(s => s.kill && s.player === a.id && s.hit === b.id));
  const heldSeq = a.inputs.at(-1).seq;
  await a.page.mouse.up();
  const released = await until('shooter really released fire', () => {
    const input = a.inputs.at(-1);
    return input.seq > heldSeq && !input.fire && !input.firePressed && input;
  });
  await until('server applied the fire release', () => a.player().ack >= released.seq);
  const kills = await until('both browser sockets see scores and peer respawn', () => {
    const score = a.player().kills;
    return score >= 1 && b.player(a.id).kills === score && b.player().deaths === score &&
      b.player().life > victimLife && b.player().hp === 100 && score;
  });
  await Promise.all([score(a.page, kills, 0), score(b.page, 0, kills)]);
  await capture(a, 'combat-frag');
  await capture(b, 'combat-respawn');
  if (effectsRange) {
    results.combat = { encounterMeters, kill };
    return;
  }
  stage = 'real pickup timer and respawn movement';
  await a.page.keyboard.down(first.z < -10 ? 'w' : 's');
  await until('shooter vacates inbound pad', () => Math.abs(a.player().z + 10) > 1.2);
  await a.page.keyboard.up(first.z < -10 ? 'w' : 's');
  if (presentation.separateScore) {
    assert.equal(a.last.pickups.find(p => p.id === 'inbound').active, false);
    await capture(a, 'pad-spent');
  }
  const restored = await until('inbound respawns at advertised match time', () => {
    return a.last.pickups.find(p => p.id === 'inbound').active && a.last.time;
  }, 16_000);
  assert.ok(restored >= taken.readyAt, 'pickup did not respawn early');
  if (presentation.separateScore) {
    assert.deepEqual(await a.page.evaluate(() => window.nativePadDigits), []);
    await capture(a, 'pad-restored');
  }
  const respawn = b.player();
  const respawnSpawn = fixedSpawns.find(spawn => distance(respawn, spawn) < 0.05);
  assert.ok(respawnSpawn, 'victim landed at a known respawn point');
  const angle = delta => Math.atan2(Math.sin(delta), Math.cos(delta));
  assert.ok(Math.abs(angle(b.inputs.at(-1).yaw - respawnSpawn.yaw)) < 0.02, 'native respawn aim adopts authoritative spawn angle');
  await b.pad([0.75, 0, 0, 0]);
  await until('victim can move after respawn', () => distance(b.player(), respawn) > 1 && b.player().life === respawn.life);
  await b.pad();
  results.combat = { encounterMeters, kill, padReadyAt: taken.readyAt, padObservedAt: restored, respawnLife: respawn.life,
    players: [a.player(), b.player()] };
}

try {
  await mkdir(dir, { recursive: true });
  if (!process.env.QA_DIST) execFileSync('npm', ['run', 'build', '--', '--outDir', dist, '--emptyOutDir'], { cwd: root, stdio: 'inherit' });
  const fileHash = async file => createHash('sha256').update(await readFile(file)).digest('hex');
  results.dist = Object.fromEntries(await Promise.all((await readdir(dist, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile()).map(async entry => {
      const file = join(entry.parentPath, entry.name);
      return [file.slice(dist.length + 1), await fileHash(file)];
    })));
  results.sourceStatus = execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: root, encoding: 'utf8' }).trim();
  browser = await chromium.launch({ channel: 'chromium', executablePath: process.env.CHROME_BIN, args: [
    '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--no-proxy-server',
  ] });
  results.chromium = browser.version();
  const cdp = await browser.newBrowserCDPSession();
  const { gpu } = await cdp.send('SystemInfo.getInfo');
  results.renderer = gpu.auxAttributes?.glRenderer;
  await cdp.detach();
  if (process.env.QA_PRESENTATION_ONLY) {
    stage = 'native start, gameplay and resume presentation';
    results.presentation = await runPresentation({ createOrigin, client, capture });
  } else if (process.env.QA_MOTION_ONLY) {
    stage = 'native grounded gun motion and local death timing';
    results.motion = await runMotion({ createOrigin, cuttableOrigin, client, capture });
  } else if (process.env.QA_AWAY_ONLY) {
    stage = 'real two-peer inactivity timeout, no autorejoin and fresh mobile entry';
    results.away = await runAway({ createOrigin, client, capture });
  } else if (process.env.QA_CORPSE_ONLY) {
    stage = 'private attacker and spectator view real human/bot collapse and departure';
    results.corpse = await runCorpse({ createOrigin, client, capture });
  } else if (process.env.QA_TOUCH_OWNERSHIP_ONLY) {
    stage = 'real native touch ownership, crosshair fire and two-sided aim';
    results.touchOwnership = await runTouchOwnership();
  } else if (process.env.QA_VISUALS) {
    stage = 'native game art, hit perspectives, weapons and audio';
    results.visuals = await runVisuals({ createOrigin, client, capture });
    assert.deepEqual(results.visuals.duels?.flatMap(duel => duel.issues ?? []) ?? [], [], 'visual combat defects');
  } else if (process.env.QA_ART_ONLY) await runArt();
  else if (process.env.QA_COMBAT_ONLY || process.env.QA_EFFECTS_RANGE) await runCombatMatch();
  else if (process.env.QA_TOUCH_COMBAT_ONLY) await runTouchCombat();
  else {
    await runDefaultMatch();
    await runTouchCombat();
    await runCombatMatch();
  }
  for (const c of clients) assert.deepEqual(c.errors, [], `${c.name} browser errors`);
  results.pass = true;
} catch (error) {
  process.exitCode = 1;
  results.failure = { stage, message: error.stack };
  console.error(stage, error);
  for (const c of clients.filter(c => !c.page.isClosed())) {
    await capture(c, `failed-${c.name}`).catch(error => console.error(error.message));
  }
} finally {
  results.clients = [];
  for (const c of clients) {
    await c.context.close();
    const video = c.page.video();
    if (video) {
      await video.saveAs(join(dir, `${c.name}.webm`));
      await video.delete();
    }
    results.clients.push({ name: c.name, network: c.joins, closes: c.closes, errors: c.errors,
      last: c.last, lastInput: c.inputs.at(-1) });
  }
  if (browser) await browser.close();
  for (const server of servers) await server.close();
  await writeFile(join(dir, 'native.json'), JSON.stringify(results, null, 2));
  console.log(`${results.pass ? 'PASS' : 'FAIL'} ${join(dir, 'native.json')}`);
}
