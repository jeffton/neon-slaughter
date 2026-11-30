import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { setInterval, setTimeout as delay } from 'node:timers/promises';
import { WebSocket, WebSocketServer } from 'ws';
import { createInput } from '../client/input.js';
import { createNetwork } from '../client/network.js';
import { ARENA_DURATION_TICKS, Game } from '../server/game.js';
import { createArcServer } from '../server/main.js';
import { DT } from '../shared/motion.js';
import { DEATH_TICKS } from '../shared/death.js';
import { WEBSOCKET_PROTOCOL_VERSION } from '../shared/protocol.js';

const neutral = { yaw: 0, pitch: 0, x: 0, z: 0, fire: false, jump: false };

async function until(get, description, timeout = 5000) {
  for (let deadline = performance.now() + timeout; performance.now() < deadline;) {
    const value = get();
    if (value) return value;
    await delay(10);
  }
  assert.fail(description);
}

async function listen(t, game, transport) {
  const app = createArcServer({ game, transport });
  t.after(() => app.close());
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  return `ws://127.0.0.1:${app.server.address().port}/socket?v=${WEBSOCKET_PROTOCOL_VERSION}`;
}

async function connect(t, endpoint, { pings } = {}) {
  const socket = new WebSocket(endpoint, { autoPong: !pings });
  if (pings) socket.on('ping', token => pings.push(token));
  t.after(() => socket.terminate());
  let id;
  let state;
  let seq = 0;
  const firstStates = new Map();
  socket.on('message', (bytes) => {
    const message = JSON.parse(bytes);
    if (message.t === 'hello') id = message.id;
    if (message.t === 'state') {
      state = message;
      if (!firstStates.has(state.arenaEpoch)) firstStates.set(state.arenaEpoch, state);
    }
  });
  await until(() => state && id, 'peer receives hello and initial state');
  return {
    socket,
    firstStates,
    get id() { return id; },
    get state() { return state; },
    get player() { return state.players.find((player) => player.id === id); },
    send(input) {
      socket.send(JSON.stringify({ t: 'input', seq: ++seq, life: this.player.life, roomId: state.roomId, arenaEpoch: state.arenaEpoch, ...neutral, ...input }));
      return seq;
    },
  };
}

async function drive(peer, ticks, getInput) {
  const clock = setInterval(1000 * DT);
  for (let i = 0; i < ticks; i++) {
    await clock.next();
    peer.send(getInput());
  }
  await clock.return();
  peer.send(neutral);
}

function box(x, y, z, w, h, d) {
  return { x, y, z, w, h, d, mat: 'steel' };
}

function aim(a, b) {
  return Math.atan2(a.x - b.x, a.z - b.z);
}

function playerIn(state, id) {
  return state.players.find((player) => player.id === id);
}

test('AFK clock ignores neutral traffic, tiny wrapped jitter, dead inputs and spawn snaps', async (t) => {
  let now = 0;
  const yaw = Math.PI - 0.001;
  const arena = {
    id: 'dispatch',
    boxes: [box(0, -0.5, 0, 30, 1, 30)],
    spawns: [{ x: 0, y: 0, z: 0, yaw }, { x: 8, y: 0, z: 0, yaw: 1 }],
    pads: [], navNodes: [],
  };
  const game = new Game({ arena });
  const endpoint = await listen(t, game, { now: () => now });
  const idle = await connect(t, endpoint);
  const live = await connect(t, endpoint);
  const closed = once(idle.socket, 'close');
  now = 59_999;
  idle.socket.send(JSON.stringify({ t: 'ping', n: 5 }));
  idle.send({ seq: 0, x: 1 });
  for (const jitter of [-0.002, 0.002, -0.002, 0.002, -0.002]) {
    const seq = idle.send({ yaw: jitter > 0 ? -Math.PI + 0.001 : yaw + jitter, x: 0.06, z: -0.05 });
    await until(() => idle.player.ack === seq, 'idle jitter commands accepted');
  }
  const moving = live.send({ yaw: live.player.yaw, x: 1 });
  await until(() => live.player.ack === moving, 'other peer still active');
  const oldLife = idle.player.life;
  game.damage(game.players.get(idle.id), 100);
  await until(() => idle.player.respawnAt, 'idle player dead');
  idle.send({ yaw: 0, x: 1, jump: true, fire: true });
  await until(() => idle.player.life !== oldLife, 'idle player respawned');
  const spawn = idle.send({ yaw: idle.player.yaw, pitch: idle.player.pitch });
  await until(() => idle.player.ack === spawn, 'neutral spawn pose accepted');
  idle.send({ life: oldLife, x: 1, jump: true, fire: true });
  const still = idle.send({ yaw: idle.player.yaw, pitch: idle.player.pitch });
  await until(() => idle.player.ack === still, 'stale command passed by a fresh neutral packet');
  now = 60_000;
  const [code, reason] = await closed;
  assert.deepEqual([code, reason.toString()], [4001, 'Inactive']);
  const solo = await until(() => live.state.players.length === 3 && !playerIn(live.state, idle.id) && live.state,
    'expired peer leaves and two solo bots return');
  assert.equal(solo.players.filter(p => p.bot).length, 2);
});

test('fresh blocked walking, sustained fire, jump and aim renew the idle deadline', async (t) => {
  let now = 0;
  const arena = {
    id: 'dispatch',
    boxes: [box(0, -0.5, 0, 30, 1, 30), box(0.82, 1.5, 0, 1, 3, 3)],
    spawns: [{ x: 0, y: 0, z: 0, yaw: 0 }], pads: [], navNodes: [],
  };
  const game = new Game({ bots: 0, arena });
  const endpoint = await listen(t, game, { now: () => now });
  const peer = await connect(t, endpoint);
  const yaw = peer.player.yaw;
  for (const activity of [{ x: 1 }, { x: 1 }, { fire: true }, { fire: true }, { jump: true }, { yaw: yaw + 0.025 }]) {
    now += 59_999;
    const seq = peer.send({ yaw, ...activity });
    await until(() => peer.player.ack === seq, 'fresh activity accepted just before deadline');
    if (activity.x) assert.equal(peer.player.x, 0, 'wall blocks displacement');
  }
  const closed = once(peer.socket, 'close');
  now += 60_000;
  const [code] = await closed;
  assert.equal(code, 4001);
});

test('client stops reconnecting on inactivity and explicit rejoin starts a new session', async (t) => {
  let now = 0;
  const game = new Game({ bots: 0 });
  const endpoint = await listen(t, game, { now: () => now });
  const statuses = [];
  const client = createNetwork({ url: endpoint, onStatus: status => statuses.push(status) });
  t.after(() => client.close());
  const oldId = await until(() => client.sample() && client.id, 'initial session');
  now = 60_000;
  await until(() => statuses.includes('inactive'), 'inactivity is terminal');
  await delay(325);
  assert.deepEqual(statuses, ['connecting', 'connected', 'inactive']);
  assert.equal(client.sample(), null);
  assert.equal(game.players.size, 0);
  const rejoined = createNetwork({ url: endpoint });
  t.after(() => rejoined.close());
  const newId = await until(() => rejoined.sample() && rejoined.id, 'fresh session');
  assert.notEqual(oldId, newId);
  assert.ok(rejoined.sample().shots.every(shot => shot.player !== newId));
});

test('a join arriving exactly as the last peer expires starts a new map and clock', async (t) => {
  let now = 0;
  const draws = [0, 0.99];
  const game = new Game({ random: () => draws.shift() });
  const app = createArcServer({ game, transport: { now: () => now } });
  t.after(() => app.close());
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const endpoint = `ws://127.0.0.1:${app.server.address().port}/socket?v=${WEBSOCKET_PROTOCOL_VERSION}`;
  const previous = await connect(t, endpoint);
  const expired = once(previous.socket, 'close');
  app.matches.tick += ARENA_DURATION_TICKS;
  game.tick = app.matches.tick;
  let joinedAt;
  app.server.prependOnceListener('upgrade', () => {
    now = 60_000;
    joinedAt = game.tick;
  });
  const fresh = await connect(t, endpoint);
  assert.equal((await expired)[0], 4001);
  assert.equal(fresh.state.arenaId, 'prism');
  assert.equal(fresh.state.arenaEpoch, previous.state.arenaEpoch + 1);
  assert.equal(game.arenaStartedAt, joinedAt);
  assert.ok(!playerIn(fresh.state, previous.id));
  assert.equal(fresh.state.players.filter(p => p.bot).length, 2);
  assert.deepEqual([fresh.player.kills, fresh.player.deaths], [0, 0]);
});

test('an admission sweeps simultaneous expirations as one roster change', async (t) => {
  let now = 0;
  const app = createArcServer({ transport: { now: () => now } });
  t.after(() => app.close());
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const endpoint = `ws://127.0.0.1:${app.server.address().port}/socket?v=${WEBSOCKET_PROTOCOL_VERSION}`;
  const [a, b] = await Promise.all([connect(t, endpoint), connect(t, endpoint)]);
  const expired = [a, b].map(peer => once(peer.socket, 'close'));
  const sweep = t.mock.method(app.matches, 'leaveMany');
  app.server.prependOnceListener('upgrade', () => { now = 60_000; });
  const fresh = await connect(t, endpoint);
  assert.deepEqual((await Promise.all(expired)).map(([code]) => code), [4001, 4001]);
  assert.equal(sweep.mock.callCount(), 1);
  assert.deepEqual(new Set(sweep.mock.calls[0].arguments[0]), new Set([a.id, b.id]));
  assert.deepEqual([...app.matches.byPlayer.keys()], [fresh.id]);
});

test('watchdog gives a queued AFK close priority but reconnects when no close arrives', async (t) => {
  let watchdog;
  let ws;
  let now = 0;
  class FakeSocket extends EventTarget {
    constructor() {
      super();
      ws = this;
    }
    close(code) { this.closing = code; }
  }
  t.mock.method(globalThis, 'setInterval', fn => { watchdog = fn; });
  t.mock.method(performance, 'now', () => now);
  t.mock.property(globalThis, 'WebSocket', FakeSocket);
  const statuses = [];
  const connectClient = () => {
    const client = createNetwork({ url: 'ws://fixture', onStatus: status => statuses.push(status) });
    t.after(() => client.close());
  };
  connectClient();
  now = 60_000;
  watchdog();
  assert.equal(ws.closing, 4000);
  ws.dispatchEvent(new CloseEvent('close', { code: 4001 }));
  assert.deepEqual(statuses, ['connecting', 'inactive']);

  connectClient();
  now += 5000;
  watchdog();
  assert.equal(ws.closing, 4000);
  assert.equal(statuses.at(-1), 'connecting');
  const blackholed = ws;
  now += 1000;
  watchdog();
  assert.equal(statuses.at(-1), 'disconnected');
  await until(() => ws !== blackholed, 'watchdog reconnects without a WebSocket close event');
  assert.deepEqual(statuses.slice(2), ['connecting', 'disconnected', 'connecting']);
});

test('hidden sessions never rejoin after a minute unless the original socket proves it survived', (t) => {
  const sockets = [];
  const timers = new Map();
  let serial = 0;
  let wall = 0;
  let monotonic = 0;
  let watchdog;
  const document = Object.assign(new EventTarget(), { hidden: false });
  class FakeSocket extends EventTarget {
    static OPEN = 1;
    readyState = 1;
    sent = [];
    constructor() { super(); sockets.push(this); }
    send(value) { this.sent.push(JSON.parse(value)); }
    close() { this.closed = true; }
    cut() { this.dispatchEvent(new CloseEvent('close', { code: 1006 })); }
    pong(n) {
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ t: 'pong', n }) }));
    }
  }
  t.mock.property(globalThis, 'WebSocket', FakeSocket);
  globalThis.document = document;
  t.after(() => { delete globalThis.document; });
  t.mock.method(Date, 'now', () => wall);
  t.mock.method(performance, 'now', () => monotonic);
  t.mock.method(globalThis, 'setInterval', fn => { watchdog = fn; });
  t.mock.method(globalThis, 'setTimeout', fn => { timers.set(++serial, fn); return serial; });
  t.mock.method(globalThis, 'clearTimeout', handle => { timers.delete(handle); });
  const visible = value => {
    document.hidden = !value;
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const open = () => {
    const status = [];
    const client = createNetwork({ url: 'ws://fixture', onStatus: value => status.push(value) });
    const socket = sockets.at(-1);
    socket.dispatchEvent(new Event('open'));
    return { client, socket, status };
  };
  const tickRetry = () => {
    const [id, run] = timers.entries().next().value;
    timers.delete(id);
    run();
  };

  const elapsedBeforeClose = open();
  visible(false);
  wall += 60_000;
  visible(true);
  elapsedBeforeClose.socket.pong(elapsedBeforeClose.socket.sent[0].n);
  elapsedBeforeClose.socket.cut();
  assert.deepEqual(elapsedBeforeClose.status, ['connecting', 'inactive']);
  assert.equal(timers.size, 0);
  elapsedBeforeClose.client.close();

  const closeWhileHidden = open();
  visible(false);
  wall += 15_000;
  closeWhileHidden.socket.cut();
  assert.equal(timers.size, 0, 'a lost hidden socket does not reconnect unattended');
  wall += 45_000;
  visible(true);
  assert.deepEqual(closeWhileHidden.status, ['connecting', 'disconnected', 'inactive']);
  assert.equal(timers.size, 0);
  closeWhileHidden.client.close();

  const brief = open();
  brief.socket.cut();
  const delayedRetry = timers.values().next().value;
  visible(false);
  wall += 20_000;
  const beforeRetry = sockets.length;
  delayedRetry();
  assert.equal(sockets.length, beforeRetry, 'a queued retry cannot run while hidden');
  visible(true);
  tickRetry();
  assert.deepEqual(brief.status, ['connecting', 'disconnected', 'connecting']);
  brief.client.close();

  const survived = open();
  visible(false);
  wall += 60_000;
  monotonic += 60_000;
  watchdog();
  visible(true);
  const resumedPing = survived.socket.sent.at(-1).n;
  monotonic += 1000;
  watchdog();
  assert.notEqual(survived.socket.closed, true, 'slow watchdog gives the original socket time to answer');
  assert.ok(survived.socket.sent.at(-1).n > resumedPing, 'a second ping can be sent before the proof arrives');
  survived.socket.pong(resumedPing);
  assert.equal(survived.client.latency, null, 'an older ping does not contribute RTT');
  wall += 60_000;
  survived.socket.cut();
  tickRetry();
  assert.deepEqual(survived.status, ['connecting', 'disconnected', 'connecting']);
  survived.client.close();
});

test('authoritative transfer: cover blocks shots, pickup changes weapon, death respawns for both peers', async (t) => {
  const arena = {
    id: 'dispatch',
    boxes: [box(0, -0.5, 0, 30, 1, 30), box(0, 1.5, 0, 0.5, 3, 2)],
    spawns: [{ x: -3, y: 0, z: 0 }, { x: 3, y: 0, z: 0 }],
    pads: [{ id: 'lance-pad', x: -3, y: 0, z: 0, weapon: 'lance' },
      { id: 'lance-pad-right', x: 3, y: 0, z: 0, weapon: 'lance' }],
    navNodes: [],
  };
  const endpoint = await listen(t, new Game({ arena, bots: 0 }));
  const a = await connect(t, endpoint);
  const b = await connect(t, endpoint);
  await until(() => a.player.weapon === 'lance' && b.player.weapon === 'lance', 'players collect authoritative lance');
  assert.ok(a.state.pickups.every((pickup) => !pickup.active));
  assert.ok(Math.abs(a.player.x - b.player.x) > 5, 'players spawn on opposite sides of cover');

  const fire = (peer, target) => {
    const angle = aim(peer.player, target.player);
    const seq = peer.send({ yaw: angle, fire: true });
    return until(() => peer.player.ack >= seq && peer.state.shots.find((shot) => shot.player === peer.id), 'receive authoritative shot');
  };
  const blocked = await fire(a, b);
  assert.equal(blocked.hit, null);
  assert.equal(b.player.hp, 100);
  assert.ok(Math.abs(blocked.endX) < 0.3);
  a.send(neutral);
  await Promise.all([drive(a, 29, () => ({ z: -1 })), drive(b, 29, () => ({ z: -1 }))]);
  await until(() => a.player.z > 3 && b.player.z > 3, 'both peers move past cover');
  await delay(450);
  const hit = await fire(a, b);
  assert.notEqual(hit.id, blocked.id);
  assert.equal(hit.hit, b.id);
  a.send(neutral);
  await until(() => b.player.hp < 100, 'target sees damage');
  const previousLife = b.player.life;
  await delay(900);
  const kill = await fire(a, b);
  assert.equal(kill.hit, b.id);
  assert.equal(kill.kill, true);
  const { respawnAt, x, z } = await until(() => b.player.respawnAt && b.player, 'target sees dead phase');
  assert.equal(b.player.life, previousLife);
  assert.equal(b.player.hp, 0);
  assert.equal(b.player.deaths, 1);
  const stale = b.send({ x: 1, fire: true, jump: true });
  assert.ok(respawnAt - b.state.tick >= DEATH_TICKS - 2);
  await until(() => b.state.tick >= respawnAt - 4, 'old inputs reach the dead player');
  assert.deepEqual([b.player.x, b.player.z], [x, z]);
  assert.ok(b.player.ack < stale);
  const respawned = await until(() => b.player.life !== previousLife && b.player, 'target sees new life');
  assert.equal(respawned.respawnAt, 0);
  assert.equal(respawned.hp, 100);
  assert.equal(respawned.deaths, 1);
  await until(() => playerIn(a.state, b.id)?.life === respawned.life && a.player.kills === 1, 'attacker sees same respawn and kill');
});

test('open peers receive the same fresh map on the decisive shot and reject stale map inputs', async (t) => {
  const game = new Game({ bots: 0, random: () => 0 });
  const input = game.input.bind(game);
  game.input = (id, command, receivedTick) => {
    if (!(command.firePressed && (game.tick + 1) % 2 === 0)) input(id, command, receivedTick);
  };
  const endpoint = await listen(t, game);
  const a = await connect(t, endpoint);
  const b = await connect(t, endpoint);
  for (const peer of [a, b]) {
    assert.equal(peer.firstStates.get(1)?.arenaId, 'dispatch');
  }
  const lives = [a, b].map(peer => [peer.id, peer.player.life]);
  game.arenaStartedAt = game.tick - ARENA_DURATION_TICKS;
  Object.assign(game.players.get(a.id), { x: 0, y: 0, z: 10, yaw: 0 });
  Object.assign(game.players.get(b.id), { x: 0, y: 0, z: 8, yaw: Math.PI });
  const firing = globalThis.setInterval(() => {
    if (a.state.arenaEpoch === 1) a.send({ firePressed: true });
  }, 50);
  try {
    await until(() => a.state.arenaEpoch === 2 && b.state.arenaEpoch === 2, 'both live sockets transition on a lethal shot');
  } finally {
    clearInterval(firing);
  }
  const transitions = [a, b].map(peer => peer.firstStates.get(2));
  assert.deepEqual(transitions[0], transitions[1]);
  const entered = transitions[0];
  assert.equal(entered.arenaId, 'switchyard');
  assert.equal(entered.tick, game.arenaStartedAt);
  assert.equal(entered.tick % 2, 1, 'transition snapshot does not wait for the regular cadence');
  assert.equal(entered.players.length, 2);
  for (const [id, life] of lives) {
    const p = playerIn(entered, id);
    assert.ok(p.life > life);
    assert.equal(p.hp, 100);
    assert.equal(p.respawnAt, 0);
  }
  assert.deepEqual([playerIn(entered, a.id).kills, playerIn(entered, b.id).deaths], [1, 1]);
  assert.deepEqual(entered.shots, []);
  assert.deepEqual(entered.projectiles, []);
  assert.ok(entered.pickups.length > 0 && entered.pickups.every(pad => pad.active));
  const oldAck = b.player.ack;
  b.send({ seq: 1000, arenaEpoch: 1, x: 1, fire: true, jump: true });
  await until(() => b.state.tick >= entered.tick + 8, 'several new map ticks elapse');
  assert.equal(b.player.ack, oldAck);
  assert.equal(b.state.shots.length, 0);
  const resumed = b.send({ yaw: b.player.yaw, x: 1 });
  await until(() => b.player.ack === resumed, 'same socket accepts a regular new-epoch command');
  assert.equal(b.socket.readyState, WebSocket.OPEN);
});

async function impairedLink(t, endpoint) {
  const relay = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  t.after(async () => {
    for (const socket of relay.clients) socket.terminate();
    await new Promise((resolve) => relay.close(resolve));
  });
  const link = { drop: false, inputs: [] };
  relay.on('connection', (client) => {
    const server = new WebSocket(endpoint, { autoPong: false });
    let snapshots = 0;
    const forward = (socket, bytes, ms) => {
      delay(ms).then(() => {
        if (socket.readyState === WebSocket.OPEN) socket.send(bytes.toString());
      });
    };
    client.on('message', (bytes) => {
      const message = JSON.parse(bytes);
      if (message.t === 'input') link.inputs.push(message);
      forward(server, bytes, 45);
    });
    server.on('message', (bytes) => {
      if (JSON.parse(bytes).t === 'state' && (link.drop || ++snapshots % 5 === 0)) return;
      forward(client, bytes, 45);
    });
    server.on('ping', (bytes) => delay(90).then(() => {
      if (server.readyState === WebSocket.OPEN) server.pong(bytes);
    }));
    client.on('close', () => server.terminate());
    server.on('close', () => client.terminate());
    server.on('error', () => client.terminate());
  });
  await once(relay, 'listening');
  link.endpoint = `ws://127.0.0.1:${relay.address().port}/socket?v=${WEBSOCKET_PROTOCOL_VERSION}`;
  return link;
}

test('client discards speculative motion and fire at the death and spawn snapshots', async (t) => {
  const game = new Game({ bots: 0 });
  const endpoint = await listen(t, game);
  const link = await impairedLink(t, endpoint);
  let wire;
  const client = createNetwork({ url: link.endpoint, onState: (state) => { wire = state; } });
  t.after(() => client.close());
  await until(() => client.sample(), 'initial state');
  const id = client.id;
  const oldLife = playerIn(wire, id).life;
  client.step({ ...neutral, x: 1 });
  client.step({ ...neutral, x: 1, firePressed: true, jump: true });
  game.damage(game.players.get(id), 100);
  await until(() => playerIn(wire, id).respawnAt, 'dead snapshot');
  const dead = playerIn(wire, id);
  assert.deepEqual(playerIn(client.sample(), id), dead);
  for (let i = 0; i < 10; i++) client.step({ ...neutral, x: 1, fire: true, jump: true });
  assert.deepEqual(playerIn(client.sample(), id), dead);
  await until(() => playerIn(wire, id).life !== oldLife, 'spawn snapshot');
  assert.deepEqual(playerIn(client.sample(), id), playerIn(wire, id));
  client.step(neutral);
  const packet = await until(() => link.inputs.find((p) => p.life !== oldLife), 'fresh input arrives');
  assert.deepEqual([packet.x, packet.jump, packet.fire, packet.firePressed], [0, false, false, false]);
  assert.equal(link.inputs.filter((p) => p.life === oldLife).length, 1);
});

test('prediction and fresh reconnect through 90 ms RTT and skipped snapshots', async (t) => {
  const game = new Game({ bots: 0, random: () => 0 });
  const endpoint = await listen(t, game);
  const link = await impairedLink(t, endpoint);
  const statuses = [];
  let wire;
  const client = createNetwork({ url: link.endpoint, onStatus: (status) => statuses.push(status), onState: (state) => { wire = state; } });
  t.after(() => client.close());
  const peer = await connect(t, endpoint);
  const initial = await until(() => client.sample(), 'browser module receives server state');
  const previousId = client.id;
  const initialPlayer = playerIn(initial, previousId);
  client.step({ ...neutral, x: 1 });
  client.step({ ...neutral, x: 1 });
  assert.ok(playerIn(client.sample(), previousId).x - initialPlayer.x > 0.25, 'both fixed steps predict before RTT in one 30 FPS frame');
  assert.equal(playerIn(wire, previousId).x, initialPlayer.x);
  for (let i = 0; i < 20; i++) client.step({ ...neutral, jump: i === 5, firePressed: i === 8 });
  await until(() => link.inputs.length === 1, 'render catch-up does not send a burst');
  await delay(20);
  client.step(neutral);
  await until(() => link.inputs.length === 2, 'next real input tick sends latched edges');
  assert.deepEqual(link.inputs.map(({ seq, jump, fire, firePressed }) => [seq, jump, fire, firePressed]), [
    [1, false, false, false], [2, true, false, true],
  ]);
  await until(() => playerIn(wire, previousId).ack > initialPlayer.ack, 'local command acknowledged');
  await until(() => client.latency !== null, 'application ping returns measured latency');
  assert.ok(client.latency >= 80);
  await until(() => game.inputs.get(previousId)?.rewindTicks >= 10, 'server-measured RTT reaches rewind history');
  link.drop = true;
  await until(() => statuses.at(-1) === 'disconnected', 'snapshot-only outage triggers reconnect', 6500);
  link.drop = false;
  assert.equal(client.sample(), null);
  assert.equal(client.id, null);
  await until(() => client.sample() && client.id !== previousId, 'link reconnects with a fresh player');
  assert.equal(playerIn(client.sample(), client.id).ack, 0);
  await until(() => !playerIn(peer.state, previousId), 'old identity disappears from peer snapshot');
  assert.deepEqual(statuses, ['connecting', 'connected', 'disconnected', 'connecting', 'connected']);
  const rejoined = client.id;
  client.close();
  await until(() => !playerIn(peer.state, rejoined), 'permanent close removes player from other peer');
});

test('sustained 30 FPS predicts every tick and reconciles covered durations over 90 ms RTT', async (t) => {
  const endpoint = await listen(t, new Game({ bots: 0, random: () => 0 }));
  const link = await impairedLink(t, endpoint);
  let wire;
  const client = createNetwork({ url: link.endpoint, onState: (state) => { wire = state; } });
  t.after(() => client.close());
  await until(() => client.sample(), 'initial pose received');
  const x = () => playerIn(client.sample(), client.id).x;
  const origin = x();
  let priorAck = 0;
  for (let frame = 0; frame < 5; frame++) {
    const before = x();
    client.step({ ...neutral, x: 1 });
    client.step({ ...neutral, x: 1 });
    assert.ok(Math.abs(x() - before - 0.28) < 0.015, 'each visual frame predicts both physics steps');
    const local = playerIn(wire, client.id);
    if (local.ack > priorAck) assert.ok(local.ackTick <= wire.tick);
    priorAck = local.ack;
    await delay(34);
  }
  client.step(neutral);
  client.step(neutral);
  const stopped = await until(() => {
    const local = playerIn(wire, client.id);
    return local.ack === 6 && Math.abs(x() - local.x) < 0.015 && local;
  }, 'queued movement settles to authoritative final position without double motion');
  assert.ok(stopped.x - origin > 1 && stopped.x - origin < 1.8);
  assert.equal(link.inputs.length, 6, 'two steps per frame still produce one wire packet');
});

test('bursts coalesce to current controls without dropping jump or fire or retaining old lives', async (t) => {
  const game = new Game({ bots: 0 });
  const received = [];
  const applyInput = game.input.bind(game);
  game.input = (id, command, receivedTick) => {
    received.push({ ...command, tick: game.tick, receivedTick });
    applyInput(id, command, receivedTick);
  };
  const peer = await connect(t, await listen(t, game));
  await until(() => peer.player.grounded, 'player is grounded before buffered jump');
  const pongs = [];
  const controlPongs = [];
  peer.socket.on('pong', (payload) => controlPongs.push(payload[0]));
  peer.socket.on('message', (bytes) => {
    const message = JSON.parse(bytes);
    if (message.t === 'pong') pongs.push(message.n);
  });
  for (let i = 0; i < 40; i++) {
    peer.send({ x: 1, fire: i === 6, jump: i === 8 });
    peer.socket.send(JSON.stringify({ t: 'ping', n: i }));
    peer.socket.ping(Buffer.from([i]));
  }
  const latest = peer.send({ yaw: 0.5 });
  peer.send({ life: peer.player.life - 1, x: -1, fire: true, jump: true });
  await until(() => peer.player.ack === latest, 'burst acknowledges newest valid command without disconnect');
  assert.equal(peer.socket.readyState, WebSocket.OPEN);
  assert.equal(received.at(-1).x, 0);
  assert.equal(received.at(-1).fire, false);
  assert.equal(peer.player.yaw, 0.5);
  assert.ok(received.length < 5, 'simulation does not queue burst-sized historical controls');
  assert.equal(received.filter(({ jump }) => jump).length, 1);
  assert.equal(received.filter(({ firePressed }) => firePressed).length, 1);
  await until(() => pongs.includes(39) && controlPongs.includes(39), 'ping bursts report newest tokens');
  assert.ok(pongs.length < 5 && controlPongs.length < 5, 'both kinds of pong work are coalesced to simulation cadence');
  assert.ok(received.every(({ receivedTick, tick }) => receivedTick <= tick));
  await until(() => peer.player.y > 0 && game.shots.length > 0, 'authoritative jump and fire occurred');
  await delay(270);
  assert.equal(game.event, 1, 'coalesced release does not keep firing after the pulse');
});

test('input recognizes taps and swipes, and ignores stale keyboard repeats after rejoin', () => {
  const canvas = new EventTarget();
  canvas.setPointerCapture = () => {};
  const stick = new EventTarget();
  stick.querySelector = () => ({ style: {} });
  const jump = new EventTarget();
  jump.setPointerCapture = () => {};
  const window = new EventTarget();
  const document = new EventTarget();
  let playing = true;
  const overlay = { classList: { contains: () => playing } };
  document.querySelector = selector => selector === '#stick' ? stick : selector === '#overlay' ? overlay : jump;
  const mock = { document, innerWidth: 390, addEventListener: window.addEventListener.bind(window) };
  const original = Object.getOwnPropertyDescriptors(globalThis);
  const event = type => Object.assign(new Event(type), { pointerId: 1, pointerType: 'touch', clientX: 55, clientY: 170 });
  try {
    Object.assign(globalThis, mock);
    const input = createInput(canvas);
    input.start(false);
    canvas.dispatchEvent(event('pointerdown'));
    assert.equal(input.sample().firePressed, false);
    canvas.dispatchEvent(event('pointerup'));
    assert.equal(input.sample().firePressed, true);
    canvas.dispatchEvent(event('pointerdown'));
    canvas.dispatchEvent(event('pointerup'));
    const tap = input.sample();
    assert.equal(tap.fire, false);
    assert.equal(tap.firePressed, true);
    assert.equal(input.sample().firePressed, false);

    const from = { pointerId: 2, pointerType: 'touch', clientX: 275, clientY: 170 };
    const at = x => ({ ...from, clientX: x });
    canvas.dispatchEvent(Object.assign(new Event('pointerdown'), from));
    canvas.dispatchEvent(Object.assign(new Event('pointermove'), at(279), {
      getCoalescedEvents: () => [at(317), at(279)],
    }));
    canvas.dispatchEvent(Object.assign(new Event('pointerup'), at(279)));
    const swipe = input.sample();
    assert.equal(swipe.firePressed, false, 'outbound segment exceeds tap slop despite returning');
    assert.ok(Math.abs(swipe.yaw + 4 * 0.006) < 0.0001, 'right swipe aim follows net displacement');

    const key = (code, repeat = false) => window.dispatchEvent(Object.assign(new Event('keydown'), { code, repeat }));
    key('KeyW');
    key('Space');
    assert.equal(input.sample().z, 1);
    input.clear();
    playing = false;
    key('KeyW', true);
    key('Space', true);
    playing = true;
    key('KeyW', true);
    key('Space', true);
    const rejoined = input.sample();
    assert.deepEqual([rejoined.z, rejoined.jump], [0, false]);
    key('KeyW');
    key('Space');
    const fresh = input.sample();
    assert.deepEqual([fresh.z, fresh.jump], [1, true]);
    key('Space', true);
    assert.equal(input.sample().jump, false, 'holding and autorepeat do not re-arm jump');
    window.dispatchEvent(Object.assign(new Event('keyup'), { code: 'Space' }));
    assert.equal(input.sample().jump, false);
    key('Space');
    window.dispatchEvent(Object.assign(new Event('keyup'), { code: 'Space' }));
    assert.equal(input.sample().jump, true, 'a complete tap between steps survives once');
    assert.equal(input.sample().jump, false);

    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      jump.dispatchEvent(event('pointerdown'));
      jump.dispatchEvent(event(type));
      assert.equal(input.sample().jump, type === 'pointerup', `touch ${type} before the sampling tick`);
      assert.equal(input.sample().jump, false);
    }
    key('Space');
    jump.dispatchEvent(event('pointerdown'));
    jump.dispatchEvent(event('pointercancel'));
    assert.equal(input.sample().jump, true, 'cancelled touch does not swallow a keyboard jump');
  } finally {
    for (const key of Object.keys(mock)) {
      if (original[key]) Object.defineProperty(globalThis, key, original[key]);
      else delete globalThis[key];
    }
  }
});

test('outdated clients cannot trigger a split by attempting to join', async (t) => {
  const app = createArcServer();
  t.after(() => app.close());
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const endpoint = `ws://127.0.0.1:${app.server.address().port}/socket`;
  const peers = await Promise.all(Array.from({ length: 8 }, () => connect(t, `${endpoint}?v=${WEBSOCKET_PROTOCOL_VERSION}`)));
  const [room] = app.matches.rooms;
  const attempted = [];
  const join = app.matches.join.bind(app.matches);
  app.matches.join = (...args) => {
    attempted.push(args);
    return join(...args);
  };

  for (const path of ['', '?name=Old', '?v=1', '?v=2', `?v=${WEBSOCKET_PROTOCOL_VERSION - 1}`, `?v=${WEBSOCKET_PROTOCOL_VERSION + 1}`]) {
    const status = await new Promise((resolve, reject) => {
      const socket = new WebSocket(endpoint + path);
      socket.on('unexpected-response', (_request, response) => {
        response.resume();
        resolve(response.statusCode);
      });
      socket.on('error', reject);
      socket.on('open', () => {
        socket.terminate();
        reject(new Error('Outdated socket was upgraded'));
      });
    });
    assert.equal(status, 426);
  }
  assert.deepEqual(attempted, []);
  assert.deepEqual([...app.matches.rooms], [room]);
  assert.ok(peers.every(peer => app.matches.byPlayer.get(peer.id) === room));
  await connect(t, `${endpoint}?v=${WEBSOCKET_PROTOCOL_VERSION}`);
  assert.equal(attempted.length, 1);
  assert.deepEqual([...app.matches.rooms].map(match => match.inputs.size), [5, 4]);
});

test('scoreboard ping accepts only a fresh challenge from the same socket', async (t) => {
  const game = new Game();
  const compensate = t.mock.method(game, 'setLatency');
  const endpoint = await listen(t, game);
  const ownPings = [];
  const otherPings = [];
  const own = await connect(t, endpoint, { pings: ownPings });
  assert.equal(own.player.pingMs, undefined);
  assert.equal(own.state.players.filter(p => p.bot && p.pingMs === undefined).length, 2);
  const other = await connect(t, endpoint, { pings: otherPings });
  let applicationPong;
  other.socket.on('message', bytes => {
    const message = JSON.parse(bytes);
    if (message.t === 'pong') applicationPong = message.n;
  });
  await until(() => ownPings.length && otherPings.length, 'both sockets receive unique challenges');

  other.socket.pong(ownPings[0]);
  const tick = other.state.tick;
  other.socket.send(JSON.stringify({ t: 'ping', n: 1, pingMs: 1 }));
  await until(() => applicationPong === 1, 'application ping handled separately');
  await until(() => other.state.tick > tick, 'simulation continues after the unsolicited pong');
  assert.equal(other.player.pingMs, undefined);
  assert.equal(compensate.mock.callCount(), 0);

  other.socket.pong(otherPings[0]);
  const measured = await until(() => playerIn(own.state, other.id)?.pingMs !== undefined && own.state,
    'the same round trip is visible to the other player');
  const visibleRtt = playerIn(measured, other.id).pingMs;
  assert.ok(Number.isInteger(visibleRtt) && visibleRtt > 0);
  await until(() => other.player.pingMs === visibleRtt, 'both clients see the same server-measured ping');
  assert.equal(playerIn(measured, own.id).pingMs, undefined);

  await until(() => otherPings.length > 1, 'server issues another challenge');
  other.socket.pong(otherPings[0]);
  await until(() => other.player.pingMs === undefined, 'old ping disappears without another valid sample');
  assert.equal(compensate.mock.callCount(), 1);
  other.socket.pong(otherPings[1]);
  await until(() => Number.isInteger(other.player.pingMs), 'a fresh sample replaces the stale ping');
  assert.equal(compensate.mock.callCount(), 2);

  other.socket.close();
  await until(() => own.state.players.length === 3 && !playerIn(own.state, other.id),
    'leaving drops the human row and brings back solo bots');
});

test('parallel admission distributes 68 players without a global seat limit', async (t) => {
  const app = createArcServer();
  t.after(() => app.close());
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const endpoint = `ws://127.0.0.1:${app.server.address().port}/socket?v=${WEBSOCKET_PROTOCOL_VERSION}`;
  const peers = await Promise.all(Array.from({ length: 68 }, () => connect(t, endpoint)));
  const rooms = [...app.matches.rooms];
  assert.equal(rooms.length, 9);
  assert.equal(app.matches.byPlayer.size, 68);
  assert.ok(rooms.every(room => room.inputs.size >= 2 && room.inputs.size <= 8));
  await until(() => peers.every(peer => {
    const room = app.matches.byPlayer.get(peer.id);
    return peer.state.roomId === room.roomId &&
      peer.state.players.length === room.inputs.size &&
      peer.state.players.every(player => !player.bot && room.players.has(player.id) && Number.isInteger(player.pingMs));
  }), 'all admitted sockets receive only their own room');
});

test('a split discards buffered movement and fire while preserving socket sequence', async (t) => {
  const timers = [];
  t.mock.method(globalThis, 'setInterval', run => { timers.push(run); });
  let received;
  let now = 0;
  const game = new Game({ bots: 0 });
  const app = createArcServer({ game, transport: { now: () => { received?.(); return now; } } });
  t.after(() => app.close());
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const endpoint = `ws://127.0.0.1:${app.server.address().port}/socket?v=${WEBSOCKET_PROTOCOL_VERSION}`;
  const step = async () => { await delay(36); timers[0](); };
  const connecting = connect(t, endpoint);
  await until(() => app.matches.byPlayer.size === 1, 'first socket admitted');
  await step();
  const peer = await connecting;
  const send = async (input) => {
    const arrival = new Promise(resolve => { received = resolve; });
    peer.send(input);
    await arrival;
    received = undefined;
  };
  for (let i = 1; i < 8; i++) app.matches.join(`fixture-${i}`, 'Fixture');
  game.setLatency(peer.id, 90);
  now = 1000;
  await send({ seq: 3, x: 1, fire: true, jump: true });
  assert.equal(peer.player.ack, 0, 'no simulation tick after the packet');
  app.matches.join('ninth', 'Fixture');
  const destination = app.matches.byPlayer.get(peer.id);
  assert.notEqual(destination, game);
  assert.equal(destination.inputs.get(peer.id).rewindTicks, 11);
  const receivedByDestination = [];
  const apply = destination.input.bind(destination);
  destination.input = (id, command, tick) => {
    receivedByDestination.push(command);
    apply(id, command, tick);
  };
  await step();
  await until(() => peer.state.roomId === destination.roomId, 'same socket gets new room');
  assert.deepEqual(receivedByDestination, []);
  assert.equal(peer.player.ack, 0);
  assert.deepEqual(peer.state.shots, []);
  await send({ seq: 2, x: 1, fire: true });
  await step();
  assert.deepEqual(receivedByDestination, [], 'discarded buffered packet still sets socket sequence high-water');
  await send({ seq: 4, yaw: peer.player.yaw, pitch: peer.player.pitch });
  await step();
  await until(() => peer.player.ack === 4, 'fresh new-room input accepted');
  now = 60_000;
  await step();
  assert.equal(peer.socket.readyState, WebSocket.OPEN);
  const expired = once(peer.socket, 'close');
  now = 61_000;
  await step();
  assert.equal((await expired)[0], 4001, 'join and neutral traffic did not reset last active input time');
});

test('cold simulation, generated names and normalized socket names', async (t) => {
  const game = new Game({ bots: 0 });
  const endpoint = await listen(t, game);
  await delay(50);
  assert.equal(game.tick, 0);
  const unnamed = await connect(t, endpoint);
  assert.match(unnamed.player.name, /^\w+ \w+$/);
  const name = '  Jade\u200b   ' + '🍀'.repeat(20);
  const named = await connect(t, `${endpoint}&name=${encodeURIComponent(name)}`);
  assert.equal(named.player.name, 'Jade ' + '🍀'.repeat(11));
  await until(() => playerIn(unnamed.state, named.id)?.name === named.player.name, 'name reaches opponents');
  for (const peer of [unnamed, named]) peer.socket.close();
  await until(() => game.inputs.size === 0, 'last players leave');
  const stopped = game.tick;
  await delay(50);
  assert.equal(game.tick, stopped);
});