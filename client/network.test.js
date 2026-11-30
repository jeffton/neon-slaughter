import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNetwork, interpolateRemote } from './network.js';

class Socket extends EventTarget {
  static OPEN = 1;
  readyState = Socket.OPEN;
  bufferedAmount = 0;
  sent = [];

  constructor() {
    super();
    Socket.current = this;
  }

  send(data) { this.sent.push(JSON.parse(data)); }
  close() { this.readyState = 3; }
  receive(message) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
  }
}

const neutral = { x: 0, z: 0, yaw: 0, pitch: 0, jump: false, fire: false };

function pose(id, x, y, z) {
  return { id, x, y, z, yaw: 0, pitch: 0, life: 1, respawnAt: 0, ack: 0, vy: 0, grounded: true };
}

function state(arenaId, arenaEpoch, tick, players, projectiles) {
  return { t: 'state', arenaId, arenaEpoch, tick, time: tick / 60, players, projectiles };
}

test('interpolated opponents lift and land against the sampled authoritative ground, even on raised decks', () => {
  const ground = pose('peer', 0, 2, 0);
  const takeoff = { ...ground, grounded: false, y: 2.36, vy: 6.7 };
  const descent = { ...ground, grounded: false, y: 2.23, vy: -6.8 };
  const landing = { ...ground, z: -0.4 };
  const up = interpolateRemote(ground, takeoff, 0.5);
  const down = interpolateRemote(descent, landing, 0.75);
  assert.ok(up.y > ground.y && up.y < takeoff.y && !up.grounded && up.vy > 0);
  assert.ok(down.y > landing.y && down.y < descent.y && !down.grounded && down.vy < 0);
  assert.deepEqual(interpolateRemote(descent, landing, 1), landing);
  assert.deepEqual(interpolateRemote(ground, takeoff, 0), ground);
});

test('a transfer resets prediction even when both rooms have the same map, epoch and life', (t) => {
  const original = globalThis.WebSocket;
  globalThis.WebSocket = Socket;
  t.after(() => { globalThis.WebSocket = original; });
  const net = createNetwork({ url: 'ws://localhost/socket' });
  t.after(() => net.close());
  const ws = Socket.current;
  ws.receive({ t: 'hello', id: 'self' });
  const frame = (membership, tick, x) => ({
    ...state('dispatch', 1, tick, [{ ...pose('self', x, 0, 0), membership }], []),
    roomId: membership === 2 ? 2 : 1,
  });
  ws.receive(frame(1, 80, 0));
  ws.bufferedAmount = 1;
  net.step({ ...neutral, jump: true, firePressed: true });
  ws.receive(frame(2, 80, 6));
  ws.receive(frame(1, 81, 0));
  assert.equal(net.sample().players[0].x, 6);
  ws.bufferedAmount = 0;
  net.step(neutral);
  assert.deepEqual([ws.sent.at(-1).roomId, ws.sent.at(-1).jump, ws.sent.at(-1).firePressed], [2, false, false]);
  ws.receive(frame(3, 81, -6));
  ws.receive(frame(2, 82, 6));
  assert.equal(net.sample().players[0].x, -6);
});

test('map epoch fences pending prediction, interpolation, pulses and out-of-order snapshots', (t) => {
  const original = globalThis.WebSocket;
  globalThis.WebSocket = Socket;
  t.after(() => { globalThis.WebSocket = original; });
  const accepted = [];
  const net = createNetwork({ url: 'ws://localhost/socket', onState: (s, edge) => accepted.push([s.arenaId, edge]) });
  t.after(() => net.close());
  const ws = Socket.current;
  ws.receive({ t: 'hello', id: 'self' });
  const oldLocal = pose('self', 0, 0, 0);
  const oldRemote = pose('peer', 7, 0, 10);
  ws.receive(state('dispatch', 1, 60, [oldLocal, oldRemote], [{ id: 1, x: 0, y: 0, z: 0 }]));
  net.step({ ...neutral, x: 1 });
  ws.bufferedAmount = 1;
  net.step({ ...neutral, x: 1, jump: true, firePressed: true });
  assert.notEqual(net.sample().players[0].x, oldLocal.x);
  assert.equal(ws.sent[0].arenaEpoch, 1);

  const newLocal = pose('self', 8, 2, 0);
  const newRemote = pose('peer', -8, 2, 0);
  const reusedProjectile = { id: 1, x: -8, y: 4, z: 0 };
  ws.receive(state('switchyard', 2, 61, [newLocal, newRemote], [reusedProjectile]));
  assert.deepEqual(net.sample().players, [newLocal, newRemote]);
  assert.deepEqual(net.sample().projectiles, [reusedProjectile]);
  assert.equal(net.movement, undefined);
  ws.receive(state('dispatch', 1, 62, [oldLocal, oldRemote], []));
  ws.receive(state('switchyard', 2, 61, [oldLocal, oldRemote], []));
  assert.deepEqual(net.sample().players, [newLocal, newRemote]);
  assert.deepEqual(accepted, [
    ['dispatch', { first: true, switched: false }],
    ['switchyard', { first: false, switched: true }],
  ]);

  ws.bufferedAmount = 0;
  net.step({ ...neutral, x: 1 });
  const fresh = ws.sent.at(-1);
  assert.deepEqual([fresh.seq, fresh.arenaEpoch, fresh.x, fresh.jump, fresh.firePressed], [2, 2, 1, false, false]);
  const local = net.sample().players[0];
  assert.ok(local.x > newLocal.x, 'preserved physical walking predicts immediately');
  assert.equal(local.y, 2, 'prediction stands on the Switchyard deck');
  assert.equal(local.grounded, true);
});
