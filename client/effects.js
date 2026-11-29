import * as THREE from "three";
import { createPickup } from "./rigs.js";
import { createSurfaceQuery } from "./effects/surfaces.js";
import { createEnergy, hasSurfaceImpact } from "./effects/energy.js";
import { createInk } from "./effects/ink.js";

// Feed each authoritative shot once before update. Use the pre-respawn target pose
// on kills. Remote muzzle events wait for the matching rendered weapon and life.
// `selfHit` leaves world stains but keeps local hit feedback in the injury HUD.
export function createEffects(scene, camera, findMuzzle) {
  const pickups = new Map();
  let surfaceQuery;
  const surfaceBetween = (start, end) => surfaceQuery(start, end);
  const ink = createInk(scene, surfaceBetween),
    energy = createEnergy(scene, camera.position, surfaceBetween);
  const volley = new Map();
  const muzzles = new Map();
  function setArena(arena) {
    reset();
    for (const { group } of pickups.values()) group.removeFromParent();
    pickups.clear();
    surfaceQuery = createSurfaceQuery(arena.boxes);
    for (const pad of arena.pads) {
      const group = createPickup(pad.weapon);
      group.position.set(pad.x, pad.y + 0.85, pad.z);
      group.visible = false;
      scene.add(group);
      pickups.set(pad.id, { group, pad });
    }
  }
  function shot(event, { remote, target, selfHit = false } = {}) {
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
        if (remote) muzzles.set(player, { weapon, ...remote });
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
    if (!joined && remote) muzzles.set(player, { weapon, ...remote });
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
    for (const [id, flash] of muzzles) {
      const pose = state.players.find((p) => p.id === id);
      if (!pose || pose.life !== flash.life || state.time - flash.time > 0.3) {
        muzzles.delete(id);
        continue;
      }
      if (pose.weapon !== flash.weapon) continue;
      const nozzle = findMuzzle(id);
      if (nozzle) energy.muzzle(flash.weapon, nozzle);
      muzzles.delete(id);
    }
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
    muzzles.clear();
    energy.reset();
    ink.reset();
    for (const { group } of pickups.values()) group.visible = false;
  }
  return { shot, update, reset, setArena };
}
