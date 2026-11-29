import * as THREE from "three";
import { PLAYER_HEIGHT } from "../../shared/motion.js";
import { batch, flightShape, silhouette } from "./batch.js";
import { surfaceBetween } from "./surfaces.js";

const red = [0xa10b2d, 0xd31338, 0xff2846, 0x690d25];
const vertical = new THREE.Vector3(0, 1, 0);
const right = new THREE.Vector3(1, 0, 0);
const move = new THREE.Vector3();
const rand = (min, max) => min + (max - min) * Math.random();

export function createInk(scene) {
  const streaks = batch(
    scene,
    flightShape([
      [-1, 0],
      [-0.6, 0.35],
      [-0.12, 1],
      [0.12, 0.5],
      [0.2, 0],
    ]),
    768,
  );
  const slashes = batch(
    scene,
    flightShape([
      [-0.8, 0],
      [-0.34, 0.23],
      [0, 1],
      [0.24, 0.42],
      [0.38, 0],
    ]),
    168,
  );
  const marks = batch(
    scene,
    silhouette([
      [-0.88, -0.04],
      [-0.5, 0.12],
      [-0.69, 0.37],
      [-0.23, 0.24],
      [-0.46, 0.68],
      [0.01, 0.36],
      [0.23, 0.65],
      [0.22, 0.29],
      [0.94, 0.46],
      [0.54, 0.12],
      [0.98, 0],
      [0.49, -0.12],
      [0.69, -0.32],
      [0.06, -0.24],
      [-0.26, -0.57],
      [-0.24, -0.24],
    ]),
    120,
    { depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 },
  );

  function mark(surface, direction, radius) {
    const { p, normal, edge } = surface;
    const size = Math.min(radius, edge * 0.94);
    if (size < 0.04) return;
    const tangent = direction.clone().projectOnPlane(normal);
    const local = tangent.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(
        normal,
        new THREE.Vector3(0, 0, 1),
      ),
    );
    const angle = Math.atan2(local.y, local.x) + rand(-0.25, 0.25);
    marks.emit(
      p,
      normal,
      [size, size * rand(0.47, 0.72), 1],
      0x970f30,
      4.8,
      angle,
    );
  }

  function hit(event, contact, incoming, target, primary, selfHit) {
    const orb = event.weapon === "orb";
    const p = contact.clone(),
      direction = incoming.clone();
    if (orb && target) {
      p.set(target.x, target.y + PLAYER_HEIGHT * 0.58, target.z);
      const delta = p.clone().sub(contact);
      if (delta.length() > 0.55) direction.copy(delta.normalize());
      p.addScaledVector(direction, -0.24);
    }
    const heavy = event.kill || event.weapon !== "stitch";
    const side = direction
      .clone()
      .cross(Math.abs(direction.y) > 0.9 ? right : vertical)
      .normalize();
    const rise = side.clone().cross(direction).normalize();
    const count = primary ? (event.kill ? 30 : heavy ? 24 : 17) : 4;
    for (let i = 0; i < count; i++) {
      const leavesMark = primary && i % 3 === 1;
      if (selfHit && !leavesMark) continue;
      const ribbon = primary && i < (heavy ? 6 : 4);
      const entry = i % 3 === 0;
      const spread = entry
        ? rand(0.6, 1.2) * (i % 2 ? -1 : 1)
        : rand(-0.76, 0.76);
      const heading = direction
        .clone()
        .multiplyScalar(entry ? -0.45 : 1)
        .addScaledVector(side, spread)
        .addScaledVector(rise, rand(-0.34, 0.68))
        .normalize();
      const velocity = heading.clone().multiplyScalar(rand(4, heavy ? 12 : 8));
      if (leavesMark && i % 6 === 1) velocity.y = -rand(2, 4.4);
      const size = ribbon ? rand(0.052, 0.092) : rand(0.026, 0.055);
      const length = ribbon ? rand(0.25, 0.52) : rand(0.07, 0.23);
      const animate = (item, dt) => {
        velocity.y -= 10 * dt;
        move.copy(item.p).addScaledVector(velocity, dt);
        const surface = leavesMark && surfaceBetween(item.p, move);
        if (surface) {
          mark(surface, velocity, ribbon ? rand(0.24, 0.46) : rand(0.09, 0.19));
          item.life = 0;
          return;
        }
        item.p.copy(move);
        item.direction.copy(velocity).normalize();
      };
      const origin = p
        .clone()
        .addScaledVector(heading, rand(0.03, ribbon ? 0.28 : 0.23));
      (ribbon ? slashes : streaks).emit(
        origin,
        heading,
        [size, size * 0.61, length],
        red[i % red.length],
        rand(leavesMark ? 0.43 : 0.22, heavy ? 0.63 : 0.53),
        rand(0, Math.PI),
        animate,
        !selfHit,
      );
    }
    if (!primary || selfHit) return;
    for (let i = 0; i < 3; i++) {
      const slice = direction
        .clone()
        .multiplyScalar(-0.35)
        .addScaledVector(side, (i - 1) * 0.91)
        .addScaledVector(rise, 0.58)
        .normalize();
      slashes.emit(
        p.clone().addScaledVector(slice, 0.12),
        slice,
        [0.147, 0.08, heavy ? 0.91 : 0.65],
        red[i],
        0.17,
        i,
      );
    }
  }

  return {
    hit,
    update(dt) {
      streaks.update(dt);
      slashes.update(dt);
      marks.update(dt);
    },
    reset() {
      streaks.reset();
      slashes.reset();
      marks.reset();
    },
  };
}
