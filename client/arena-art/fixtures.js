import * as T from 'three';

const spacing = .64;
const surfaceOffset = .018;

function samplesAlong(a, b, normal, power) {
  const length = a.distanceTo(b);
  const count = Math.ceil(length / spacing);
  const weight = power * length / count;
  return Array.from({ length: count }, (_, i) => ({
    point: a.clone().lerp(b, (i + .5) / count), normal, weight,
  }));
}

function stripFace(transform, axis, face, power) {
  const normal = face.clone().transformDirection(transform);
  const edge = face.clone().multiplyScalar(.5);
  const a = edge.clone().setComponent(axis, -.5).applyMatrix4(transform).addScaledVector(normal, surfaceOffset);
  const b = edge.clone().setComponent(axis, .5).applyMatrix4(transform).addScaledVector(normal, surfaceOffset);
  return samplesAlong(a, b, normal, power);
}

function stripSamples(transform, { face, power, wrap }) {
  const size = new T.Vector3().setFromMatrixScale(transform).toArray();
  const axis = size.findIndex((length, i) => !face[i] && size.every((other, j) => face[j] || other <= length));
  const samples = stripFace(transform, axis, new T.Vector3(...face), power);
  if (wrap) {
    const front = face.findIndex(value => value !== 0);
    const side = [0, 1, 2].find(i => i !== front && i !== axis);
    const sidePower = power * size[front] / size[side];
    for (const sign of [-1, 1]) samples.push(...stripFace(transform, axis, new T.Vector3().setComponent(side, sign), sidePower));
  }
  return samples;
}

function ringSamples(geometry, transform, power) {
  const { radius, arc } = geometry.parameters;
  const scale = new T.Vector3().setFromMatrixScale(transform);
  const count = Math.ceil(arc * radius * Math.max(scale.x, scale.y) / spacing);
  return Array.from({ length: count }, (_, i) => {
    const angle = arc * (i + .5) / count;
    const point = new T.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0).applyMatrix4(transform);
    return { point, normal: null, weight: power / count };
  });
}

function shardSamples(geometry, transform, power) {
  const points = geometry.attributes.position;
  const samples = [];
  let total = 0;
  for (let i = 0; i < points.count; i += 3) {
    const a = new T.Vector3().fromBufferAttribute(points, i).applyMatrix4(transform);
    const b = new T.Vector3().fromBufferAttribute(points, i + 1).applyMatrix4(transform);
    const c = new T.Vector3().fromBufferAttribute(points, i + 2).applyMatrix4(transform);
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    const weight = normal.length();
    normal.divideScalar(weight);
    const point = a.add(b).add(c).multiplyScalar(1 / 3).addScaledVector(normal, surfaceOffset);
    samples.push({ point, normal, weight });
    total += weight;
  }
  for (const sample of samples) sample.weight *= power / total;
  return samples;
}

function lensSample(transform, face, power) {
  const normal = new T.Vector3(...face).transformDirection(transform);
  const point = new T.Vector3(...face).multiplyScalar(.5).applyMatrix4(transform).addScaledVector(normal, surfaceOffset);
  return [{ point, normal, weight: power }];
}

const fromShape = {
  BoxGeometry: (_, transform, spec) => stripSamples(transform, spec),
  CylinderGeometry: (_, transform, { face, power }) => lensSample(transform, face, power),
  OctahedronGeometry: (geometry, transform, { power }) => shardSamples(geometry, transform, power),
  TorusGeometry: (geometry, transform, { power }) => ringSamples(geometry, transform, power),
};

export function registerFixture(root, geometry, color, transform, spec) {
  const samples = fromShape[geometry.type](geometry, transform, spec);
  const rgb = new T.Color(spec.tint ?? color).toArray();
  (root.userData.fixtures ??= []).push({ samples, rgb, reach: spec.reach });
}

export function arenaFixtures(root) {
  root.updateMatrixWorld(true);
  const fixtures = [];
  const normalMatrix = new T.Matrix3();
  root.traverse(group => {
    if (!group.userData.fixtures) return;
    normalMatrix.getNormalMatrix(group.matrixWorld);
    for (const fixture of group.userData.fixtures) {
      const samples = fixture.samples.map(({ point, normal, weight }) => ({
        point: point.clone().applyMatrix4(group.matrixWorld),
        normal: normal?.clone().applyNormalMatrix(normalMatrix),
        weight,
      }));
      fixtures.push({ ...fixture, samples });
    }
  });
  return fixtures;
}
