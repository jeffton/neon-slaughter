import * as T from 'three';
import { registerFixture } from './fixtures.js';

export function sceneKit(root) {
  const geometries = {
    box: new T.BoxGeometry(),
    tube: new T.CylinderGeometry(.5, .5, 1, 12),
    shard: new T.OctahedronGeometry(.5),
    arc: new T.TorusGeometry(1, .045, 6, 32, Math.PI * .45),
    socket: new T.TorusGeometry(.61, .038, 6, 24),
  };
  const lit = new T.MeshStandardMaterial({ roughness: .85 });
  const neon = new T.MeshBasicMaterial({ color: 0xffffff });
  const groups = new Map();
  const transform = new T.Object3D();
  function piece(type, color, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0, emit = false) {
    const key = `${type}/${emit}`;
    if (!groups.has(key)) groups.set(key, { type, emit, pieces: [] });
    transform.position.set(x, y, z);
    transform.scale.set(w, h, d);
    transform.rotation.set(rx, ry, rz, 'YXZ');
    transform.updateMatrix();
    groups.get(key).pieces.push([transform.matrix.clone(), new T.Color(color)]);
  }
  return {
    box: (...args) => piece('box', ...args),
    bar: (color, x, y, z, w, h, d, rx, ry, rz) => piece('box', color, x, y, z, w, h, d, rx, ry, rz, true),
    lamp(spec, type, color, x, y, z, w, h, d, rx, ry, rz) {
      piece(type, color, x, y, z, w, h, d, rx, ry, rz, true);
      registerFixture(root, geometries[type], color, transform.matrix, spec);
    },
    piece,
    flush() {
      for (const { type, emit, pieces } of groups.values()) {
        const mesh = new T.InstancedMesh(geometries[type], emit ? neon : lit, pieces.length);
        pieces.forEach(([matrix, color], index) => {
          mesh.setMatrixAt(index, matrix);
          mesh.setColorAt(index, color);
        });
        mesh.computeBoundingSphere();
        root.add(mesh);
      }
    },
  };
}
