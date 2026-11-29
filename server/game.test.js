import test from 'node:test';
import assert from 'node:assert/strict';
import * as arena from '../shared/arena.js';
import { DT, move, PLAYER_RADIUS, standable } from '../shared/motion.js';
import { botBrain, botInput } from './bots.js';
import { Game } from './game.js';

const box = (x, y, z, w, h, d) => ({ x, y, z, w, h, d });
const floor = box(0, -1, 0, 100, 2, 100);
const pos = (x, z, y = 0) => ({ x, y, z });
const pose = (x, z, y = 0) => ({ ...pos(x, z, y), yaw: 0, pitch: 0, vy: 0, grounded: true });
const controls = (opts = {}) => ({ yaw: 0, pitch: 0, x: 0, z: 0, jump: false, fire: false, ...opts });
const fixture = (opts = {}, bots = 0) => new Game({ bots, arena: { boxes: [floor], spawns: [pos(0, 0), pos(0, -6)], pads: [], navNodes: [], ...opts } });
const player = (g, id) => g.players.get(id);
const input = (g, id, seq, opts) => g.input(id, { seq, life: player(g, id).life, ...controls(opts) });
const advance = (g, ticks) => { for (let i = 0; i < ticks; i++) g.step(); };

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
  for (let i = 0; i < 62; i++) p = move(p, controls({ z: 1 }));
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
  assert.deepEqual(state.players.map(p => [p.hp, p.kills, p.deaths]), [[100, 1, 1], [100, 1, 1]]);
  g.input('a', { seq: 2, life: oldLife, ...controls({ fire: true, z: 1 }) });
  g.step();
  assert.equal(player(g, 'a').ack, 1);
  assert.equal(g.snapshot().shots.length, 2);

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
  Object.assign(player(respawned, 'b'), pose(0, -6));
  input(respawned, 'a', 1, { fire: true });
  assert.equal(respawned.step().players[1].hp, 100);
  const old = recorded();
  Object.assign(player(old, 'b'), pose(2, -6));
  advance(old, 15);
  input(old, 'a', 1, { fire: true });
  assert.equal(old.step().players[1].hp, 100);
});

test('respawn prefers covered candidates at equal crowd counts and avoids occupied footprints', () => {
  const g = duel({ boxes: [floor, box(0, 1.5, 0, 2, 3, 0.2)], spawns: [pos(0, 7), pos(9, -6)] });
  g.damage(player(g, 'a'), 100, 'b');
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
    bot = move(bot, botInput(bot, brain, players, [], arena, tick));
    if (bot.y >= 2.99) climbed = true;
  }
  assert.ok(climbed, `stalled at ${bot.x.toFixed(2)}, ${bot.y.toFixed(2)}, ${bot.z.toFixed(2)}`);
});

test('default solo bots contest pickups, navigate cover and reach the player', () => {
  const game = new Game();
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
