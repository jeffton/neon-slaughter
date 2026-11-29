import { boxes as arenaBoxes } from './arena.js';

export const DT = 1 / 60;
export const WALK_DEAD_ZONE = 0.14;
export const PLAYER_RADIUS = 0.32;
export const PLAYER_HEIGHT = 1.72;
export const EYE_HEIGHT = 1.55;
export const STEP_HEIGHT = 0.25;
const SPEED = 8.4;
const JUMP_SPEED = 7.8;
const GRAVITY = 23;
const EPSILON = 1e-6;

function overlap(a, b, c, d) {
  return a < d - EPSILON && b > c + EPSILON;
}

function horizontalOverlap(x, z, b) {
  return overlap(x - PLAYER_RADIUS, x + PLAYER_RADIUS, b.x - b.w / 2, b.x + b.w / 2)
    && overlap(z - PLAYER_RADIUS, z + PLAYER_RADIUS, b.z - b.d / 2, b.z + b.d / 2);
}

function blocks(x, y, z, b) {
  return horizontalOverlap(x, z, b)
    && overlap(y, y + PLAYER_HEIGHT, b.y - b.h / 2, b.y + b.h / 2);
}

function across(p, axis, distance, boxes) {
  if (!distance) return;
  const side = axis === 'x' ? 'z' : 'x';
  const width = axis === 'x' ? 'w' : 'd';
  const depth = axis === 'x' ? 'd' : 'w';
  const sign = Math.sign(distance);
  let end = p[axis] + distance;
  const hits = [];
  for (const b of boxes) {
    if (!overlap(p[side] - PLAYER_RADIUS, p[side] + PLAYER_RADIUS, b[side] - b[depth] / 2, b[side] + b[depth] / 2)) continue;
    const boundary = b[axis] - sign * (b[width] / 2 + PLAYER_RADIUS);
    if ((boundary - p[axis]) * sign < -EPSILON || (end - boundary) * sign <= EPSILON) continue;
    hits.push({ b, boundary });
  }
  hits.sort((a, b) => (a.boundary - b.boundary) * sign);
  for (const { b, boundary } of hits) {
    const top = b.y + b.h / 2;
    if (!overlap(p.y, p.y + PLAYER_HEIGHT, b.y - b.h / 2, top)) continue;
    const rise = top - p.y;
    const contact = boundary + 2 * EPSILON * sign;
    const x = axis === 'x' ? contact : p.x;
    const z = axis === 'z' ? contact : p.z;
    if (p.grounded && rise > EPSILON && top - p.stepBase <= STEP_HEIGHT + EPSILON
      && !boxes.some(other => blocks(x, top, z, other))) {
      p.y = top;
      continue;
    }
    end = boundary;
    break;
  }
  p[axis] = end;
}

function vertical(p, distance, boxes) {
  let end = p.y + distance;
  p.grounded = false;
  for (const b of boxes) {
    if (!horizontalOverlap(p.x, p.z, b)) continue;
    const bottom = b.y - b.h / 2 - PLAYER_HEIGHT;
    const top = b.y + b.h / 2;
    if (distance > 0 && p.y <= bottom + EPSILON && end > bottom) {
      end = bottom;
      p.vy = 0;
    } else if (distance <= 0 && p.y >= top - EPSILON && end <= top + EPSILON) {
      end = top;
      p.vy = 0;
      p.grounded = true;
    }
  }
  p.y = end;
}

export function move(player, input, dt = DT, boxes = arenaBoxes) {
  const { yaw, pitch } = input;
  const scale = SPEED * dt / Math.max(1, Math.hypot(input.x, input.z));
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  const p = { ...player, yaw, pitch, stepBase: player.y };
  if (input.jump && p.grounded) {
    p.vy = JUMP_SPEED;
    p.grounded = false;
  }
  across(p, 'x', (c * input.x - s * input.z) * scale, boxes);
  across(p, 'z', (-s * input.x - c * input.z) * scale, boxes);
  p.vy -= GRAVITY * dt;
  vertical(p, p.vy * dt, boxes);
  delete p.stepBase;
  return p;
}

export function standable({ x, y, z }, boxes = arenaBoxes) {
  return !boxes.some(b => blocks(x, y, z, b))
    && boxes.some(b => Math.abs(y - (b.y + b.h / 2)) < EPSILON && horizontalOverlap(x, z, b));
}

export function rayBox(x, y, z, dx, dy, dz, b, max) {
  let entry = 0;
  let exit = max;
  const axes = [[x, dx, b.x, b.w], [y, dy, b.y, b.h], [z, dz, b.z, b.d]];
  for (const [origin, direction, center, span] of axes) {
    const lo = center - span / 2;
    const hi = center + span / 2;
    if (Math.abs(direction) < EPSILON) {
      if (origin < lo || origin > hi) return Infinity;
      continue;
    }
    const a = (lo - origin) / direction;
    const b = (hi - origin) / direction;
    entry = Math.max(entry, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (entry > exit) return Infinity;
  }
  return exit > EPSILON ? entry : Infinity;
}

export function coverDistance(origin, direction, max, boxes = arenaBoxes) {
  let distance = max;
  for (const b of boxes) {
    distance = Math.min(distance, rayBox(origin.x, origin.y, origin.z, direction.x, direction.y, direction.z, b, distance));
  }
  return distance;
}
