import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { arenaFixtures } from '../../client/arena-art/fixtures.js';
import { sceneKit } from '../../client/arena-art/surfaces.js';
import { arenaById } from '../../shared/arena.js';
import { fixtureStorage, lightRows, lightSideOffsets } from '../../client/arena-art/light-volume.js';
import { createOcclusion } from './occlusion.mjs';
import { bakeIrradiance, spacing } from './irradiance.mjs';
import { packRoomContact } from './room-contact.mjs';

const floor = { x: 0, y: -.25, z: 0, w: 10, h: .5, d: 10, mat: 'floor' };
const arena = { id: 'dispatch', boxes: [floor] };
const lamp = { face: [0, -1, 0], power: .55, reach: 5.2 };

function field(wall) {
  const root = new T.Group();
  const kit = sceneKit(root);
  kit.box(0x687983, floor.x, floor.y, floor.z, floor.w, floor.h, floor.d);
  kit.lamp(lamp, 'box', 0xbb44ff, -1, 2.85, 0, .08, .03, 6);
  if (wall) kit.box(0x111823, .13, 1.65, 0, .22, 3.3, 10);
  kit.flush();
  return bakeIrradiance(arena, arenaFixtures(root), createOcclusion(root));
}

function blueAt(grid, [x, y, z], side) {
  const [width, height] = grid.size;
  const offset = (z * lightRows * height + y) * width + x + lightSideOffsets(grid.size)[side];
  return grid.data[offset * 4 + 2] / 255;
}

function blue(grid, point, side = 2) {
  return blueAt(grid, point.map((v, i) => Math.floor((v - grid.min[i]) / spacing[i])), side) ** 4;
}

function filteredFloorBlue(grid, [x, y, z]) {
  const uv = [x, y + .04, z].map((v, i) => (v - grid.min[i]) / spacing[i] - .5);
  const cell = uv.map(Math.floor), frac = uv.map((v, i) => v - cell[i]);
  let value = 0;
  for (const z of [0, 1]) for (const y of [0, 1]) for (const x of [0, 1]) {
    const weight = [x, y, z].reduce((w, index, i) => w * (index ? frac[i] : 1 - frac[i]), 1);
    value += weight * blueAt(grid, [cell[0] + x, cell[1] + y, cell[2] + z], 2);
  }
  return value ** 4;
}

test('a gallery tube projects an elongated wash and lights only its emitting side', () => {
  const volume = field(false);
  assert.ok(blue(volume, [-1, .1, 2.25]) > 1.8 * blue(volume, [1.25, .1, 0]));
  assert.ok(blue(volume, [-1, .1, 0]) > blue(volume, [-1, .1, 2.25]));
  assert.equal(blue(volume, [-1, .1, 0], 3), 0);
});

test('the same fixture cannot project a wash through opaque architecture', () => {
  const control = field(false), obstructed = field(true);
  assert.ok(blue(control, [1.25, .1, 0]) > 0);
  assert.equal(blue(obstructed, [1.25, .1, 0]), 0);
  assert.equal(blue(obstructed, [-1.4, .1, 0]), blue(control, [-1.4, .1, 0]));
  const atWall = [.241, 0, 0];
  assert.ok(filteredFloorBlue(obstructed, atWall) < .05 * filteredFloorBlue(control, atWall));
});

test('a ceiling close to a strip receives the light on its real underside between grid slices', () => {
  const root = new T.Group();
  const kit = sceneKit(root);
  kit.box(0x687983, 0, -.25, 0, 10, .5, 10);
  kit.box(0x687983, 0, 2.98, 0, 5, .21, 6);
  kit.lamp({ ...lamp, wrap: true }, 'box', 0xbb44ff, -1, 2.832, 0, .068, .014, 4);
  kit.flush();
  const occlusion = createOcclusion(root), fixtures = arenaFixtures(root);
  const precise = bakeIrradiance(arena, fixtures, occlusion);
  const empty = bakeIrradiance(arena, fixtures, { ...occlusion, surface: () => Infinity });
  assert.equal(blue(empty, [-.62, 2.835, 0], 3), 0);
  assert.ok(blue(precise, [-.62, 2.835, 0], 3) > .005);
});

test('existing contact occlusion is packed without altering the fixture colors', () => {
  const arena = arenaById('prism');
  const box = arena.boxes.find(box => box.mat === 'iris');
  const size = [3, 3, 3];
  const min = [box.x - box.w / 2 - 1.23, -.17, box.z - .21];
  const span = spacing.map((step, i) => step * size[i]);
  const data = new Uint8Array(3 * 3 * 3 * 6 * 4).fill(83);
  packRoomContact(arena, { data, min, size, span });
  assert.ok(data.every((value, i) => i % 4 === 3 || value === 83));
  const lobe = lightSideOffsets(size)[2];
  const alpha = x => data[(lobe + x) * 4 + 3];
  assert.ok(alpha(2) > alpha(0));
});

test('fixture storage round trips the channel and depth boundaries', () => {
  const size = [4, 3, 5];
  const data = Uint8Array.from({ length: 4 * 3 * 5 * 6 * 4 }, (_, i) => (i * 13 + Math.floor(i / 11) * 41) % 256);
  const packed = data.slice();
  fixtureStorage(packed, size, false);
  assert.notDeepEqual(packed, data);
  fixtureStorage(packed, size, true);
  assert.deepEqual(packed, data);
});

test('optical samples follow the placement and orientation of the visible fixture', () => {
  const root = new T.Group(), gallery = new T.Group();
  gallery.position.set(3, 0, -2);
  gallery.rotation.y = Math.PI / 2;
  root.add(gallery);
  const kit = sceneKit(gallery);
  kit.lamp({ ...lamp, face: [0, 0, 1] }, 'box', 0xaaffff, 1, 2, 0, 4, .08, .05);
  kit.flush();
  const [{ samples }] = arenaFixtures(root);
  assert.ok(samples.every(({ point, normal }) => Math.abs(point.x - 3.043) < .001 && Math.abs(point.y - 2) < .001
    && normal.distanceTo(new T.Vector3(1, 0, 0)) < .001));
  assert.ok(samples[0].point.z > -1.5 && samples.at(-1).point.z < -4.5);
});
