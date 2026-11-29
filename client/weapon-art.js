import * as T from "three";

const box = new T.BoxGeometry();
const drum = new T.CylinderGeometry(0.5, 0.5, 1, 10);
const collet = new T.CylinderGeometry(0.36, 0.5, 1, 8);
const ring = new T.TorusGeometry(0.39, 0.11, 5, 10);
const core = new T.SphereGeometry(0.5, 7, 4);
const ink = 0x222a36;
const iron = 0x535c69;
const steel = 0x9fa6a7;
const ivory = 0xffe0b1;
const copper = 0xb86337;
const Z = Math.PI / 2;

function fairing() {
  const profile = [
    [-0.33, -0.5],
    [0.33, -0.5],
    [0.5, -0.26],
    [0.5, 0.25],
    [0.3, 0.5],
    [-0.3, 0.5],
    [-0.5, 0.25],
    [-0.5, -0.26],
  ];
  const bands = [
    [-0.5, 0.62, 0.63],
    [-0.34, 1, 0.94],
    [0.28, 1, 1],
    [0.5, 0.74, 0.78],
  ];
  const points = bands.flatMap(([z, w, h]) =>
    profile.map(([x, y]) => [x * w, y * h, z]),
  );
  const positions = [],
    indices = [];
  function face(...pointsOnFace) {
    const start = positions.length / 3;
    for (const point of pointsOnFace) positions.push(...points[point]);
    for (let i = 1; i < pointsOnFace.length - 1; i++)
      indices.push(start, start + i, start + i + 1);
  }
  for (let band = 0; band < bands.length - 1; band++) {
    for (let i = 0; i < profile.length; i++) {
      const a = band * 8 + i,
        b = band * 8 + ((i + 1) % 8);
      face(a, b, b + 8, a + 8);
    }
  }
  face(7, 6, 5, 4, 3, 2, 1, 0);
  face(24, 25, 26, 27, 28, 29, 30, 31);
  return indexed(positions, indices);
}

function indexed(positions, indices) {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute(
    "uv",
    new T.Float32BufferAttribute(
      new Float32Array((positions.length / 3) * 2),
      2,
    ),
  );
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

const casing = fairing();
function cable(add, points, radius, color) {
  const curve = new T.CatmullRomCurve3(
    points.map((point) => new T.Vector3(...point)),
  );
  const geometry = new T.TubeGeometry(curve, 9, radius, 5, false);
  add(geometry, color, 0, 0, 0, 1, 1, 1);
  geometry.dispose();
}

function glow(add, geometry, color, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0) {
  add(geometry, color, x, y, z, w, h, d, rx, ry, rz, true);
}

function grip(add, paint, width = 0.082) {
  add(casing, ink, 0.023, -0.087, 0.055, width, 0.161, 0.108, -0.24);
  add(casing, paint, 0.023, -0.155, 0.066, width + 0.009, 0.041, 0.111, -0.24);
}

const stitchCable = [
  [-0.063, -0.042, 0.015],
  [-0.082, -0.05, -0.047],
  [-0.089, -0.03, -0.104],
  [-0.061, 0.011, -0.166],
];
function stitch(add, detailed) {
  const paint = 0xd27932;
  grip(add, paint);
  add(casing, iron, 0.012, -0.004, -0.016, 0.088, 0.084, 0.215);
  add(casing, paint, 0.015, 0.047, -0.009, 0.119, 0.086, 0.24, -0.1);
  add(casing, ivory, 0.035, 0.059, 0.087, 0.075, 0.051, 0.081, 0.27, 0, 0.2);
  glow(add, casing, 0xffbb55, 0.041, 0.07, 0.121, 0.038, 0.02, 0.016);

  add(drum, copper, -0.054, 0.027, 0.013, 0.161, 0.072, 0.161, 0, 0, Z);
  if (detailed) {
    for (const x of [-0.085, -0.064, -0.043])
      add(drum, 0x844737, x, 0.027, 0.013, 0.165, 0.007, 0.165, 0, 0, Z);
  }
  add(drum, 0xbb936d, -0.103, 0.027, 0.013, 0.169, 0.013, 0.169, 0, 0, Z);
  add(collet, iron, -0.113, 0.027, 0.013, 0.142, 0.017, 0.142, 0, 0, Z);
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5;
    add(
      casing,
      copper,
      -0.125,
      0.027 + Math.cos(a) * 0.036,
      0.013 + Math.sin(a) * 0.036,
      0.016,
      0.065,
      0.025,
      a,
    );
  }
  add(drum, iron, -0.138, 0.027, 0.013, 0.052, 0.018, 0.052, 0, 0, Z);
  if (detailed) cable(add, stitchCable, 0.008, ink);

  add(casing, paint, 0.006, 0.017, -0.125, 0.153, 0.101, 0.08);
  for (const side of [-1, 1]) {
    const x = 0.006 + side * 0.064;
    add(casing, iron, x, 0.054, -0.23, 0.035, 0.074, 0.175, 0, -side * 0.14);
    add(
      casing,
      ivory,
      x + side * 0.003,
      0.084,
      -0.226,
      0.036,
      0.023,
      0.159,
      -0.1,
      -side * 0.14,
    );
    add(
      casing,
      copper,
      x + side * 0.006,
      0.058,
      -0.295,
      0.047,
      0.064,
      0.042,
      0,
      -side * 0.2,
    );
  }
  glow(add, box, 0xffa541, 0.006, 0.028, -0.161, 0.027, 0.024, 0.009);
}

const fanCable = [
  [0.073, -0.034, 0.092],
  [0.133, -0.041, 0.07],
  [0.149, -0.034, -0.024],
  [0.116, -0.015, -0.128],
];
function fan(add, detailed) {
  const paint = 0x418985;
  grip(add, 0x326965);
  add(casing, iron, 0, 0.009, -0.034, 0.105, 0.081, 0.237);
  add(casing, paint, 0, 0.054, -0.036, 0.146, 0.097, 0.211, -0.19);
  add(drum, ink, 0, 0.095, 0.058, 0.137, 0.024, 0.137, Z);
  add(ring, ivory, 0, 0.095, 0.074, 0.149, 0.149, 0.107);
  add(drum, steel, 0, 0.095, 0.078, 0.054, 0.016, 0.054, Z);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6;
    add(
      casing,
      0x79aba1,
      Math.cos(a) * 0.039,
      0.095 + Math.sin(a) * 0.039,
      0.074,
      0.056,
      0.024,
      0.016,
      0,
      0,
      a + 0.5,
    );
  }
  glow(add, drum, 0xcaf3dd, 0, 0.095, 0.088, 0.035, 0.011, 0.035, Z);
  if (detailed) cable(add, fanCable, 0.013, ink);
  for (const s of [-1, 0, 1]) {
    const x = s * 0.13,
      z = -0.249 + Math.abs(s) * 0.022,
      y = 0.1 - Math.abs(s) * 0.025;
    add(
      casing,
      paint,
      x * 0.78,
      y - 0.014,
      z + 0.07,
      0.075,
      0.076,
      0.191,
      0,
      -s * 0.3,
    );
    add(drum, ink, x, y, z + 0.024, 0.091, 0.12, 0.091, Z);
    add(collet, steel, x, y, z, 0.091, 0.088, 0.091, -Z);
    add(ring, paint, x, y, z + 0.023, 0.102, 0.102, 0.068);
    add(ring, ivory, x, y, z - 0.047, 0.082, 0.082, 0.08);
    add(drum, ink, x, y, z - 0.039, 0.043, 0.01, 0.043, Z);
    add(
      casing,
      ivory,
      x * 0.79,
      y + 0.038,
      z + 0.057,
      0.029,
      0.021,
      0.102,
      -0.11,
      -s * 0.3,
    );
  }
}

function lance(add) {
  const paint = 0x536489;
  grip(add, paint);
  add(casing, ink, 0, 0.012, -0.023, 0.089, 0.085, 0.262);
  add(casing, paint, 0, 0.051, 0.016, 0.107, 0.101, 0.216, -0.15);
  add(casing, steel, 0, 0.082, 0.086, 0.075, 0.043, 0.093, 0.37);
  for (const x of [-0.025, 0.025])
    glow(add, casing, 0x8fc7f8, x, 0.1, 0.08, 0.018, 0.014, 0.052, 0.37);
  add(casing, iron, 0, 0.021, -0.146, 0.113, 0.069, 0.166);
  add(drum, iron, 0, 0.093, -0.141, 0.036, 0.215, 0.036, Z);
  glow(add, drum, 0x80c7ff, 0, 0.093, -0.142, 0.019, 0.224, 0.019, Z);
  for (let i = 0; i < 5; i++) {
    const z = -0.042 - i * 0.05;
    add(
      ring,
      i === 0 || i === 4 ? steel : copper,
      0,
      0.103,
      z,
      0.122,
      0.146,
      0.101,
    );
    glow(
      add,
      box,
      0xa2dfff,
      -0.049,
      0.125,
      z + 0.003,
      0.015,
      0.022,
      0.016,
      0,
      0,
      -0.53,
    );
  }
  for (const side of [-1, 1]) {
    add(
      casing,
      paint,
      side * 0.051,
      0.066,
      -0.27,
      0.032,
      0.071,
      0.284,
      0.04,
      -side * 0.05,
    );
    add(
      casing,
      ivory,
      side * 0.058,
      0.087,
      -0.321,
      0.027,
      0.035,
      0.225,
      0.04,
      -side * 0.04,
    );
    add(
      casing,
      steel,
      side * 0.064,
      0.072,
      -0.434,
      0.042,
      0.063,
      0.081,
      -0.1,
      side * 0.12,
    );
  }
  glow(add, casing, 0x9ce4ff, 0, 0.064, -0.26, 0.015, 0.029, 0.12);
}

const orbCable = [
  [-0.061, 0.017, 0.081],
  [-0.131, 0.018, 0.043],
  [-0.145, 0.003, -0.047],
  [-0.123, 0.038, -0.127],
];
function orb(add, detailed) {
  const paint = 0xa84b3a;
  grip(add, paint, 0.095);
  add(casing, iron, 0, -0.024, -0.028, 0.105, 0.084, 0.231);
  add(casing, paint, 0, 0.029, 0.016, 0.155, 0.082, 0.204, -0.34);
  add(collet, steel, 0, 0.05, 0.086, 0.115, 0.048, 0.108, -Z);
  add(casing, iron, 0, 0.052, 0.105, 0.079, 0.06, 0.037);
  add(box, steel, 0, 0.071, 0.122, 0.047, 0.009, 0.009);
  if (detailed) cable(add, orbCable, 0.014, ink);
  add(ring, iron, 0, 0.039, -0.122, 0.241, 0.227, 0.171);
  add(ring, paint, 0, 0.039, -0.274, 0.278, 0.247, 0.163);
  add(ring, ivory, 0, 0.039, -0.292, 0.264, 0.235, 0.125);
  glow(add, core, 0xff9239, 0, 0.095, -0.193, 0.166, 0.166, 0.162, 0.42);
  glow(add, core, 0xffdf97, -0.032, 0.135, -0.161, 0.068, 0.055, 0.069, -0.31);
  for (const side of [-1, 1]) {
    add(
      casing,
      paint,
      side * 0.103,
      0.068,
      -0.186,
      0.063,
      0.074,
      0.228,
      -0.13,
      -side * 0.23,
    );
    add(
      casing,
      steel,
      side * 0.114,
      0.096,
      -0.202,
      0.04,
      0.039,
      0.161,
      -0.13,
      -side * 0.23,
    );
    add(
      casing,
      copper,
      side * 0.08,
      -0.039,
      -0.21,
      0.049,
      0.038,
      0.193,
      0.14,
      -side * 0.19,
    );
  }
}

const models = { stitch, fan, lance, orb };
const worldGeometry = new Map([
  [casing, box],
  [drum, new T.CylinderGeometry(0.5, 0.5, 1, 6)],
  [collet, new T.CylinderGeometry(0.36, 0.5, 1, 6)],
  [ring, new T.TorusGeometry(0.39, 0.11, 3, 7)],
  [core, new T.SphereGeometry(0.5, 6, 3)],
]);

export function buildWeapon(weapon, add, detailed = true) {
  const worldAdd = (geometry, color, x, y, z, w, h, d, rx, ry, rz) => {
    add(
      worldGeometry.get(geometry) ?? geometry,
      color,
      x,
      y,
      z,
      w,
      h,
      d,
      rx,
      ry,
      rz,
    );
  };
  models[weapon](detailed ? add : worldAdd, detailed);
}

const recoil = {
  stitch: { lift: 0.011, recoil: 0.037, pitch: 0.14, roll: -0.056 },
  fan: { lift: 0.031, recoil: 0.083, pitch: 0.23, roll: -0.024 },
  lance: { lift: 0.008, recoil: 0.071, pitch: 0.046, roll: 0.017 },
  orb: { lift: 0.027, recoil: 0.1, pitch: 0.175, roll: 0.082 },
};
export function weaponKick(weapon) {
  return recoil[weapon];
}

const flashes = {
  stitch: {
    muzzles: [[0.006, 0.058, -0.297]],
    color: 0xff9b38,
    width: 0.084,
    height: 0.1,
    depth: 0.169,
  },
  fan: {
    muzzles: [
      [-0.13, 0.075, -0.28],
      [0, 0.1, -0.304],
      [0.13, 0.075, -0.28],
    ],
    color: 0xffbd67,
    width: 0.085,
    height: 0.128,
    depth: 0.19,
  },
  lance: {
    muzzles: [[0, 0.07, -0.463]],
    color: 0x76b6ff,
    width: 0.06,
    height: 0.057,
    depth: 0.28,
  },
  orb: {
    muzzles: [[0, 0.039, -0.307]],
    color: 0xff7447,
    width: 0.177,
    height: 0.192,
    depth: 0.18,
  },
};

export function createMuzzleTip(weapon) {
  const tip = new T.Object3D();
  tip.name = "muzzle-tip";
  const { muzzles } = flashes[weapon];
  tip.position.set(...muzzles[Math.floor(muzzles.length / 2)]);
  return tip;
}

function burstGeometry() {
  const points = [0, 0.17, -1.15, 0, 0, 0];
  const faces = [];
  const rays = [0.83, 0.41, 1.12, 0.38, 0.88, 0.36, 0.65, 0.28, 0.57, 0.35];
  for (let i = 0; i < rays.length; i++) {
    const angle = (i / rays.length) * Math.PI * 2;
    points.push(
      Math.cos(angle) * rays[i],
      0.24 + Math.sin(angle) * rays[i],
      -0.54,
    );
    const a = i + 2;
    const b = ((i + 1) % rays.length) + 2;
    faces.push(0, b, a, 1, a, b);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  geometry.setIndex(faces);
  return geometry;
}

const burst = burstGeometry();
function flashLayer(color, order) {
  const material = new T.MeshBasicMaterial({
    color,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new T.Mesh(burst, material);
  mesh.renderOrder = order;
  return mesh;
}

export function createMuzzleFlash() {
  const flash = new T.Group();
  for (let i = 0; i < flashes.fan.muzzles.length; i++) {
    const plume = new T.Group();
    const hot = flashLayer(0xfff9df, 52);
    hot.position.z = -0.17;
    hot.scale.set(0.57, 0.68, 0.78);
    plume.add(flashLayer(0xffffff, 51), hot);
    flash.add(plume);
  }
  flash.visible = false;
  flash.userData = { lastKick: 0, firedWeapon: null };
  return flash;
}

export function updateMuzzleFlash(flash, weapon, clock, kick) {
  const pulse = flash.userData;
  if (pulse.firedWeapon !== weapon) pulse.firedWeapon = null;
  if (kick > pulse.lastKick) pulse.firedWeapon = weapon;
  pulse.lastKick = kick;
  const life = T.MathUtils.clamp((kick - 0.68) / 0.32, 0, 1);
  flash.visible = pulse.firedWeapon === weapon && life > 0;
  if (!flash.visible) return;
  const { muzzles, color, width, height, depth } = flashes[weapon];
  const scale = 0.72 + life * 0.28;
  const twist = Math.floor(clock * 12) % 2 ? 0.12 : -0.14;
  flash.children.forEach((plume, i) => {
    plume.visible = i < muzzles.length;
    if (!plume.visible) return;
    const [x, y, z] = muzzles[i];
    const [shell, hot] = plume.children;
    plume.position.set(x, y, z);
    plume.rotation.set(0, -x * 2.8, twist + x * 2.1);
    plume.scale.set(width * scale, height * scale, depth * scale);
    shell.material.color.setHex(color);
    shell.material.opacity = life;
    hot.material.opacity = Math.sqrt(life);
  });
}
