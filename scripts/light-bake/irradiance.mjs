import { lightRows, lightSides, lightSideOffsets } from '../../client/arena-art/light-volume.js';

export const spacing = [.42, .34, .42];
const softenNear = .46 ** 2;
const surfaceRadius = 4 * Math.max(...spacing);
const surfaceRadius2 = surfaceRadius * surfaceRadius;
const receiverOffset = .014;

export function fixturePlane(arena, solids) {
  const floor = arena.boxes.find(box => box.mat === 'floor');
  const skirt = { dispatch: .7, switchyard: 4.5, prism: 3.2 }[arena.id];
  const min = [
    floor.x - floor.w / 2 - skirt,
    solids.min[1] - spacing[1],
    floor.z - floor.d / 2 - skirt,
  ];
  const max = [
    floor.x + floor.w / 2 + skirt,
    solids.max[1] + spacing[1],
    floor.z + floor.d / 2 + skirt,
  ];
  const size = min.map((v, i) => Math.ceil((max[i] - v) / spacing[i]));
  return { min, size, span: size.map((count, i) => count * spacing[i]), sides: lightSideOffsets(size) };
}

function addChannel(light, offset, [r, g, b], gain) {
  light[offset] += r * gain;
  light[offset + 1] += g * gain;
  light[offset + 2] += b * gain;
}

function surfaceOffset(cache, index, solids, x, y, z, axis, sign) {
  const prior = cache[index];
  if (!Number.isNaN(prior)) return prior;
  const reach = spacing[axis] * 1.07;
  const nx = axis === 0 ? sign : 0, ny = axis === 1 ? sign : 0, nz = axis === 2 ? sign : 0;
  const hit = solids.surface(x + nx * reach, y + ny * reach, z + nz * reach, -nx, -ny, -nz, reach * 2);
  return cache[index] = Number.isFinite(hit) ? sign * (reach - hit + receiverOffset) : 0;
}

function sourceGain({ x, y, z }, normal, weight, range2, solids, dx, dy, dz, distance, distance2) {
  if (distance2 >= range2 || !distance) return 0;
  const ux = dx / distance, uy = dy / distance, uz = dz / distance;
  const facing = normal ? normal.x * ux + normal.y * uy + normal.z * uz : 1;
  if (facing <= 0 || solids.blocked(x, y, z, ux, uy, uz, distance)) return 0;
  const fade = 1 - distance2 / range2;
  return weight * facing * fade * fade / (softenNear + distance2);
}

function surfaceContribution({ cache, offset, side, solids, rgb, light, point, normal, weight, range2, dx, dy, dz, gain, distance, blend }) {
  const axis = side >> 1;
  const sign = side % 2 === 0 ? 1 : -1;
  const component = axis === 0 ? dx : axis === 1 ? dy : dz;
  const ordinary = gain * Math.max(0, -component * sign / distance);
  const correction = surfaceOffset(cache, offset, solids, point.x + dx, point.y + dy, point.z + dz, axis, sign);
  if (!correction) {
    addChannel(light, offset * 3, rgb, ordinary);
    return;
  }
  const corrected = component + correction;
  let precise = 0;
  if (corrected * sign < 0) {
    const rx = axis === 0 ? corrected : dx;
    const ry = axis === 1 ? corrected : dy;
    const rz = axis === 2 ? corrected : dz;
    const range = rx * rx + ry * ry + rz * rz;
    const length = Math.sqrt(range);
    const grazing = Math.sqrt(Math.abs(corrected) / length);
    precise = sourceGain(point, normal, weight, range2, solids, rx, ry, rz, length, range) * grazing;
  }
  addChannel(light, offset * 3, rgb, ordinary + (precise - ordinary) * blend);
}

function illuminate(grid, light, cache, fixture, { point, normal, weight }, solids) {
  const { min, size, sides } = grid;
  const [width, height] = size;
  const [sx, sy, sz] = spacing;
  const { x, y, z } = point;
  const r = fixture.reach, rgb = fixture.rgb;
  const r2 = r * r;
  const coords = point.toArray();
  const first = coords.map((v, i) => Math.max(0, Math.ceil((v - r - min[i]) / spacing[i] - .5)));
  const last = coords.map((v, i) => Math.min(size[i] - 1, Math.floor((v + r - min[i]) / spacing[i] - .5)));
  for (let iz = first[2]; iz <= last[2]; iz++) {
    const dz = min[2] + (iz + .5) * sz - z;
    for (let iy = first[1]; iy <= last[1]; iy++) {
      const dy = min[1] + (iy + .5) * sy - y;
      const yz2 = dy * dy + dz * dz;
      if (yz2 >= r2) continue;
      for (let ix = first[0]; ix <= last[0]; ix++) {
        const dx = min[0] + (ix + .5) * sx - x;
        const distance2 = dx * dx + yz2;
        if (distance2 >= r2 || distance2 === 0) continue;
        const distance = Math.sqrt(distance2);
        const gain = sourceGain(point, normal, weight, r2, solids, dx, dy, dz, distance, distance2);
        const offset = (iz * height * lightRows + iy) * width + ix;
        if (distance2 < surfaceRadius2) {
          const blend = Math.min(1, (surfaceRadius - distance) / spacing[0]);
          for (let side = 0; side < lightSides; side++) {
            surfaceContribution({ cache, offset: offset + sides[side], side, solids, rgb, light,
              point, normal, weight, range2: r2, dx, dy, dz, gain, distance, blend });
          }
        } else if (gain) {
          addChannel(light, (offset + sides[dx < 0 ? 0 : 1]) * 3, rgb, gain * Math.abs(dx) / distance);
          addChannel(light, (offset + sides[dy < 0 ? 2 : 3]) * 3, rgb, gain * Math.abs(dy) / distance);
          addChannel(light, (offset + sides[dz < 0 ? 4 : 5]) * 3, rgb, gain * Math.abs(dz) / distance);
        }
      }
    }
  }
}

function encode(grid, light, ambient) {
  const [width, height, depth] = grid.size;
  const voxels = width * height * depth * lightSides;
  const rgba = new Uint8Array(voxels * 4);
  for (let i = 0; i < voxels; i++) {
    for (let c = 0; c < 3; c++) rgba[i * 4 + c] = Math.round(Math.sqrt(Math.sqrt(Math.min(1, light[i * 3 + c]))) * 255);
  }
  if (ambient) {
    const [sx, sy, sz] = spacing;
    const [ox, oy, oz] = grid.min;
    for (let iz = 0; iz < depth; iz++) for (let iy = 0; iy < height; iy++) for (let ix = 0; ix < width; ix++) {
      const shade = Math.round(ambient(ox + (ix + .5) * sx, oy + (iy + .5) * sy, oz + (iz + .5) * sz) * 255);
      const offset = (iz * height * lightRows + iy) * width + ix;
      for (const side of grid.sides) rgba[(offset + side) * 4 + 3] = shade;
    }
  }
  return rgba;
}

export function bakeIrradiance(arena, fixtures, solids, ambient) {
  const grid = fixturePlane(arena, solids);
  const cells = grid.size.reduce((a, b) => a * b) * lightSides;
  const light = new Float32Array(cells * 3);
  const surfaces = new Float32Array(cells).fill(NaN);
  for (const fixture of fixtures) {
    for (const sample of fixture.samples) illuminate(grid, light, surfaces, fixture, sample, solids);
  }
  return { ...grid, data: encode(grid, light, ambient) };
}
