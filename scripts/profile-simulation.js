import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { Game } from '../server/game.js';
import { snapshotWire } from '../server/transport.js';

function percentile(values, fraction) {
  return values.toSorted((a, b) => a - b)[Math.floor(fraction * values.length)];
}

function profile(humans) {
  const game = new Game();
  const ids = Array.from({ length: humans }, () => randomUUID());
  for (const id of ids) game.join(id);
  const costs = [];
  const sizes = [];
  let state;
  for (let tick = 0; tick < 3600; tick++) {
    const start = performance.now();
    for (const [index, id] of ids.entries()) {
      const phase = tick / 60 + index;
      game.input(id, { seq: tick + 1, life: game.players.get(id).life, yaw: phase, pitch: 0, x: Math.sin(phase), z: Math.cos(phase), jump: tick % 90 === 0, fire: true });
    }
    state = game.step();
    if (tick % 2 === 0) {
      const size = Buffer.byteLength(snapshotWire(state));
      if (tick >= 600) sizes.push(size);
    }
    if (tick >= 600) costs.push(performance.now() - start);
  }
  const sum = sizes.reduce((a, b) => a + b, 0);
  return { humans, actors: state.players.length, tickP50ms: +percentile(costs,.50).toFixed(3), tickP99ms: +percentile(costs,.99).toFixed(3), snapshotKBpsPerClient: +(sum / sizes.length * 30 / 1000).toFixed(1) };
}

const rosterSizes = process.argv.slice(2).map(Number);
console.table((rosterSizes.length ? rosterSizes : [1, 2, 8, 16]).map(profile));
