import * as THREE from "three";
import { WEAPONS } from "../../shared/weapons.js";
import { batch, flightShape, silhouette } from "./batch.js";
import { surfaceBetween } from "./surfaces.js";

const palette = {
  stitch: { color: 0xff9a37, core: 0xffe1a3, flash: 0.3 },
  fan: { color: 0xf0b76f, core: 0xfff0d5, flash: 0.45 },
  lance: { color: 0x63d6ff, core: 0xe4faff, flash: 0.54 },
  orb: { color: 0xffb531, core: 0xfff0a2, flash: 0.42 },
};
const up = new THREE.Vector3(0, 1, 0),
  across = new THREE.Vector3(1, 0, 0);
const clearRadius = 0.9;

export function createEnergy(scene, eye) {
  const bolts = batch(
    scene,
    flightShape([
      [-0.5, 0],
      [-0.25, 0.38],
      [0.16, 0.72],
      [0.41, 1],
      [0.5, 0],
    ]),
    768,
  );
  const flares = batch(
    scene,
    flightShape([
      [-0.5, 0],
      [-0.36, 1],
      [-0.25, 0.54],
      [0.5, 0],
    ]),
    196,
  );
  const crests = batch(
    scene,
    silhouette([
      [-1, 0],
      [-0.36, 0.23],
      [-0.18, 0.88],
      [0.11, 0.35],
      [0.94, 0.58],
      [0.42, 0.08],
      [1, -0.32],
      [0.18, -0.28],
      [-0.08, -0.83],
      [-0.31, -0.22],
    ]),
    192,
  );
  const rings = batch(scene, new THREE.RingGeometry(0.82, 1, 6), 96);
  const cores = batch(scene, new THREE.OctahedronGeometry(1), 256);
  const vanes = batch(
    scene,
    flightShape([
      [-0.5, 0],
      [-0.34, 1],
      [-0.04, 0.67],
      [0.09, 0.27],
      [0.5, 0],
    ]),
    512,
  );
  const trails = new Map();
  const batches = [bolts, flares, crests, rings];
  const point = (p, d, offset) => p.clone().addScaledVector(d, offset);

  function muzzle(weapon, nozzle) {
    const { color, core, flash } = palette[weapon];
    const tip = nozzle.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3(0, 0, -1).transformDirection(
      nozzle.matrixWorld,
    );
    const side = new THREE.Vector3(1, 0, 0).transformDirection(
      nozzle.matrixWorld,
    );
    const visibleDepth = tip.distanceTo(eye) - clearRadius;
    if (visibleDepth <= 0) return;
    const plume = (direction, width, height, depth, tint, life, roll) => {
      const ratio = Math.min(1, visibleDepth / depth);
      depth *= ratio;
      flares.emit(
        point(tip, direction, depth * 0.5),
        direction,
        [width * ratio, height * ratio, depth],
        tint,
        life,
        roll,
      );
    };
    plume(dir, flash * 0.14, flash * 0.095, flash * 1.1, core, 0.073, 0.7);
    const rise = new THREE.Vector3(0, 1, 0).transformDirection(
      nozzle.matrixWorld,
    );
    const angles = weapon === "fan" ? [-1, -0.5, 0.5, 1] : [-1, 1];
    for (const sign of angles) {
      const fork = dir
        .clone()
        .addScaledVector(side, sign * 0.68)
        .addScaledVector(rise, sign * 0.18)
        .normalize();
      plume(
        fork,
        flash * 0.11,
        flash * 0.075,
        flash * (1.6 - Math.abs(sign) * 0.26),
        color,
        0.086,
        sign,
      );
    }
  }

  function trace(weapon, start, dir, length) {
    const { color, core } = palette[weapon];
    const toEye = eye.clone().sub(start);
    const center = toEye.dot(dir);
    const clearance = clearRadius ** 2 - (toEye.lengthSq() - center ** 2);
    const gap = clearance > 0 ? Math.sqrt(clearance) : 0;
    const streak = (a, b, size, tint, life, roll) => {
      function emit(lo, hi) {
        if (hi - lo < 0.02) return;
        bolts.emit(
          point(start, dir, (hi + lo) / 2),
          dir,
          [size, size * 0.72, hi - lo],
          tint,
          life,
          roll,
        );
      }
      const hi = Math.min(length, b);
      if (!gap) emit(a, hi);
      else {
        emit(a, Math.min(hi, center - gap));
        emit(Math.max(a, center + gap), hi);
      }
    };
    if (weapon === "stitch") {
      streak(0.6, 2.75, 0.033, color, 0.092, 0.3);
      streak(0.72, 2.7, 0.014, core, 0.07, 0.3);
      if (length > 4)
        streak(Math.max(3.6, length - 1.8), length, 0.027, color, 0.075, 0.3);
    } else if (weapon === "fan") {
      streak(0.75, 3.15, 0.029, color, 0.09, 0.8);
      streak(0.96, 2.96, 0.013, core, 0.065, 0.8);
      if (length > 5)
        streak(Math.max(4.2, length - 1.4), length, 0.022, color, 0.073, 0.8);
    } else if (weapon === "lance") {
      const first = 0.88;
      const span = length - first;
      for (const [lo, hi] of [
        [0, 0.34],
        [0.43, 0.7],
        [0.79, 1],
      ]) {
        const a = first + span * lo,
          b = first + span * hi;
        streak(a, b, 0.039, color, 0.14, 0.78);
        streak(a + Math.min(0.1, (b - a) * 0.16), b, 0.017, core, 0.092, 0.78);
      }
    }
  }

  function impact(weapon, end, dir, primary) {
    const { color, core } = palette[weapon];
    const surface = surfaceBetween(
      point(end, dir, -0.09),
      point(end, dir, 0.08),
    );
    if (!surface || surface.p.distanceTo(eye) < clearRadius) return;
    const { p, normal } = surface;
    const size = weapon === "lance" ? 0.35 : primary ? 0.18 : 0.1;
    crests.emit(
      p,
      normal,
      [size, size * 0.75, 1],
      color,
      0.13,
      Math.random() * Math.PI,
    );
    if (primary)
      crests.emit(
        point(p, normal, 0.007),
        normal,
        [size * 0.47, size * 0.5, 1],
        core,
        0.085,
      );
  }

  function burst(end, direction) {
    if (end.distanceTo(eye) < clearRadius) return;
    const { color, core } = palette.orb;
    const forward = direction.clone().negate();
    const side = forward
      .clone()
      .cross(Math.abs(forward.y) > 0.9 ? across : up)
      .normalize();
    const rise = forward.clone().cross(side).normalize();
    const p = point(end, forward, 0.09);
    function expand(item, dt) {
      item.size[0] += dt * 4.4;
      item.size[1] += dt * 4.4;
      item.roll += dt;
    }
    rings.emit(p, forward, [0.25, 0.25, 1], color, 0.24, 0.24, expand);
    rings.emit(
      point(p, forward, 0.018),
      forward,
      [0.16, 0.16, 1],
      core,
      0.13,
      0.24,
      expand,
    );
    crests.emit(
      point(p, forward, 0.03),
      forward,
      [0.32, 0.32, 1],
      core,
      0.09,
      0.23,
    );
    for (let i = 0; i < 6; i++) {
      const angle = (i * Math.PI) / 3 + 0.25;
      const spike = side
        .clone()
        .multiplyScalar(Math.cos(angle))
        .addScaledVector(rise, Math.sin(angle))
        .addScaledVector(forward, 0.48)
        .normalize();
      flares.emit(
        point(p, spike, 0.28),
        spike,
        [0.065, 0.065, 0.63],
        color,
        0.18,
        angle,
        (item, dt) => item.p.addScaledVector(spike, dt * 3),
      );
    }
  }

  function projectiles(snapshots, time) {
    cores.clear();
    vanes.clear();
    const active = new Set();
    for (const { id, x, y, z, vx, vy, vz } of snapshots) {
      const p = new THREE.Vector3(x, y, z);
      if (p.distanceTo(eye) < clearRadius) continue;
      const dir = new THREE.Vector3(vx, vy, vz).normalize();
      const spin = time * 10 + id;
      cores.put(p, dir, 0.13, 0.13, 0.24, palette.orb.core, spin);
      vanes.put(
        point(p, dir, -0.07),
        dir,
        0.27,
        0.27,
        0.75,
        palette.orb.color,
        spin,
      );
      vanes.put(
        point(p, dir, -0.09),
        dir,
        0.19,
        0.19,
        0.53,
        0xbd2b20,
        spin + Math.PI / 4,
      );
      active.add(id);
      const prev = trails.get(id);
      if (!prev || p.distanceToSquared(prev) > 0.39 ** 2) {
        bolts.emit(
          point(p, dir, -0.35),
          dir,
          [0.065, 0.065, 0.46],
          palette.orb.color,
          0.17,
          spin,
        );
        trails.set(id, p);
      }
    }
    for (const id of trails.keys()) if (!active.has(id)) trails.delete(id);
    cores.flush();
    vanes.flush();
  }

  return {
    muzzle,
    trace,
    burst,
    impact,
    update(state, dt, time) {
      projectiles(state.projectiles, time);
      for (const type of batches) type.update(dt);
    },
    reset() {
      trails.clear();
      for (const type of [...batches, cores, vanes]) type.reset();
    },
  };
}

export function hasSurfaceImpact(weapon, length) {
  return length < WEAPONS[weapon].range - 0.01;
}
