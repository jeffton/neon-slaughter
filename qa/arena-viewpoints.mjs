import assert from 'node:assert/strict';
import { EYE_HEIGHT, coverDistance, standable } from '../shared/motion.js';
import { distance, until } from './browser.mjs';
import { aimAtLane, setFixturePosition } from './arena-fixtures.mjs';

const viewpoints = {
  dispatch: [
    ['underpass', [0, 0, -8], [0, 0, 1]],
    ['stair-approach', [-13, 0, -15], [-13, 3, -6]],
  ],
  switchyard: [
    ['shelter-exit', [17, 0, 13], [16, 0, 5.5]],
    ['rails-and-stairs', [4, 0, 13.5], [-1, 0, 1]],
  ],
  prism: [
    ['court-stairs', [0, 0, 12], [0, 2, 3.8]],
    ['south-court', [-13, 0, 13], [-7, 0, 10.7]],
  ],
};
const position = ([x, y, z]) => ({ x, y, z });
const sizes = { landscape: { width: 800, height: 450 }, portrait: { width: 390, height: 640 } };

export async function captureViewpoints(game, arena, observer, peer, capture) {
  const records = [];
  for (const [name, start, end] of viewpoints[arena.id]) {
    const from = position(start), to = position(end);
    assert.ok(standable(from, arena.boxes) && standable(to, arena.boxes), `${arena.id}/${name}: standable eye-level placements`);
    setFixturePosition(game, observer, from);
    setFixturePosition(game, peer, to);
    await until('live cameras and avatars reach art fixture', () =>
      distance(observer.player(), from) < 0.05 && distance(observer.player(peer.id), to) < 0.05);
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const gap = Math.hypot(dx, dy, dz);
    await aimAtLane(observer, dx, dz);
    for (const [orientation, size] of Object.entries(sizes)) {
      await observer.page.setViewportSize(size);
      await observer.page.waitForFunction(width => document.querySelector('canvas').width === width, size.width);
      await capture(observer, `${arena.id}-${name}-${orientation}`);
    }
    records.push({ name, from, to, opponentEyeVisible: coverDistance({ ...from, y: from.y + EYE_HEIGHT },
      { x: dx / gap, y: dy / gap, z: dz / gap }, gap, arena.boxes) >= gap - 0.03 });
  }
  return records;
}
