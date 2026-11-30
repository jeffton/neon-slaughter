import test from 'node:test';
import assert from 'node:assert/strict';
import { arenaById, arenas } from '../shared/arena.js';
import { coverDistance, DT, EYE_HEIGHT, move, PLAYER_HEIGHT, PLAYER_RADIUS, standable } from '../shared/motion.js';
import { botBrain, botInput } from './bots.js';
import { ARENA_DURATION_TICKS, Game } from './game.js';
import { DEATH_TICKS } from '../shared/death.js';
import { FIGHTERS } from '../shared/fighters.js';

const box = (x, y, z, w, h, d) => ({ x, y, z, w, h, d });
const floor = box(0, -1, 0, 100, 2, 100);
const pos = (x, z, y = 0) => ({ x, y, z });
const pose = (x, z, y = 0) => ({ ...pos(x, z, y), yaw: 0, pitch: 0, vy: 0, grounded: true });
const controls = (opts = {}) => ({ yaw: 0, pitch: 0, x: 0, z: 0, jump: false, fire: false, ...opts });
const arena = arenaById('dispatch');
const fixture = (opts = {}, bots = 0) => new Game({ bots, arena: { id: 'dispatch', boxes: [floor], spawns: [pos(0, 0), pos(0, -6)], pads: [], navNodes: [], ...opts } });
const player = (g, id) => g.players.get(id);
const input = (g, id, seq, opts) => g.input(id, { seq, life: player(g, id).life, arenaEpoch: g.arenaEpoch, ...controls(opts) });
const advance = (g, ticks) => { for (let i = 0; i < ticks; i++) g.step(); };

test('human looks remain distinct across joins, departures, deaths and arena rotation', () => {
  const game = new Game();
  const ids = FIGHTERS.map((_, i) => `human:${i}`);
  ids.forEach(id => game.join(id));
  const looks = () => game.snapshot().players.filter(p => !p.bot).map(p => p.look);
  const original = looks();
  assert.equal(new Set(original).size, FIGHTERS.length);
  game.damage(player(game, ids[0]), 100, ids[1]);
  advance(game, DEATH_TICKS);
  game.rotateArena();
  assert.deepEqual(looks(), original);
  game.leave(ids[0]);
  game.join('newcomer');
  assert.equal(player(game, 'newcomer').look, original[0]);
});

function duel(opts) {
  const g = fixture(opts);
  g.join('a');
  g.join('b');
  Object.assign(player(g, 'a'), pose(0, 0));
  Object.assign(player(g, 'b'), pose(0, -6));
  return g;
}

test('the motor climbs real steps and keeps head clear of a low ceiling', () => {
  let p = pose(13, 14);
  for (let i = 0; i < 62; i++) p = move(p, controls({ z: 1 }), DT, arena.boxes);
  assert.equal(p.y, 3);
  assert.ok(p.grounded && p.z < 6);
  let jumping = pose(0, 0);
  const ceiling = box(0, 2.6, 0, 4, 0.2, 4);
  for (let i = 0; i < 36; i++) {
    jumping = move(jumping, controls({ jump: i === 0 }), DT, [floor, ceiling]);
    assert.ok(jumping.y <= 0.780001);
  }
  assert.ok(jumping.grounded);
});

test('input is consumed once per tick, controls expire and jump does not repeat', () => {
  const g = fixture();
  g.join('a');
  advance(g, 1);
  input(g, 'a', 1, { z: 1 });
  input(g, 'a', 2, { z: 1, yaw: 0, jump: true });
  assert.equal(player(g, 'a').z, 0);
  const { players: [first] } = g.step();
  assert.equal(first.ack, 2);
  assert.ok(first.y > 0 && Math.abs(first.z + 0.14) < 1e-8);
  advance(g, 50);
  assert.ok(player(g, 'a').grounded);
  assert.ok(Math.abs(player(g, 'a').z + 2.24) < 1e-8);
});

test('the server retains pickup weapon while pad recharges, with one winner per activation', () => {
  const g = duel({ pads: [{ id: 'fan', ...pos(0, 0), weapon: 'fan' }] });
  Object.assign(player(g, 'b'), pose(0.8, 0));
  const consumed = g.step();
  assert.deepEqual(consumed.pickups, [{ id: 'fan', active: false, readyAt: 601 * DT }]);
  assert.equal(player(g, 'a').weapon, 'fan');
  assert.equal(player(g, 'b').weapon, 'stitch');
  Object.assign(player(g, 'a'), pose(2, 0));
  Object.assign(player(g, 'b'), pose(4, 0));
  advance(g, 600);
  assert.deepEqual(g.snapshot().pickups, [{ id: 'fan', active: true, readyAt: 0 }]);
  assert.equal(player(g, 'a').weapon, 'fan');
});

test('solo opponents are recreated with a distinct life after a human joins and leaves', () => {
  const g = fixture({}, 2);
  g.join('a');
  const bots = g.snapshot().players.filter(p => p.bot);
  assert.equal(bots.length, 2);
  g.join('b');
  assert.equal(g.snapshot().players.length, 2);
  g.leave('b');
  const replacements = g.snapshot().players.filter(p => p.bot);
  assert.equal(replacements.length, 2);
  assert.ok(replacements.every(p => !bots.some(old => p.life === old.life)));
  g.leave('a');
  assert.equal(g.snapshot().players.length, 0);
});

test('same-step fire allows trades; stale triggers and orbs cannot survive player death', () => {
  const g = duel();
  const oldLife = player(g, 'a').life;
  player(g, 'a').hp = 10;
  player(g, 'b').hp = 10;
  input(g, 'a', 1, { fire: true });
  input(g, 'b', 1, { fire: true, yaw: Math.PI });
  const state = g.step();
  assert.deepEqual(state.players.map(p => [p.hp, p.kills, p.deaths]), [[0, 1, 1], [0, 1, 1]]);
  input(g, 'a', 2, { life: oldLife, fire: true, z: 1 });
  g.step();
  assert.equal(player(g, 'a').ack, 1);
  assert.equal(g.snapshot().shots.length, 2);

  advance(g, DEATH_TICKS - 1);
  assert.ok(g.snapshot().players.every(p => p.hp === 100 && p.respawnAt === 0));
  player(g, 'a').weapon = 'orb';
  input(g, 'a', 3, { fire: true });
  assert.equal(g.step().projectiles.length, 1);
  g.damage(player(g, 'a'), 100, 'b');
  assert.equal(g.step().projectiles.length, 0);
});

test('rewind is bounded, wall first, and rejects a respawned life', () => {
  function recorded(opts) {
    const g = duel(opts);
    g.setLatency('a', 1e6);
    advance(g, 16);
    return g;
  }
  const visible = recorded();
  Object.assign(player(visible, 'b'), pose(2, -6));
  advance(visible, 2);
  input(visible, 'a', 1, { fire: true });
  assert.equal(visible.step().players[1].hp, 81);
  const wall = recorded({ boxes: [floor, box(0, 1.5, -3, 2, 3, 0.2)] });
  input(wall, 'a', 1, { fire: true });
  assert.equal(wall.step().players[1].hp, 100);
  assert.ok(Math.abs(wall.snapshot().shots[0].endZ + 2.9) < 1e-8);
  const respawned = recorded();
  respawned.damage(player(respawned, 'b'), 100, 'a');
  advance(respawned, DEATH_TICKS);
  Object.assign(player(respawned, 'b'), pose(0, -6));
  input(respawned, 'a', 1, { fire: true });
  assert.equal(respawned.step().players[1].hp, 100);
  const old = recorded();
  Object.assign(player(old, 'b'), pose(2, -6));
  advance(old, 15);
  input(old, 'a', 1, { fire: true });
  assert.equal(old.step().players[1].hp, 100);
});

test('dead players freeze, cannot block rewind or consume pickups, and need new-life input', () => {
  const g = duel({ pads: [{ id: 'fan', ...pos(0, -6), weapon: 'fan' }] });
  g.pads[0].active = false;
  g.pads[0].readyAt = 8;
  g.join('c');
  Object.assign(player(g, 'c'), pose(0, -10));
  g.setLatency('a', 1e6);
  advance(g, 7);
  const before = { ...player(g, 'b') };
  input(g, 'b', 1, { z: 1, jump: true, fire: true });
  assert.equal(g.damage(player(g, 'b'), 100, 'a'), true);
  assert.equal(g.damage(player(g, 'b'), 100, 'a'), false);
  input(g, 'a', 1, { fire: true });
  const state = g.step();
  assert.equal(player(g, 'c').hp, 81);
  assert.equal(state.pickups[0].active, true);
  assert.equal(state.shots.some(s => s.player === 'b'), false);
  input(g, 'b', 2, { yaw: 1, z: 1, fire: true });
  advance(g, DEATH_TICKS - 2);
  const dead = player(g, 'b');
  assert.deepEqual([dead.x, dead.y, dead.z, dead.yaw, dead.life], [before.x, before.y, before.z, before.yaw, before.life]);
  assert.deepEqual([dead.hp, dead.deaths, dead.respawnAt, player(g, 'a').kills], [0, 1, g.tick + 1, 1]);
  g.step();
  const spawned = { ...player(g, 'b') };
  assert.equal(spawned.respawnAt, 0);
  assert.notEqual(spawned.life, before.life);
  input(g, 'b', 3, { life: before.life, z: 1, fire: true, jump: true });
  g.step();
  assert.deepEqual([player(g, 'b').x, player(g, 'b').z], [spawned.x, spawned.z]);
  assert.equal(g.snapshot().shots.some(s => s.player === 'b'), false);
  input(g, 'b', 4, { z: 1, fire: true });
  g.step();
  assert.equal(player(g, 'b').ack, 4);
  assert.ok(g.snapshot().shots.some(s => s.player === 'b'));
  advance(g, DEATH_TICKS + 1);
  assert.equal(player(g, 'b').life, spawned.life);
});

test('leaving during death cancels respawn for humans and removed solo bots', () => {
  const g = fixture({}, 1);
  g.join('a');
  g.damage(player(g, 'bot:0'), 100, 'a');
  g.join('b');
  g.damage(player(g, 'b'), 100, 'a');
  g.leave('b');
  const life = player(g, 'bot:0').life;
  advance(g, DEATH_TICKS);
  assert.equal(player(g, 'b'), undefined);
  assert.equal(player(g, 'bot:0').life, life);
});

test('respawn prefers covered candidates at equal crowd counts and avoids occupied footprints', () => {
  const g = duel({ boxes: [floor, box(0, 1.5, 0, 2, 3, 0.2)], spawns: [pos(0, 7), pos(9, -6)] });
  g.damage(player(g, 'a'), 100, 'b');
  advance(g, DEATH_TICKS);
  assert.equal(player(g, 'a').z, 7);
  const crowded = fixture({ spawns: [pos(0, 0)], boxes: [floor, box(1.2, 1.5, 0, 0.5, 3, 2)] });
  crowded.join('a');
  crowded.join('b');
  const b = player(crowded, 'b');
  assert.ok(standable(b, crowded.arena.boxes));
  assert.ok(Math.max(Math.abs(b.x), Math.abs(b.z)) >= 2 * PLAYER_RADIUS);
});

test('a routing bot crosses long edges and climbs to a rival above the freight bridge', () => {
  const opponent = { ...pose(0, 0, 3), id: 'human' };
  let bot = { ...pose(0, -14.5), id: 'bot', weapon: 'lance' };
  const brain = botBrain(0);
  let climbed = false;
  for (let tick = 1; tick <= 600; tick++) {
    const players = new Map([[bot.id, bot], [opponent.id, opponent]]);
    bot = move(bot, botInput(bot, brain, players, [], arena, tick), DT, arena.boxes);
    if (bot.y >= 2.99) climbed = true;
  }
  assert.ok(climbed, `stalled at ${bot.x.toFixed(2)}, ${bot.y.toFixed(2)}, ${bot.z.toFixed(2)}`);
});

test('default solo bots contest pickups, navigate cover and reach the player', () => {
  const game = new Game({ arena });
  game.join('human');
  const collected = new Set();
  for (let i = 0; i < 3600; i++) {
    for (const p of game.step().players) if (p.bot) collected.add(p.weapon);
  }
  const state = game.snapshot();
  assert.ok(state.players.find(p => p.id === 'human').deaths > 0);
  assert.ok(state.players.filter(p => p.bot).every(p => p.kills > 0 && p.deaths > 0));
  assert.ok(['fan', 'lance', 'orb'].every(weapon => collected.has(weapon)));
});

test('only admission to an empty room draws a starting map and starts a clock', () => {
  const draws = arenas.map((_, i) => (i + 0.5) / arenas.length);
  const game = new Game({ random: () => draws.shift() });
  assert.equal(draws.length, arenas.length);
  for (const [i, arena] of arenas.entries()) {
    advance(game, ARENA_DURATION_TICKS + 15);
    assert.equal(game.arenaStartedAt, null);
    game.join('first');
    const start = game.tick;
    assert.equal(game.arenaStartedAt, start);
    assert.equal(game.arena, arena);
    assert.equal(game.arenaEpoch, i + 1);
    assert.equal(game.brains.size, 2);

    const first = player(game, 'first');
    first.hp = 45;
    first.kills = 3;
    first.weapon = 'lance';
    game.pads[0].active = false;
    game.pads[0].readyAt = start + 100;
    advance(game, 5);
    game.join('late');
    assert.equal(game.arenaStartedAt, start);
    assert.equal(game.arenaEpoch, i + 1);
    assert.equal(game.brains.size, 0);
    assert.ok(game.pads.every(p => arena.pads.some(old => old.id === p.id)));
    const remaining = player(game, 'first');
    assert.deepEqual([remaining.life, remaining.hp, remaining.kills, remaining.weapon], [first.life, 45, 3, 'lance']);
    assert.equal(game.pads[0].active, false);
    game.leave('late');
    assert.equal(game.arenaStartedAt, start);
    game.leave('first');
    assert.equal(game.players.size, 0);
    assert.equal(game.brains.size, 0);
    assert.equal(game.arenaStartedAt, null);
  }
  assert.equal(draws.length, 0);
});

test('five minutes start on the first join after a long idle and a pre-dead player cannot trigger rotation', () => {
  const game = new Game({ bots: 0, random: () => 0 });
  assert.equal(ARENA_DURATION_TICKS * DT, 300);
  advance(game, ARENA_DURATION_TICKS * 2);
  game.join('a');
  const start = game.tick;
  advance(game, ARENA_DURATION_TICKS - 2);
  game.join('b');
  Object.assign(player(game, 'a'), pose(0, 10));
  Object.assign(player(game, 'b'), pose(0, 8), { hp: 1 });
  input(game, 'a', 1, { firePressed: true });
  const tooEarly = game.step();
  assert.equal(tooEarly.tick, start + ARENA_DURATION_TICKS - 1);
  assert.equal(tooEarly.players[1].hp, 0);
  assert.equal(tooEarly.arenaEpoch, 1);
  const threshold = game.step();
  assert.equal(threshold.tick, start + ARENA_DURATION_TICKS);
  assert.equal(threshold.arenaEpoch, 1);
  advance(game, DEATH_TICKS);
  assert.equal(game.arenaEpoch, 1);
  Object.assign(player(game, 'a'), pose(0, 10), { weapon: 'lance', readyAt: game.tick });
  Object.assign(player(game, 'b'), pose(0, 8), { hp: 1, weapon: 'lance', readyAt: game.tick });
  input(game, 'a', 2, { firePressed: true });
  input(game, 'b', 1, { yaw: Math.PI, firePressed: true });
  const rotated = game.step();
  assert.equal(rotated.arenaEpoch, 2);
  assert.equal(rotated.arenaId, arenas[1].id);
  assert.equal(game.arenaStartedAt, rotated.tick);
  assert.deepEqual(rotated.players.map(({ kills, deaths, hp }) => [kills, deaths, hp]), [[2, 0, 100], [0, 2, 100]]);
  assert.deepEqual(rotated.shots, []);
  player(game, 'b').y = -9;
  assert.equal(game.step().arenaEpoch, 2, 'new arena gets a full five minutes');
});

test('a last departure cancels a pending death rotation and the next first human gets a clean world', () => {
  const draws = [0, 0.99];
  const game = new Game({ bots: 1, random: () => draws.shift() });
  game.join('a');
  const oldLife = player(game, 'a').life;
  const oldBrain = game.brains.get('bot:0');
  game.tick += ARENA_DURATION_TICKS;
  assert.equal(game.arenaEpoch, 1);
  game.damage(player(game, 'bot:0'), 100, 'a');
  assert.equal(game.rotationPending, true);
  game.leave('a');
  assert.equal(game.step().arenaEpoch, 1);
  game.join('b');
  const fresh = game.snapshot();
  assert.equal(fresh.arenaId, 'prism');
  assert.equal(fresh.arenaEpoch, 2);
  assert.ok(fresh.players.every(p => p.life > oldLife && p.kills === 0 && p.deaths === 0 && p.hp === 100));
  assert.ok(fresh.pickups.every(pad => pad.active));
  assert.notEqual(game.brains.get('bot:0'), oldBrain);
  assert.deepEqual([fresh.shots, fresh.projectiles, game.history], [[], [], []]);
});

test('a bot death rotates atomically and clears the outgoing world, preserving scores and session state', () => {
  const game = new Game({ bots: 1, random: () => 0 });
  game.join('a');
  game.arenaStartedAt = -ARENA_DURATION_TICKS;
  Object.assign(player(game, 'a'), pose(0, 10), { kills: 7, deaths: 2, hp: 45, weapon: 'orb' });
  Object.assign(player(game, 'bot:0'), pose(0, 8), { kills: 3, deaths: 1, hp: 1 });
  const previous = game.step();
  const oldBrain = game.brains.get('bot:0');
  game.setLatency('a', 90);
  game.pads[0].active = false;
  game.pads[0].readyAt = game.tick + 600;
  input(game, 'a', 1, { firePressed: true });
  assert.equal(game.step().projectiles.length, 1);
  Object.assign(player(game, 'a'), pose(0, 10), { weapon: 'lance', readyAt: game.tick });
  Object.assign(player(game, 'bot:0'), pose(0, 8), { hp: 1 });
  input(game, 'a', 2, { firePressed: true });
  const state = game.step();
  assert.equal(state.arenaEpoch, 2);
  assert.notEqual(state.arenaId, previous.arenaId);
  assert.deepEqual(state.players.map(({ kills, deaths, hp, weapon, respawnAt }) => [kills, deaths, hp, weapon, respawnAt]),
    [[8, 2, 100, 'stitch', 0], [3, 2, 100, 'stitch', 0]]);
  for (const p of state.players) {
    assert.ok(p.life > previous.players.find(old => old.id === p.id).life);
    assert.ok(game.arena.spawns.some(s => p.x === s.x && p.y === s.y && p.z === s.z));
  }
  assert.deepEqual(state.pickups, game.arena.pads.map(({ id }) => ({ id, active: true, readyAt: 0 })));
  assert.deepEqual(state.projectiles, []);
  assert.deepEqual(state.shots, []);
  assert.deepEqual(game.history, []);
  assert.deepEqual(oldBrain.path, []);
  assert.equal(game.inputs.get('a').rewindTicks, 11);
  assert.equal(player(game, 'a').ack, 2);
  input(game, 'a', 100, { arenaEpoch: 1, x: 1, firePressed: true, jump: true });
  assert.equal(game.inputs.get('a').pending, null);
  input(game, 'a', 3, { yaw: player(game, 'a').yaw });
  assert.equal(game.step().players[0].ack, 3);
});

test('a room at capacity gets distinct standable positions on every destination arena', () => {
  for (const [i, destination] of arenas.entries()) {
    const initial = (i + 1) % arenas.length;
    const alternate = arenas.filter((_, index) => index !== initial).indexOf(destination);
    const draws = [(initial + 0.5) / arenas.length, (alternate + 0.5) / (arenas.length - 1)];
    const game = new Game({ bots: 0, random: () => draws.shift() });
    game.join('trigger');
    const trigger = player(game, 'trigger');
    for (let i = 1; i < 64; i++) game.players.set(i, { ...trigger, id: i, respawnAt: 2 });
    trigger.y = -9;
    game.arenaStartedAt = -ARENA_DURATION_TICKS;
    const state = game.step();
    assert.equal(state.arenaId, destination.id);
    const positions = state.players;
    assert.equal(positions.length, 64);
    const [a, b] = positions;
    const delta = [b.x - a.x, b.y - a.y, b.z - a.z];
    const range = Math.hypot(...delta);
    const [x, y, z] = delta.map(n => n / range);
    assert.ok(coverDistance({ ...a, y: a.y + EYE_HEIGHT }, { x, y, z }, range, destination.boxes) < range);
    for (const [i, p] of positions.entries()) {
      assert.ok(standable(p, destination.boxes));
      assert.ok(!positions.slice(0, i).some(q => Math.abs(q.y - p.y) < PLAYER_HEIGHT
        && Math.abs(q.x - p.x) < 2 * PLAYER_RADIUS && Math.abs(q.z - p.z) < 2 * PLAYER_RADIUS));
    }
  }
});
