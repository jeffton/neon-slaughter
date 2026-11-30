import * as T from 'three';

export function observationLabs(kit, root, bounds) {
  const glass = new T.MeshBasicMaterial({
    color: 0x80b28f,
    transparent: true,
    opacity: 0.17,
    depthWrite: false,
  });
  const glazing = new T.PlaneGeometry(6.65, 4.12);
  for (const north of [true, false]) {
    const origin = north ? [0, -bounds.z] : [-bounds.x, -8];
    const pos = (u, y, depth) =>
      north ? [origin[0] + u, y, origin[1] - depth] : [origin[0] - depth, y, origin[1] - u];
    const panel = (color, u, y, depth, w, h, d, lit = false) => {
      (lit ? kit.bar : kit.box)(color, ...pos(u, y, depth), north ? w : d, h, north ? d : w);
    };
    const round = (color, u, y, depth, w, h) => kit.piece('tube', color, ...pos(u, y, depth), w, h, w);
    const tint = north ? 0xddeda0 : 0x70db91;
    panel(0x1e312b, 0, 5, 5.2, 8.2, 5.6, 0.12);
    panel(0x495d53, 0, 3.0, 2.5, 8.3, 0.2, 5.2);
    panel(0x293530, 0, 7.2, 2.5, 8.3, 0.2, 5.2);
    for (const s of [-1, 1]) {
      panel(0x374d43, s * 4.1, 5, 2.5, 0.18, 5.6, 5.4);
      panel(tint, s * 2.8, 6.8, 4.8, 1.46, 0.13, 0.14, true);
      panel(0x6c8071, s * 2.65, 4.9, 4.91, 0.32, 3.4, 0.2);
    }
    if (north) {
      panel(0x384d40, -0.64, 3.49, 2.7, 4.1, 0.67, 1.46);
      for (let j = 0; j < 3; j++) {
        const u = -1.63 + 1.23 * j,
          y = 4.48 + j * 0.31;
        panel(0x858d7d, u, 4.08 + j * 0.11, 2.7, 0.21, 0.81 + j * 0.18, 0.32);
        kit.piece(
          'socket',
          j === 1 ? 0xf1f0a7 : 0x96aa90,
          ...pos(u, y + 0.3, 2.7),
          0.86 + j * 0.16,
          1.15 + j * 0.25,
          1.85,
          0.14,
          0.59,
          0.19,
          j === 1,
        );
      }
      kit.piece('shard', 0xa7ee77, ...pos(1.82, 5.3, 3.86), 0.84, 1.64, 0.79, 0.18, 0.42, -0.21, true);
      round(0x3b4c40, 1.82, 4.02, 3.86, 1.32, 1.57);
      panel(0x7aa879, 0, 4.82, 5.02, 5.5, 0.11, 0.11, true);
    } else {
      for (let j = 0; j < 3; j++) {
        const u = j * 1.62 - 1.65,
          depth = 2.8 + j * 0.52;
        round(0x49574f, u, 3.58, depth, 1.5, 0.82);
        round(0x949b85, u, 4.03, depth, 1.6, 0.11);
        for (let k = 0; k < 3; k++)
          kit.piece(
            'shard',
            k === 1 ? 0x8de08a : 0x4c886d,
            ...pos(u + (k - 1) * 0.29, 4.71, depth + 0.16 * k),
            0.57,
            1.73 + 0.27 * j,
            0.47,
            0.18,
            k,
            0.35 * (k - 1),
            k === 1,
          );
        round(0x627165, u, 6.32, depth, 1.2, 0.24);
        round(0x919986, u, 6.81, depth, 0.18, 1.0);
      }
    }
    const pane = new T.Mesh(glazing, glass);
    pane.position.set(...pos(0, 5.04, 0.0005));
    pane.rotation.y = north ? 0 : Math.PI / 2;
    root.add(pane);
    for (const s of [-1, 1]) {
      panel(0x56695b, s * 2.51, 5.04, 0.22, 0.081, 3.71, 0.13);
      panel(tint, s * 2.52, 4.2, 0.16, 0.19, 0.046, 0.04, true);
    }
  }
}
