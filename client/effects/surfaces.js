import * as THREE from "three";
import { boxes } from "../../shared/arena.js";

const planes = [
  ["x", -1],
  ["x", 1],
  ["y", -1],
  ["y", 1],
  ["z", -1],
  ["z", 1],
].map(([axis, sign]) => ({
  axis,
  sign,
  normal: new THREE.Vector3().setComponent("xyz".indexOf(axis), sign),
  tangents: [..."xyz"].filter((key) => key !== axis),
}));
const solids = boxes.map(
  ({ x, y, z, w, h, d }) =>
    new THREE.Box3(
      new THREE.Vector3(x - w / 2, y - h / 2, z - d / 2),
      new THREE.Vector3(x + w / 2, y + h / 2, z + d / 2),
    ),
);
const ray = new THREE.Ray(),
  contact = new THREE.Vector3(),
  axis = new THREE.Vector3();

export function surfaceBetween(start, end) {
  axis.subVectors(end, start);
  let closest = axis.length();
  if (!closest) return null;
  ray.set(start, axis.divideScalar(closest));
  let surface = null;
  for (const bounds of solids) {
    if (!ray.intersectBox(bounds, contact)) continue;
    const distance = contact.distanceTo(start);
    if (distance > closest || bounds.containsPoint(start)) continue;
    for (const plane of planes) {
      const { axis, sign, normal, tangents } = plane;
      if (
        normal.dot(ray.direction) >= 0 ||
        Math.abs(contact[axis] - bounds[sign < 0 ? "min" : "max"][axis]) > 1e-5
      )
        continue;
      const [u, v] = tangents;
      const edge = Math.min(
        contact[u] - bounds.min[u],
        bounds.max[u] - contact[u],
        contact[v] - bounds.min[v],
        bounds.max[v] - contact[v],
      );
      surface = {
        p: contact.clone().addScaledVector(normal, 0.015),
        normal,
        edge,
      };
      closest = distance;
      break;
    }
  }
  return surface;
}
