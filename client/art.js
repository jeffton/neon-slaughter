import * as T from 'three';
import { boxes, pads } from '../shared/arena.js';
export { createAvatar, createPickup, createViewGun, updateAvatar, updateViewGun } from './rigs.js';

const amber = 0xffaa49,
  icy = 0x70f4f4,
  ink = 0xf54753;
const cube = new T.BoxGeometry(),
  pipe = new T.CylinderGeometry(0.5, 0.5, 1, 20),
  ring = new T.TorusGeometry(1, 0.08, 8, 56);
const paints = new Map();
function paint(color, lit = false) {
  const key = `${color}/${lit}`;
  if (!paints.has(key))
    paints.set(key, lit ? new T.MeshBasicMaterial({ color }) : new T.MeshStandardMaterial({ color, roughness: 0.76, metalness: 0.12 }));
  return paints.get(key);
}
function batches(scene) {
  const groups = new Map(),
    temp = new T.Object3D();
  function add(geo, color, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0, lit = false) {
    const material = paint(color, lit),
      key = geo.uuid + material.uuid;
    if (!groups.has(key)) groups.set(key, { geo, material, matrices: [] });
    temp.position.set(x, y, z);
    temp.scale.set(w, h, d);
    temp.rotation.set(rx, ry, rz);
    temp.updateMatrix();
    groups.get(key).matrices.push(temp.matrix.clone());
  }
  function flush() {
    for (const { geo, material, matrices } of groups.values()) {
      const mesh = new T.InstancedMesh(geo, material, matrices.length);
      matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.computeBoundingSphere();
      scene.add(mesh);
    }
  }
  return { add, flush };
}
function placard(scene, x, y, z, rot, w, h, title, sub, accent) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const c = canvas.getContext('2d');
  c.fillStyle = '#272638';
  c.fillRect(0, 0, 1024, 256);
  c.fillStyle = accent;
  c.fillRect(0, 0, 18, 256);
  c.fillRect(43, 183, 938, 3);
  c.font = '900 126px sans-serif';
  c.fillText(title, 38, 149, 920);
  c.font = 'bold 29px monospace';
  c.fillText(sub, 45, 231, 890);
  for (let i = 0; i < 12; i++) c.fillRect(902 + i * 7, 199, 2 + (i % 3), 32);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const plate = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map }));
  plate.position.set(x, y, z);
  plate.rotation.y = rot;
  scene.add(plate);
}
function floorSkin(scene) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d');
  let seed = 42;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0), (seed >>> 0) / 4294967296);
  c.fillStyle = '#42404e';
  c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 6000; i++) {
    c.fillStyle = rand() < 0.5 ? 'rgba(227,212,183,0.10)' : 'rgba(0,0,0,0.14)';
    c.fillRect(rand() * 512, rand() * 512, rand() * 8 + 1, 1 + rand() * 2);
  }
  for (const dx of [0, 256]) {
    c.fillStyle = '#25232f';
    c.fillRect(dx, 0, 3, 512);
    c.fillRect(dx, dx, 256, 3);
    c.fillStyle = '#686270';
    c.fillRect(dx + 3, 0, 1, 512);
    for (const tx of [10, 246])
      for (const tz of [10, 247, 265, 502]) {
        c.fillStyle = '#272331';
        c.fillRect(dx + tx, tz, 3, 3);
      }
  }
  const map = new T.CanvasTexture(canvas);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.repeat.set(10, 8);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  const floor = new T.Mesh(new T.PlaneGeometry(40, 32), new T.MeshStandardMaterial({ map, roughness: 0.82 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.002;
  scene.add(floor);
}
function lightPool(scene, x, y, z, radius, color, opacity) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d'),
    g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.45, '#ffffff64');
  g.addColorStop(1, '#ffffff00');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  const plane = new T.Mesh(
    new T.PlaneGeometry(radius * 2, radius * 2),
    new T.MeshBasicMaterial({
      map: new T.CanvasTexture(canvas),
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(x, y, z);
  scene.add(plane);
}
export function buildArena(scene, { textureMaps = true } = {}) {
  const sign = textureMaps ? placard : () => {};
  scene.background = new T.Color(0x211c35);
  scene.fog = new T.FogExp2(0x292139, 0.015);
  scene.add(new T.HemisphereLight(0xffe3df, 0x8573aa, 1.55));
  const key = new T.DirectionalLight(0xffca9a, 1.65);
  key.position.set(-12, 20, -8);
  scene.add(key);
  const rim = new T.DirectionalLight(0xa9ddff, 0.95);
  rim.position.set(14, 10, 6);
  scene.add(rim);
  const { add, flush } = batches(scene);
  const bar = (color, ...args) => add(cube, color, ...args);
  const glow = (color, x, y, z, w, h, d) => add(cube, color, x, y, z, w, h, d, 0, 0, 0, true);
  const steel = 0x473e55,
    beam = 0x352e42,
    copper = 0xaf6039,
    creamMetal = 0xa9a09d;
  const palette = {
    floor: beam,
    wall: 0x3e354a,
    deck: 0x514657,
    bridge: 0x79524d,
    stair: 0x625660,
    cargo: 0xa34650,
    case: 0x43727b,
    pier: steel,
    office: 0x55636c,
    corridor: 0x685066,
    roof: 0x544656,
  };
  for (const b of boxes) {
    const { x, y, z, w, h, d, mat } = b;
    bar(palette[mat], x, y, z, w, h, d);
    if (mat === 'stair') bar(0xd3a175, x, h + 0.003, z + Math.sign(z) * 0.2, w, 0.012, 0.09);
    if (mat === 'cargo' || mat === 'case') {
      for (const s of [-1, 1]) {
        bar(beam, x + s * w * 0.36, y, z, 0.12, h + 0.035, d + 0.045);
        bar(0xb4a8a1, x, y + h * 0.24, z + s * (d / 2 + 0.012), w * 0.38, 0.09, 0.03);
      }
    }
    if (mat === 'bridge' || mat === 'deck') {
      for (const s of [-1, 1]) glow(mat === 'bridge' ? amber : icy, x, y, z + (s * d) / 2, w - 0.25, 0.046, 0.022);
      const len = mat === 'deck' ? d : w;
      for (let j = -len / 2 + 0.1; j < len / 2; j += 0.72) {
        bar(
          beam,
          x + (mat === 'deck' ? 0 : j),
          y + h / 2 + 0.004,
          z + (mat === 'deck' ? j : 0),
          mat === 'deck' ? w : 0.028,
          0.01,
          mat === 'deck' ? 0.028 : d,
        );
      }
    }
  }
  if (textureMaps) floorSkin(scene);
  for (const s of [-1, 1]) {
    const color = s === -1 ? amber : icy;
    const badge = s < 0 ? '#ffcc8e' : '#acefee';
    sign(
      scene,
      s * 7,
      2.58,
      s * 7.625,
      s > 0 ? Math.PI : 0,
      3.6,
      0.56,
      s < 0 ? 'WINDER / A' : 'CONTROL / B',
      'SWITCH HOUSE     11 kV',
      badge,
    );
    sign(
      scene,
      s * 9.57,
      1.55,
      s * 10.75,
      (-s * Math.PI) / 2,
      2.28,
      0.95,
      s < 0 ? 'A • 070' : 'B • 024',
      'FIELD     /     AMPLITUDE',
      badge,
    );
    for (const e of [-1, 1]) {
      glow(color, s * 17.85, 2.865, e * 6.2, 0.18, 0.024, 6.9);
      for (const v of [-1, 0, 1]) {
        bar(beam, s * 16.0, 1.43, e * 6.2 + v * 2.35, 0.08, 2.74, 0.13);
        bar(0xa1907e, s * 15.53, 0.96, e * 6.2 + v * 2.35, 0.04, 0.12, 2.05);
      }
    }
    glow(color, s * 7, 2.856, s * 10.5, 2.5, 0.035, 0.12);
    glow(color, s * 7, 1.235, s * 7.62, 3.3, 0.045, 0.08);
    sign(
      scene,
      s * 19.82,
      5.4,
      0,
      (-s * Math.PI) / 2,
      9,
      2.25,
      s === -1 ? '01 / COILS' : '02 / LIFT',
      s === -1 ? 'MAGNETIC FREIGHT   :   WINDING HALL' : 'MAGNETIC FREIGHT   :   TRANSFER DECK',
      s === -1 ? '#ffbb71' : '#a1efec',
    );
    sign(
      scene,
      0,
      5.4,
      s * 15.84,
      s < 0 ? 0 : Math.PI,
      9,
      2.25,
      s === -1 ? 'ARC SPOOL' : 'EXCHANGE',
      'MFX   /   NIGHT DIVISION      SECTOR C–19',
      '#f1d5ba',
    );
    for (const z of [-12, -6, 6, 12]) {
      bar(beam, s * 19.89, 3.8, z, 0.24, 7.6, 2.5);
      for (let j = 0; j < 9; j++) bar(steel, s * 19.74, 0.65 + j * 0.65, z, 0.12, 0.23, 2.32);
      glow(color, s * 19.65, 5.76, z, 0.04, 0.1, 2.36);
      bar(copper, s * 19.78, 4.6, z + 2.4, 0.25, 9.2, 0.38);
    }
    for (const x of [-17, -11, -6, 6, 11, 17]) {
      bar(beam, x, 3.7, s * 15.9, 3.8, 7.4, 0.2);
      for (let j = 0; j < 7; j++) bar(steel, x, 0.7 + j * 0.87, s * 15.73, 3.65, 0.74, 0.17);
      glow(color, x, 4.91, s * 15.6, 2.6, 0.07, 0.06);
    }
    for (const x of [-17.8, -8.2, 8.2, 17.8]) {
      for (let z = -13; z <= 13; z += 2.15) bar(0xaf917a, x + s * 0.09, 0.013, z, 0.055, 0.014, 1.5);
    }
    for (const x of [-6.7, 6.7]) {
      bar(beam, x, 8.7, 0, 0.35, 0.7, 33);
      glow(0xffcc9b, x, 8.32, s * 8, 0.11, 0.04, 12);
    }
  }
  for (const z of [-14, -7, 0, 7, 14]) {
    bar(beam, 0, 9.6, z, 40, 0.35, 0.25);
    bar(steel, 0, 10.7, z, 40, 0.25, 0.24);
    for (let x = -19; x < 20; x += 2) bar(steel, x, 10.15, z, 0.14, 2.09, 0.17, 0, 0, Math.sign(((x + 20) % 4) - 2) * 1.04);
  }
  for (let z = -14; z <= 14; z += 7) {
    bar(0x332b46, 0, 11.84, z, 40.9, 0.19, 4.45, -0.12);
    for (const side of [-1, 1]) {
      bar(0x556073, side * 11.2, 11.59, z - 2.37, 15.5, 0.12, 0.58, -0.12);
      glow(0xafcae2, side * 11.2, 11.54, z - 2.49, 14.7, 0.04, 0.14);
    }
  }
  for (const s of [-1, 1]) {
    const x = 17.25,
      z = s * 6.8;
    bar(steel, x, 10.98, 0, 0.34, 0.43, 31);
    bar(beam, x, 9.6, z, 3.06, 0.29, 3.81);
    bar(0x487988, x, 8.03, z, 2.86, 2.76, 3.57);
    for (const lx of [-1, 1]) {
      bar(creamMetal, x + lx * 1.4, 8.04, z, 0.17, 2.84, 3.65);
      for (const lz of [-1, 1]) add(pipe, steel, x + lx * 1.21, 10.34, z + lz * 1.57, 0.06, 1.37, 0.06);
    }
    for (let j = -2; j <= 2; j++) {
      bar(0x355568, x - 1.484, 8.12, z + j * 0.63, 0.075, 2.48, 0.49);
      glow(icy, x - 1.528, 7.26, z + j * 0.63, 0.015, 0.19, 0.38);
    }
    sign(scene, x - 1.534, 8.68, z, -Math.PI / 2, 2.32, 0.66, s < 0 ? 'L • 24' : 'L • 37', 'MFX    /    OXIDE', '#e0ebe2');
    const wx = -19.48;
    for (const dz of [-0.64, 0.64]) {
      add(pipe, copper, wx, 7.55, s * 8.65 + dz, 1.0, 3.11, 1.0);
      for (let j = 0; j < 6; j++)
        add(pipe, j % 3 === 0 ? amber : steel, wx, 6.13 + j * 0.54, s * 8.65 + dz, 1.11, 0.115, 1.11, 0, 0, 0, j % 3 === 0);
    }
    for (const end of [-1, 1]) {
      const x = s * 13,
        z = end * 6;
      for (const ix of [-1, 1]) {
        bar(steel, x + ix * 1.65, 2.14, z, 0.14, 0.52, 1.65, Math.PI * 0.22, 0, 0);
        glow(s < 0 ? amber : icy, x + ix * 1.66, 2.41, z, 0.12, 0.035, 1.73);
      }
    }
    const cabinetZ = s * 12.6;
    for (let j = 0; j < 4; j++) {
      bar(beam, s * 9.52, 1.21, cabinetZ - s * j * 0.64, 0.18, 1.85, 0.55);
      for (let k = 0; k < 4; k++)
        glow(k % 3 === 0 ? icy : amber, s * 9.418, 1.71, cabinetZ - s * j * 0.64 + k * 0.087 - 0.15, 0.017, 0.055, 0.05);
      for (let k = 0; k < 6; k++) bar(steel, s * 9.416, 0.65 + k * 0.118, cabinetZ - s * j * 0.64, 0.015, 0.023, 0.39);
    }
  }
  // The suspended winding drum is the arena's orientation landmark, visible over both galleries.
  add(pipe, beam, 0, 8.75, 0, 4.3, 6.3, 4.3, 0, 0, Math.PI / 2);
  for (let i = -7; i <= 7; i++) {
    add(ring, i % 3 === 0 ? 0xffa04d : copper, i * 0.335, 8.75, 0, 2.05, 2.05, 2.4, 0, Math.PI / 2, 0, i % 3 === 0);
  }
  for (const s of [-1, 1]) {
    add(pipe, steel, s * 2.82, 8.75, 0, 5.35, 0.38, 5.35, 0, 0, Math.PI / 2);
    add(ring, amber, s * 3.03, 8.75, 0, 1.8, 1.8, 1.8, 0, Math.PI / 2, 0, true);
    bar(beam, s * 3.36, 10.8, 0, 0.65, 4.25, 0.55);
  }
  for (const p of pads) {
    const color = { orb: ink, lance: amber, fan: icy }[p.weapon];
    add(pipe, beam, p.x, p.y + 0.036, p.z, 1.45, 0.07, 1.45);
    add(ring, color, p.x, p.y + 0.08, p.z, 0.62, 0.62, 0.31, Math.PI / 2, 0, 0, true);
    if (textureMaps) lightPool(scene, p.x, p.y + 0.02, p.z, 2.3, color, 0.17);
  }
  if (textureMaps) lightPool(scene, 0, 0.024, 0, 8, amber, 0.085);
  flush();
}
