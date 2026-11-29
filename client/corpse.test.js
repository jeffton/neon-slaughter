import assert from 'node:assert/strict';
import test from 'node:test';
import { fallenPose, floorAt } from './corpse.js';
import { DT, move } from '../shared/motion.js';
import { arenaById } from '../shared/arena.js';

const alive = { id: 'bot:0', life: 8, deaths: 0, respawnAt: 0, x: 2, y: 0, z: -3 };
const dead = { ...alive, deaths: 1, respawnAt: 170, x: 2.7 };
const respawned = { ...alive, life: 9, deaths: 1, x: -15 };

test('remote collapse uses the frozen death pose once, including when the dead snapshots are skipped', () => {
  assert.equal(fallenPose(alive, dead), dead);
  assert.equal(fallenPose(dead, dead), undefined);
  assert.equal(fallenPose(dead, respawned), undefined);
  assert.deepEqual(fallenPose(alive, respawned), { ...alive, deaths: 1 });
  assert.equal(fallenPose(undefined, dead), undefined, 'joining while an opponent is already dead does not replay the death');
  assert.equal(fallenPose(alive, { ...respawned, deaths: 0 }), undefined, 'a reused bot slot is not a death');
});

test('an airborne body catches the gallery on the same footprint as a live actor', () => {
  const pose = { x: 10.5, y: 3.10, z: 4, vy: -10, grounded: false };
  const { boxes } = arenaById("dispatch");
  const landed = move(pose, { x: 0, z: 0, yaw: 0, pitch: 0 }, DT, boxes);
  assert.equal(landed.grounded, true);
  assert.equal(floorAt(pose, boxes), landed.y);
});
