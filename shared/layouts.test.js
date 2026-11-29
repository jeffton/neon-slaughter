import assert from 'node:assert/strict';
import test from 'node:test';
import { arenas } from './arena.js';
import { DT, move, standable } from './motion.js';

for (const arena of arenas.slice(1)) {
  test(`${arena.name} pickup and spawn routes are walkable in both directions`, () => {
    const { navNodes, boxes } = arena;
    const seen = new Set();
    function visit(i) {
      if (seen.has(i)) return;
      seen.add(i);
      for (const j of navNodes[i].links) visit(j);
    }
    visit(0);
    assert.equal(seen.size, navNodes.length);
    for (const p of [...arena.spawns, ...arena.pads, ...navNodes]) assert.ok(standable(p, boxes), JSON.stringify(p));
    const walk = (from, to) => {
      let p = { ...from, grounded: true, vy: 0 };
      const frames = Math.ceil(Math.hypot(from.x - to.x, from.z - to.z) / (8.4 * DT));
      for (let i = 0; i < frames + 15; i++) {
        const dx = to.x - p.x, dz = to.z - p.z;
        const distance = Math.hypot(dx, dz);
        p = move(p, { yaw: Math.atan2(-dx, -dz), pitch: 0, x: 0, z: Math.min(1, distance / (8.4 * DT)) }, DT, boxes);
      }
      assert.ok(Math.hypot(p.x - to.x, p.z - to.z, p.y - to.y) < 0.01, `${JSON.stringify(from)} -> ${JSON.stringify(to)}`);
    };
    for (const n of navNodes) for (const j of n.links) walk(n, navNodes[j]);
    for (const p of [...arena.spawns, ...arena.pads]) {
      const distance = n => Math.hypot(n.x - p.x, n.z - p.z, n.y - p.y);
      walk(p, [...navNodes].sort((a, b) => distance(a) - distance(b))[0]);
    }
  });
}
