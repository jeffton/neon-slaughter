import * as T from 'three';
import { boxes } from '../shared/arena.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { buildArena } from '../client/art.js';

const grid = [104, 28, 84];
const min = [-20.5, -0.05, -16.5];
const span = [41, 12, 33];
const contact = new Set(['wall', 'cargo', 'case', 'pier', 'office', 'corridor', 'stair']);
const canopy = new Set(['bridge', 'deck', 'roof']);

function bounds(b) {
  return [b.x - b.w / 2, b.y - b.h / 2, b.z - b.d / 2, b.x + b.w / 2, b.y + b.h / 2, b.z + b.d / 2];
}

const gap = (p, lo, hi) => Math.max(lo - p, p - hi, 0);
const clamp = x => Math.min(Math.max(x, 0), 1);
function fade(value, width) {
  const t = clamp(1 - value / width);
  return t * t * (3 - 2 * t);
}

function putFixture(fixtures, limits, color, radius, power) {
  fixtures.push({ limits, rgb: new T.Color(color).toArray(), radius, power });
}

function readFixtures(scene) {
  const fixtures = [], matrix = new T.Matrix4(), bound = new T.Box3();
  scene.updateMatrixWorld(true);
  scene.traverse(mesh => {
    if (!mesh.isInstancedMesh || !mesh.material.isMeshBasicMaterial || mesh.geometry.type !== 'BoxGeometry') return;
    mesh.geometry.computeBoundingBox();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      bound.copy(mesh.geometry.boundingBox).applyMatrix4(matrix.premultiply(mesh.matrixWorld));
      const { min: a, max: b } = bound;
      const size = Math.max(b.x - a.x, b.y - a.y, b.z - a.z);
      if (size < 0.45) continue;
      const { r, g, b: blue } = mesh.material.color;
      if (size <= 30 && Math.min(r, g, blue) > 0.45) continue;
      const lilac = blue > g && r > g;
      const color = lilac ? 0xba43ff : Math.max(blue, g) > r ? 0x12d4ff : 0xffac66;
      const scanner = size > 30;
      putFixture(fixtures, [a.x, a.y, a.z, b.x, b.y, b.z], color,
        scanner ? 3.4 : size > 5 ? 4.55 : 3.65, scanner ? 0.18 : size > 5 ? 0.67 : 0.64);
    }
  });
  putFixture(fixtures, [-2.55, 6.65, -0.8, 2.55, 6.65, 0.8], 0x3ae4ff, 6.2, 0.53);
  return fixtures;
}

function litThrough(x, y, z, a, blockers) {
  const dx = Math.max(a[0], Math.min(x, a[3])) - x;
  const dy = Math.max(a[1], Math.min(y, a[4])) - y;
  const dz = Math.max(a[2], Math.min(z, a[5])) - z;
  let gain = 1;
  for (const b of blockers) {
    let near = 0.13, far = 0.87;
    for (let axis = 0; axis < 3; axis++) {
      const p = axis === 0 ? x : axis === 1 ? y : z;
      const d = axis === 0 ? dx : axis === 1 ? dy : dz;
      const lo = b[axis] + 0.035, hi = b[axis + 3] - 0.035;
      if (lo > hi) { near = 1; break; }
      if (Math.abs(d) < 0.001) {
        if (p < lo || p > hi) { near = 1; break; }
        continue;
      }
      const t1 = (lo - p) / d, t2 = (hi - p) / d;
      near = Math.max(near, Math.min(t1, t2));
      far = Math.min(far, Math.max(t1, t2));
      if (near >= far) break;
    }
    if (far > near) gain = Math.min(gain, 1 - 0.86 * clamp((far - near) * 6));
  }
  return gain;
}

function occlusion(x, y, z, feet, roofs) {
  let shade = 0;
  for (const b of feet) {
    const horiz = Math.hypot(gap(x, b[0], b[3]), gap(z, b[2], b[5]));
    if (horiz > 1.6) continue;
    const vertical = gap(y, b[1], b[4]);
    const outside = Number(horiz > 0) + Number(vertical > 0);
    if (outside) {
      const touch = fade(horiz + vertical, 1.5) * 0.47;
      const up = 0.28 + 0.72 * fade(y, 1.5);
      shade = Math.max(shade, touch * (vertical > 0 ? 0.75 : up));
    }
  }
  for (const b of roofs) {
    if (y >= b[1]) continue;
    const spread = Math.hypot(gap(x, b[0], b[3]), gap(z, b[2], b[5]));
    shade = Math.max(shade, fade(spread, 1.8) * (0.64 - 0.24 * clamp((b[1] - y) / 3)));
  }
  return shade;
}

function bakeLight(fixtures) {
  const [w, h, d] = grid;
  const [sx, sy, sz] = span.map((v, i) => v / grid[i]);
  const feet = boxes.filter(b => contact.has(b.mat)).map(bounds);
  const roofs = boxes.filter(b => canopy.has(b.mat)).map(bounds);
  const blockers = [...roofs, ...boxes.filter(b => ['cargo', 'office', 'corridor', 'pier'].includes(b.mat)).map(bounds)];
  const rgba = new Uint8Array(w * h * d * 4);
  for (let iz = 0; iz < d; iz++) for (let ix = 0; ix < w; ix++) {
    const x = min[0] + (ix + 0.5) * sx, z = min[2] + (iz + 0.5) * sz;
    const active = fixtures.filter(({ limits: b, radius }) => gap(x, b[0], b[3]) < radius && gap(z, b[2], b[5]) < radius);
    for (let iy = 0; iy < h; iy++) {
      const y = min[1] + (iy + 0.5) * sy, offset = ((iz * h + iy) * w + ix) * 4;
      let r = 0, g = 0, bl = 0;
      for (const { limits: b, radius, power, rgb } of active) {
        const distance = Math.hypot(gap(x, b[0], b[3]), gap(y, b[1], b[4]) * 0.88, gap(z, b[2], b[5]));
        if (distance >= radius) continue;
        const level = fade(distance, radius) * power * litThrough(x, y, z, b, blockers);
        r += rgb[0] * level;
        g += rgb[1] * level;
        bl += rgb[2] * level;
      }
      rgba[offset] = Math.round(clamp(r) * 255);
      rgba[offset + 1] = Math.round(clamp(g) * 255);
      rgba[offset + 2] = Math.round(clamp(bl) * 255);
      rgba[offset + 3] = Math.round(occlusion(x, y, z, feet, roofs) * 255);
    }
  }
  return rgba;
}

const scene = new T.Scene();
buildArena(scene, { textureMaps: false });
const field = bakeLight(readFixtures(scene));
const stride = grid[0] * 4;
for (let end = field.length; end > 0; end -= stride) {
  for (let i = end - 1; i >= end - stride + 4; i--) field[i] -= field[i - 4];
}
const target = new URL('../client/lightfield.bin', import.meta.url);
const bytes = gzipSync(Buffer.concat([Buffer.from(grid), field]), { level: 9 });
if (process.argv.includes('--check')) {
  if (!bytes.equals(readFileSync(target))) throw new Error('Lightfield is stale; run node scripts/bake-lightfield.mjs');
} else {
  writeFileSync(target, bytes);
}
