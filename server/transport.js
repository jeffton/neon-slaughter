import { randomBytes, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { WebSocket, WebSocketServer } from 'ws';
import { INACTIVE_CLOSE, INACTIVE_MS } from '../shared/session.js';
import { WALK_DEAD_ZONE } from '../shared/motion.js';

const MATCH_SEATS = 64;
const INPUT_HZ = 60;
const BUFFER_SECONDS = 0.25;
const SNAPSHOT_EVERY = 2;
const PING_MS = 2000;
const HEARTBEAT_MS = 15_000;
const MAX_PACKET_BYTES = 512;
const AIM_ACTIVITY_RAD = 0.012;

function recordActivity(peer, command, now) {
  const { yaw, pitch, x, z, jump, fire, firePressed } = command;
  const delta = yaw - peer.aim.yaw;
  if (x || z || jump || fire || firePressed ||
      Math.hypot(Math.atan2(Math.sin(delta), Math.cos(delta)), pitch - peer.aim.pitch) >= AIM_ACTIVITY_RAD) {
    peer.activeAt = now;
    peer.aim = { yaw, pitch };
  }
}

function decode(data, binary) {
  if (binary) return null;
  try {
    const value = JSON.parse(data.toString());
    if (value?.t === 'ping' && Number.isSafeInteger(value.n)) return value;
    if (value?.t !== 'input' || !Number.isSafeInteger(value.seq) || value.seq < 0 ||
        !Number.isSafeInteger(value.arenaEpoch) || value.arenaEpoch < 1 ||
        !Number.isSafeInteger(value.life) || value.life < 0 ||
        ![value.yaw, value.pitch, value.x, value.z].every(Number.isFinite) ||
        typeof value.jump !== 'boolean' || typeof value.fire !== 'boolean' ||
        (value.firePressed !== undefined && typeof value.firePressed !== 'boolean')) return null;
    const x = Math.max(-1, Math.min(1, value.x));
    const z = Math.max(-1, Math.min(1, value.z));
    const magnitude = Math.hypot(x, z);
    const scale = Math.max(1, magnitude);
    return {
      t: 'input', seq: value.seq, life: value.life, arenaEpoch: value.arenaEpoch, yaw: value.yaw % (2 * Math.PI),
      pitch: Math.max(-Math.PI / 2, Math.min(Math.PI / 2, value.pitch)),
      x: magnitude > WALK_DEAD_ZONE ? x / scale : 0,
      z: magnitude > WALK_DEAD_ZONE ? z / scale : 0, jump: value.jump, fire: value.fire, firePressed: value.firePressed === true,
    };
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

function acceptsUpgrade(request) {
  if (request.url !== '/socket') return false;
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    const url = new URL(origin);
    return ['http:', 'https:'].includes(url.protocol) && url.host === request.headers.host;
  } catch {
    return false;
  }
}

export function snapshotWire(state) {
  return JSON.stringify(state, (key, value) => {
    if (typeof value !== 'number' || Number.isInteger(value) || key === 'time') return value;
    const scale = key === 'yaw' || key === 'pitch' ? 10_000 : 1000;
    return Math.round(value * scale) / scale;
  });
}

function ping(socket, peer) {
  const token = randomBytes(8);
  peer.challenge = { token, at: performance.now() };
  socket.ping(token);
}

export function attachTransport(server, game, { now = () => performance.now() } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PACKET_BYTES, autoPong: false });
  const peers = new Map();
  let previous = performance.now();
  let accumulator = 0;
  const interval = 1000 / INPUT_HZ;

  function upgrade(request, socket, head) {
    if (!acceptsUpgrade(request)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws));
  }

  function leave(socket, peer) {
    if (peers.delete(socket)) game.leave(peer.id);
  }

  function expire(socket, peer, at) {
    if (at - peer.activeAt < INACTIVE_MS) return false;
    leave(socket, peer);
    socket.close(INACTIVE_CLOSE, 'Inactive');
    return true;
  }

  function departed(socket, peer, at) {
    if (socket.readyState === WebSocket.OPEN) return expire(socket, peer, at);
    leave(socket, peer);
    return true;
  }

  server.on('upgrade', upgrade);
  wss.on('connection', (socket) => {
    socket.on('error', () => socket.terminate());
    const at = now();
    for (const [other, peer] of peers) departed(other, peer, at);
    if (peers.size >= MATCH_SEATS) {
      socket.close(1013, 'Arena full');
      return;
    }
    const id = randomUUID();
    game.join(id);
    const { life, yaw, pitch, ack } = game.players.get(id);
    const peer = {
      id, life, dead: false, aim: { yaw, pitch }, activeAt: at,
      pending: null, seq: ack, seenPong: performance.now(), fire: false, pong: null, controlPong: null,
    };
    peers.set(socket, peer);
    socket.on('ping', (payload) => { peer.controlPong = payload; });
    socket.on('pong', (token) => {
      if (!peer.challenge?.token.equals(token)) return;
      peer.seenPong = performance.now();
      game.setLatency(peer.id, peer.seenPong - peer.challenge.at);
      peer.challenge = undefined;
    });
    socket.on('close', () => leave(socket, peer));
    socket.on('message', (data, binary) => {
      const at = now();
      if (socket.readyState !== WebSocket.OPEN || expire(socket, peer, at)) return;
      const command = decode(data, binary);
      if (!command) {
        socket.close(1008, 'Invalid game packet');
        return;
      }
      if (command.t === 'ping') {
        peer.pong = command.n;
      } else if (!peer.dead && command.arenaEpoch === game.arenaEpoch && command.seq > peer.seq && command.life === peer.life) {
        recordActivity(peer, command, at);
        peer.seq = command.seq;
        command.receivedTick = game.tick;
        command.firePressed ||= (command.fire && !peer.fire) || (peer.pending?.firePressed ?? false);
        command.jump ||= peer.pending?.jump ?? false;
        peer.fire = command.fire;
        peer.pending = command;
      }
    });
    socket.send(JSON.stringify({ t: 'hello', id }));
    ping(socket, peer);
  });

  function tick() {
    const at = now();
    for (const [socket, peer] of peers) {
      if (departed(socket, peer, at)) continue;
      if (peer.controlPong !== null && !socket.bufferedAmount) {
        socket.pong(peer.controlPong);
        peer.controlPong = null;
      }
      if (peer.pong !== null && !socket.bufferedAmount) {
        socket.send(JSON.stringify({ t: 'pong', n: peer.pong }));
        peer.pong = null;
      }
      const command = peer.pending;
      if (!command) continue;
      peer.pending = null;
      game.input(peer.id, command, command.receivedTick);
    }
    const previousEpoch = game.arenaEpoch;
    const state = game.step();
    for (const peer of peers.values()) {
      const { life, respawnAt, yaw, pitch } = game.players.get(peer.id);
      const dead = Boolean(respawnAt);
      if (life !== peer.life || dead !== peer.dead) {
        peer.pending = null;
        peer.fire = false;
        peer.life = life;
        peer.dead = dead;
        peer.aim = { yaw, pitch };
      }
    }
    if (!peers.size || (state.arenaEpoch === previousEpoch && state.tick % SNAPSHOT_EVERY)) return;
    const wire = snapshotWire(state);
    for (const socket of peers.keys()) {
      if (socket.readyState === WebSocket.OPEN && !socket.bufferedAmount) socket.send(wire);
    }
  }

  const timer = setInterval(() => {
    const now = performance.now();
    accumulator = Math.min(1000 * BUFFER_SECONDS, accumulator + now - previous);
    previous = now;
    while (accumulator >= interval) {
      accumulator -= interval;
      tick();
    }
  }, interval / 2);
  const heartbeat = setInterval(() => {
    for (const [socket, peer] of peers) {
      if (performance.now() - peer.seenPong > HEARTBEAT_MS) socket.terminate();
      else if (!peer.challenge && socket.readyState === WebSocket.OPEN) ping(socket, peer);
    }
  }, PING_MS);

  return {
    close() {
      clearInterval(timer);
      clearInterval(heartbeat);
      server.off('upgrade', upgrade);
      for (const socket of wss.clients) socket.terminate();
      return new Promise((resolve) => wss.close(resolve));
    },
  };
}
