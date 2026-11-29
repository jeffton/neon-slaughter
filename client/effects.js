import * as THREE from "three";
import { pads, boxes } from "../shared/arena.js";
import { createPickup } from "./art.js";

export function createEffects(scene) {
  const pickups = new Map(),
    projectiles = new Map(),
    temporary = [];
  const colors = {
    stitch: 0xffae53,
    fan: 0xff547e,
    lance: 0x62f6ed,
    orb: 0xd898ff,
  };
  for (const pad of pads) {
    const group = createPickup(pad.weapon);
    group.position.set(pad.x, pad.y + 0.85, pad.z);
    scene.add(group);
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 64;
    const texture = new THREE.CanvasTexture(canvas);
    const timer = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: texture, transparent: true }),
    );
    timer.position.set(pad.x, pad.y + 1.2, pad.z);
    timer.scale.set(1.4, 0.7, 1);
    scene.add(timer);
    pickups.set(pad.id, { group, pad, canvas, texture, timer, last: "" });
  }
  // A single instanced batch keeps sprays cheap even when several players frag at once.
  const capacity = 256,
    particles = [],
    dummy = new THREE.Object3D();
  const streaks = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.025, 0.18, 4),
    new THREE.MeshBasicMaterial(),
    capacity,
  );
  streaks.count = 0;
  streaks.frustumCulled = false;
  scene.add(streaks);
  const stains = [],
    stainMesh = new THREE.InstancedMesh(
      new THREE.CircleGeometry(1, 7),
      new THREE.MeshBasicMaterial({
        color: 0x790d24,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        side: THREE.DoubleSide,
      }),
      96,
    );
  stainMesh.count = 0;
  stainMesh.frustumCulled = false;
  scene.add(stainMesh);
  function spray(s) {
    const direction = new THREE.Vector3(
      s.endX - s.x,
      s.endY - s.y,
      s.endZ - s.z,
    ).normalize();
    for (let i = 0; i < (s.kill ? 26 : 9); i++) {
      const velocity = direction
        .clone()
        .multiplyScalar(1.8 + Math.random() * 2.5)
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 4,
            Math.random() * 3,
            (Math.random() - 0.5) * 4,
          ),
        );
      particles.push({
        pos: new THREE.Vector3(s.endX, s.endY, s.endZ),
        velocity,
        life: 0.4 + Math.random() * 0.35,
        color: i % 5 === 0 ? 0xff4052 : i % 2 ? 0xb31331 : 0x690c20,
      });
    }
    while (particles.length > capacity) particles.shift();
    // Project along the shot onto nearby solid arena surfaces.
    const ray = new THREE.Ray(
      new THREE.Vector3(s.endX, s.endY, s.endZ),
      direction,
    );
    let wallHit = null,
      nearest = 3;
    for (const b of boxes) {
      const bounds = new THREE.Box3(
        new THREE.Vector3(b.x - b.w / 2, b.y - b.h / 2, b.z - b.d / 2),
        new THREE.Vector3(b.x + b.w / 2, b.y + b.h / 2, b.z + b.d / 2),
      );
      const hit = ray.intersectBox(bounds, new THREE.Vector3());
      if (!hit) continue;
      const distance = hit.distanceTo(ray.origin);
      if (distance < 0.03 || distance >= nearest) continue;
      const faces = [
        [Math.abs(hit.x - bounds.min.x), [-1, 0, 0]],
        [Math.abs(hit.x - bounds.max.x), [1, 0, 0]],
        [Math.abs(hit.z - bounds.min.z), [0, 0, -1]],
        [Math.abs(hit.z - bounds.max.z), [0, 0, 1]],
        [Math.abs(hit.y - bounds.min.y), [0, -1, 0]],
        [Math.abs(hit.y - bounds.max.y), [0, 1, 0]],
      ].sort((a, c) => a[0] - c[0]);
      nearest = distance;
      wallHit =
        faces[0][1][1] !== 0
          ? null
          : { hit, bounds, normal: new THREE.Vector3(...faces[0][1]) };
    }
    if (wallHit) {
      const tangent = new THREE.Vector3().crossVectors(
        wallHit.normal,
        new THREE.Vector3(0, 1, 0),
      );
      for (let i = 0; i < (s.kill ? 5 : 2); i++) {
        const point = wallHit.hit
          .clone()
          .addScaledVector(wallHit.normal, 0.012)
          .addScaledVector(tangent, (Math.random() - 0.5) * 0.4);
        point.y += (Math.random() - 0.5) * 0.35;
        const size = 0.09 + Math.random() * 0.16;
        const bounds = wallHit.bounds;
        if (
          point.y - size < bounds.min.y ||
          point.y + size > bounds.max.y ||
          (wallHit.normal.x
            ? point.z - size < bounds.min.z || point.z + size > bounds.max.z
            : point.x - size < bounds.min.x || point.x + size > bounds.max.x)
        )
          continue;
        stains.push({
          x: point.x,
          y: point.y,
          z: point.z,
          normal: wallHit.normal,
          size,
          angle: Math.random() * Math.PI,
          life: 3,
        });
      }
    }
    // Find the first arena surface beneath the impact; elevated decks count too.
    let floor = null;
    for (const box of boxes)
      if (
        Math.abs(s.endX - box.x) <= box.w / 2 &&
        Math.abs(s.endZ - box.z) <= box.d / 2 &&
        box.y + box.h / 2 <= s.endY &&
        (!floor || box.y + box.h / 2 > floor.y + floor.h / 2)
      )
        floor = box;
    if (floor && s.endY - (floor.y + floor.h / 2) < 4) {
      for (let i = 0; i < (s.kill ? 5 : 2); i++) {
        const x = s.endX + (Math.random() - 0.5) * 0.55,
          z = s.endZ + (Math.random() - 0.5) * 0.55,
          size = 0.12 + Math.random() * 0.18;
        if (
          Math.abs(x - floor.x) + size > floor.w / 2 ||
          Math.abs(z - floor.z) + size > floor.d / 2
        )
          continue;
        stains.push({
          x,
          y: floor.y + floor.h / 2 + 0.012,
          z,
          size,
          angle: Math.random() * Math.PI,
          life: 3,
        });
      }
    }
    while (stains.length > 96) stains.shift();
  }
  const axis = new THREE.Vector3(0, 1, 0),
    particleDirection = new THREE.Vector3();
  const particleColors = new Map(
    [0xff4052, 0xb31331, 0x690c20].map((c) => [c, new THREE.Color(c)]),
  );
  function shot(s) {
    const color = colors[s.weapon] || colors.stitch;
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(s.x, s.y, s.z),
        new THREE.Vector3(s.endX, s.endY, s.endZ),
      ]),
      new THREE.LineBasicMaterial({ color, transparent: true }),
    );
    scene.add(line);
    temporary.push({ object: line, life: 0.16, total: 0.16 });
    if (!s.hit) return;
    spray(s);
  }
  function update(state, dt, time) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.velocity.y -= 9 * dt;
      p.pos.addScaledVector(p.velocity, dt);
    }
    streaks.count = particles.length;
    particles.forEach((p, i) => {
      dummy.position.copy(p.pos);
      dummy.quaternion.setFromUnitVectors(
        axis,
        particleDirection.copy(p.velocity).normalize(),
      );
      dummy.scale.setScalar(Math.min(1, p.life * 5));
      dummy.updateMatrix();
      streaks.setMatrixAt(i, dummy.matrix);
      streaks.setColorAt(i, particleColors.get(p.color));
    });
    if (particles.length) streaks.instanceMatrix.needsUpdate = true;
    if (particles.length && streaks.instanceColor)
      streaks.instanceColor.needsUpdate = true;
    for (let i = stains.length - 1; i >= 0; i--) {
      stains[i].life -= dt;
      if (stains[i].life <= 0) stains.splice(i, 1);
    }
    stainMesh.count = stains.length;
    stains.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 0, 1),
        p.normal || new THREE.Vector3(0, 1, 0),
      );
      dummy.rotateZ(p.angle);
      dummy.scale.set(
        p.size * Math.min(1, p.life),
        p.size * 0.65 * Math.min(1, p.life),
        1,
      );
      dummy.updateMatrix();
      stainMesh.setMatrixAt(i, dummy.matrix);
    });
    if (stains.length) stainMesh.instanceMatrix.needsUpdate = true;
    const active = new Map(state.pickups.map((p) => [p.id, p]));
    for (const [id, item] of pickups) {
      const { group, pad, timer, canvas, texture } = item;
      const p = active.get(id);
      group.visible = !!p?.active;
      timer.visible = !!p && !p.active;
      group.rotation.y = time * 1.1;
      group.position.y = pad.y + 0.85 + Math.sin(time * 2) * 0.12;
      if (timer.visible) {
        const label = String(Math.max(0, Math.ceil(p.readyAt - state.time)));
        if (item.last !== label) {
          item.last = label;
          const c = canvas.getContext("2d");
          c.clearRect(0, 0, 128, 64);
          c.font = "bold 42px sans-serif";
          c.textAlign = "center";
          c.fillStyle = "#ffbd59";
          c.fillText(label, 64, 47);
          texture.needsUpdate = true;
        }
      }
    }
    const ids = new Set();
    for (const p of state.projectiles) {
      ids.add(p.id);
      if (!projectiles.has(p.id)) {
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.18, 12, 8),
          new THREE.MeshBasicMaterial({ color: colors[p.weapon] || 0xd898ff }),
        );
        scene.add(mesh);
        projectiles.set(p.id, mesh);
      }
      projectiles.get(p.id).position.set(p.x, p.y, p.z);
    }
    for (const [id, mesh] of projectiles)
      if (!ids.has(id)) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        projectiles.delete(id);
      }
    for (let i = temporary.length - 1; i >= 0; i--) {
      const e = temporary[i];
      e.life -= dt;
      e.object.traverse((o) => {
        if (o.material) o.material.opacity = Math.max(0, e.life / e.total);
      });
      if (e.life <= 0) {
        scene.remove(e.object);
        e.object.traverse((o) => {
          o.geometry?.dispose();
          o.material?.dispose();
        });
        temporary.splice(i, 1);
      }
    }
  }
  function reset() {
    particles.length = 0;
    stains.length = 0;
    streaks.count = 0;
    stainMesh.count = 0;
    for (const e of temporary) {
      scene.remove(e.object);
      e.object.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
    }
    temporary.length = 0;
    for (const mesh of projectiles.values()) {
      scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    projectiles.clear();
    for (const { group, timer } of pickups.values()) {
      group.visible = false;
      timer.visible = false;
    }
  }
  return { shot, update, reset };
}
