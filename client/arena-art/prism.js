import * as T from 'three';
import { gardenStones } from './prism-stone.js';

function grove(root) {
  const shapes = {
    bark: new T.CylinderGeometry(0.39, 0.5, 1, 7, 1, true),
    crown: new T.IcosahedronGeometry(0.5, 0),
    leaf: new T.SphereGeometry(0.5, 5, 2),
    petal: new T.OctahedronGeometry(0.5),
    pearl: new T.IcosahedronGeometry(0.5, 0),
  };
  const solid = new T.MeshLambertMaterial({ flatShading: true });
  const luminous = new T.MeshBasicMaterial();
  const batches = new Map();
  const t = new T.Object3D();
  const up = new T.Vector3(0, 1, 0);
  function plant(kind, color, x, y, z, w, h, d, angle = 0, lean = 0) {
    t.position.set(x, y, z);
    t.scale.set(w, h, d);
    t.rotation.set(0, angle, lean, 'YXZ');
    record(kind, color);
  }
  function record(kind, color) {
    t.updateMatrix();
    if (!batches.has(kind)) batches.set(kind, []);
    batches.get(kind).push([t.matrix.clone(), new T.Color(color)]);
  }
  function limb(points, radius, tint) {
    const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
    let prev = curve.getPoint(0);
    for (let i = 1; i <= 8; i++) {
      const next = curve.getPoint(i / 8),
        axis = next.clone().sub(prev);
      const size = radius * (1 - (0.68 * (i - 1)) / 8);
      t.position.copy(prev).lerp(next, 0.5);
      t.scale.set(size, axis.length() + 0.08, size);
      t.quaternion.setFromUnitVectors(up, axis.normalize());
      record('bark', tint);
      prev = next;
    }
  }
  function leaves(x, y, z, r, angle) {
    plant('crown', 0x42576b, x, y, z, r * 1.45, r * 0.48, r, angle);
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4 + angle;
      const px = x + Math.cos(a) * r * 0.46,
        pz = z + Math.sin(a) * r * 0.37;
      plant(
        'crown',
        i % 2 ? 0x516f76 : 0x65587d,
        px,
        y + 0.3 * Math.cos(a),
        pz,
        r * 0.74,
        r * 0.37,
        r * 0.61,
        a,
      );
      for (let j = 0; j < 2; j++) {
        plant(
          'leaf',
          j === 1 ? 0xa083ba : 0x8a749f,
          px + 0.11 * j,
          y - 0.36 * r - 0.34 * j,
          pz + 0.12 * j,
          0.48 - 0.08 * j,
          0.79 - 0.1 * j,
          0.42,
          a,
          0.21,
        );
      }
    }
  }
  // The living arcade grows in from beyond the collision walls. Its lowest cross-span clears the jump envelope.
  for (const s of [-1, 1])
    for (const e of [-1, 1]) {
      limb(
        [
          [s * 22.4, 0, e * 11],
          [s * 22.0, 5, e * 10],
          [s * 18.5, 8, e * 9],
          [s * 13, 10.1, e * 8],
          [s * 6, 10.4, e * 5],
        ],
        2.8,
        0x695568,
      );
      limb(
        [
          [s * 21.3, 4.4, e * 10],
          [s * 20, 7, e * 6],
          [s * 16.3, 8.8, e * 2],
          [s * 10.9, 9.6, -e * 1],
        ],
        1.38,
        0x6e5b72,
      );
      limb(
        [
          [s * 19.98, 0.12, e * 13],
          [s * 19.98, 1.8, e * 11],
          [s * 19.98, 4.1, e * 10.8],
          [s * 20.3, 6.3, e * 9.8],
        ],
        0.39,
        0x807082,
      );
      leaves(s * 12, 10.2, e * 7.7, 6.1, s * e * 0.3);
      leaves(s * 6, 10.8, e * 5, 4.8, e * 0.9);
      leaves(s * 17.7, 9.4, e * 1.8, 5.3, s * 0.7);
      const x = s * 10,
        z = e * 8;
      for (let i = 0; i < 6; i++) {
        const a = i * 2.4;
        const px = x + 1.13 * Math.cos(a),
          pz = z + 1.08 * Math.sin(a);
        plant('leaf', i % 2 ? 0x638b84 : 0x898397, px, 3.24, pz, 0.7, 0.3, 0.65, a, 0.33);
        plant('pearl', 0xa9ead3, px, 3.4, pz, 0.28, 0.12, 0.27, a);
      }
    }
  for (const e of [-1, 1])
    for (const x of [-14, -5, 5, 14]) {
      limb(
        [
          [x, 0, e * 17.7],
          [x - 0.6, 5, e * 17.5],
          [x + 1.2, 8, e * 16],
          [x + 3, 10, e * 14.7],
        ],
        2.0,
        0x5b5263,
      );
      leaves(x, 10.1, e * 16.2, 6.3, x * 0.2);
      for (let i = 0; i < 6; i++) {
        const y = 1.1 + 0.19 * i + 0.26 * Math.sin(i * 2.4),
          px = x + 0.48 * Math.sin(i * 1.8);
        plant('leaf', 0x729e94, px, y, e * 15.91, 0.72, 0.23, 0.31, i * 0.18);
        plant('pearl', 0xc1dac8, px, y + 0.08, e * 15.9, 0.54, 0.09, 0.25);
      }
    }
  limb(
    [
      [-12, 10.4, -8],
      [-7, 11, -5],
      [-3.6, 10.2, -1.6],
      [-0.4, 8.9, 0],
    ],
    1.1,
    0x77617c,
  );
  plant('pearl', 0xe7ceff, 0, 8.3, 0, 1.55, 1.56, 1.55);
  for (let i = 0; i < 7; i++) {
    const a = (i * Math.PI * 2) / 7;
    plant(
      'petal',
      i % 2 ? 0xad77ec : 0xd2a4ef,
      0.99 * Math.cos(a),
      7.95,
      0.99 * Math.sin(a),
      0.83,
      2.6,
      0.89,
      -a,
      -0.46,
    );
  }
  for (const [kind, entries] of batches) {
    const mesh = new T.InstancedMesh(
      shapes[kind],
      ['pearl', 'petal'].includes(kind) ? luminous : solid,
      entries.length,
    );
    entries.forEach(([matrix, color], i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, color);
    });
    root.add(mesh);
  }
}

export function prismWorks(kit, arena, root) {
  root.background = new T.Color(0x292844);
  root.fog = new T.FogExp2(0x4a455f, 0.014);
  root.add(new T.HemisphereLight(0xf0e2ff, 0xafa7b1, 1.38));
  const key = new T.DirectionalLight(0xebcfff, 1.42),
    rim = new T.DirectionalLight(0xa0dcd6, 0.74);
  key.position.set(-9, 16, 7);
  rim.position.set(14, 10, -12);
  root.add(key, rim);
  gardenStones(root, arena);
  grove(root);
  return { x: -5.4, y: 3.4, z: 13.8, yaw: -0.38, pitch: 0.17 };
}
