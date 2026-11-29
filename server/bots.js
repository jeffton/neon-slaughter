import { coverDistance, rayBox, standable, EYE_HEIGHT, PLAYER_HEIGHT, PLAYER_RADIUS, STEP_HEIGHT } from '../shared/motion.js';
import { STARTER } from '../shared/weapons.js';

const TRACK_INTERVAL = 12;
const TAU = 2 * Math.PI;
const angle = n => Math.atan2(Math.sin(n), Math.cos(n));
const clamp = (n, limit) => Math.max(-limit, Math.min(limit, n));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function walkClear(a, b, boxes) {
  if (Math.abs(a.y - b.y) > STEP_HEIGHT) return false;
  const x = b.x - a.x;
  const z = b.z - a.z;
  const length = Math.hypot(x, z);
  if (length < 0.04) return true;
  const low = Math.min(a.y, b.y);
  const high = Math.max(a.y, b.y) + PLAYER_HEIGHT;
  for (const box of boxes) {
    if (box.y + box.h / 2 <= low + STEP_HEIGHT || box.y - box.h / 2 >= high) continue;
    const diameter = 2 * PLAYER_RADIUS - 1e-5;
    const inflated = { ...box, y: 0, h: 2, w: box.w + diameter, d: box.d + diameter };
    if (rayBox(a.x, 0, a.z, x / length, 0, z / length, inflated, length) < length) return false;
  }
  if (low > STEP_HEIGHT) {
    const samples = Math.ceil(length / PLAYER_RADIUS);
    for (let i = 1; i < samples; i++) {
      const t = i / samples;
      if (!standable({ x: a.x + x * t, y: a.y + (b.y - a.y) * t, z: a.z + z * t }, boxes)) return false;
    }
  }
  return true;
}

function nearest(nodes, p, boxes, skip) {
  let idx = -1;
  let best = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    const b = nodes[i];
    const cost = Math.hypot(p.x - b.x, (p.y - b.y) * 3, p.z - b.z);
    if (i !== skip && cost < best && walkClear(p, b, boxes)) {
      idx = i;
      best = cost;
    }
  }
  if (idx >= 0) return idx;
  for (let i = 0; i < nodes.length; i++) {
    const b = nodes[i];
    const cost = Math.hypot(p.x - b.x, (p.y - b.y) * 3, p.z - b.z);
    if (i !== skip && cost < best) {
      idx = i;
      best = cost;
    }
  }
  return idx;
}

function route(nodes, start, finish) {
  if (start < 0) return [];
  const pending = new Set([start]);
  const costs = new Map([[start, 0]]);
  const parent = new Map();
  while (pending.size) {
    let i = -1;
    for (const j of pending) if (i === -1 || costs.get(j) < costs.get(i)) i = j;
    if (i === finish) {
      const result = [nodes[i]];
      while (parent.has(i)) {
        i = parent.get(i);
        result.unshift(nodes[i]);
      }
      return result;
    }
    pending.delete(i);
    for (const j of nodes[i].links) {
      const cost = costs.get(i) + distance(nodes[i], nodes[j]);
      if (cost >= (costs.get(j) ?? Infinity)) continue;
      costs.set(j, cost);
      parent.set(j, i);
      pending.add(j);
    }
  }
  return [];
}

function visible(bot, target, boxes) {
  const from = { x: bot.x, y: bot.y + EYE_HEIGHT, z: bot.z };
  const x = target.x - bot.x;
  const y = target.y + 1 - from.y;
  const z = target.z - bot.z;
  const len = Math.hypot(x, y, z);
  return len > 0 && coverDistance(from, { x: x / len, y: y / len, z: z / len }, len, boxes) >= len;
}

export function botInput(bot, brain, players, pads, arena, tick) {
  let opponent;
  let canSee = false;
  let score = Infinity;
  for (const p of players.values()) {
    if (p.id === bot.id || p.respawnAt) continue;
    const line = visible(bot, p, arena.boxes);
    const cost = distance(bot, p) + (line ? 0 : 12);
    if (cost < score) {
      score = cost;
      opponent = p;
      canSee = line;
    }
  }
  if (!opponent) return { yaw: bot.yaw, pitch: bot.pitch, x: 0, z: 0, jump: false, fire: false };

  let destination = opponent;
  if (bot.weapon === STARTER && (!canSee || score > 13)) {
    let best = Infinity;
    for (const pad of pads) {
      const cost = distance(bot, pad);
      if (pad.active && cost < best) {
        best = cost;
        destination = pad;
      }
    }
  }
  const fighting = destination === opponent && canSee;
  const direct = fighting && distance(bot, opponent) < 16 && walkClear(bot, opponent, arena.boxes);
  if (direct) {
    brain.path = [];
    brain.finish = -1;
    brain.lastPosition = null;
  } else if (tick >= brain.nextRoute) {
    const nodes = arena.navNodes;
    const finish = nearest(nodes, destination, arena.boxes);
    const stalled = brain.lastPosition && distance(bot, brain.lastPosition) < 0.24;
    if (finish !== brain.finish || stalled) {
      const next = nodes.indexOf(brain.path[0]);
      const start = next >= 0 && !stalled ? next : nearest(nodes, bot, arena.boxes, stalled ? next : -1);
      brain.path = route(nodes, start, finish);
      brain.finish = finish;
    }
    brain.lastPosition = { x: bot.x, y: bot.y, z: bot.z };
    brain.nextRoute = tick + TRACK_INTERVAL;
  }
  while (brain.path.length && distance(bot, brain.path[0]) < 0.72) brain.path.shift();
  const goal = direct ? opponent : brain.path[0] ?? destination;
  const aim = canSee ? opponent : goal;
  const horizontal = Math.hypot(aim.x - bot.x, aim.z - bot.z);
  const rhythm = tick / 60 + brain.personality;
  const desired = Math.atan2(bot.x - aim.x, bot.z - aim.z) + (fighting ? 0.055 * Math.sin(rhythm * 4) : 0);
  const targetPitch = canSee ? Math.atan2(aim.y - bot.y + 1.06 - EYE_HEIGHT, horizontal) + 0.018 * Math.sin(rhythm * 3) : 0;
  const yaw = angle(bot.yaw + clamp(angle(desired - bot.yaw), 0.065));
  const pitch = bot.pitch + clamp(targetPitch - bot.pitch, 0.045);
  const heading = Math.atan2(bot.x - goal.x, bot.z - goal.z);
  let forward = 0.9;
  let strafe = 0;
  if (direct) {
    const preferred = bot.weapon === 'fan' ? 4.2 : 9;
    forward = clamp((horizontal - preferred) / 5, 0.9);
    strafe = Math.sin(rhythm * TAU / 3.3) * 0.78;
  }
  const bearing = heading - yaw;
  return {
    yaw, pitch,
    x: strafe * Math.cos(bearing) - forward * Math.sin(bearing),
    z: strafe * Math.sin(bearing) + forward * Math.cos(bearing),
    jump: goal.y - bot.y > 0.32 && distance(bot, goal) < 1.25 && tick % 23 === 0,
    fire: fighting && horizontal < (bot.weapon === 'fan' ? 16 : 33)
      && Math.abs(angle(desired - yaw)) < 0.075 && Math.abs(targetPitch - pitch) < 0.06
      && Math.sin(rhythm * 5.5) > -0.34,
  };
}

export function botBrain(index) {
  return { personality: (index + 1) * 2.41, nextRoute: 0, finish: -1, path: [], lastPosition: null };
}
