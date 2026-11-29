import { randomBytes, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { WebSocket, WebSocketServer } from 'ws';

const MATCH_SEATS = 16;
const INPUT_HZ = 60;
const BUFFER_SECONDS = 0.25;
const COMMAND_BUFFER = Math.ceil(INPUT_HZ * BUFFER_SECONDS);
const PACKETS_PER_SECOND = INPUT_HZ * 2;
const SNAPSHOT_EVERY = 2;
const JITTER_TICKS = 6;
const PING_MS = 2000;
const HEARTBEAT_MS = 15_000;
const MAX_PACKET_BYTES = 512;

function decode(data, binary) {
  if (binary) return null;
  try {
    const value = JSON.parse(data.toString());
    if (value?.t === 'ping' && Number.isSafeInteger(value.n)) return value;
    if (value?.t !== 'input' || !Number.isSafeInteger(value.seq) || value.seq < 0 ||
        !Number.isSafeInteger(value.life) || value.life < 0 ||
        ![value.yaw, value.pitch, value.x, value.z].every(Number.isFinite) ||
        typeof value.jump !== 'boolean' || typeof value.fire !== 'boolean' ||
        (value.firePressed !== undefined && typeof value.firePressed !== 'boolean')) return null;
    const x = Math.max(-1, Math.min(1, value.x));
    const z = Math.max(-1, Math.min(1, value.z));
    const scale = Math.max(1, Math.hypot(x, z));
    return {
      t: 'input', seq: value.seq, life: value.life, yaw: value.yaw % (2 * Math.PI),
      pitch: Math.max(-Math.PI / 2, Math.min(Math.PI / 2, value.pitch)),
      x: x / scale, z: z / scale, jump: value.jump, fire: value.fire, firePressed: value.firePressed === true,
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

export function attachTransport(server, game) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PACKET_BYTES });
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

  server.on('upgrade', upgrade);
  wss.on('connection', (socket) => {
    socket.on('error', () => socket.terminate());
    if (peers.size >= MATCH_SEATS) {
      socket.close(1013, 'Arena full');
      return;
    }
    const id = randomUUID();
    game.join(id);
    const peer = {
      id, queue: [], seq: -1, credits: COMMAND_BUFFER, updated: performance.now(),
      seenPong: performance.now(), queuedTicks: 0, fire: false,
    };
    peers.set(socket, peer);
    socket.on('pong', (token) => {
      if (!peer.challenge?.token.equals(token)) return;
      peer.seenPong = performance.now();
      game.setLatency(peer.id, peer.seenPong - peer.challenge.at);
      peer.challenge = undefined;
    });
    socket.on('close', () => {
      peers.delete(socket);
      game.leave(id);
    });
    socket.on('message', (data, binary) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      const now = performance.now();
      peer.credits = Math.min(COMMAND_BUFFER, peer.credits + (now - peer.updated) / 1000 * PACKETS_PER_SECOND);
      peer.updated = now;
      if (peer.credits < 1) {
        socket.close(1008, 'Packet rate exceeded');
        return;
      }
      peer.credits -= 1;
      const command = decode(data, binary);
      if (!command) {
        socket.close(1008, 'Invalid game packet');
        return;
      }
      if (command.t === 'ping') {
        if (!socket.bufferedAmount) socket.send(JSON.stringify({ t: 'pong', n: command.n }));
      } else if (command.seq > peer.seq && command.life === peer.life) {
        peer.seq = command.seq;
        command.receivedTick = game.tick;
        command.firePressed = command.fire && (command.firePressed || !peer.fire);
        peer.fire = command.fire;
        if (peer.queue.length === COMMAND_BUFFER) {
          const dropped = peer.queue.shift();
          peer.queue[0].jump ||= dropped.jump;
          peer.queue[0].firePressed ||= dropped.firePressed;
        }
        peer.queue.push(command);
      }
    });
    socket.send(JSON.stringify({ t: 'hello', id }));
    ping(socket, peer);
  });

  function tick(catchup) {
    for (const peer of peers.values()) {
      const queue = peer.queue;
      const debt = queue.length - catchup;
      peer.queuedTicks = debt > 1 ? peer.queuedTicks + 1 : 0;
      if (!queue.length) continue;
      const overdue = peer.queuedTicks >= JITTER_TICKS ? queue.splice(0, debt - 1) : [];
      const command = queue.shift();
      command.jump ||= overdue.some((item) => item.jump);
      command.fire ||= command.firePressed || overdue.some((item) => item.firePressed);
      game.input(peer.id, command, command.receivedTick);
    }
    const state = game.step();
    const lives = new Map(state.players.map(({ id, life }) => [id, life]));
    for (const peer of peers.values()) {
      const life = lives.get(peer.id);
      if (life !== peer.life) {
        peer.queue.length = 0;
        peer.queuedTicks = 0;
        peer.fire = false;
        peer.life = life;
      }
    }
    if (state.tick % SNAPSHOT_EVERY || !peers.size) return;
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
      const catchup = Math.floor(accumulator / interval);
      accumulator -= interval;
      tick(catchup);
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
