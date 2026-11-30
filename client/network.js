import { arenaById } from '../shared/arena.js';
import { DT, move } from '../shared/motion.js';
import { INACTIVE_CLOSE, INACTIVE_MS } from '../shared/session.js';
import { WEBSOCKET_PROTOCOL_VERSION } from '../shared/protocol.js';

const FRAME_HISTORY = 0.35;
const INTERPOLATION_DELAY = 0.10;
const CORRECTION_DECAY_MS = 65;
const PING_MS = 1000;
const INPUT_MS = DT * 1000;
const MAX_UNACKNOWLEDGED = Math.ceil(PING_MS / INPUT_MS);
const MAX_RECONNECT_MS = 3000;
const FULL_RETRY_MS = 3000;
const FULL_RETRY_JITTER_MS = 750;
const SNAPSHOT_TIMEOUT_MS = 5000;

function mix(a, b, alpha) {
  return a + (b - a) * alpha;
}

function mixYaw(a, b, alpha) {
  const delta = b - a;
  return a + Math.atan2(Math.sin(delta), Math.cos(delta)) * alpha;
}

function lerpPose(a, b, alpha) {
  return { ...b, x: mix(a.x, b.x, alpha), y: mix(a.y, b.y, alpha), z: mix(a.z, b.z, alpha) };
}

export function interpolateRemote(from, to, alpha) {
  const grounded = alpha === 0 ? from.grounded : alpha === 1 ? to.grounded : from.grounded && to.grounded;
  const sourceVy = from.grounded ? to.vy : from.vy;
  const targetVy = to.grounded ? from.vy : to.vy;
  return {
    ...lerpPose(from, to, alpha),
    yaw: mixYaw(from.yaw, to.yaw, alpha),
    pitch: mix(from.pitch, to.pitch, alpha),
    grounded,
    vy: grounded ? 0 : mix(sourceVy, targetVy, alpha),
  };
}

export function createNetwork({ url, name, onState, onStatus } = {}) {
  const endpoint = url ? new URL(url) : new URL('/socket', location.href.replace(/^http/, 'ws'));
  endpoint.searchParams.set('v', String(WEBSOCKET_PROTOCOL_VERSION));
  if (name) endpoint.searchParams.set('name', name);
  const visibility = globalThis.document;
  let hiddenAt = visibility?.hidden ? Date.now() : undefined;
  let resumePingAfter;
  let id = null;
  let latency = null;
  let socket;
  let reconnect;
  let pingTimer;
  let closed = false;
  let full = false;
  let retry = 250;
  let seq = 0;
  let nextInputAt = -Infinity;
  let pingSeq = 0;
  let pingSent;
  let lastStateAt;
  let predicted;
  let movement;
  let correction;
  let latest;
  let arena;
  let frames = [];
  let pending = [];
  let jumpPulse = false;
  let firePulse = false;
  let previousFire = false;
  let drawTime = -Infinity;

  function reset() {
    clearInterval(pingTimer);
    id = null;
    latency = null;
    seq = 0;
    nextInputAt = -Infinity;
    pingSent = undefined;
    latest = undefined;
    arena = undefined;
    predicted = undefined;
    movement = undefined;
    correction = undefined;
    frames = [];
    pending = [];
    jumpPulse = false;
    firePulse = false;
    previousFire = false;
    drawTime = -Infinity;
  }

  function correctionAt(now) {
    const amount = Math.exp(-(now - correction.at) / CORRECTION_DECAY_MS);
    return { x: correction.x * amount, y: correction.y * amount, z: correction.z * amount };
  }

  function receiveState(state, now) {
    const local = state.players.find((player) => player.id === id);
    if (!local) return;
    const first = !latest;
    const migrated = !first && local.membership !== predicted.membership;
    if (migrated && local.membership < predicted.membership) return;
    if (!first && !migrated && (state.arenaEpoch < latest.arenaEpoch || state.tick <= latest.tick)) return;
    const switched = !first && (migrated || state.arenaEpoch !== latest.arenaEpoch);
    if (first || switched) {
      arena = arenaById(state.arenaId);
      frames = [];
      drawTime = -Infinity;
    }
    lastStateAt = now;
    const sameLife = !switched && predicted?.life === local.life && !local.respawnAt && !predicted.respawnAt;
    pending = sameLife ? pending.filter((group) => group.seq >= local.ack) : [];
    let next = local;
    for (const group of pending) {
      const covered = group.seq === local.ack ? state.tick - local.ackTick + 1 : 0;
      for (let i = covered; i < group.steps.length; i++) next = move(next, group.steps[i], DT, arena.boxes);
    }
    if (sameLife) {
      const previous = correction ? correctionAt(now) : { x: 0, y: 0, z: 0 };
      correction = {
        x: predicted.x + previous.x - next.x,
        y: predicted.y + previous.y - next.y,
        z: predicted.z + previous.z - next.z,
        at: now,
      };
    } else {
      correction = undefined;
      movement = undefined;
      jumpPulse = false;
      firePulse = false;
      previousFire = false;
      nextInputAt = -Infinity;
    }
    predicted = next;
    latest = state;
    frames.push({ state, offset: state.time - now / 1000 });
    while (frames.length > 2 && frames[1].state.time < state.time - FRAME_HISTORY) frames.shift();
    if (first) {
      full = false;
      retry = 250;
      onStatus?.('connected');
    }
    onState?.(state, { first, switched });
  }

  function cancelReconnect() {
    clearTimeout(reconnect);
    reconnect = undefined;
  }

  function awayTooLong() {
    return resumePingAfter !== undefined || (hiddenAt !== undefined && Date.now() - hiddenAt >= INACTIVE_MS);
  }

  function inactive() {
    closed = true;
    cancelReconnect();
    visibility?.removeEventListener('visibilitychange', visibilityChanged);
    onStatus?.('inactive');
  }

  function scheduleReconnect() {
    if (closed || reconnect) return;
    if (awayTooLong()) return inactive();
    if (visibility?.hidden) return;
    const delay = full ? FULL_RETRY_MS + (2 * Math.random() - 1) * FULL_RETRY_JITTER_MS : retry;
    reconnect = setTimeout(() => {
      reconnect = undefined;
      if (awayTooLong()) inactive();
      else if (!visibility?.hidden) connect();
    }, delay);
    if (!full) retry = Math.min(MAX_RECONNECT_MS, retry * 2);
  }

  function disconnect(ws, code) {
    if (socket !== ws || closed) return;
    socket = undefined;
    reset();
    if (code === INACTIVE_CLOSE || awayTooLong()) return inactive();
    const wasFull = full;
    full = code === 1013;
    if (!full || !wasFull) onStatus?.(full ? 'full' : 'disconnected');
    scheduleReconnect();
  }

  function ping(ws) {
    if (ws.readyState !== WebSocket.OPEN || ws.bufferedAmount) return;
    pingSent = { n: ++pingSeq, at: performance.now() };
    ws.send(JSON.stringify({ t: 'ping', n: pingSent.n }));
  }

  function visibilityChanged() {
    if (visibility.hidden) {
      hiddenAt ??= Date.now();
      cancelReconnect();
      return;
    }
    if (hiddenAt !== undefined && Date.now() - hiddenAt >= INACTIVE_MS) {
      resumePingAfter = pingSeq;
      if (socket) {
        lastStateAt = performance.now();
        ping(socket);
      }
    }
    hiddenAt = undefined;
    if (!socket) scheduleReconnect();
  }

  function connect() {
    if (closed) return;
    if (!full) onStatus?.('connecting');
    if (closed) return;
    const ws = socket = new WebSocket(endpoint);
    lastStateAt = performance.now();
    let waitingForClose = false;
    pingTimer = setInterval(() => {
      if (visibility?.hidden) return;
      if (waitingForClose) disconnect(ws);
      else if (performance.now() - lastStateAt >= SNAPSHOT_TIMEOUT_MS) {
        waitingForClose = true;
        ws.close(4000, 'Snapshot timeout');
      } else ping(ws);
    }, PING_MS);
    ws.addEventListener('open', () => ping(ws));
    ws.addEventListener('message', ({ data }) => {
      if (closed || socket !== ws) return;
      const now = performance.now();
      const message = JSON.parse(data);
      if (message.t === 'hello') id = message.id;
      else if (message.t === 'state') receiveState(message, now);
      else if (message.t === 'pong') {
        if (resumePingAfter !== undefined && message.n > resumePingAfter && message.n <= pingSeq) {
          resumePingAfter = undefined;
        }
        if (message.n === pingSent?.n) {
          const rtt = now - pingSent.at;
          latency = Math.round(latency === null ? rtt : mix(latency, rtt, 0.25));
        }
      }
    });
    ws.addEventListener('close', ({ code }) => disconnect(ws, code));
  }

  function sample() {
    if (!latest) return null;
    const now = performance.now();
    const offset = Math.max(...frames.map((frame) => frame.offset));
    drawTime = Math.max(drawTime, Math.min(latest.time, now / 1000 + offset - INTERPOLATION_DELAY));
    const end = frames.findIndex((frame) => frame.state.time >= drawTime);
    const a = frames[Math.max(0, end - 1)].state;
    const b = frames[Math.max(0, end)].state;
    const alpha = a === b ? 1 : (drawTime - a.time) / (b.time - a.time);
    const positions = new Map(a.players.map((player) => [player.id, player]));
    const nextPositions = new Map(b.players.map((player) => [player.id, player]));
    const players = latest.players.map((player) => {
      if (player.id === id) {
        if (!correction) return predicted;
        const delta = correctionAt(now);
        return { ...predicted, x: predicted.x + delta.x, y: predicted.y + delta.y, z: predicted.z + delta.z };
      }
      if (player.respawnAt) return player;
      const from = positions.get(player.id);
      const to = nextPositions.get(player.id);
      if (!to || to.life !== player.life) {
        const spawnFrame = frames.find(({ state }) => state.players.some((pose) => pose.id === player.id && pose.life === player.life));
        return spawnFrame.state.players.find((pose) => pose.id === player.id && pose.life === player.life);
      }
      if (from?.life !== to.life) return to;
      return interpolateRemote(from, to, alpha);
    });
    const previousProjectiles = new Map(a.projectiles.map((projectile) => [projectile.id, projectile]));
    const nextProjectiles = new Map(b.projectiles.map((projectile) => [projectile.id, projectile]));
    const projectiles = latest.projectiles.map((projectile) => {
      const from = previousProjectiles.get(projectile.id);
      const to = nextProjectiles.get(projectile.id);
      return from && to ? lerpPose(from, to, alpha) : to ?? projectile;
    });
    return { ...latest, players, projectiles };
  }

  visibility?.addEventListener('visibilitychange', visibilityChanged);
  connect();
  return {
    get id() { return id; },
    get latency() { return latency; },
    get movement() { return movement; },
    step({ yaw, pitch, x, z, jump, fire, firePressed }) {
      if (!predicted || predicted.respawnAt || socket.readyState !== WebSocket.OPEN) return;
      jumpPulse ||= jump;
      firePulse ||= firePressed || (fire && !previousFire);
      previousFire = fire;
      const scale = Math.max(1, Math.hypot(x, z));
      const step = {
        yaw: yaw % (2 * Math.PI), pitch: Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch)),
        x: x / scale, z: z / scale, jump,
      };
      const now = performance.now();
      if (now >= nextInputAt && pending.length < MAX_UNACKNOWLEDGED && !socket.bufferedAmount) {
        nextInputAt = Math.max(nextInputAt + INPUT_MS, now + INPUT_MS / 2);
        socket.send(JSON.stringify({
          ...step, t: 'input', seq: ++seq, life: predicted.life, arenaEpoch: latest.arenaEpoch,
          roomId: latest.roomId, membership: predicted.membership,
          jump: jumpPulse, fire, firePressed: firePulse,
        }));
        jumpPulse = false;
        firePulse = false;
        pending.push({ seq, steps: [] });
      }
      const group = pending.at(-1);
      if (group && group.steps.length < MAX_UNACKNOWLEDGED) {
        group.steps.push(step);
        const before = predicted;
        predicted = move(before, step, DT, arena.boxes);
        const grounded = before.grounded && predicted.grounded;
        const dx = grounded ? predicted.x - before.x : 0;
        const dz = grounded ? predicted.z - before.z : 0;
        const stepDistance = Math.hypot(dx, dz);
        movement = {
          id, life: predicted.life, at: now / 1000, dx, dz, stepDistance,
          distance: (movement?.distance ?? 0) + stepDistance,
        };
      }
    },
    sample,
    close() {
      closed = true;
      cancelReconnect();
      visibility?.removeEventListener('visibilitychange', visibilityChanged);
      reset();
      socket?.close();
    },
  };
}
