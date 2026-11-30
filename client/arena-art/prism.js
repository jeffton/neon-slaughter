import * as T from 'three';
import { vaultSurfaces } from './prism-stone.js';
import { observationLabs } from './prism-labs.js';

const steel = 0x385749,
  rail = 0x969c8b,
  iron = 0x2a3534,
  ceramic = 0xc5bfa5;
const lime = 0xa5f46c,
  emerald = 0x56d78a;

function opticalBench({ piece, box, bar }, arena) {
  for (const { x, y, z, w, h, d, mat } of arena.boxes) {
    const top = y + h / 2;
    if (mat === 'stair') {
      const alongX = w < d,
        s = Math.sign(alongX ? x : z);
      box(
        rail,
        x + (alongX ? s * 0.18 : 0),
        top + 0.005,
        z + (alongX ? 0 : s * 0.18),
        alongX ? 0.087 : w - 0.24,
        0.014,
        alongX ? d - 0.24 : 0.087,
      );
      continue;
    }
    if (!['pier', 'case', 'cargo', 'deck', 'roof'].includes(mat)) continue;
    const rim = Math.min(0.22, h * 0.18);
    for (const sign of [-1, 1]) {
      box(iron, x, y + h * 0.5 - rim * 0.6, z + sign * (d / 2 + 0.012), w, rim, 0.035);
      box(rail, x, y + h * 0.5 - rim * 0.98, z + sign * (d / 2 + 0.025), w - 0.1, 0.033, 0.034);
      box(iron, x + sign * (w / 2 + 0.012), y + h * 0.5 - rim * 0.6, z, 0.035, rim, d);
      box(rail, x + sign * (w / 2 + 0.025), y + h * 0.5 - rim * 0.98, z, 0.034, 0.033, d - 0.1);
    }
    if (mat === 'deck') {
      for (const side of [-1, 1])
        for (const end of [-1, 1]) {
          box(steel, side * 4.35, 2.01, end * 4.35, 0.94, 0.025, 0.94, 0, Math.PI / 4);
          piece('tube', ceramic, side * 4.35, 2.041, end * 4.35, 0.68, 0.04, 0.68);
          piece('tube', iron, side * 4.35, 2.066, end * 4.35, 0.53, 0.025, 0.53);
          bar(lime, side * 4.35, 2.083, end * 4.35, 0.37, 0.014, 0.037, 0, side * end * 0.7);
        }
    } else if (mat === 'pier' && w > 2 && d > 2) {
      for (const side of [-1, 1]) {
        piece('tube', rail, x, y, z + side * (d / 2 + 0.026), 1.35, 0.045, 1.35, Math.PI / 2);
        piece('tube', iron, x, y, z + side * (d / 2 + 0.056), 1.18, 0.033, 1.18, Math.PI / 2);
        piece('tube', 0x537c5e, x, y, z + side * (d / 2 + 0.073), 0.91, 0.022, 0.91, Math.PI / 2);
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3,
            rx = x + 0.32 * Math.cos(a),
            ry = y + 0.32 * Math.sin(a);
          box(steel, rx, ry, z + side * (d / 2 + 0.094), 0.41, 0.094, 0.032, 0, 0, a - 0.72);
        }
      }
      piece('tube', iron, x, top + 0.023, z, 2.17, 0.045, 2.17);
      piece('tube', 0x355c45, x, top + 0.053, z, 1.91, 0.034, 1.91);
      for (let j = 0; j < 5; j++) {
        const a = j * 2.4;
        piece(
          'shard',
          j % 2 ? 0x90ab7d : 0xb6bc88,
          x + 0.52 * Math.cos(a),
          top + 0.13,
          z + 0.52 * Math.sin(a),
          0.48,
          0.29,
          0.37,
          0,
          -a,
          0.34,
        );
      }
    }
  }
}

function gallery({ box, bar, piece }, bounds) {
  for (const isEnd of [true, false])
    for (const s of [-1, 1]) {
      const bound = isEnd ? bounds.z : bounds.x;
      function block(color, u, y, offset, w, h, d, lit = false) {
        const pos = s * (bound - offset);
        (lit ? bar : box)(color, isEnd ? u : pos, y, isEnd ? pos : u, isEnd ? w : d, h, isEnd ? d : w);
      }
      const centers = isEnd ? [-16, -8, 0, 8, 16] : [-8, 0, 8];
      for (const u of centers) {
        block(iron, u, 1.48, 0.035, 7.44, 0.3, 0.07);
        block(rail, u, 1.57, 0.073, 7.05, 0.068, 0.06);
        block(steel, u, 7.74, 0.2, 7.68, 0.43, 0.4);
        block(iron, u, 7.54, 0.28, 6.86, 0.13, 0.46);
        block(u % 16 === 0 ? lime : emerald, u, 7.49, 0.45, 4.45, 0.084, 0.11, true);
        for (const e of [-1, 1]) {
          block(iron, u + e * 3.64, 4.78, 0.031, 0.37, 5.56, 0.062);
          block(rail, u + e * 3.64, 4.72, 0.071, 0.098, 5.14, 0.073);
          block(steel, u + e * 3.49, 7.29, 0.27, 0.44, 0.62, 0.51);
          block(iron, u + e * 2.7, 1.43, 0.073, 0.47, 0.37, 0.14);
        }
      }
      const length = 2 * (isEnd ? bounds.x : bounds.z);
      block(iron, 0, 8.76, 0.41, length, 0.44, 0.81);
      block(rail, 0, 8.98, 0.51, length, 0.13, 0.97);
      for (const h of [8.39, 8.12]) {
        piece(
          'tube',
          h > 8.2 ? 0x868477 : 0x51655e,
          isEnd ? 0 : s * (bound - 0.28),
          h,
          isEnd ? s * (bound - 0.28) : 0,
          0.19,
          length,
          0.19,
          isEnd ? 0 : Math.PI / 2,
          0,
          isEnd ? Math.PI / 2 : 0,
        );
      }
    }
}

function lensHouse({ box, piece }, bounds) {
  const delta = new T.Vector3(),
    up = new T.Vector3(0, 1, 0),
    q = new T.Quaternion(),
    rot = new T.Euler(0, 0, 0, 'YXZ');
  function rod(a, b, w, h, color, round = false) {
    delta.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = delta.length();
    rot.setFromQuaternion(q.setFromUnitVectors(up, delta.normalize()), 'YXZ');
    piece(
      round ? 'tube' : 'box',
      color,
      (a[0] + b[0]) / 2,
      (a[1] + b[1]) / 2,
      (a[2] + b[2]) / 2,
      w,
      len,
      h,
      rot.x,
      rot.y,
      rot.z,
    );
  }
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4,
      dir = [Math.cos(a), Math.sin(a)];
    const limit = Math.min((bounds.x - 0.4) / (Math.abs(dir[0]) + 1e-8), (bounds.z - 0.4) / (Math.abs(dir[1]) + 1e-8));
    const p = (r, y, offset = 0) => [dir[0] * r - dir[1] * offset, y, dir[1] * r + dir[0] * offset];
    for (const sign of [-1, 1]) {
      rod(p(4.3, 8.85, sign * 0.3), p(limit, 9.83, sign * 0.3), 0.2, 0.2, steel);
      rod(p(4.3, 8.02, sign * 0.3), p(limit, 8.79, sign * 0.3), 0.15, 0.17, rail);
      for (let j = 0; j < 6; j++) {
        const r = 4.3 + ((limit - 4.3) * j) / 6,
          r2 = 4.3 + ((limit - 4.3) * (j + 1)) / 6;
        rod(
          p(r, 8.02 + j * 0.128, sign * 0.3),
          p(r2, 8.85 + (j + 1) * 0.163, sign * 0.3),
          0.094,
          0.12,
          rail,
        );
      }
    }
    const b = a + Math.PI / 4,
      point = (r, y, az) => [r * Math.cos(az), y, r * Math.sin(az)];
    for (const [r, y, w, col] of [
      [4.3, 8.13, 0.33, rail],
      [4.3, 8.81, 0.48, iron],
      [2.02, 7.68, 0.28, steel],
      [1.89, 7.55, 0.085, lime],
    ]) {
      rod(point(r, y, a), point(r, y, b), w, w, col);
    }
    rod(p(4.3, 8.58), p(1.99, 7.65), 0.32, 0.37, steel);
    rod(p(1.94, 7.68), p(1.06, 6.75), 0.16, 0.22, ceramic);
    box(steel, ...p(limit, 8.85), 1.38, 1.41, 1.38, 0, -a);
  }
  piece('shard', 0x3da763, 0, 7.05, 0, 2.24, 3.14, 2.24, 0, 0.25, 0.09);
  piece('shard', 0xfff1b2, -0.28, 7.18, 0.24, 1.38, 2.62, 1.34, 0.16, 0.4, -0.1, true);
  piece('tube', iron, 0, 8.8, 0, 1.65, 0.32, 1.65);
}

export function prismWorks(kit, arena, root) {
  root.background = new T.Color(0x172821);
  root.fog = new T.FogExp2(0x34463e, 0.011);
  root.add(new T.HemisphereLight(0xe6f2ff, 0x838888, 1.19));
  const key = new T.DirectionalLight(0xfff2dc, 1.62),
    rim = new T.DirectionalLight(0xa0e3cc, 0.65);
  key.position.set(-9, 16, 7);
  rim.position.set(14, 10, -12);
  root.add(key, rim);
  const walls = arena.boxes.filter(box => box.mat === 'wall');
  const xWall = walls.find(box => box.x > 0);
  const zWall = walls.find(box => box.z > 0);
  const bounds = { x: xWall.x - xWall.w / 2, z: zWall.z - zWall.d / 2 };
  vaultSurfaces(root, arena, bounds);
  opticalBench(kit, arena);
  gallery(kit, bounds);
  lensHouse(kit, bounds);
  observationLabs(kit, root, bounds);
  return { x: -5.4, y: 3.4, z: 13.8, yaw: -0.38, pitch: 0.17 };
}
