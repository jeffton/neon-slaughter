import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, readlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createArcServer } from '../server/main.js';
import { aimAtLane, fightLane, setFixturePosition } from './arena-fixtures.mjs';
import { distance, openClient, until } from './browser.mjs';
import { humans, score } from './match-wire.mjs';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const run = (command, ...args) => execFileSync(command, args, { encoding: 'utf8' }).trim();
const normalHost = '127.0.0.1';
const slowHost = '127.0.0.2';
const boardOf = client => client.page.locator('#scoreboard');
const normal = value => Number.isInteger(value) && value >= 0 && value <= 40;
const delayed = value => Number.isInteger(value) && value >= 130 && value <= 195;
const recovered = value => normal(value) && value <= 15;

async function isolate() {
  const host = process.env.SCOREBOARD_HOST_NETNS;
  assert.ok(host, 'launch via bash qa/scoreboard-ping-native.sh');
  const ns = await readlink('/proc/self/ns/net');
  assert.notEqual(ns, host);
  assert.deepEqual(JSON.parse(run('ip', '-j', 'link', 'show')).map(link => link.ifname), ['lo']);
  run('ip', 'link', 'set', 'lo', 'up');
  return ns;
}

function shapeLink(port) {
  run('tc', 'qdisc', 'add', 'dev', 'lo', 'root', 'handle', '1:', 'prio', 'bands', '3', 'priomap',
    ...Array(16).fill('0'));
  for (const [direction, addr, portMatch, delay] of [[2, 'dst', 'dport', 45], [3, 'src', 'sport', 95]]) {
    run('tc', 'qdisc', 'add', 'dev', 'lo', 'parent', `1:${direction}`, 'handle', `${direction}0:`, 'netem',
      'delay', `${delay}ms`);
    run('tc', 'filter', 'add', 'dev', 'lo', 'parent', '1:', 'protocol', 'ip', 'pref', String(direction),
      'u32', 'match', 'ip', addr, `${slowHost}/32`, 'match', 'ip', 'protocol', '6', '0xff',
      'match', 'ip', portMatch, String(port), '0xffff', 'flowid', `1:${direction}`);
  }
}

function readNetem() {
  const qdiscs = JSON.parse(run('tc', '-s', '-j', 'qdisc', 'show', 'dev', 'lo'));
  return ['20:', '30:'].map((handle, i) => {
    const { packets, bytes, drops, options } = qdiscs.find(qdisc => qdisc.handle === handle);
    assert.ok(packets > 0 && bytes > 0, `netem ${handle} carried actual TCP traffic`);
    assert.equal(drops, 0);
    return { direction: i === 0 ? 'client to server' : 'server to client',
      delayMs: Math.round(options.delay.delay * 1000), packets, bytes };
  });
}

async function prepare(browser, origin, name, viewport, mobile = false) {
  const client = await openClient(browser, origin, name, viewport, { mobile, direct: true });
  const session = await client.context.newCDPSession(client.page);
  await session.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await session.send('Network.enable');
  client.connections = [];
  session.on('Network.webSocketCreated', ({ url }) => {
    if (new URL(url).pathname === '/socket') client.connections.push(new URL(url).host);
  });
  await client.page.goto(origin);
  await client.page.locator('#player-name').fill(name);
  await until(`${name} preloads the game`, () => client.page.locator('#start').isEnabled(), 30_000);
  return client;
}

async function joinGame(client) {
  await client.page.bringToFront();
  await client.page.locator('#start').click();
  await until(`${client.name} plays through a real WebSocket`, () => client.id && client.player());
}

async function samePingSnapshot(a, b, label, pingCheck) {
  return until(label, () => {
    if (!a.last || !b.last) return;
    const recent = new Map(b.snapshots.slice(-15).map(frame => [frame.tick, frame]));
    for (const frame of a.snapshots.slice(-15).reverse()) {
      if (frame.roomId !== b.last.roomId || !recent.has(frame.tick)) continue;
      const playerPing = id => frame.players.find(player => player.id === id)?.pingMs;
      const values = [playerPing(a.id), playerPing(b.id)];
      if (!normal(values[0]) || !pingCheck(values[1]) || frame.players.length !== 2) continue;
      assert.deepEqual(frame, recent.get(frame.tick), 'both participants received the same authoritative frame');
      return { tick: frame.tick, pingsMs: Object.fromEntries([a, b].map((client, i) => [client.name, values[i]])) };
    }
  });
}

async function checkRows(client, label, players) {
  const board = boardOf(client);
  await board.waitFor({ state: 'visible' });
  assert.equal(await board.locator('thead th').nth(2).textContent(), 'PING');
  let view;
  try {
    return await until(`${client.name}: ${label}`, async () => {
      view = await board.evaluate(board => {
        function textFits(element) {
          const range = document.createRange();
          range.selectNodeContents(element);
          const { left, top, right, bottom, width, height } = range.getBoundingClientRect();
          if (!width || !height || left < 0 || top < 0 || right > innerWidth || bottom > innerHeight) return false;
          for (let ancestor = element; ancestor && ancestor !== board.parentElement; ancestor = ancestor.parentElement) {
            const box = ancestor.getBoundingClientRect();
            const style = getComputedStyle(ancestor);
            if ((ancestor === board || style.overflowX !== 'visible') && (left < box.left || right > box.right)) return false;
            if ((ancestor === board || style.overflowY !== 'visible') && (top < box.top || bottom > box.bottom)) return false;
          }
          return true;
        }
        return [...board.querySelectorAll('tr')].map(row => ({
          cells: [...row.cells].map(cell => cell.textContent),
          self: row.classList.contains('self'),
          pingVisible: row.cells[2] && textFits(row.cells[2]),
        }));
      });
      const [header, ...body] = view;
      if (body.length !== players.length) return;
      const rows = new Map(body.map(row => [row.cells[0], row]));
      if (!players.every(({ name, kd, ping }) => {
        const row = rows.get(name);
        return row?.cells.length === 3 && row.cells[1] === kd &&
          (typeof ping === 'function' ? /^\d+$/.test(row.cells[2]) && ping(Number(row.cells[2])) : row.cells[2] === ping);
      })) return;
      if (!client.snapshots.slice(-45).some(frame => frame.players.length === rows.size &&
        frame.players.every(player => rows.get(player.name)?.cells[2] === String(player.pingMs ?? '—')))) return;
      assert.deepEqual(body.filter(row => row.self).map(row => row.cells[0]), [client.name]);
      assert.ok([header, ...body].every(row => row.pingVisible), 'the PING label and values fit without clipping');
      return body.map(({ cells }) => cells);
    });
  } catch (error) {
    console.error(JSON.stringify({ client: client.name, label, rows: view, players: client.last.players }, null, 2));
    throw error;
  }
}

async function checkMobileLayout(client, orientation) {
  const view = await client.page.evaluate(({ orientation }) => {
    const rect = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
    return {
      coarse: matchMedia('(pointer: coarse)').matches,
      orientation: matchMedia(`(orientation: ${orientation})`).matches,
      width: innerWidth, height: innerHeight,
      board: rect('#scoreboard'), weapon: rect('#weapon'), score: rect('#score'),
    };
  }, { orientation });
  assert.ok(view.coarse && view.orientation, `the ${orientation} mobile layout is active`);
  const { board, score, weapon, width, height } = view;
  for (const [label, rect] of Object.entries({ board, score, weapon })) {
    assert.ok(rect.width && rect.height && rect.left >= 0 && rect.top >= 0 &&
      rect.right <= width && rect.bottom <= height, `${orientation} ${label} is within the viewport`);
  }
  const overlap = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  for (const [a, b] of [['board', 'weapon'], ['board', 'score'], ['weapon', 'score']]) {
    assert.ok(!overlap(view[a], view[b]), `${orientation} ${a} and ${b} overlap: ${JSON.stringify(view)}`);
  }
  return view;
}

async function playFight(app, mobile, desktop) {
  const game = app.matches.byPlayer.get(mobile.id);
  const lane = fightLane(game.arena);
  setFixturePosition(game, mobile, lane.shooter);
  setFixturePosition(game, desktop, lane.target);
  await until('both gameplay participants receive the fight fixture', () =>
    distance(mobile.player(), lane.shooter) < 0.06 && distance(desktop.player(), lane.target) < 0.06);
  await mobile.page.bringToFront();
  await aimAtLane(mobile, lane.x, lane.z);
  for (let i = 0; i < 8 && score(mobile)[0] === 0; i++) {
    const previous = game.players.get(mobile.id).readyAt;
    await until('authoritative shot cooldown', () => mobile.last.tick >= previous + 4);
    await mobile.page.touchscreen.tap(195, 210);
    await until('touch shot fired on server', () => game.players.get(mobile.id).readyAt > previous, 4_000);
    await until('browser received the shot tick', () => mobile.last.tick > game.players.get(mobile.id).readyAt - 10);
  }
  await until('native combat appears in both wire scores and gameplay HUDs', async () =>
    score(mobile)[0] === 1 && score(desktop)[1] === 1 &&
    await mobile.page.locator('#kills').textContent() === '1' && await desktop.page.locator('#deaths').textContent() === '1');
  return game;
}

async function buildHash(dist) {
  const hash = createHash('sha256');
  for (const file of (await readdir(dist, { recursive: true, withFileTypes: true }))
    .filter(file => file.isFile()).map(file => resolve(file.parentPath, file.name)).sort()) {
    hash.update(file.slice(dist.length)).update('\0').update(await readFile(file));
  }
  return hash.digest('hex');
}

const ns = await isolate();
const reportRoot = process.argv[2] ? resolve(process.argv[2]) : tmpdir();
await mkdir(reportRoot, { recursive: true });
const reportDir = await mkdtemp(join(reportRoot, 'scoreboard-ping-report-'));
const dist = resolve(process.env.SCOREBOARD_PING_DIST ?? 'dist');
const report = { revision: run('git', 'rev-parse', 'HEAD'), namespace: ns, reportDir };
let browser, app, stage = 'inspect build';
try {
  report.distSha256 = await buildHash(dist);
  app = createArcServer({ dist });
  app.server.listen(0, '0.0.0.0');
  await once(app.server, 'listening');
  const { port } = app.server.address();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: [
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-proxy-server',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  ] });
  report.chromium = browser.version();
  stage = 'preload';
  const desktop = await prepare(browser, `http://${normalHost}:${port}`, 'Copper Finch', { width: 960, height: 540 });
  const mobile = await prepare(browser, `http://${slowHost}:${port}`, 'Violet Flux', { width: 320, height: 640 }, true);
  stage = 'solo bots and desktop Tab';
  await joinGame(desktop);
  await until('solo desktop receives RTT and two bots', () =>
    normal(desktop.player()?.pingMs) && desktop.last.players.filter(player => player.bot).length === 2);
  assert.ok(desktop.last.players.filter(player => player.bot).every(player => !Object.hasOwn(player, 'pingMs')));
  await desktop.page.keyboard.press('Tab');
  report.solo = await checkRows(desktop, 'bots have no network measurement', desktop.last.players.map(player => ({
    name: player.name, kd: '0 / 0', ping: player.bot ? '—' : normal,
  })));

  stage = 'asymmetric kernel delay and join';
  shapeLink(port);
  await joinGame(mobile);
  report.impaired = await samePingSnapshot(desktop, mobile, 'both browsers see normal and netem RTT', delayed);
  assert.ok(desktop.snapshots.some(frame =>
    frame.players.some(player => player.id === mobile.id && !Object.hasOwn(player, 'pingMs'))),
  'the second player has no ping in authoritative frames before the first pong');
  assert.ok(mobile.snapshots.some(frame =>
    frame.players.some(player => player.id === mobile.id && !Object.hasOwn(player, 'pingMs'))),
  'the delayed participant also observes the unmeasured state');
  assert.deepEqual(humans(desktop.last).map(player => player.id).sort(), [desktop.id, mobile.id].sort());
  assert.equal(desktop.last.players.length, 2, 'bots leave when the second real participant joins');

  stage = 'live combat and three scoreboard controls';
  const room = await playFight(app, mobile, desktop);
  await mobile.page.locator('#score').tap();
  const players = [
    { name: desktop.name, kd: '0 / 1', ping: normal },
    { name: mobile.name, kd: '1 / 0', ping: delayed },
  ];
  report.rows = {};
  for (const client of [desktop, mobile]) {
    report.rows[client.name] = await checkRows(client, 'matched PING and K / D', players);
    const filename = client === mobile ? 'scoreboard-320x640.png' : 'scoreboard-960x540.png';
    await client.page.screenshot({ path: join(reportDir, filename) });
  }
  stage = 'coarse-pointer HUD geometry in both orientations';
  report.mobileLayout = { portrait: await checkMobileLayout(mobile, 'portrait') };
  await mobile.page.setViewportSize({ width: 640, height: 320 });
  await checkRows(mobile, 'landscape retains both PING values', players);
  report.mobileLayout.landscape = await checkMobileLayout(mobile, 'landscape');
  await mobile.page.screenshot({ path: join(reportDir, 'scoreboard-640x320.png') });
  await mobile.page.setViewportSize({ width: 320, height: 640 });

  stage = 'touch, gamepad and Tab reopen without firing';
  const inputStart = mobile.inputs.length;
  const readyAt = room.players.get(mobile.id).readyAt;
  await mobile.page.locator('#score').tap();
  await boardOf(mobile).waitFor({ state: 'hidden' });
  await mobile.pad(undefined, { 8: 1 });
  await boardOf(mobile).waitFor({ state: 'visible' });
  await mobile.pad();
  await checkRows(mobile, 'gamepad reopened the same board', players);
  await desktop.page.keyboard.press('Tab');
  await boardOf(desktop).waitFor({ state: 'hidden' });
  await desktop.page.keyboard.press('Tab');
  await checkRows(desktop, 'Tab reopened the same board', players);
  const tick = mobile.last.tick;
  await until('scoreboard inputs did not stall the game', () => mobile.last.tick > tick + 8);
  assert.ok(mobile.inputs.slice(inputStart).every(input => !input.fire && !input.firePressed));
  assert.equal(room.players.get(mobile.id).readyAt, readyAt);

  stage = 'remove network delay on the same sockets';
  report.netem = readNetem();
  run('tc', 'qdisc', 'del', 'dev', 'lo', 'root');
  report.recovered = await samePingSnapshot(desktop, mobile, 'both live sockets return to loopback RTT', recovered);
  report.sockets = {};
  for (const [client, host] of [[desktop, normalHost], [mobile, slowHost]]) {
    assert.deepEqual(client.connections, [`${host}:${port}`], 'a single direct WebSocket per browser context');
    assert.deepEqual(client.errors, []);
    report.sockets[client.name] = client.connections;
    report.rows[`${client.name} recovered`] = await checkRows(client, 'both PING values update without reopening',
      players.map(({ name, kd }) => ({ name, kd, ping: recovered })));
  }

  stage = 'departure and bots return';
  await mobile.context.close();
  await until('departed player removed and two bots restored', () => desktop.last.players.length === 3 &&
    !desktop.player(mobile.id) && desktop.last.players.filter(player => player.bot).length === 2);
  assert.ok(desktop.last.players.filter(player => player.bot).every(player => !Object.hasOwn(player, 'pingMs')));
  report.afterDeparture = await checkRows(desktop, 'removed participant does not leave a stale PING row',
    desktop.last.players.map(player => ({ name: player.name, kd: player.bot ? '0 / 0' : '0 / 1',
      ping: player.bot ? '—' : normal })));
  await writeFile(join(reportDir, 'receipt.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  const failure = JSON.stringify({ ...report, stage, error: error.message }, null, 2);
  await writeFile(join(reportDir, 'failure.json'), failure + '\n');
  console.error(failure);
  throw error;
} finally {
  await browser?.close();
  await app?.close();
}
