import assert from 'node:assert/strict';
import test from 'node:test';
import { arenas } from './arena.js';
import { DT, EYE_HEIGHT, coverDistance, move, standable } from './motion.js';

test('Prism starts have real cover from one another and a choice of exits', () => {
  const { boxes, spawns } = arenas.find(a => a.id === 'prism');
  for (const spawn of spawns) {
    for (const rival of spawns) {
      if (rival === spawn) continue;
      const dx = rival.x - spawn.x, dz = rival.z - spawn.z;
      const gap = Math.hypot(dx, dz);
      const eye = { ...spawn, y: spawn.y + EYE_HEIGHT };
      assert.ok(coverDistance(eye, { x: dx / gap, y: 0, z: dz / gap }, gap, boxes) < gap,
        `uncovered start: (${spawn.x}, ${spawn.z}) to (${rival.x}, ${rival.z})`);
    }
    const headings = Array.from({ length: 16 }, (_, i) => i * Math.PI / 8);
    const exits = headings.filter(yaw => {
      let p = { ...spawn, grounded: true, vy: 0 };
      for (let i = 0; i < 22; i++) p = move(p, { yaw, pitch: 0, x: 0, z: 1 }, DT, boxes);
      return Math.hypot(p.x - spawn.x, p.z - spawn.z) >= 3;
    });
    assert.ok(exits.some(a => exits.some(b => Math.cos(a - b) < 0.001)), `one-way spawn: ${JSON.stringify(spawn)}`);
  }
});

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
