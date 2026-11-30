import * as T from 'three';

const foliage = [0x377b64, 0x61915d, 0x7ca960, 0x306451, 0xa5ad71];

function leaflet(points, colors, start, yaw, lift, reach, width, tint) {
  const bend = .38 * lift;
  const ridge = .31 * width;
  const coords = [[0, 0, 0], [.35 * reach, .54 * lift, width], [.59 * reach, .72 * lift, ridge],
    [.48 * reach, .68 * lift, -.78 * width], [reach, lift - bend, 0]];
  for (const index of [0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 4, 3]) {
    const [u, y, side] = coords[index];
    points.push(start[0] + Math.cos(yaw) * u - Math.sin(yaw) * side,
      start[1] + y, start[2] + Math.sin(yaw) * u + Math.cos(yaw) * side);
    const shade = [.68, .92, 1.07, .81, 1.21][index];
    colors.push(tint.r * shade, tint.g * shade, tint.b * shade);
  }
}

function foliageClump(points, colors, x, y, z, seed) {
  const narrow = seed % 3 !== 2;
  const leaves = narrow ? 9 : 5;
  for (let i = 0; i < leaves; i++) {
    const phase = i * 2.39996 + seed * 1.812;
    const odd = Math.sin(i * 83.83 + seed * 11.79);
    const reach = (narrow ? .19 : .25) + .13 * odd;
    const lift = .36 + .20 * Math.sin(seed * 4.12 + i * .72);
    const hue = new T.Color(foliage[(seed * 3 + i) % foliage.length]);
    leaflet(points, colors, [x, y, z], phase, lift, reach, narrow ? .038 : .072, hue);
  }
}

export function parterre(kit, root, body, boxes) {
  const { x, y, z, w, h, d } = body;
  const bed = y + h / 2;
  const display = boxes.find(({ mat }) => mat === 'herbarium');
  for (const sign of [-1, 1]) {
    kit.box(0x44796c, x, bed - .054, z + sign * (d / 2 - .043), w + .047, .138, .144);
    kit.box(0x779184, x, bed + .018, z + sign * (d / 2 - .017), w - .041, .026, .089);
    kit.box(0x5c8272, x + sign * (w / 2 - .057), bed - .040, z, .131, .131, d - .16);
  }
  const points = [], colors = [];
  const count = Math.ceil(w / .58);
  for (let i = 0; i < count; i++) {
    const u = x + w * ((i + .5) / count - .5);
    for (const sign of [-1, 1]) {
      const v = z + d * (sign * .19 + Math.sin(i * 2.4) * .10);
      if (display && Math.abs(u - display.x) < display.w / 2 + .12 && Math.abs(v - display.z) < display.d / 2 + .12) continue;
      foliageClump(points, colors, u, bed - .014, v, i * 2 + (sign + 1) / 2);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const material = new T.MeshStandardMaterial({ side: T.DoubleSide, vertexColors: true, roughness: .8 });
  root.add(new T.Mesh(geometry, material));
}
