import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  buildWeapon, createMuzzleFlash, createMuzzleTip, updateMuzzleFlash, weaponKick,
} from './weapon-art.js';
import { createCharacter } from './characters.js';
import { DT } from '../shared/motion.js';
export { prepareAvatars } from './characters.js';

const bevel = new T.SphereGeometry(0.5, 8, 5);
const steel = 0x403b51,
  seam = 0x242837;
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
function tool(weapon, detailed = false) {
  const group = bake(`tool:${weapon}:${detailed}`, add => buildWeapon(weapon, add, detailed));
  group.add(createMuzzleTip(weapon));
  return group;
}
export function createPickup(weapon) {
  const g = tool(weapon);
  g.scale.setScalar(2.15);
  g.rotation.set(-0.05, 0, -0.12);
  return g;
}
export function createAvatar(bot) {
  const group = new T.Group();
  const { pack, mount, animate, collapse, setDistant } = createCharacter(bot);
  group.add(pack);
  const outlines = [];
  pack.traverse(part => {
    if (part.name === 'Ink') outlines.push(part);
  });
  group.userData = { mount, animate, collapse, setDistant, outlines, distant: false, phase: 0, t: null, last: new T.Vector2() };
  return group;
}
export function collapseAvatar(group, pose) {
  const a = group.userData;
  group.position.set(pose.x, pose.y, pose.z);
  group.rotation.y = pose.yaw;
  equip(a, pose.weapon);
  return a.collapse(pose.deaths % 2 ? 1 : -1);
}
export function getAvatarMuzzle(group) {
  return group.userData.mount.getObjectByName('muzzle-tip');
}
export function disposeAvatar(group) {
  group.removeFromParent();
  const skeletons = new Set();
  group.traverse(part => {
    if (part.isSkinnedMesh) skeletons.add(part.skeleton);
  });
  for (const skeleton of skeletons) skeleton.dispose();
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
  const model = tool(weapon, Boolean(data.foreground));
  if (data.foreground) keepInFront(model);
  data.mount.clear();
  data.mount.add(model);
  data.weapon = weapon;
}
export function updateAvatar(g, p, clock, viewpoint) {
  const a = g.userData;
  const d = a.t === null ? 0 : Math.hypot(p.x - a.last.x, p.z - a.last.y);
  const dt = Math.min(0.1, Math.max(0.001, clock - (a.t ?? clock)));
  a.phase += Math.min(d, 0.5) * 4.1;
  a.t = clock;
  a.life = p.life;
  a.last.set(p.x, p.z);
  g.position.set(p.x, p.y, p.z);
  g.rotation.y = p.yaw;
  const distance = g.position.distanceToSquared(viewpoint);
  if (a.setDistant) {
    a.distant = distance >= (a.distant ? 6.8 : 7.5) ** 2;
    a.setDistant(a.distant);
  }
  for (const outline of a.outlines) outline.visible = !a.distant && distance < 8 ** 2;
  equip(a, p.weapon);
  a.animate(p.pitch, dt, d / dt, a.phase);
}
function cuffSection(points) {
  return new T.LatheGeometry(points.map(([radius, y]) => new T.Vector2(radius, y)), 8, Math.PI / 8);
}
const gloveWrist = cuffSection([[0.054, -0.038], [0.057, -0.025], [0.054, 0.035], [0.042, 0.065], [0, 0.065]]);
const tanBinding = cuffSection([[0.052, -0.061], [0.054, -0.055], [0.054, -0.038]]);
const shortCuffEnd = cuffSection([[0, -0.064], [0.052, -0.061]]);
const bracer = cuffSection([[0.058, -0.119], [0.061, -0.109], [0.056, -0.068], [0.052, -0.061]]);
const sleeve = cuffSection([[0, -0.209], [0.05, -0.205], [0.059, -0.147], [0.058, -0.119]]);

export function createViewGun(camera) {
  const g = new T.Group(),
    mount = new T.Group();
  g.add(mount);
  g.userData.mount = mount;
  g.userData.flash = createMuzzleFlash();
  keepInFront(g.userData.flash);
  g.add(g.userData.flash);
  const hands = bake('hands', (add) => {
    for (const [x, y, z, rz] of [
      [0.033, -0.12, 0.065, 0.18],
      [-0.089, -0.093, -0.089, -0.65],
    ]) {
      add(bevel, seam, x, y, z, 0.115, 0.108, 0.14, 0, 0, rz);
      const section = (geometry, color) => add(geometry, color, x, y - 0.085, z + 0.04, 1, 1, 1.18, -0.42, 0, rz);
      section(gloveWrist, 0x5a4242);
      section(tanBinding, 0xb28a68);
      for (let j = 0; j < 3; j++) add(bevel, 0x70606a, x - 0.042, y - 0.006, z - 0.031 + j * 0.033, 0.045, 0.055, 0.029, 0.16, 0, rz);
      if (x < 0) {
        section(bracer, steel);
        section(sleeve, 0x454258);
      } else section(shortCuffEnd, 0xb28a68);
    }
  });
  keepInFront(hands);
  g.userData.foreground = true;
  g.userData.walk = {
    phase: 0, pace: 0, slide: 0, clock: 0,
    reduced: matchMedia('(prefers-reduced-motion: reduce)'),
  };
  g.add(hands);
  g.scale.setScalar(0.74);
  camera.add(g);
  updateViewGun(g, 'stitch', 0, 0);
  return g;
}
function advanceWalk(walk, movement, clock, yaw) {
  const previous = walk.movement;
  const dt = Math.min(0.1, clock - walk.clock);
  walk.movement = movement;
  walk.clock = clock;
  if (walk.reduced.matches || !movement || movement.id !== previous?.id || movement.life !== previous?.life) {
    walk.pace = walk.slide = walk.phase = 0;
    return;
  }
  const age = Math.max(0, clock - movement.at);
  const fraction = Math.min(1, age / DT);
  const speed = age < 2 * DT ? movement.stepDistance / DT : 0;
  const lateral = speed > 0 ? (movement.dx * Math.cos(yaw) - movement.dz * Math.sin(yaw)) / DT : 0;
  const blend = 1 - Math.exp(-dt * 16);
  walk.phase = (movement.distance - movement.stepDistance * (1 - fraction)) * (2 * Math.PI / 5);
  walk.pace += (speed - walk.pace) * blend;
  walk.slide += (lateral - walk.slide) * blend;
}

export function updateViewGun(g, weapon, clock, kick, movement) {
  equip(g.userData, weapon);
  updateMuzzleFlash(g.userData.flash, weapon, clock, kick);
  const { aspect, rotation } = g.parent;
  const walk = g.userData.walk;
  advanceWalk(walk, movement, clock, rotation.y);
  const strength = Math.min(1, walk.pace / 8);
  const strafe = T.MathUtils.clamp(walk.slide / 8, -1, 1);
  const sway = Math.sin(walk.phase) * strength;
  const step = Math.cos(walk.phase * 2) * strength;
  const recoil = weaponKick(weapon);
  g.position.set(
    Math.min(0.17, 0.147 * aspect) + sway * 0.009 - strafe * 0.006,
    -0.18 + step * 0.010 + kick * recoil.lift,
    -0.47 - step * 0.004 + kick * recoil.recoil,
  );
  g.rotation.set(
    -0.055 + step * 0.008 + kick * recoil.pitch,
    0.30,
    -0.045 + sway * 0.012 - strafe * 0.013 + kick * recoil.roll,
  );
}
