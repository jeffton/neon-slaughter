import assert from 'node:assert/strict';
import test from 'node:test';
import { arenaById } from '../../shared/arena.js';
import { clipContact, contactPlanes } from './fighter-contact.js';

function patches(id, actor) {
  const result = [];
  clipContact(contactPlanes(arenaById(id)), actor, .21, 0,
    (left, right, near, far, y, x, z, spread, opacity) => {
      result.push({ left, right, near, far, y, x, z, spread, opacity });
    });
  return result;
}

test('Prism contacts terminate at deck edges instead of hovering over the court', () => {
  const [stamp, ...others] = patches('prism', { x: 4.88, y: 2, z: 3.1 });
  assert.equal(others.length, 0);
  assert.equal(stamp.y, 2);
  assert.equal(stamp.right, 5);
  assert.ok(stamp.x > stamp.right);
});

test('contacts follow individual stair treads and fade down the rise', () => {
  const stamps = patches('prism', { x: 5.28, y: 2, z: 0 });
  const upper = stamps.find(stamp => stamp.y === 2 && stamp.right === 5.5);
  const lower = stamps.find(stamp => stamp.y === 1.75);
  assert.equal(upper.right, lower.left);
  assert.ok(upper.opacity > lower.opacity && lower.opacity > 0);
});

test('a contact can reach the ground under a shelter but not its overhead roof', () => {
  const underRoof = { x: 17.2, y: 0, z: 9.3 };
  assert.deepEqual(patches('switchyard', underRoof).map(stamp => stamp.y), [0]);
  assert.deepEqual(patches('switchyard', { ...underRoof, y: 1.22 }), []);
});
