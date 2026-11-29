import * as THREE from "three";
import { pads } from "../shared/arena.js";
import { createPickup } from "./art.js";
import { createEnergy, hasSurfaceImpact } from "./effects/energy.js";
import { createInk } from "./effects/ink.js";

// Feed each authoritative shot once before update. Use the pre-respawn target pose
// on kills. `local` hides the world muzzle; `selfHit` leaves world stains but lets
// the separate injury HUD render the local player's directional hit feedback.
export function createEffects(scene) {
  const pickups = new Map();
  const ink = createInk(scene),
    energy = createEnergy(scene);
  const volley = new Map();
  for (const pad of pads) {
    const group = createPickup(pad.weapon);
    group.position.set(pad.x, pad.y + 0.85, pad.z);
    group.visible = false;
    scene.add(group);
    pickups.set(pad.id, { group, pad });
  }
  function shot(event, { local = false, target, selfHit = false } = {}) {
    const { weapon, player } = event;
    const start = new THREE.Vector3(event.x, event.y, event.z);
    const end = new THREE.Vector3(event.endX, event.endY, event.endZ);
    const dir = end.clone().sub(start);
    const length = dir.length();
    if (length < 1e-5) return;
    dir.divideScalar(length);
    if (weapon === "orb") {
      // Server events carry a 0.4 m launch stub or 0.015 m explosion contact stub.
      if (length > 0.1) {
        if (!local) energy.muzzle(weapon, start, dir);
      } else if (event.hit) {
        ink.hit(event, end, dir, target, true, selfHit);
      } else energy.burst(end, dir);
      return;
    }
    const previous = volley.get(player);
    const joined =
      weapon === "fan" &&
      previous?.weapon === weapon &&
      previous.last + 1 === event.id &&
      previous.origin.equals(start) &&
      previous.rays < 7;
    const group = joined
      ? previous
      : { weapon, origin: start, rays: 0, victims: new Set() };
    group.rays++;
    group.last = event.id;
    if (weapon === "fan") volley.set(player, group);
    if (!joined && !local) energy.muzzle(weapon, start, dir);
    energy.trace(weapon, start, dir, length);
    if (event.hit) {
      ink.hit(
        event,
        end,
        dir,
        target,
        !group.victims.has(event.hit) || event.kill,
        selfHit,
      );
      group.victims.add(event.hit);
    } else if (hasSurfaceImpact(weapon, length))
      energy.impact(weapon, end, dir, !joined);
  }

  function update(state, dt, time) {
    volley.clear();
    energy.update(state, dt, time);
    ink.update(dt);
    const active = new Map(state.pickups.map((p) => [p.id, p]));
    for (const [id, item] of pickups) {
      const { group, pad } = item;
      group.visible = !!active.get(id)?.active;
      group.rotation.y = time * 1.1;
      group.position.y = pad.y + 0.85 + Math.sin(time * 2) * 0.12;
    }
  }

  function reset() {
    volley.clear();
    energy.reset();
    ink.reset();
    for (const { group } of pickups.values()) group.visible = false;
  }
  return { shot, update, reset };
}
