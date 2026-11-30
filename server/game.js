import { arenas } from '../shared/arena.js';
import { FIGHTERS } from '../shared/fighters.js';
import { DT, EYE_HEIGHT, PLAYER_HEIGHT, PLAYER_RADIUS, coverDistance, move, rayBox, standable } from '../shared/motion.js';
import { DEATH_TICKS } from '../shared/death.js';
import { direction, STARTER, WEAPONS } from '../shared/weapons.js';
import { botBrain, botInput } from './bots.js';

const TICK_RATE = 1 / DT;
export const ARENA_DURATION_TICKS = 300 * TICK_RATE;
const HISTORY_TICKS = 12;
const HOLD_TICKS = 15;
const FX_TICKS = 18;
const PICKUP_SECONDS = 10;
const SPAWN_RADIUS = 8;
const neutral = (yaw, pitch = 0) => ({ yaw, pitch, x: 0, z: 0, jump: false, fire: false });
const clamp = (n, limit) => Math.min(limit, Math.max(-limit, n));
const body = p => ({ x: p.x, y: p.y + PLAYER_HEIGHT / 2, z: p.z, w: PLAYER_RADIUS * 2, h: PLAYER_HEIGHT, d: PLAYER_RADIUS * 2 });
const eye = p => ({ x: p.x, y: p.y + EYE_HEIGHT, z: p.z });
const point = (p, d, length) => ({ x: p.x + d.x * length, y: p.y + d.y * length, z: p.z + d.z * length });

function canSee(a, b, boxes) {
  const x = b.x - a.x;
  const y = b.y - a.y;
  const z = b.z - a.z;
  const len = Math.hypot(x, y, z);
  return len === 0 || coverDistance(a, { x: x / len, y: y / len, z: z / len }, len, boxes) >= len;
}

function occupied(s, rivals) {
  return rivals.some(p => Math.abs(p.y - s.y) < PLAYER_HEIGHT
    && Math.abs(p.x - s.x) < 2 * PLAYER_RADIUS && Math.abs(p.z - s.z) < 2 * PLAYER_RADIUS);
}

function neighboringSpawns(spawns) {
  const gaps = [-1, 0, 1];
  const offset = 3 * PLAYER_RADIUS;
  return gaps.flatMap(x => gaps.flatMap(z => x || z ? spawns.map(s =>
    ({ ...s, x: s.x + x * offset, z: s.z + z * offset })) : []));
}

function spawnCandidates(arena, rivals) {
  const vacant = arena.spawns.filter(s => !occupied(s, rivals));
  if (vacant.length) return vacant;
  const nearby = [...neighboringSpawns(arena.spawns), ...arena.navNodes];
  const safe = nearby.filter(s => standable(s, arena.boxes) && !occupied(s, rivals));
  return safe.length ? safe : arena.spawns;
}

function chooseSpawn(spawns, rivals, boxes, index) {
  let selected;
  let fewest = Infinity;
  let leastVisible = Infinity;
  let farthest = -Infinity;
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[(index + i) % spawns.length];
    let near = 0;
    let visible = 0;
    let closest = Infinity;
    for (const rival of rivals) {
      const distance = Math.hypot(s.x - rival.x, s.y - rival.y, s.z - rival.z);
      if (distance < SPAWN_RADIUS) near++;
      if (canSee(eye(s), eye(rival), boxes)) visible++;
      closest = Math.min(closest, distance);
    }
    if (near < fewest || (near === fewest && (visible < leastVisible || (visible === leastVisible && closest > farthest)))) {
      selected = s;
      fewest = near;
      leastVisible = visible;
      farthest = closest;
    }
  }
  return selected;
}

function freshSpawnPoints(arena, count) {
  const selected = [];
  let vacant = arena.spawns;
  while (selected.length < count && vacant.length) {
    const point = chooseSpawn(vacant, selected, arena.boxes, selected.length);
    selected.push(point);
    vacant = vacant.filter(s => s !== point);
  }
  if (selected.length === count) return selected;
  for (const point of [...neighboringSpawns(arena.spawns), ...arena.navNodes]) {
    if (standable(point, arena.boxes) && !occupied(point, selected)) selected.push(point);
    if (selected.length >= count) break;
  }
  return selected;
}
const serialize = ({ id, x, y, z, yaw, pitch, hp, kills, deaths, weapon, bot, look, name, membership, life, ack, ackTick, vy, grounded, respawnAt }) =>
  ({ id, x, y, z, yaw, pitch, hp, kills, deaths, weapon, bot, look, name, membership, life, ack, ackTick, vy, grounded, respawnAt });

export class Game {
  constructor({ bots = 2, arena, random = Math.random } = {}) {
    this.arenas = arena ? [arena] : arenas;
    this.random = random;
    this.arena = this.arenas[0];
    this.arenaEpoch = 0;
    this.arenaStartedAt = null;
    this.rotationPending = false;
    this.botCount = bots;
    this.botsEnabled = true;
    this.tick = 0;
    this.players = new Map();
    this.inputs = new Map();
    this.brains = new Map();
    this.nextLook = 0;
    this.pads = this.freshPads();
    this.history = [];
    this.shots = [];
    this.projectiles = [];
    this.event = 0;
    this.life = 0;
    this.spawnIndex = 0;
  }

  pickArena(candidates) {
    return candidates[Math.floor(this.random() * candidates.length)];
  }

  freshPads() {
    return this.arena.pads.map(p => ({ ...p, active: true, readyAt: 0 }));
  }

  startArena(arena) {
    this.arena = arena;
    this.arenaEpoch++;
    this.arenaStartedAt = this.tick;
    this.rotationPending = false;
    this.pads = this.freshPads();
    this.history = [];
    this.shots = [];
    this.projectiles = [];
    this.spawnIndex = 0;
  }

  rotateArena() {
    this.startArena(this.pickArena(this.arenas.filter(arena => arena !== this.arena)));
    const spawns = freshSpawnPoints(this.arena, this.players.size);
    let index = 0;
    for (const p of this.players.values()) {
      this.placePlayer(p, spawns[index++]);
      this.clearInput(p);
    }
    return this.snapshot();
  }

  join(id, profile) {
    if (this.players.has(id)) return;
    if (!this.inputs.size) this.startArena(this.pickArena(this.arenas));
    this.add(id, false, profile);
    this.syncBots();
  }

  leave(id) {
    this.remove(id);
    this.syncBots();
    if (!this.inputs.size) {
      this.arenaStartedAt = null;
      this.rotationPending = false;
    }
  }

  chooseLook() {
    const counts = FIGHTERS.map(() => 0);
    for (const player of this.players.values()) if (!player.bot) counts[player.look]++;
    const minimum = Math.min(...counts);
    while (counts[this.nextLook] !== minimum) this.nextLook = (this.nextLook + 1) % counts.length;
    const look = this.nextLook;
    this.nextLook = (look + 1) % counts.length;
    return look;
  }

  add(id, bot, profile = {}) {
    const p = {
      id, bot, ack: 0, kills: profile.kills ?? 0, deaths: profile.deaths ?? 0,
      name: bot ? `Loader ${Number(id.slice(4)) + 1}` : profile.name,
      look: bot ? undefined : profile.look ?? this.chooseLook(),
    };
    this.spawn(p);
    this.players.set(id, p);
    if (!bot) this.inputs.set(id, { current: neutral(p.yaw), pending: null, lastTick: -Infinity, rewindTicks: 0 });
  }

  remove(id) {
    this.players.delete(id);
    this.inputs.delete(id);
    this.brains.delete(id);
    this.projectiles = this.projectiles.filter(orb => orb.player !== id);
  }

  syncBots() {
    const count = this.botsEnabled && this.inputs.size === 1 ? this.botCount : 0;
    for (let i = 0; i < this.botCount; i++) {
      const id = `bot:${i}`;
      if (i < count && !this.players.has(id)) {
        this.add(id, true);
        this.brains.set(id, botBrain(i));
      } else if (i >= count && this.brains.has(id)) this.remove(id);
    }
  }

  setLatency(id, rttMs) {
    const queue = this.inputs.get(id);
    if (queue && Number.isFinite(rttMs)) {
      const travel = Math.max(0, rttMs) / 1000;
      queue.rewindTicks = Math.min(HISTORY_TICKS, Math.round((travel + 0.10) * TICK_RATE));
    }
  }

  input(id, msg, receivedTick = this.tick) {
    const queue = this.inputs.get(id);
    const p = this.players.get(id);
    const { seq, life, arenaEpoch, yaw, pitch, x, z, jump, fire, firePressed } = msg;
    if (!queue || p.respawnAt || arenaEpoch !== this.arenaEpoch || life !== p.life
      || !Number.isSafeInteger(seq) || seq <= (queue.pending?.seq ?? p.ack) || ![yaw, pitch, x, z].every(Number.isFinite)) return;
    queue.pending = {
      seq, yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)), pitch: clamp(pitch, Math.PI / 2 - 0.001),
      x: clamp(x, 1), z: clamp(z, 1), jump: jump === true, fire: fire === true, firePressed: firePressed === true,
      receivedTick: Math.max(this.tick - HISTORY_TICKS, Math.min(this.tick, receivedTick)),
    };
  }

  command(p) {
    if (p.bot) return botInput(p, this.brains.get(p.id), this.players, this.pads, this.arena, this.tick);
    const queue = this.inputs.get(p.id);
    if (queue.pending) {
      const cmd = queue.pending;
      queue.pending = null;
      p.ack = cmd.seq;
      p.ackTick = this.tick;
      queue.lastTick = this.tick;
      queue.current = { ...cmd, jump: false, firePressed: false, receivedTick: undefined };
      cmd.fire ||= cmd.firePressed;
      return cmd;
    }
    return this.tick - queue.lastTick <= HOLD_TICKS ? queue.current : neutral(p.yaw, p.pitch);
  }

  spawn(p) {
    const rivals = [...this.players.values()].filter(rival => rival.id !== p.id && !rival.respawnAt);
    const spawns = spawnCandidates(this.arena, rivals);
    this.placePlayer(p, chooseSpawn(spawns, rivals, this.arena.boxes, this.spawnIndex));
  }

  placePlayer(p, selected) {
    this.spawnIndex++;
    const yaw = selected.yaw ?? Math.atan2(selected.x, selected.z);
    Object.assign(p, {
      x: selected.x, y: selected.y, z: selected.z, yaw, pitch: 0, hp: 100, vy: 0, grounded: false,
      weapon: STARTER, life: ++this.life, readyAt: this.tick, respawnAt: 0,
    });
    const brain = this.brains.get(p.id);
    if (brain) Object.assign(brain, { nextRoute: 0, finish: -1, path: [], lastPosition: null });
  }

  clearInput(p) {
    const queue = this.inputs.get(p.id);
    if (!queue) return;
    queue.pending = null;
    queue.current = neutral(p.yaw);
    queue.lastTick = -Infinity;
  }

  damage(p, amount, player) {
    if (p.respawnAt) return false;
    p.hp = Math.max(0, p.hp - amount);
    if (p.hp > 0) return false;
    const attacker = this.players.get(player);
    if (attacker && attacker.id !== p.id) attacker.kills++;
    p.deaths++;
    p.respawnAt = this.tick + DEATH_TICKS;
    p.vy = 0;
    this.clearInput(p);
    this.rotationPending = this.arenaStartedAt !== null && this.arenas.length > 1
      && this.tick - this.arenaStartedAt >= ARENA_DURATION_TICKS;
    return true;
  }

  pickups() {
    for (const pad of this.pads) {
      if (!pad.active && this.tick >= pad.readyAt) pad.active = true;
      if (!pad.active) continue;
      for (const p of this.players.values()) {
        if (p.respawnAt || Math.abs(p.y - pad.y) > 1 || Math.hypot(p.x - pad.x, p.z - pad.z) > 0.85) continue;
        p.weapon = pad.weapon;
        pad.readyAt = this.tick + TICK_RATE * PICKUP_SECONDS;
        pad.active = false;
        break;
      }
    }
  }

  rewind(p, receivedTick) {
    const ticks = this.inputs.get(p.id)?.rewindTicks ?? 0;
    if (!ticks || !this.history.length) return this.players.values();
    const target = Math.max(this.tick - HISTORY_TICKS, (receivedTick ?? this.tick) - ticks);
    for (let i = this.history.length - 1; i >= 0; i--) {
      if (this.history[i].tick <= target) return this.history[i].players;
    }
    return this.history[0].players;
  }

  trace(origin, dir, range, players, owner) {
    let distance = coverDistance(origin, dir, range, this.arena.boxes);
    let hit = null;
    for (const p of players) {
      if (p.id === owner) continue;
      const current = this.players.get(p.id);
      if (!current || current.respawnAt || current.life !== p.life) continue;
      const length = rayBox(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, body(p), distance);
      if (length < distance) {
        distance = length;
        hit = p;
      }
    }
    return { end: point(origin, dir, distance), distance, hit };
  }

  shot(player, weapon, origin, end, hit, kill) {
    this.shots.push({
      id: ++this.event, player, weapon, ...origin, endX: end.x, endY: end.y, endZ: end.z,
      hit: hit?.id ?? null, kill, tick: this.tick,
    });
  }

  fire(p, cmd, impacts) {
    if (this.tick < p.readyAt) return;
    const weapon = p.weapon;
    const spec = WEAPONS[weapon];
    p.readyAt = this.tick + Math.ceil(spec.cooldown * TICK_RATE);
    const origin = eye(p);
    const dir = direction(p.yaw, p.pitch);
    if (spec.speed) {
      const vx = dir.x * spec.speed;
      const vy = dir.y * spec.speed;
      const vz = dir.z * spec.speed;
      this.projectiles.push({ id: ++this.event, player: p.id, life: p.life, weapon, ...origin, vx, vy, vz, range: spec.range, dir });
      this.shot(p.id, weapon, origin, point(origin, dir, 0.4), null, false);
      return;
    }
    const targets = [...this.rewind(p, cmd.receivedTick)];
    const rays = spec.spread ?? [[0, 0]];
    for (const [yaw, pitch] of rays) {
      const { end, hit } = this.trace(origin, direction(p.yaw + yaw, p.pitch + pitch), spec.range, targets, p.id);
      impacts.push({ player: p.id, weapon, origin, end, id: hit?.id, life: hit?.life });
    }
  }

  resolve(impacts) {
    for (const { player, weapon, origin, end, id, life } of impacts) {
      const target = this.players.get(id);
      const valid = target && !target.respawnAt && target.life === life ? target : null;
      const kill = valid ? this.damage(target, WEAPONS[weapon].damage, player) : false;
      if (this.rotationPending) return;
      this.shot(player, weapon, origin, end, valid, kill);
    }
  }

  splash(orb, contact, hit) {
    const spec = WEAPONS[orb.weapon];
    const impact = point(contact, orb.dir, -0.015);
    const victims = [...this.players.values()];
    for (const p of victims) {
      if (p.respawnAt) continue;
      const x = p.x - impact.x;
      const y = p.y + PLAYER_HEIGHT / 2 - impact.y;
      const z = p.z - impact.z;
      const distance = Math.hypot(x, y, z);
      if (p !== hit && (distance >= spec.splash
        || (distance > 0 && coverDistance(impact, { x: x / distance, y: y / distance, z: z / distance }, distance, this.arena.boxes) < distance))) continue;
      const amount = p === hit ? spec.damage : Math.ceil(spec.damage * 0.65 * (1 - distance / spec.splash));
      const kill = this.damage(p, amount, orb.player);
      if (this.rotationPending) return;
      this.shot(orb.player, orb.weapon, impact, contact, p, kill);
    }
    this.shot(orb.player, orb.weapon, impact, contact, null, false);
  }

  liveProjectile(orb) {
    const owner = this.players.get(orb.player);
    return owner && !owner.respawnAt && owner.life === orb.life;
  }

  advanceProjectiles() {
    this.projectiles = this.projectiles.filter(orb => {
      if (this.rotationPending || !this.liveProjectile(orb)) return false;
      const range = Math.min(WEAPONS[orb.weapon].speed * DT, orb.range);
      const trace = this.trace(orb, orb.dir, range, this.players.values(), orb.player);
      if (trace.distance < range) {
        this.splash(orb, trace.end, trace.hit);
        return false;
      }
      Object.assign(orb, trace.end);
      orb.range -= range;
      return orb.range > 0;
    });
  }

  step() {
    this.tick++;
    if (this.rotationPending) return this.rotateArena();
    const actions = [];
    for (const old of this.players.values()) {
      if (old.respawnAt) continue;
      const cmd = this.command(old);
      const p = move(old, cmd, DT, this.arena.boxes);
      this.players.set(p.id, p);
      if (p.y < -8) {
        this.damage(p, p.hp);
        if (this.rotationPending) return this.rotateArena();
      } else if (cmd.fire) actions.push({ p, cmd });
    }
    this.pickups();
    this.advanceProjectiles();
    if (this.rotationPending) return this.rotateArena();
    const impacts = [];
    for (const { p, cmd } of actions) if (!p.respawnAt) this.fire(p, cmd, impacts);
    this.resolve(impacts);
    if (this.rotationPending) return this.rotateArena();
    this.projectiles = this.projectiles.filter(orb => this.liveProjectile(orb));
    for (const p of this.players.values()) {
      if (p.respawnAt && this.tick >= p.respawnAt) this.spawn(p);
    }
    this.history.push({ tick: this.tick, players: [...this.players.values()].map(serialize) });
    if (this.history.length > HISTORY_TICKS + 1) this.history.shift();
    this.shots = this.shots.filter(s => s.tick > this.tick - FX_TICKS);
    return this.snapshot();
  }

  snapshot() {
    return {
      t: 'state', tick: this.tick, time: this.tick * DT, arenaId: this.arena.id, arenaEpoch: this.arenaEpoch,
      players: [...this.players.values()].map(serialize),
      pickups: this.pads.map(({ id, active, readyAt }) => ({ id, active, readyAt: active ? 0 : readyAt * DT })),
      shots: this.shots.map(({ tick, ...s }) => s),
      projectiles: this.projectiles.map(({ id, player, weapon, x, y, z, vx, vy, vz }) => ({ id, player, weapon, x, y, z, vx, vy, vz })),
    };
  }
}

export default Game;
