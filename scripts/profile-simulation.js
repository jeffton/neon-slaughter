import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { Game } from '../server/game.js';
import { arenas } from '../shared/arena.js';
import { snapshotWire } from '../server/transport.js';

function percentile(values, fraction) {
  return values.toSorted((a, b) => a - b)[Math.floor(fraction * values.length)];
}

function profile(humans, arenaName, arena) {
  const game = new Game({ arena, random: () => 0 });
  const ids = Array.from({ length: humans }, () => randomUUID());
  for (const id of ids) game.join(id);
  const costs = [];
  const sizes = [];
  const attackers = new Set();
  let shots = 0;
  let hits = 0;
  let state;
  for (let tick = 0; tick < 3600; tick++) {
    const start = performance.now();
    for (const [index, id] of ids.entries()) {
      const phase = tick / 60 + index;
      game.input(id, { seq: tick + 1, life: game.players.get(id).life, arenaEpoch: game.arenaEpoch, yaw: phase, pitch: 0, x: Math.sin(phase), z: Math.cos(phase), jump: tick % 90 === 0, fire: true });
    }
    state = game.step();
    if (tick % 2 === 0) {
      const size = Buffer.byteLength(snapshotWire(state));
      if (tick >= 600) sizes.push(size);
    }
    if (tick >= 600) {
      costs.push(performance.now() - start);
      for (const shot of game.shots) {
        if (shot.tick !== state.tick) continue;
        attackers.add(shot.player);
        shots++;
        if (shot.hit) hits++;
      }
    }
  }
  assert.ok(ids.every(id => attackers.has(id)), `${arenaName}: not all human actors fired during the sample`);
  assert.ok(hits > 0, `${arenaName}: no attack hit during the sample`);
  const sum = sizes.reduce((a, b) => a + b, 0);
  return {
    arena: arenaName, humans, actors: state.players.length, shots, hits,
    tickP50ms: +percentile(costs, .50).toFixed(3), tickP99ms: +percentile(costs, .99).toFixed(3),
    snapshotKBpsPerClient: +(sum / sizes.length * 30 / 1000).toFixed(1),
  };
}

const rosterSizes = process.argv.slice(2).map(Number);
console.table(arenas.flatMap((arena, index) => (rosterSizes.length ? rosterSizes : [6, 8]).map(humans =>
  profile(humans, arena.name, arena))));
