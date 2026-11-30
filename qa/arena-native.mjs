import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { arenas, arenaById } from '../shared/arena.js';
import { ARENA_DURATION_TICKS, Game } from '../server/game.js';
import { createArcServer } from '../server/main.js';
import { distance, openClient, until } from './browser.mjs';
import { aimAtLane, fightLane, holdStick, pickupApproach, setFixturePosition } from './arena-fixtures.mjs';
import { installDrawProbe, measureDraws } from './arena-measure.mjs';
import { captureViewpoints } from './arena-viewpoints.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(process.env.QA_OUTPUT ?? join(root, 'test-results/arenas'));
const dist = resolve(process.env.QA_DIST ?? join(output, 'dist'));
const gameplayOnly = process.env.QA_GAMEPLAY_ONLY === '1';
const viewport = { width: 390, height: 640 };
const selection = [0, 0, 0.99, 0, 0.99];
const game = new Game({ random: () => selection.shift() });
const summary = { maps: [], screenshots: [], verifiedKills: [] };
const clients = [];
const sockets = new Map();
let browser, app, stage = 'build';

const score = p => [p.kills, p.deaths];
const actor = (state, id) => state.players.find(p => p.id === id);

function advanceEmptyRoom() {
  assert.equal(game.players.size, 0);
  assert.equal(game.arenaStartedAt, null);
  for (let i = 0; i < ARENA_DURATION_TICKS * 2; i++) app.matches.step();
}

async function origin() {
  const damage = game.damage.bind(game);
  let incoming;
  game.damage = (target, amount, player) => {
    const killed = damage(target, amount, player);
    if (killed) summary.verifiedKills.push({ target: target.id, player, amount, tick: game.tick, arenaId: game.arena.id });
    return killed;
  };
  app = createArcServer({ game, dist, transport: { now: () => 1 } });
  app.server.prependListener('upgrade', (_request, socket) => { incoming = socket; });
  const join = app.matches.join.bind(app.matches);
  app.matches.join = (id, name) => {
    const incumbents = [...game.inputs.keys()].map(player => [player, game.players.get(player).life]);
    const room = join(id, name);
    for (const [player, life] of incumbents) {
      assert.equal(room.players.get(player).life, life, 'peer admission preserves the existing life');
    }
    sockets.set(id, incoming);
    return room;
  };
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  return `http://127.0.0.1:${app.server.address().port}`;
}

async function phone(url, name) {
  const client = await openClient(browser, url, name, viewport, { mobile: true, direct: true });
  clients.push(client);
  if (!gameplayOnly) await client.page.addInitScript(installDrawProbe);
  const session = await client.context.newCDPSession(client.page);
  await session.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await session.detach();
  return client;
}

async function peers(a, b) {
  return until('two live peers on the same arena with no bots', () => a.player()?.ack > 0 && b.player()?.ack > 0 &&
    a.last.arenaEpoch === b.last.arenaEpoch && a.last.arenaId === b.last.arenaId &&
    a.last.players.length === 2 && b.last.players.length === 2 && a.player(b.id) && b.player(a.id));
}

async function pic(client, name) {
  const path = join(output, `${name}.png`);
  await client.page.screenshot({ path });
  summary.screenshots.push(path);
}

async function solo(client) {
  const current = client.last.arenaId;
  const before = await until(`${current}: solo browser sees two genuine bots`, () => {
    const bots = client.last.players.filter(p => p.bot);
    return bots.length === 2 && bots;
  });
  const moving = await until(`${current}: solo bots move on this map`, () => before.map(old => {
    const p = client.player(old.id);
    return p?.life === old.life ? distance(p, old) : 0;
  }).find(meters => meters > 0.7));
  return { botIds: before.map(p => p.id), movementMeters: moving };
}

async function swapPeer(a, b) {
  const previous = b.id;
  const { arenaId, arenaEpoch, roomId } = a.last;
  const startedAt = game.arenaStartedAt;
  const survivor = a.player();
  const snapshotIndex = a.snapshots.length;
  sockets.get(previous).destroy();
  const soloState = await until('remaining client sees the peer leave and solo bots fill in', () =>
    a.snapshots.slice(snapshotIndex).find(state => state.players.filter(p => p.bot).length === 2));
  await until('same page reconnects on current arena with a fresh ID', () => b.id !== previous && b.player());
  await peers(a, b);
  assert.deepEqual([b.last.arenaId, b.last.arenaEpoch, b.last.roomId], [arenaId, arenaEpoch, roomId]);
  assert.equal(game.arenaStartedAt, startedAt);
  assert.equal(a.player().life, survivor.life);
  assert.deepEqual(score(a.player()), score(survivor));
  assert.deepEqual(score(b.player()), [0, 0]);
  assert.ok(!a.player(previous));
  return { previous, replacement: b.id, arenaId, botIds: soloState.players.filter(p => p.bot).map(p => p.id) };
}

async function playFromTitle(client) {
  const previous = client.id;
  await client.page.locator('#start').click();
  await until('native Play joins with a fresh ID', () => client.id !== previous && client.player());
}

async function pickup(client, arena) {
  const { pad, start, x, z } = pickupApproach(arena);
  await until(`${arena.id}: ${pad.id} is available before approaching`, () =>
    client.last.pickups.find(p => p.id === pad.id).active, 15_000);
  setFixturePosition(game, client, start);
  await until('browser sees fixture next to the live pickup', () => distance(client.player(), start) < 0.1 &&
    Math.abs(client.player().y - start.y) < 0.1);
  const index = client.snapshots.length;
  const release = await holdStick(client, x, z);
  const picked = await until(`${arena.id}: real walk takes the weapon`, () => {
    return client.snapshots.slice(index).find(s => actor(s, client.id)?.weapon === pad.weapon &&
      !s.pickups.find(p => p.id === pad.id).active);
  }).catch(error => {
    summary.pickupFailure = { pad, start, track: client.snapshots.slice(index, index + 55).map(s => [s.tick,
      actor(s, client.id)?.x, actor(s, client.id)?.y, actor(s, client.id)?.z, actor(s, client.id)?.weapon,
      s.pickups.find(p => p.id === pad.id).active]) };
    throw error;
  });
  await release();
  assert.match(await client.page.locator('#weapon').innerText(), new RegExp(pad.weapon, 'i'));
  return { id: pad.id, weapon: pad.weapon, readyAt: picked.pickups.find(p => p.id === pad.id).readyAt };
}

async function positionFight(a, b, lane) {
  setFixturePosition(game, a, lane.shooter);
  setFixturePosition(game, b, lane.target);
  await until('both live browser actors see the fixture positions', () => distance(a.player(), lane.shooter) < 0.07 &&
    distance(b.player(), lane.target) < 0.07);
  await aimAtLane(a, lane.x, lane.z);
}

async function nativeKill(a, b) {
  const index = summary.verifiedKills.length;
  const live = b.player().life;
  const epoch = a.last.arenaEpoch;
  for (let shots = 0; shots < 8; shots++) {
    const ready = game.players.get(a.id).readyAt;
    await until('auth server ticks through previous shot cooldown', () => a.last.tick >= ready + 4);
    const count = a.inputs.length;
    await a.page.touchscreen.tap(195, 210);
    await until('native tap delivers fire pulse', () => a.inputs.slice(count).some(i => i.firePressed));
    const kill = await until('authoritative server fires or records kill', () => {
      const frag = summary.verifiedKills.slice(index).find(k => k.player === a.id && k.target === b.id);
      return frag || game.players.get(a.id).readyAt > ready;
    });
    if (kill !== true) return { ...kill, shots: shots + 1, epoch, victimLife: live };
  }
  assert.fail('native taps never killed the peer');
}

async function ordinaryKill(a, b, lane) {
  await positionFight(a, b, lane);
  const [kills] = score(a.player());
  const [, deaths] = score(b.player());
  await aimAtLane(b, lane.x, lane.z);
  const release = await holdStick(b, lane.x, lane.z);
  const inputStart = b.inputs.length;
  const snapshotStart = b.snapshots.length;
  const kill = await nativeKill(a, b);
  const firstSpawn = await until('same map: victim respawns in a new life', () => b.snapshots.slice(snapshotStart)
    .map(s => actor(s, b.id)).find(p => p?.life > kill.victimLife && p.hp === 100));
  const moved = await until('held original finger drives movement again after respawn', () => {
    const p = b.player();
    return p.life === firstSpawn.life && distance(firstSpawn, p) > 0.45 && p;
  });
  const after = b.inputs.slice(inputStart);
  assert.ok(after.some(i => i.life === firstSpawn.life && Math.hypot(i.x, i.z) > 0.3));
  assert.ok(after.every(i => !i.fire && !i.firePressed));
  const dead = b.snapshots.slice(snapshotStart).filter(s => actor(s, b.id)?.respawnAt);
  const deadPositions = new Set(dead.map(s => { const p = actor(s, b.id); return `${p.x}/${p.y}/${p.z}`; }));
  assert.equal(deadPositions.size, 1, 'held stick does not move authoritative dead body');
  await release();
  assert.equal(a.player().kills, kills + 1);
  assert.equal(b.player().deaths, deaths + 1);
  await until('HUD independently shows updated kills and deaths', async () =>
    (await a.page.locator('#kills').textContent()) === String(kills + 1) &&
    (await b.page.locator('#deaths').textContent()) === String(deaths + 1));
  return { ...kill, respawnLife: firstSpawn.life, deadSnapshots: dead.length, heldMovementMeters: distance(firstSpawn, moved) };
}

async function rotateAfterDeadline(a, b, lane) {
  await positionFight(a, b, lane);
  const before = a.last;
  const start = game.tick + 4;
  game.arenaStartedAt = start - ARENA_DURATION_TICKS;
  await until('arena stays current after five minutes with no kill', () => a.last.tick > start + 10);
  assert.equal(a.last.arenaEpoch, before.arenaEpoch);
  assert.equal(b.last.arenaEpoch, before.arenaEpoch);
  const kill = await nativeKill(a, b);
  assert.ok(kill.tick >= start);
  const epoch = before.arenaEpoch + 1;
  await until('both active sockets see the next epoch', () => a.last.arenaEpoch === epoch && b.last.arenaEpoch === epoch);
  assert.notEqual(a.last.arenaId, before.arenaId);
  assert.equal(a.last.arenaId, b.last.arenaId);
  const next = a.snapshots.find(s => s.arenaEpoch === epoch);
  assert.equal(next.tick, kill.tick);
  assert.equal(b.snapshots.find(s => s.arenaEpoch === epoch).tick, kill.tick);
  assert.equal(next.shots.length, 0);
  assert.equal(next.projectiles.length, 0);
  const inputAcks = await Promise.all([a, b].map(async c => {
    const p = actor(next, c.id), old = actor(before, c.id);
    assert.ok(p.life > old.life && p.ack >= old.ack);
    assert.deepEqual(score(p), c === a ? [old.kills + 1, old.deaths] : [old.kills, old.deaths + 1]);
    assert.equal(p.hp, 100);
    const ack = await until(`${c.name}: browser drives the new epoch without reconnect`, () => {
      const input = c.inputs.find(i => i.arenaEpoch === epoch && i.roomId === next.roomId && i.seq > p.ack);
      if (!input) return;
      return c.snapshots.find(s => s.arenaEpoch === epoch && actor(s, c.id)?.ack >= input.seq);
    }, 30_000);
    return { client: c.name, ticksAfterRotation: ack.tick - next.tick };
  }));
  return { armedAtTick: start, kill, nextEpoch: epoch, nextArena: a.last.arenaId, firstSnapshotTick: next.tick, inputAcks };
}

async function run() {
  const url = await origin();
  const [a, b] = await Promise.all([phone(url, 'attacker'), phone(url, 'peer')]);
  stage = 'first browser joins after ten simulated minutes with no players';
  advanceEmptyRoom();
  await a.go();
  const startedAt = game.arenaStartedAt;
  assert.ok(startedAt >= 2 * ARENA_DURATION_TICKS);
  assert.equal(a.last.arenaId, 'dispatch');
  assert.equal(a.last.arenaEpoch, 1);
  summary.initialSolo = { ...await solo(a), startedAt };
  if (!gameplayOnly) await pic(a, 'dispatch-solo');
  await b.go();
  await peers(a, b);
  assert.equal(game.arenaStartedAt, startedAt);
  assert.equal(b.last.arenaEpoch, 1);
  const visited = new Set();
  while (!visited.has(a.last.arenaId)) {
    const arena = arenaById(a.last.arenaId);
    visited.add(arena.id);
    stage = `${arena.id}: solo bots and peer admission`;
    let bots = summary.initialSolo;
    if (visited.size > 1) {
      await b.page.keyboard.press('Escape');
      bots = await solo(a);
      if (!gameplayOnly) await pic(a, `${arena.id}-solo`);
      await playFromTitle(b);
      await peers(a, b);
    }
    const record = { id: arena.id, bots, epoch: a.last.arenaEpoch, collisionBoxes: arena.boxes.length,
      spawnPoints: arena.spawns.length, navNodes: arena.navNodes.length, navLinks: arena.navNodes.reduce((n, p) => n + p.links.length, 0) / 2,
      pickupPads: arena.pads.map(p => p.id), actors: a.last.players.map(p => p.id) };
    summary.maps.push(record);
    if (!gameplayOnly) {
      stage = `${arena.id}: native screenshot and rendering load`;
      await pic(a, `${arena.id}-duel`);
      record.headlessSoftware = await measureDraws(a.page);
      stage = `${arena.id}: gameplay eye-level art views`;
      record.viewpoints = await captureViewpoints(game, arena, a, b, pic);
    }
    const ids = [a.id, b.id];
    stage = `${arena.id}: pickup, kill, score, held-stick respawn`;
    record.pickup = await pickup(b, arena);
    const lane = fightLane(arena);
    record.duel = await ordinaryKill(a, b, lane);
    assert.equal(a.last.arenaEpoch, record.epoch);
    assert.ok(record.duel.tick < game.arenaStartedAt + ARENA_DURATION_TICKS);
    stage = `${arena.id}: five-minute arm then next real kill`;
    record.rotation = await rotateAfterDeadline(a, b, lane);
    assert.deepEqual([a.id, b.id], ids, 'rotation does not reconnect either client');
    if (visited.size === 1) {
      stage = 'TCP cut, solo bots, rejoin current map';
      summary.reconnect = await swapPeer(a, b);
    }
  }
  assert.deepEqual([...visited].sort(), arenas.map(a => a.id).sort());
  assert.equal(summary.maps.length, 3);

  stage = 'last peer leaves, clock stays unset, first reconnect draws a fresh map';
  const last = a.last;
  await Promise.all([a.page.keyboard.press('Escape'), b.page.keyboard.press('Escape')]);
  await until('both playing sockets close', () => game.players.size === 0);
  const emptyAt = app.matches.tick;
  advanceEmptyRoom();
  await playFromTitle(b);
  assert.equal(b.last.arenaId, 'prism');
  assert.equal(b.last.arenaEpoch, last.arenaEpoch + 1);
  assert.ok(game.arenaStartedAt >= emptyAt + 2 * ARENA_DURATION_TICKS);
  assert.deepEqual(score(b.player()), [0, 0]);
  await solo(b);
  await playFromTitle(a);
  await peers(a, b);
  const early = await ordinaryKill(a, b, fightLane(arenaById('prism')));
  assert.equal(early.epoch, last.arenaEpoch + 1);
  assert.equal(a.last.arenaEpoch, early.epoch);
  assert.equal(selection.length, 0);
  summary.reopened = { startedAt: game.arenaStartedAt, early };
}

try {
  await mkdir(output, { recursive: true });
  if (!process.env.QA_DIST) execFileSync('npm', ['run', 'build', '--', '--outDir', dist, '--emptyOutDir'], { cwd: root, stdio: 'inherit' });
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  summary.head = git('rev-parse', 'HEAD');
  summary.sourceStatus = git('status', '--short');
  summary.dist = Object.fromEntries(await Promise.all((await readdir(dist, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile()).map(async entry => {
      const path = join(entry.parentPath, entry.name);
      return [path.slice(dist.length + 1), createHash('sha256').update(await readFile(path)).digest('hex')];
    })));
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: [
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--no-proxy-server',
  ] });
  const cdp = await browser.newBrowserCDPSession();
  summary.chromium = browser.version();
  summary.renderer = (await cdp.send('SystemInfo.getInfo')).gpu.auxAttributes?.glRenderer;
  await cdp.detach();
  await run();
  for (const c of clients) assert.deepEqual(c.errors, [], `${c.name}: no browser errors`);
  summary.pass = true;
} catch (error) {
  process.exitCode = 1;
  summary.failure = { stage, error: error.stack, clients: clients.map(c => ({ name: c.name, last: c.last, input: c.inputs.at(-1), closes: c.closes, errors: c.errors })) };
  console.error(stage, error);
  for (const c of clients) await pic(c, `failed-${c.name}`).catch(() => {});
} finally {
  await browser?.close();
  await app?.close();
  await writeFile(join(output, 'arena-native.json'), JSON.stringify(summary, null, 2));
  console.log(`${summary.pass ? 'PASS' : 'FAIL'} ${join(output, 'arena-native.json')}`);
}
