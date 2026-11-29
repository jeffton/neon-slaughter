import * as THREE from "three";
import { pads } from "../shared/arena.js";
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
    const group = new THREE.Group();
    group.position.set(s.endX, s.endY, s.endZ);
    for (let i = 0; i < (s.kill ? 19 : 11); i++) {
      const radius = 0.04 + Math.random() * 0.11,
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(radius, 6, 5),
          new THREE.MeshBasicMaterial({
            color: i % 3 === 0 ? 0xffb750 : 0xf42e64,
            transparent: true,
          }),
        );
      mesh.position.set(
        (Math.random() - 0.5) * 0.75,
        (Math.random() - 0.5) * 0.65,
        (Math.random() - 0.5) * 0.75,
      );
      group.add(mesh);
    }
    scene.add(group);
    temporary.push({
      object: group,
      life: s.kill ? 1.1 : 0.7,
      total: s.kill ? 1.1 : 0.7,
    });
  }
  function update(state, dt, time) {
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
