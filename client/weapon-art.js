import * as T from 'three';

const box = new T.BoxGeometry();
const casing = new T.CylinderGeometry(0.5, 0.5, 1, 4, 1, false, Math.PI / 4);
const drum = new T.CylinderGeometry(0.5, 0.5, 1, 10);
const ring = new T.TorusGeometry(0.39, 0.11, 6, 12);
const core = new T.SphereGeometry(0.5, 10, 6);
const ink = 0x22232a;
const iron = 0x4a4b55;
const ivory = 0xffdda8;
const oxide = 0xa05239;
const alongZ = Math.PI / 2;

function stitch(add) {
  const paint = 0xde8a36;
  add(box, ink, 0, 0.006, -0.013, 0.119, 0.116, 0.343);
  add(box, oxide, 0, -0.084, 0.058, 0.08, 0.165, 0.103, -0.22);
  add(casing, paint, 0, 0.043, -0.029, 0.18, 0.32, 0.127, alongZ);
  add(box, ivory, 0, 0.079, -0.008, 0.093, 0.016, 0.217);
  add(box, iron, 0, 0.019, -0.2, 0.096, 0.096, 0.062);
  add(drum, ink, 0, 0.03, -0.233, 0.065, 0.021, 0.065, alongZ);
  add(box, ink, 0, 0.093, -0.133, 0.024, 0.025, 0.03);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      add(box, oxide, side * 0.065, 0.053, 0.024 + 0.021 * i, 0.01, 0.039, 0.009, -0.27);
    }
  }
}

function fan(add) {
  const paint = 0x397c79;
  add(box, ink, 0, -0.003, 0.002, 0.148, 0.137, 0.326);
  add(box, oxide, 0, -0.09, 0.071, 0.086, 0.162, 0.112, -0.22);
  add(casing, paint, 0, 0.029, -0.041, 0.3, 0.27, 0.176, alongZ);
  add(box, iron, 0, 0.037, -0.208, 0.283, 0.116, 0.137);
  add(box, ivory, 0, 0.102, -0.199, 0.278, 0.022, 0.12);
  add(box, paint, 0, -0.017, -0.239, 0.262, 0.038, 0.093);
  for (const s of [-1, 0, 1]) {
    add(drum, oxide, s * 0.087, 0.042, -0.276, 0.081, 0.019, 0.081, alongZ);
    add(drum, ink, s * 0.087, 0.042, -0.288, 0.061, 0.01, 0.061, alongZ);
    add(box, ink, s * 0.087, 0.117, -0.209, 0.025, 0.01, 0.067);
  }
}

function lance(add) {
  const paint = 0x735884;
  add(box, ink, 0, 0.006, 0.025, 0.107, 0.118, 0.347);
  add(box, paint, 0, -0.078, 0.073, 0.089, 0.16, 0.113, -0.24);
  add(casing, paint, 0, 0.043, -0.035, 0.19, 0.249, 0.156, alongZ);
  add(box, iron, 0, 0.016, -0.227, 0.068, 0.076, 0.284);
  add(box, 0xffc877, 0, 0.038, -0.216, 0.03, 0.043, 0.219, 0, 0, 0, true);
  for (const s of [-1, 1]) {
    add(box, ivory, s * 0.049, 0.063, -0.287, 0.023, 0.038, 0.335);
    add(box, ink, s * 0.05, 0.064, -0.421, 0.04, 0.058, 0.08);
    add(box, oxide, s * 0.053, 0.053, -0.119, 0.044, 0.085, 0.035, -0.31);
  }
  add(box, ivory, 0, 0.105, 0.034, 0.089, 0.032, 0.091);
  add(box, ink, 0, 0.112, 0.031, 0.045, 0.025, 0.061);
}

function orb(add) {
  const paint = 0x35646b;
  add(box, ink, 0, 0.003, 0.032, 0.154, 0.133, 0.335);
  add(box, oxide, 0, -0.092, 0.072, 0.085, 0.169, 0.112, -0.22);
  add(drum, paint, 0, 0.031, -0.104, 0.235, 0.17, 0.225, alongZ);
  add(ring, ink, 0, 0.04, -0.205, 0.252, 0.248, 0.105);
  add(core, 0xffc266, 0, 0.04, -0.221, 0.159, 0.156, 0.165, 0, 0, 0, true);
  add(ring, ivory, 0, 0.04, -0.287, 0.235, 0.231, 0.179);
  for (const s of [-1, 1]) {
    add(box, oxide, s * 0.105, 0.044, -0.241, 0.056, 0.064, 0.13, 0, s * 0.09);
    add(box, iron, s * 0.072, 0.135, -0.145, 0.041, 0.033, 0.113, -0.18, 0, -s * 0.2);
  }
}

const models = { stitch, fan, lance, orb };
export function buildWeapon(weapon, add) {
  models[weapon](add);
}

const flashes = {
  stitch: { muzzles: [0], y: 0.03, z: -0.244, color: 0xff9b38, width: 0.089, height: 0.119, depth: 0.176 },
  fan: { muzzles: [-0.087, 0, 0.087], y: 0.042, z: -0.294, color: 0xffb449, width: 0.064, height: 0.138, depth: 0.197 },
  lance: { muzzles: [0], y: 0.057, z: -0.463, color: 0x89caff, width: 0.049, height: 0.093, depth: 0.224 },
  orb: { muzzles: [0], y: 0.04, z: -0.334, color: 0xff7447, width: 0.13, height: 0.157, depth: 0.205 },
};

function burstGeometry() {
  const points = [0, 0.17, -1.15, 0, 0, 0];
  const faces = [];
  const rays = [0.83, 0.41, 1.12, 0.38, 0.88, 0.36, 0.65, 0.28, 0.57, 0.35];
  for (let i = 0; i < rays.length; i++) {
    const angle = (i / rays.length) * Math.PI * 2;
    points.push(Math.cos(angle) * rays[i], 0.24 + Math.sin(angle) * rays[i], -0.54);
    const a = i + 2;
    const b = ((i + 1) % rays.length) + 2;
    faces.push(0, b, a, 1, a, b);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3));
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
  const { muzzles, y, z, color, width, height, depth } = flashes[weapon];
  const scale = 0.72 + life * 0.28;
  const twist = Math.floor(clock * 12) % 2 ? 0.12 : -0.14;
  flash.children.forEach((plume, i) => {
    plume.visible = i < muzzles.length;
    if (!plume.visible) return;
    const x = muzzles[i];
    const [shell, hot] = plume.children;
    plume.position.set(x, y, z);
    plume.rotation.set(0, -x * 2.8, twist + x * 2.1);
    plume.scale.set(width * scale, height * scale, depth * scale);
    shell.material.color.setHex(color);
    shell.material.opacity = life;
    hot.material.opacity = Math.sqrt(life);
  });
}
