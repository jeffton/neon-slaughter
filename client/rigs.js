import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const box = new T.BoxGeometry(),
  drum = new T.CylinderGeometry(0.5, 0.5, 1, 12),
  bevel = new T.SphereGeometry(0.5, 8, 5);
const steel = 0x403b51,
  seam = 0x242837,
  cream = 0xf3ddbb,
  copper = 0xa36346;
const tints = { stitch: 0xffad54, fan: 0x8ef6ec, lance: 0xffcb79, orb: 0xff5869 };
const recipes = new Map();
function housing() {
  const verts = [],
    ids = [];
  const profile = [
    [-0.33, -0.5],
    [0.33, -0.5],
    [0.5, -0.29],
    [0.5, 0.23],
    [0.29, 0.5],
    [-0.29, 0.5],
    [-0.5, 0.23],
    [-0.5, -0.29],
  ];
  for (const [z, w, h] of [
    [-0.5, 0.72, 0.73],
    [-0.38, 1, 0.92],
    [0.26, 1, 1],
    [0.5, 0.82, 0.71],
  ]) {
    for (const [x, y] of profile) verts.push(x * w, y * h, z);
  }
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 8; i++) {
      const a = j * 8 + i,
        b = j * 8 + ((i + 1) % 8);
      ids.push(a, b, b + 8, a, b + 8, a + 8);
    }
  for (let i = 1; i < 7; i++) ids.push(0, i + 1, i, 24, 24 + i, 25 + i);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(verts, 3));
  g.setIndex(ids);
  g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(64), 2));
  g.computeVertexNormals();
  return g;
}
const casing = housing();
function bake(name, recipe) {
  if (!recipes.has(name)) {
    const fields = [[], []],
      t = new T.Object3D();
    function add(geo, hex, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0, emissive = false) {
      const g = geo.toNonIndexed();
      t.position.set(x, y, z);
      t.rotation.set(rx, ry, rz);
      t.scale.set(w, h, d);
      t.updateMatrix();
      g.applyMatrix4(t.matrix);
      const colors = new Float32Array(g.attributes.position.count * 3),
        color = new T.Color(hex);
      for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
      g.setAttribute('color', new T.BufferAttribute(colors, 3));
      fields[+emissive].push(g);
    }
    recipe(add);
    recipes.set(
      name,
      fields
        .map((parts, i) => {
          if (!parts.length) return null;
          const geo = mergeGeometries(parts);
          parts.forEach((p) => p.dispose());
          return new T.Mesh(
            geo,
            i
              ? new T.MeshBasicMaterial({ vertexColors: true })
              : new T.MeshToonMaterial({ vertexColors: true }),
          );
        })
        .filter(Boolean),
    );
  }
  const g = new T.Group();
  for (const model of recipes.get(name)) g.add(model.clone());
  return g;
}
function tool(weapon) {
  return bake('tool:' + weapon, (add) => {
    const tint = tints[weapon];
    add(casing, seam, 0, 0, -0.012, 0.147, 0.137, 0.48);
    add(box, copper, 0, -0.094, 0.06, 0.094, 0.19, 0.135, -0.22);
    add(casing, 0x737884, 0, 0.034, 0.049, 0.17, 0.112, 0.25);
    add(casing, cream, 0, 0.052, -0.079, 0.15, 0.077, 0.18);
    add(casing, seam, 0, 0.081, 0.057, 0.092, 0.025, 0.115);
    add(casing, copper, 0, -0.005, 0.189, 0.131, 0.114, 0.021);
    add(casing, 0x555869, 0, -0.006, 0.204, 0.119, 0.101, 0.037);
    add(casing, seam, 0, -0.009, 0.223, 0.075, 0.066, 0.012);
    add(box, tint, 0, -0.002, 0.23, 0.041, 0.007, 0.004, 0, 0, 0, true);
    for (const side of [-1, 1]) {
      add(casing, cream, side * 0.074, 0.037, 0.118, 0.025, 0.062, 0.1, 0, 0, -side * 0.32);
      for (let j = 0; j < 3; j++) add(box, seam, side * 0.069, 0.062, 0.091 + j * 0.022, 0.014, 0.014, 0.006, 0, 0, -side * 0.32);
      add(drum, 0xaaa6a1, side * 0.046, -0.012, 0.222, 0.013, 0.005, 0.013, Math.PI / 2);
    }
    for (let i = 0; i < 5; i++)
      add(box, i === 4 ? cream : tint, -0.014, 0.095, 0.025 + i * 0.015, 0.047 - i * 0.005, 0.003, 0.006, 0, 0, 0, true);
    for (let i = 0; i < 4; i++) add(casing, copper, -0.072, 0.007, -0.08 + i * 0.043, 0.018, 0.057, 0.014, 0, 0, -0.08);
    for (const s of [-1, 1]) {
      add(box, steel, s * 0.054, 0.092, -0.086, 0.012, 0.041, 0.033);
      add(box, tint, s * 0.054, 0.116, -0.086, 0.011, 0.008, 0.016, 0, 0, 0, true);
    }
    if (weapon === 'stitch' || weapon === 'lance') {
      const n = weapon === 'lance' ? 9 : 5;
      add(drum, steel, 0, 0.012, -0.19 - n * 0.013, 0.115, n * 0.037 + 0.1, 0.115, Math.PI / 2);
      for (let i = 0; i < n; i++)
        add(drum, i % 2 ? tint : copper, 0, 0.012, -0.153 - i * 0.033, 0.142, 0.018, 0.142, Math.PI / 2, 0, 0, i % 2 === 1);
      for (const s of [-1, 1]) add(casing, cream, s * 0.075, -0.014, -0.16 - n * 0.017, 0.022, 0.045, n * 0.043 + 0.15);
    } else if (weapon === 'fan') {
      for (const s of [-1, 0, 1]) {
        add(casing, steel, s * 0.068, 0.02, -0.228, 0.07, 0.083, 0.33, 0, -s * 0.18);
        add(casing, cream, s * 0.088, 0.01, -0.34, 0.077, 0.096, 0.091, 0, -s * 0.18);
        add(drum, copper, s * 0.064, 0.03, -0.178, 0.088, 0.042, 0.088, Math.PI / 2);
        add(box, tint, s * 0.078, 0.075, -0.2, 0.028, 0.01, 0.16, 0, s * 0.16, 0, true);
      }
    } else {
      add(bevel, tint, 0, 0.018, -0.24, 0.185, 0.185, 0.185, 0, 0, 0, true);
      for (const s of [-1, 1]) {
        add(casing, cream, s * 0.096, 0.02, -0.196, 0.057, 0.11, 0.19, 0, -s * 0.34);
        add(casing, steel, s * 0.112, 0.021, -0.292, 0.052, 0.084, 0.13, 0, s * 0.16);
        add(casing, copper, s * 0.087, 0.021, -0.347, 0.042, 0.062, 0.12, 0, s * 0.62);
      }
    }
  });
}
export function createPickup(weapon) {
  const g = tool(weapon);
  g.scale.setScalar(2.15);
  g.rotation.set(-0.05, 0, -0.12);
  return g;
}
function leg(s) {
  const g = bake('leg:' + s, (add) => {
    add(bevel, steel, 0, -0.14, 0.015, 0.19, 0.38, 0.24);
    add(box, copper, 0, -0.32, -0.056, 0.162, 0.12, 0.16);
    add(box, seam, 0, -0.46, 0.015, 0.125, 0.29, 0.13);
    add(box, cream, s * 0.033, -0.45, -0.06, 0.09, 0.2, 0.04);
    add(box, steel, 0, -0.626, -0.055, 0.17, 0.115, 0.295);
  });
  g.position.set(s * 0.139, 0.686, 0);
  return g;
}
export function createAvatar(bot) {
  const group = new T.Group(),
    accents = bot ? 0xff634b : 0x55eae9;
  const torso = bake('torso:' + bot, (add) => {
    add(bevel, seam, 0, 0.22, 0, 0.42, 0.52, 0.32);
    add(bevel, bot ? 0x723f46 : 0x285761, 0, 0.47, 0, 0.61, 0.42, 0.4);
    add(box, bot ? 0xc05a48 : 0x18363c, -0.08, 0.49, -0.192, 0.34, 0.28, 0.055, 0, 0, -0.19);
    add(box, seam, 0.07, 0.47, -0.22, 0.055, 0.37, 0.04, 0, 0, -0.38);
    add(box, accents, 0.11, 0.48, -0.248, 0.045, 0.08, 0.015, 0, 0, -0.38, true);
    add(box, seam, 0, 0.24, -0.03, 0.4, 0.09, 0.34);
    add(box, copper, 0.05, 0.24, -0.21, 0.1, 0.065, 0.025);
    if (bot) {
      add(box, steel, -0.32, 0.59, 0.015, 0.28, 0.16, 0.3, 0, 0, 0.2);
      add(box, copper, -0.177, 0.87, 0.012, 0.08, 0.18, 0.14, 0, 0, -0.15);
      add(box, steel, -0.21, 1.01, 0.03, 0.038, 0.24, 0.042, 0, 0, 0.22);
      add(bevel, accents, -0.236, 1.13, 0.03, 0.074, 0.055, 0.055, 0, 0, 0, true);
    }
    const skin = bot ? 0x9a5c49 : 0xd5936b;
    const hair = bot ? 0xd3b39a : 0x211d29;
    add(box, skin, 0, 0.715, 0, 0.15, 0.16, 0.15);
    add(bevel, skin, 0, 0.855, -0.025, 0.29, 0.31, 0.32);
    add(bevel, hair, 0, 0.99, 0.01, 0.31, bot ? 0.10 : 0.14, 0.27);
    add(box, hair, bot ? -0.105 : 0.09, 0.935, -0.13, 0.095, 0.11, 0.04, 0, 0, bot ? 0.24 : -0.3);
    for (const s of [-1, 1]) {
      add(box, seam, s * 0.064, 0.875, -0.157, 0.073, 0.023, 0.014, 0, 0, -s * 0.15);
      add(box, 0xf2ded0, s * 0.064, 0.853, -0.157, 0.052, 0.018, 0.013);
      add(box, seam, s * 0.064, 0.853, -0.166, 0.013, 0.019, 0.008);
      add(bevel, skin, s * 0.283, 0.535, 0, 0.23, 0.25, 0.25);
      add(box, s === -1 ? (bot ? 0x923f39 : 0x417b80) : skin, s * 0.278, 0.375, -0.05, 0.15, 0.25, 0.15, -0.25);
      add(box, seam, s * 0.24, 0.31, -0.176, 0.13, 0.13, 0.29, -0.19, -s * 0.24);
    }
    add(box, seam, 0, 0.785, -0.158, 0.075, 0.012, 0.012, 0, 0, -0.07);
  });
  torso.position.y = 0.685;
  group.add(torso);
  const legs = [leg(-1), leg(1)];
  group.add(...legs);
  const mount = new T.Group();
  mount.position.set(0.16, 0.36, -0.26);
  torso.add(mount);
  group.userData = { legs, torso, mount, phase: 0, t: null, last: new T.Vector2() };
  return group;
}
const foreground = new Map();
function keepInFront(group) {
  group.traverse((m) => {
    if (!m.isMesh) return;
    if (!foreground.has(m.material)) {
      const mat = m.material.clone();
      mat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\n gl_Position.z = -gl_Position.w * 0.999 + 0.0005 * gl_Position.z;',
        );
      };
      foreground.set(m.material, mat);
    }
    m.material = foreground.get(m.material);
    m.renderOrder = 50;
  });
}
function equip(data, weapon) {
  if (data.weapon === weapon) return;
  const model = tool(weapon);
  if (data.foreground) keepInFront(model);
  data.mount.clear();
  data.mount.add(model);
  data.weapon = weapon;
}
export function updateAvatar(g, p, clock) {
  const a = g.userData,
    d = a.t === null ? 0 : Math.hypot(p.x - a.last.x, p.z - a.last.y);
  a.phase += Math.min(d, 0.5) * 4.1;
  const dt = Math.min(0.1, Math.max(0.001, clock - (a.t ?? clock)));
  const stride = Math.sin(a.phase) * Math.min(0.63, (d / dt) * 0.14);
  a.legs.forEach((leg, i) => {
    leg.rotation.x = i ? stride : -stride;
  });
  a.torso.rotation.x = p.pitch * 0.15;
  a.mount.rotation.x = p.pitch * 0.85;
  equip(a, p.weapon);
  a.torso.position.y = 0.685 + Math.abs(stride) * 0.035;
  a.t = clock;
  a.last.set(p.x, p.z);
  g.position.set(p.x, p.y, p.z);
  g.rotation.y = p.yaw;
}
export function createViewGun(camera) {
  const g = new T.Group(),
    mount = new T.Group();
  g.add(mount);
  g.userData.mount = mount;
  const hands = bake('hands', (add) => {
    for (const [x, y, z, rz] of [
      [0.033, -0.12, 0.065, 0.18],
      [-0.089, -0.093, -0.089, -0.65],
    ]) {
      add(bevel, seam, x, y, z, 0.115, 0.108, 0.14, 0, 0, rz);
      add(casing, 0x5a4242, x, y - 0.085, z + 0.04, 0.095, 0.13, 0.13, -0.42, 0, rz);
      add(casing, 0xb28a68, x, y - 0.108, z + 0.05, 0.11, 0.055, 0.13, -0.42, 0, rz);
      for (let j = 0; j < 3; j++) add(bevel, 0x70606a, x - 0.042, y - 0.006, z - 0.031 + j * 0.033, 0.045, 0.055, 0.029, 0.16, 0, rz);
      if (x < 0) {
        add(casing, 0x454258, x - 0.048, y - 0.17, z + 0.1, 0.112, 0.18, 0.14, -0.53, 0, -0.45);
        add(casing, steel, x - 0.054, y - 0.15, z + 0.106, 0.117, 0.11, 0.13, -0.49, 0, -0.45);
      }
    }
  });
  keepInFront(hands);
  g.userData.foreground = true;
  g.add(hands);
  g.scale.setScalar(0.74);
  camera.add(g);
  updateViewGun(g, 'stitch', 0, 0);
  return g;
}
export function updateViewGun(g, weapon, clock, kick) {
  equip(g.userData, weapon);
  const aspect = g.parent.aspect;
  g.position.set(
    Math.min(0.19, 0.147 * aspect) + Math.sin(clock * 1.37) * 0.002,
    -0.19 + Math.sin(clock * 1.85) * 0.002 + kick * 0.018,
    -0.43 + kick * 0.046,
  );
  g.rotation.set(0.015 + kick * 0.105, 0.075, -0.045 - kick * 0.022);
}
