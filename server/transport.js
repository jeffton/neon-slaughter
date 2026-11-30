import { randomBytes, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { WebSocket, WebSocketServer } from 'ws';
import { generateName, normalizeName } from '../shared/names.js';
import { INACTIVE_CLOSE, INACTIVE_MS } from '../shared/session.js';
import { WEBSOCKET_PROTOCOL_VERSION } from '../shared/protocol.js';
import { WALK_DEAD_ZONE } from '../shared/motion.js';

const INPUT_HZ = 60;
const BUFFER_SECONDS = 0.25;
const SNAPSHOT_EVERY = 2;
const PING_MS = 2000;
const PING_FRESH_MS = 2 * PING_MS;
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
        !Number.isSafeInteger(value.roomId) || value.roomId < 1 ||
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
      t: 'input', seq: value.seq, life: value.life, roomId: value.roomId, arenaEpoch: value.arenaEpoch,
      yaw: value.yaw % (2 * Math.PI),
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
  if (request.url.split('?', 1)[0] !== '/socket') return false;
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

function roomWire(state, roomId, samples) {
  const at = performance.now();
  const players = state.players.map(player => {
    const sample = samples.get(player.id);
    return sample && at - sample.at < PING_FRESH_MS
      ? { ...player, pingMs: Math.round(sample.rtt) } : player;
  });
  return snapshotWire({ ...state, roomId, players });
}

function ping(socket, peer) {
  const token = randomBytes(8);
  peer.challenge = { token, at: performance.now() };
  socket.ping(token);
}

export function attachTransport(server, matches, { now = () => performance.now() } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PACKET_BYTES, autoPong: false });
  const peers = new Map();
  const samples = new Map();
  let previous = performance.now();
  let accumulator = 0;
  const interval = 1000 / INPUT_HZ;

  function upgrade(request, socket, head) {
    if (!acceptsUpgrade(request)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    const url = new URL(request.url, 'http://localhost');
    if (url.searchParams.get('v') !== String(WEBSOCKET_PROTOCOL_VERSION)) {
      socket.end('HTTP/1.1 426 Upgrade Required\r\nConnection: close\r\nUpgrade: websocket\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    const name = normalizeName(url.searchParams.get('name') ?? '') || generateName();
    wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, name));
  }

  function forget(socket, id) {
    samples.delete(id);
    return peers.delete(socket);
  }

  function leave(socket, peer) {
    if (forget(socket, peer.id)) matches.leave(peer.id);
  }

  function expire(socket, peer, at) {
    if (at - peer.activeAt < INACTIVE_MS) return false;
    leave(socket, peer);
    socket.close(INACTIVE_CLOSE, 'Inactive');
    return true;
  }

  function sweep(at) {
    const departing = [];
    for (const [socket, peer] of peers) {
      const open = socket.readyState === WebSocket.OPEN;
      if (open && at - peer.activeAt < INACTIVE_MS) continue;
      forget(socket, peer.id);
      departing.push(peer.id);
      if (open) socket.close(INACTIVE_CLOSE, 'Inactive');
    }
    if (departing.length) matches.leaveMany(departing);
  }

  function syncPeer(peer) {
    const game = matches.byPlayer.get(peer.id);
    const { membership, life, respawnAt, yaw, pitch } = game.players.get(peer.id);
    const dead = Boolean(respawnAt);
    if (game !== peer.game || membership !== peer.membership || life !== peer.life || dead !== peer.dead) {
      peer.game = game;
      peer.membership = membership;
      peer.pending = null;
      peer.fire = false;
      peer.life = life;
      peer.dead = dead;
      peer.aim = { yaw, pitch };
    }
    return game;
  }

  server.on('upgrade', upgrade);
  wss.on('connection', (socket, name) => {
    socket.on('error', () => socket.terminate());
    const at = now();
    sweep(at);
    if (!peers.size) {
      previous = performance.now();
      accumulator = 0;
    }
    const id = randomUUID();
    matches.join(id, name);
    const peer = {
      id, activeAt: at, seq: 0, seenPong: performance.now(), pong: null, controlPong: null,
    };
    syncPeer(peer);
    peers.set(socket, peer);
    socket.on('ping', (payload) => { peer.controlPong = payload; });
    socket.on('pong', (token) => {
      if (!peers.has(socket) || !peer.challenge?.token.equals(token)) return;
      const at = performance.now();
      const rtt = at - peer.challenge.at;
      const previous = samples.get(peer.id);
      const smoothed = previous && at - previous.at < PING_FRESH_MS ? (previous.rtt + rtt) / 2 : rtt;
      samples.set(peer.id, { at, rtt: smoothed });
      peer.seenPong = at;
      syncPeer(peer).setLatency(peer.id, rtt);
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
        return;
      }
      const game = syncPeer(peer);
      if (peer.dead || command.roomId !== game.roomId || command.arenaEpoch !== game.arenaEpoch ||
          command.seq <= peer.seq || command.life !== peer.life) return;
      recordActivity(peer, command, at);
      peer.seq = command.seq;
      command.receivedTick = game.tick;
      command.firePressed ||= (command.fire && !peer.fire) || (peer.pending?.firePressed ?? false);
      command.jump ||= peer.pending?.jump ?? false;
      peer.fire = command.fire;
      peer.pending = command;
    });
    socket.send(JSON.stringify({ t: 'hello', id }));
    ping(socket, peer);
  });

  function tick() {
    const at = now();
    sweep(at);
    if (!peers.size) return;
    for (const [socket, peer] of peers) {
      const game = syncPeer(peer);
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
    const states = matches.step();
    const wires = new Map();
    for (const [socket, peer] of peers) {
      const game = syncPeer(peer);
      if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount) continue;
      if (peer.lastMembership === peer.membership && peer.lastEpoch === game.arenaEpoch && game.tick % SNAPSHOT_EVERY) continue;
      if (!wires.has(game)) wires.set(game, roomWire(states.get(game), game.roomId, samples));
      socket.send(wires.get(game));
      peer.lastMembership = peer.membership;
      peer.lastEpoch = game.arenaEpoch;
    }
  }

  const timer = setInterval(() => {
    if (!peers.size) return;
    const time = performance.now();
    accumulator = Math.min(1000 * BUFFER_SECONDS, accumulator + time - previous);
    previous = time;
    while (peers.size && accumulator >= interval) {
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
