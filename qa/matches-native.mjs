import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { build } from 'vite';
import { ARENA_DURATION_TICKS } from '../server/game.js';
import { createArcServer } from '../server/main.js';
import { aimAtLane, fightLane, holdStick, setFixturePosition } from './arena-fixtures.mjs';
import { distance, openClient, until } from './browser.mjs';
import { checkFrames, humans, legacyAdmission, member, openPeer, score, settle } from './match-wire.mjs';

const seats = 8;
const peers = [];
const departed = [];
const viewport = { width: 390, height: 640 };
const dist = await mkdtemp(join(tmpdir(), 'neon-matches-'));
const report = { revision: run('git', 'rev-parse', 'HEAD'), groups: [] };
let browser, app, origin;
let stage = 'build';

function run(command, ...args) {
  return execFileSync(command, args, { encoding: 'utf8' }).trim();
}

async function isolatedLink() {
  const host = process.env.MATCHES_HOST_NETNS;
  if (!host) return;
  assert.notEqual(await readlink('/proc/self/ns/net'), host);
  assert.deepEqual(JSON.parse(run('ip', '-j', 'link', 'show')).map(link => link.ifname), ['lo']);
  run('ip', 'link', 'set', 'lo', 'up');
}

function impairLink() {
  if (!process.env.MATCHES_HOST_NETNS) return;
  run('tc', 'qdisc', 'add', 'dev', 'lo', 'root', 'netem', 'delay', '45ms', '12ms', 'loss', '2%');
  report.link = 'Linux netem, 45±12 ms / 2% packet loss per direction, loopback only';
}

async function phone(name, cold = false) {
  const client = await openClient(browser, origin, name, viewport, { mobile: true, direct: true });
  const session = await client.context.newCDPSession(client.page);
  await session.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await session.detach();
  if (cold) {
    const art = Promise.withResolvers();
    await client.page.route('**/assets/*.glb', async route => {
      await art.promise;
      await route.continue();
    });
    try {
      await Promise.all([
        client.page.waitForRequest('**/assets/*.glb'),
        client.page.goto(origin, { waitUntil: 'commit' }),
      ]);
      const input = client.page.locator('#player-name');
      await input.fill(name);
      assert.ok(await client.page.locator('#start').isDisabled(), 'name editable while fighter models load');
      client.typedWhileLoading = true;
    } finally { art.resolve(); }
  } else await client.page.goto(origin);
  peers.push(client);
  return client;
}

async function joinPhone(client) {
  const start = client.page.locator('#start');
  await until(`${client.name}: Play finishes loading`, () => start.isEnabled(), 25000);
  if (client.typedWhileLoading) assert.equal(await client.page.locator('#player-name').inputValue(), client.name);
  else await client.page.locator('#player-name').fill(client.name);
  await start.click();
  await until(`${client.name} joins via visible Play`, () => member(client));
}

async function joinWire(name) {
  const peer = await openPeer(origin, name);
  peers.push(peer);
  await until(`${name} joins`, () => member(peer));
  return peer;
}

async function leave(peer, hard = false) {
  peers.splice(peers.indexOf(peer), 1);
  departed.push(peer);
  if (peer.socket) await peer.close(hard);
  else await peer.context.close();
}

async function groups(label, predicate) {
  const result = await settle(label, peers, predicate);
  for (const group of result) for (const observer of group) for (const peer of group) {
    assert.equal(member(observer, peer.id).name, peer.name, `display name visible to ${observer.name}`);
  }
  report.groups.push({ label, counts: result.map(group => group.length) });
  return result;
}

const sizes = (...expected) => groups => groups.map(group => group.length).join() === expected.join();
const room = peer => app.matches.byPlayer.get(peer.id);

async function nativeFight(a, b) {
  const game = room(a);
  const lane = fightLane(game.arena);
  setFixturePosition(game, a, lane.shooter);
  setFixturePosition(game, b, lane.target);
  await until('native players received same authoritative fight fixture', () =>
    distance(member(a), lane.shooter) < 0.06 && distance(member(b), lane.target) < 0.06);
  await aimAtLane(a, lane.x, lane.z);
  for (let i = 0; i < 8 && score(a)[0] === 0; i++) {
    const previousReady = game.players.get(a.id).readyAt;
    await until('authoritative shot cooldown', () => a.last.tick >= previousReady + 4);
    await a.page.touchscreen.tap(195, 210);
    await until('touch shot fired on server', () => game.players.get(a.id).readyAt > previousReady, 4000);
    await until('native player observed the shot', () => a.last.tick > game.players.get(a.id).readyAt - 10);
  }
  await until('native combat replicated and rendered on both HUDs', async () =>
    score(a)[0] === 1 && score(b)[1] === 1 && await a.page.locator('#kills').textContent() === '1' &&
    await b.page.locator('#deaths').textContent() === '1');
}

async function checkScoreboard(a, b) {
  const start = a.inputs.length;
  const readyAt = room(a).players.get(a.id).readyAt;
  const board = a.page.locator('#scoreboard');
  await a.page.locator('#score').tap();
  await board.waitFor({ state: 'visible' });
  assert.deepEqual(await board.locator('thead th').allTextContents(), ['PLAYER', 'K / D', 'PING']);
  const rows = await board.locator('tbody tr').evaluateAll(rows => rows.map(row =>
    Array.from(row.cells).slice(0, 2).map(cell => cell.textContent)));
  assert.deepEqual(rows.sort(), [[a.name, '1 / 0'], [b.name, '0 / 1']].sort());
  assert.equal(await board.locator('.self td:first-child').textContent(), a.name);
  await a.page.locator('#score').tap();
  await board.waitFor({ state: 'hidden' });
  await a.pad(undefined, { 8: 1 });
  await board.waitFor({ state: 'visible' });
  await a.pad();
  await a.page.keyboard.press('Tab');
  await board.waitFor({ state: 'hidden' });
  const tick = a.last.tick;
  await until('browser observes authoritative ticks after scoreboard inputs', () => a.last.tick > tick + 8);
  assert.ok(a.inputs.slice(start).every(input => !input.fire && !input.firePressed), 'scoreboard interactions never fire');
  assert.equal(room(a).players.get(a.id).readyAt, readyAt);
}

function command(peer, fields = {}) {
  const current = member(peer);
  return { t: 'input', yaw: current.yaw, pitch: current.pitch, x: 0, z: 0, jump: false, fire: false,
    life: current.life, arenaEpoch: peer.last.arenaEpoch, seq: current.ack + 1, roomId: peer.last.roomId, ...fields };
}

async function inputAfterMove(peer, previous) {
  const input = command(peer);
  const initialAck = input.seq - 1;
  const tick = peer.last.tick;
  peer.send({ ...input, roomId: previous, seq: input.seq + 1000, fire: true, jump: true });
  assert.ok(input.life > 0, 'a migration advances the player life');
  peer.send({ ...input, life: input.life - 1, seq: input.seq + 1001, fire: true, jump: true });
  await until('snapshot after sending stale room input', () => peer.last.tick > tick + 15);
  assert.equal(member(peer).ack, initialAck, 'old room and old life commands cannot advance input ack');
  peer.send(input);
  await until('current room input acknowledged after rejected stale packet', () => member(peer).ack === input.seq);
}

async function fixtureKill(killer, victim) {
  const game = room(killer);
  assert.equal(game, room(victim));
  await until('merge witness victim is alive', () => !game.players.get(victim.id).respawnAt);
  assert.ok(game.damage(game.players.get(victim.id), 100, killer.id));
}

async function mergeAfterLeave(large, small) {
  const survivor = large[0];
  const donorRoom = small[0].last.roomId;
  const disconnect = small.find(peer => peer.socket);
  await leave(disconnect, true);
  const [, donor] = await groups('departure at eight starts a drain, without teleporting anyone', sizes(5, 3));
  const victim = donor.find(peer => peer.socket);
  const killer = donor.find(peer => peer !== victim);
  const beforeCancelKill = member(victim).life;
  const lateJoin = await joinWire(disconnect.name);
  await groups('ninth admission cancels pending drain', sizes(5, 4));
  assert.deepEqual(score(lateJoin), [0, 0]);
  assert.notEqual(lateJoin.id, disconnect.id);
  await fixtureKill(killer, victim);
  await until('witness sees donor death after drain cancels', () => member(killer, victim.id)?.respawnAt);
  await groups('death after ninth admission does not migrate victim', sizes(5, 4));
  assert.equal(victim.last.roomId, donorRoom);
  await until('victim completes respawn before re-opening a drain', () => member(victim).life > beforeCancelKill);
  await leave(lateJoin);
  await groups('second departure starts a fresh drain', sizes(5, 3));
  const victimKD = score(victim);
  await fixtureKill(killer, victim);
  const [expanded, pair] = await groups('donor death transfers one player, leaving a pair', sizes(6, 2));
  assert.ok(expanded.includes(victim));
  assert.equal(pair[0].last.roomId, donorRoom);
  assert.deepEqual(score(victim), [victimKD[0], victimKD[1] + 1]);
  const pairKD = pair.map(peer => score(peer));
  const pairLook = pair.map(peer => member(peer).look);
  await fixtureKill(pair[0], pair[1]);
  const [merged] = await groups('next donor death transfers final pair together', sizes(8));
  assert.ok(merged.every(peer => peer.last.roomId === survivor.last.roomId));
  assert.deepEqual(score(pair[0]), [pairKD[0][0] + 1, pairKD[0][1]]);
  assert.deepEqual(score(pair[1]), [pairKD[1][0], pairKD[1][1] + 1]);
  assert.deepEqual(pair.map(peer => member(peer).look), pairLook);
  assert.ok(pair.every(peer => !(peer.frames ?? peer.snapshots).some(frame =>
    frame.roomId === donorRoom && humans(frame).length === 1)), 'no singleton donor match during transfer');
  return disconnect.name;
}

async function playAtCapacity() {
  const traffic = peers.filter(peer => peer.socket);
  for (let i = 0; i < 6; i++) {
    const wave = traffic.map(peer => [peer, command(peer, { x: i % 2 === 0 ? 0.75 : -0.75 })]);
    for (const [peer, input] of wave) peer.send(input);
    await until('all 18 active wire players acknowledged same wave across matches', () =>
      wave.every(([peer, input]) => member(peer).ack === input.seq), 15000);
  }
  report.simultaneousWireInputAcks = traffic.length * 6;
}

async function rotateOnly(source, other) {
  const [killer, victim] = source;
  const killed = room(killer);
  const old = killer.last.arenaId;
  const witness = other.map(peer => [peer, peer.last.arenaId, peer.last.arenaEpoch, member(peer).life, score(peer)]);
  const before = [score(killer)[0], score(victim)[1]];
  killed.arenaStartedAt = killed.tick - ARENA_DURATION_TICKS;
  assert.ok(killed.damage(killed.players.get(victim.id), 100, killer.id));
  await until('only the seeded room changes map after the next death', () =>
    source.every(peer => peer.last.arenaId !== old && member(peer)?.hp === 100));
  assert.deepEqual([score(killer)[0], score(victim)[1]], before.map(value => value + 1));
  const rotationTick = killer.last.tick;
  await until('comparison match sees fresh snapshots across rotation', () => other.every(peer => peer.last.tick >= rotationTick));
  for (const [peer, arena, epoch, life, kd] of witness) {
    assert.equal(peer.last.arenaId, arena);
    assert.equal(peer.last.arenaEpoch, epoch);
    assert.equal(member(peer).life, life);
    assert.deepEqual(score(peer), kd);
  }
}

try {
  await isolatedLink();
  await build({ build: { outDir: dist, emptyOutDir: true } });
  app = createArcServer({ dist });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  origin = `http://127.0.0.1:${app.server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: [
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--no-proxy-server',
  ] });
  const [a, b] = await Promise.all([phone('Copper Finch', true), phone('Violet Flux')]);
  impairLink();
  stage = 'native names and score';
  await joinPhone(a);
  await until('solo player sees two bots', () => a.last.players.filter(player => player.bot).length === 2);
  await joinPhone(b);
  await groups('two browser players (solo bots removed)', sizes(2));
  const multiplayerTick = Math.min(a.last.tick, b.last.tick);
  await nativeFight(a, b);
  await checkScoreboard(a, b);

  stage = 'split at ninth admission';
  for (let i = 1; i <= 6; i++) await joinWire(`Runner ${i}`);
  await groups('hard eight-seat single room', sizes(8));
  const original = a.last.roomId;
  const retained = peers.map(peer => [peer, peer.id, score(peer), member(peer).look]);
  const preLegacy = a.last.tick;
  assert.equal(await legacyAdmission(origin), 426, 'unsupported clients rejected before match admission');
  await until('no ninth admission after legacy attempt', () => peers.every(peer => peer.last.tick > preLegacy + 8 &&
    peer.last.roomId === original && humans(peer.last).length === seats));
  await joinWire('Runner 7');
  const [large, small] = await groups('ninth admission splits five and four', sizes(5, 4));
  assert.ok(large.every(peer => peer.last.roomId === original), 'five humans stay in the original match');
  assert.equal(small.filter(peer => retained.some(([existing]) => existing === peer)).length, 3);
  for (const [peer, id, kd, look] of retained) {
    assert.equal(peer.id, id);
    assert.deepEqual(score(peer), kd);
    assert.ok(Number.isInteger(look) && look >= 0, 'fighters have an assigned look');
    assert.equal(member(peer).look, look);
  }
  const moved = small.find(peer => peer.socket && retained.some(([prior]) => prior === peer));
  await inputAfterMove(moved, original);
  const browserMover = [a, b].find(peer => peer.last.roomId !== original);
  assert.ok(browserMover, 'at least one browser went through a real migration');
  await browserMover.page.locator('#score').tap();
  const board = browserMover.page.locator('#scoreboard');
  await until('migrated native scoreboard contains only new opponents', async () => {
    const names = await board.locator('tbody td:first-child').allTextContents();
    return await board.isVisible() && names.sort().join() === small.map(peer => peer.name).sort().join();
  });
  await browserMover.page.locator('#score').tap();
  const lane = fightLane(room(browserMover).arena);
  setFixturePosition(room(browserMover), browserMover, lane.shooter);
  await until('migration witness reaches a clear movement lane', () => distance(member(browserMover), lane.shooter) < 0.06);
  const start = browserMover.inputs.length;
  const movement = await holdStick(browserMover, lane.x, lane.z);
  try {
    await until('browser movement acknowledged and applied in new room', () => {
      const command = browserMover.inputs.slice(start).find(input => input.roomId === browserMover.last.roomId &&
        Math.hypot(input.x, input.z) > 0.3);
      const local = member(browserMover);
      return command && local.ack >= command.seq && distance(local, lane.shooter) > 0.25;
    });
  } finally { await movement(); }

  stage = 'independent map clocks and combat state';
  await rotateOnly(large, small);

  stage = 'death-bound merge';
  const returningName = await mergeAfterLeave(large, small);
  stage = 'high population and churn';
  await joinWire(returningName);
  await groups('fresh admission splits merged room again', sizes(5, 4));
  for (let i = 8; i <= 14; i++) await joinWire(`Runner ${i}`);
  await groups('sixteen peers fill two matches', sizes(8, 8));
  await joinWire('Runner 15');
  await groups('seventeenth admission seeds two players in new match', sizes(8, 7, 2));
  for (let i = 16; i <= 18; i++) await joinWire(`Runner ${i}`);
  const filled = await groups('twenty concurrent peers in at least three matches', rooms => rooms.length >= 3);
  await playAtCapacity();
  const exiting = peers.at(-1);
  const teammate = filled.find(group => group.includes(exiting)).find(peer => peer !== exiting);
  await fixtureKill(exiting, teammate);
  await until('the soon-departing player has a nonzero score', () => score(exiting)[0] === 1);
  await Promise.all(peers.filter(peer => peer.socket).slice(-5).map(peer => leave(peer, true)));
  await groups('simultaneous hard transport loss removes five peers', rooms => rooms.length >= 2);
  await joinWire('Runner 18');
  await groups('fresh session after hard transport loss', rooms => rooms.length >= 2);
  const latest = peers.at(-1);
  const old = departed.find(peer => peer.name === latest.name);
  assert.notEqual(latest.id, old.id);
  assert.deepEqual(score(latest), [0, 0]);
  checkFrames([...peers, ...departed], seats, multiplayerTick);
  for (const peer of [a, b]) assert.deepEqual(peer.errors, []);
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(JSON.stringify({ ...report, stage, peers: peers.map(p => [p.name, p.last?.roomId,
    humans(p.last).map(actor => actor.name), p.errors]) }, null, 2));
  throw error;
} finally {
  await Promise.all([...peers.filter(peer => peer.socket).map(peer => peer.close(true)), browser?.close()]);
  await app?.close();
  await rm(dist, { recursive: true, force: true });
}
