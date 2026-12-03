import { bakeContactField } from '../../client/arena-art/contact-field.js';
import { lightRows, lightSideOffsets } from '../../client/arena-art/light-volume.js';

function sampler({ min, size: [width, height, depth], span, data }) {
  const scale = [width, height, depth].map((count, i) => count / span[i]);
  const pos = (value, axis, count) => Math.min(count - 1, Math.max(0, (value - min[axis]) * scale[axis] - .5));
  const mix = (a, b, t) => a + (b - a) * t;
  return (x, y, z) => {
    const px = pos(x, 0, width), py = pos(y, 1, height), pz = pos(z, 2, depth);
    const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
    const row = iy + 1 < height ? width : 0;
    const sheet = iz + 1 < depth ? height * width : 0;
    const column = ix + 1 < width ? 1 : 0;
    const offset = (iz * height + iy) * width + ix;
    const at = i => mix(data[i], data[i + column], px - ix);
    return mix(mix(at(offset), at(offset + row), py - iy),
      mix(at(offset + sheet), at(offset + sheet + row), py - iy), pz - iz);
  };
}

export function packRoomContact(arena, { data, min, size, span }) {
  const read = sampler(bakeContactField(arena));
  const [width, height, depth] = size;
  const [sx, sy, sz] = span.map((length, i) => length / size[i]);
  const [ox, oy, oz] = min;
  const [right, left, up, down, far, near] = lightSideOffsets(size).map(index => index * 4);
  const bias = .14;
  for (let iz = 0; iz < depth; iz++) for (let iy = 0; iy < height; iy++) for (let ix = 0; ix < width; ix++) {
    const x = ox + (ix + .5) * sx, y = oy + (iy + .5) * sy, z = oz + (iz + .5) * sz;
    const i = ((iz * height * lightRows + iy) * width + ix) * 4 + 3;
    data[i + right] = Math.round(read(x + bias, y, z));
    data[i + left] = Math.round(read(x - bias, y, z));
    data[i + up] = Math.round(read(x, y + bias, z));
    data[i + down] = Math.round(read(x, y - bias, z));
    data[i + far] = Math.round(read(x, y, z + bias));
    data[i + near] = Math.round(read(x, y, z - bias));
  }
}
