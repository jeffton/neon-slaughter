import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { build } from 'vite';
import { arenas } from '../shared/arena.js';
import { Game } from '../server/game.js';
import { createArcServer } from '../server/main.js';

const run = (command, ...args) => execFileSync(command, args, { encoding: 'utf8' }).trim();
const nets = JSON.parse(run('ip', '-j', 'link', 'show'));
assert.ok(process.env.IMPAIRED_HOST_NETNS);
assert.notEqual(await readlink('/proc/self/ns/net'), process.env.IMPAIRED_HOST_NETNS);
assert.deepEqual(nets.map(link => link.ifname), ['lo']);
run('ip', 'link', 'set', 'lo', 'up');

function observeRender() {
  const marker = 'renderer.render(scene, camera);';
  return {
    name: 'qa-impaired-link-render-observer',
    transform(source, id) {
      if (!id.endsWith('/client/main.js')) return;
      assert.equal(source.split(marker).length, 2);
      return source.replace(marker, `${marker}
        if (state) window.linkFrames.push([performance.now(), state.tick,
          [camera.position.x, camera.position.z],
          Array.from(avatars, ([id, avatar]) => [id, [avatar.position.x, avatar.position.z]])]);`);
    },
  };
}

function dist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function stats(values) {
  const ordered = [...values].sort((a, b) => a - b);
  const q = fraction => Number(ordered[Math.max(0, Math.ceil(ordered.length * fraction) - 1)].toFixed(2));
  return ordered.length ? { n: ordered.length, p50: q(.50), p95: q(.95), max: q(1) } : { n: 0 };
}

async function until(check, label) {
  const deadline = performance.now() + 7500;
  do {
    if (await check()) return;
    await sleep(30);
  } while (performance.now() < deadline);
  assert.fail(`Timed out waiting for ${label}`);
}

async function peer(browser, origin) {
  const context = await browser.newContext({ viewport: { width: 360, height: 240 } });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const peer = { id: null, sockets: 0, errors: [], states: [], inputs: [], pings: new Map(), rtt: [] };
  const latest = () => peer.states.at(-1);
  const local = () => latest()?.message.players.find(player => player.id === peer.id);
  await cdp.send('Network.enable');
  cdp.on('Network.webSocketCreated', ({ url }) => { if (new URL(url).pathname === '/socket') peer.sockets++; });
  cdp.on('Network.webSocketFrameReceived', ({ timestamp, response }) => {
    if (response.opcode !== 1) return;
    const message = JSON.parse(response.payloadData);
    if (message.t === 'hello') peer.id = message.id;
    if (message.t === 'state') peer.states.push({ timestamp, message, wire: response.payloadData });
    if (message.t === 'pong' && peer.pings.has(message.n)) {
      peer.rtt.push({ sent: peer.pings.get(message.n) * 1000, received: timestamp * 1000 });
    }
  });
  cdp.on('Network.webSocketFrameSent', ({ timestamp, response }) => {
    if (response.opcode !== 1) return;
    const message = JSON.parse(response.payloadData);
    if (message.t === 'input') peer.inputs.push(message);
    if (message.t === 'ping') peer.pings.set(message.n, timestamp);
  });
  page.on('pageerror', error => peer.errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') peer.errors.push(message.text()); });
  await page.addInitScript(() => {
    window.linkFrames = [];
    window.linkPad = {
      index: 0, id: 'QA pad', mapping: 'standard', connected: true, timestamp: 0,
      axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [window.linkPad] });
  });
  await page.goto(origin);
  await page.evaluate(() => { linkPad.buttons[9].pressed = true; });
  await until(local, 'gamepad entry and authoritative self state');
  await page.evaluate(() => { linkPad.buttons[9].pressed = false; });
  return Object.assign(peer, {
    page, latest, local,
    axis: value => page.evaluate(value => { linkPad.axes[0] = value; }, value),
    frames: () => page.evaluate(() => window.linkFrames),
  });
}

function gaps(states) {
  const intervals = states.slice(1).map(({ timestamp }, index) => (timestamp - states[index].timestamp) * 1000);
  return { ...stats(intervals), over100Ms: intervals.filter(ms => ms > 100).length,
    over200Ms: intervals.filter(ms => ms > 200).length };
}

const clock = () => Number(process.hrtime.bigint()) / 1e6;

function phaseRtt(peer, from, to) {
  return stats(peer.rtt.filter(({ sent, received }) => sent >= from && received <= to)
    .map(({ sent, received }) => received - sent));
}

function linkDelivery(segments, from, to) {
  const sequenceBase = segments[0][1];
  let frontier = 0;
  let previous;
  let hole;
  const pending = new Map();
  const gaps = [];
  const holes = [];
  for (const [time, sequence, size] of segments) {
    const start = (sequence - sequenceBase) >>> 0;
    const end = start + size;
    if (end <= frontier) continue;
    pending.set(start, Math.max(end, pending.get(start) ?? 0));
    const before = frontier;
    for (const [offset, stop] of [...pending].sort((a, b) => a[0] - b[0])) {
      if (offset > frontier) break;
      frontier = Math.max(frontier, stop);
      pending.delete(offset);
    }
    if (frontier > before) {
      if (previous >= from && time <= to) gaps.push(time - previous);
      previous = time;
    }
    if (pending.size && hole === undefined) hole = time;
    if (!pending.size && hole !== undefined) {
      if (hole >= from && time <= to) holes.push(time - hole);
      hole = undefined;
    }
  }
  return { contiguousPayloadGapMs: stats(gaps), headOfLineHoldMs: stats(holes) };
}

function consistency(a, b) {
  const byTick = new Map(b.map(state => [state.message.tick, state.wire]));
  const shared = a.filter(({ message }) => byTick.has(message.tick));
  assert.ok(shared.length >= 10, `only ${shared.length} paired snapshots`);
  for (const { message, wire } of shared) assert.equal(wire, byTick.get(message.tick), `tick ${message.tick}`);
  for (const states of [a, b]) {
    assert.ok(states.slice(1).every((state, i) => state.message.tick > states[i].message.tick));
  }
  return shared.length;
}

function tcpRetransmits() {
  return Number(run('nstat', '-asz', 'TcpRetransSegs').match(/TcpRetransSegs\s+(\d+)/)[1]);
}

async function exercise(a, b) {
  const from = a.local();
  const initialAuth = [from.x, from.z];
  const inputStart = a.inputs.length;
  const framesA = (await a.frames()).length;
  const framesB = (await b.frames()).length;
  await a.axis(0.65);
  await until(() => dist([a.local().x, a.local().z], initialAuth) > 3, 'server applies moving input');
  await a.axis(0);
  let stop;
  await until(() => {
    stop = a.inputs.slice(inputStart).find((input, index, inputs) => input.x === 0 && inputs[index - 1]?.x > 0);
    return stop && a.local().ack >= stop.seq && b.latest().message.players.find(p => p.id === a.id).ack >= stop.seq;
  }, 'both peers observe the authoritative stop acknowledgement');
  await sleep(600);
  const aFrames = (await a.frames()).slice(framesA);
  const bFrames = (await b.frames()).slice(framesB);
  const auth = [a.local().x, a.local().z];
  const remote = frame => frame[3].find(([id]) => id === a.id)?.[1];
  const localLead = Math.max(...aFrames.map(([, tick, camera]) => {
    const wire = a.states.find(state => state.message.tick === tick)?.message.players.find(p => p.id === a.id);
    return wire ? dist(camera, initialAuth) - dist([wire.x, wire.z], initialAuth) : 0;
  }));
  const remoteTravel = Math.max(...bFrames.filter(remote).map(frame => dist(remote(frame), initialAuth)));
  const finalErrors = [dist(aFrames.at(-1)[2], auth), dist(remote(bFrames.at(-1)), auth)];
  assert.ok(localLead > 0.02, `drawn local camera leads latest authoritative moving state: ${localLead} m`);
  assert.ok(remoteTravel > 2.5, 'the other browser renders the moving avatar');
  assert.ok(finalErrors.every(error => error < 0.1), `rendered local/remote poses did not settle: ${finalErrors}`);
  return { stopSeq: stop.seq, distance: dist(auth, initialAuth), localLead, remoteTravel, finalErrors,
    renderIntervalMs: [aFrames, bFrames].map(frames => stats(frames.slice(1).map(([time], i) => time - frames[i][0]))) };
}

const dir = await mkdtemp(join(tmpdir(), 'arcspool-impaired-'));
let browser, app, capture;
let captureExit;
try {
  await build({ plugins: [observeRender()], build: { outDir: dir, emptyOutDir: true } });
  app = createArcServer({ dist: dir, game: new Game({ bots: 0, arena: { ...arenas[0], spawns: [
    { x: -7, y: 0, z: 14.8, yaw: 0 }, { x: -7, y: 0, z: -14.8, yaw: 0 },
  ] } }) });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: [
    '--no-proxy-server', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  ] });
  const port = app.server.address().port;
  const origin = `http://127.0.0.1:${port}`;
  capture = spawn('python3', ['qa/impaired-link-capture.py', String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
  let trace = '';
  capture.stdout.setEncoding('utf8');
  capture.stdout.on('data', chunk => { trace += chunk; });
  captureExit = once(capture, 'close');
  await until(() => trace.startsWith('ready\n') || capture.exitCode !== null, 'private TCP capture starts');
  assert.ok(trace.startsWith('ready\n'), 'private TCP capture failed to start');
  const a = await peer(browser, origin);
  const b = await peer(browser, origin);
  assert.notEqual(a.id, b.id);
  const both = [a, b];
  await until(() => both.every(p => p.latest().message.players.length === 2), 'both players on both peers');
  const baselineStart = both.map(p => p.states.length);
  const baselineFrom = clock();
  await sleep(4500);
  const baselineTo = clock();
  const baseline = both.map((p, index) => ({ gapsMs: gaps(p.states.slice(baselineStart[index])),
    rttMs: phaseRtt(p, baselineFrom, baselineTo) }));
  const retransBefore = tcpRetransmits();
  const start = both.map(p => p.states.length);
  run('tc', 'qdisc', 'add', 'dev', 'lo', 'root', 'netem', 'delay', '45ms', '12ms', 'distribution', 'normal', 'loss', '2%', 'seed', '77');
  const impairedFrom = clock();
  const [moves, { stdout }] = await Promise.all([
    (async () => [await exercise(a, b), await exercise(b, a)])(),
    promisify(execFile)('ping', ['-n', '-i', '0.2', '-c', '40', '127.0.0.1']),
  ]);
  await sleep(4500);
  const impairedTo = clock();
  const impairedStates = both.map((p, i) => p.states.slice(start[i]));
  const impaired = both.map((p, i) => ({ gapsMs: gaps(impairedStates[i]), rttMs: phaseRtt(p, impairedFrom, impairedTo) }));
  const shared = consistency(...impairedStates);
  const retrans = tcpRetransmits() - retransBefore;
  const netem = JSON.parse(run('tc', '-s', '-j', 'qdisc', 'show', 'dev', 'lo'))[0];
  assert.ok(netem.drops > 0 && retrans > 0, 'kernel must report real drops and TCP retransmission');
  run('tc', 'qdisc', 'del', 'dev', 'lo', 'root');
  const recoveryStart = both.map(p => p.states.length);
  await sleep(2200);
  const recoveredStates = both.map((p, i) => p.states.slice(recoveryStart[i]));
  const recoveredCommon = consistency(...recoveredStates);
  for (const p of both) {
    assert.equal(p.sockets, 1, 'no replacement connection during or after the impairment');
    assert.deepEqual(p.errors, []);
  }
  capture.kill();
  assert.deepEqual(await captureExit, [0, null]);
  const { connections, captureDrops } = JSON.parse(trace.slice('ready\n'.length));
  assert.equal(captureDrops, 0, 'packet capture had no dropped samples');
  const streams = Object.values(connections);
  assert.equal(streams.length, 2, 'packet capture found both WebSocket upgrades');
  const tcpDelivery = streams.map(segments => ({ baseline: linkDelivery(segments, baselineFrom, baselineTo),
    impaired: linkDelivery(segments, impairedFrom, impairedTo) }));
  assert.ok(tcpDelivery.some(stream => stream.impaired.headOfLineHoldMs.n > 0), 'out-of-order packets held up contiguous TCP payload');
  console.log(JSON.stringify({ commit: run('git', 'rev-parse', 'HEAD'), chromium: browser.version(), baseline, impaired,
    netem, retrans, captureDrops, tcpDelivery, icmpSummary: stdout.trim().split('\n').slice(-2), shared, movements: moves,
    recoveredCommon, recoveredGapsMs: recoveredStates.map(gaps) }, null, 2));
} finally {
  if (capture && capture.exitCode === null) {
    capture.kill();
    await captureExit;
  }
  if (browser) await browser.close();
  if (app) await app.close();
  await rm(dir, { recursive: true, force: true });
}
