import { Matrix4, Vector3 } from 'three';

const endpointMargin = 0.01;
const leafSize = 8;

function opaque(material, aperture) {
  return material?.visible && (material.isMeshStandardMaterial || material.isMeshLambertMaterial) &&
    !material.transparent && !material.transmission && !material.wireframe && (!material.alphaTest || aperture);
}

function readTriangles(root) {
  const triangles = [];
  const instance = new Matrix4(), world = new Matrix4(), vertex = new Vector3();
  root.updateWorldMatrix(true, true);
  root.traverseVisible(mesh => {
    if (!mesh.isMesh) return;
    const { geometry, material } = mesh;
    const { index, drawRange, groups } = geometry;
    const position = geometry.getAttribute('position');
    const count = index?.count ?? position.count;
    const aperture = mesh.userData.lightAperture;
    const ranges = Array.isArray(material) ? groups.filter(group => opaque(material[group.materialIndex], aperture)) :
      opaque(material, aperture) ? [drawRange] : [];
    if (!ranges.length) return;
    let width, depth;
    if (aperture) {
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox;
      width = max.x - min.x;
      depth = max.z - min.z;
    }
    const vertices = new Float64Array(position.count * 3);
    for (let i = 0; i < (mesh.isInstancedMesh ? mesh.count : 1); i++) {
      world.copy(mesh.matrixWorld);
      if (mesh.isInstancedMesh) {
        mesh.getMatrixAt(i, instance);
        world.multiply(instance);
      }
      for (let p = 0; p < position.count; p++) {
        vertex.fromBufferAttribute(position, p).applyMatrix4(world).toArray(vertices, p * 3);
      }
      const mirrored = world.determinant() < 0;
      const m = world.elements;
      const opening = aperture && {
        aperture,
        dx: width * Math.hypot(m[0], m[1], m[2]),
        dz: depth * Math.hypot(m[8], m[9], m[10]),
      };
      for (const range of ranges) {
        const start = Math.max(drawRange.start, range.start);
        const end = Math.min(count, drawRange.start + drawRange.count, range.start + range.count);
        for (let j = start; j + 2 < end; j += 3) {
          const a = 3 * (index ? index.getX(j) : j);
          const b = 3 * (index ? index.getX(j + 1) : j + 1);
          const c = 3 * (index ? index.getX(j + 2) : j + 2);
          const min = [], max = [], center = [], points = [];
          for (let axis = 0; axis < 3; axis++) {
            const p = vertices[a + axis], q = vertices[b + axis], r = vertices[c + axis];
            min.push(Math.min(p, q, r));
            max.push(Math.max(p, q, r));
            center.push((p + q + r) / 3);
            points.push(p, q - p, r - p);
          }
          triangles.push({ min, max, center, points, opening, mirrored });
        }
      }
    }
  });
  return triangles;
}

function buildTree(triangles, nodes, data, openings, mirroredFaces) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const lo = [...min], hi = [...max];
  for (const triangle of triangles) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], triangle.min[axis]);
      max[axis] = Math.max(max[axis], triangle.max[axis]);
      lo[axis] = Math.min(lo[axis], triangle.center[axis]);
      hi[axis] = Math.max(hi[axis], triangle.center[axis]);
    }
  }
  const node = { min, max, first: 0, last: 0, skip: 0 };
  nodes.push(node);
  if (triangles.length <= leafSize) {
    node.first = openings.length;
    for (const { points, opening, mirrored } of triangles) {
      if (mirrored) mirroredFaces.add(openings.length);
      openings.push(opening);
      data.push(...points);
    }
    node.last = openings.length;
  } else {
    let axis = 0;
    for (let i = 1; i < 3; i++) if (hi[i] - lo[i] > hi[axis] - lo[axis]) axis = i;
    triangles.sort((a, b) => a.center[axis] - b.center[axis]);
    const mid = triangles.length >> 1;
    buildTree(triangles.slice(0, mid), nodes, data, openings, mirroredFaces);
    buildTree(triangles.slice(mid), nodes, data, openings, mirroredFaces);
  }
  node.skip = nodes.length;
}

function hitsBounds({ min, max }, x, y, z, ix, iy, iz, near, far) {
  if (Number.isFinite(ix)) {
    const a = (min[0] - x) * ix, b = (max[0] - x) * ix;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return false;
  } else if (x < min[0] || x > max[0]) return false;
  if (Number.isFinite(iy)) {
    const a = (min[1] - y) * iy, b = (max[1] - y) * iy;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return false;
  } else if (y < min[1] || y > max[1]) return false;
  if (Number.isFinite(iz)) {
    const a = (min[2] - z) * iz, b = (max[2] - z) * iz;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  } else if (z < min[2] || z > max[2]) return false;
  return near <= far;
}

function hitDistance(data, i, x, y, z, ux, uy, uz) {
  const ax = data[i + 1], ay = data[i + 4], az = data[i + 7];
  const bx = data[i + 2], by = data[i + 5], bz = data[i + 8];
  const px = uy * bz - uz * by, py = uz * bx - ux * bz, pz = ux * by - uy * bx;
  const det = ax * px + ay * py + az * pz;
  if (Math.abs(det) < 1e-12) return Infinity;
  const tx = x - data[i], ty = y - data[i + 3], tz = z - data[i + 6];
  const u = (tx * px + ty * py + tz * pz) / det;
  if (u < 0 || u > 1) return Infinity;
  const qx = ty * az - tz * ay, qy = tz * ax - tx * az, qz = tx * ay - ty * ax;
  const v = (ux * qx + uy * qy + uz * qz) / det;
  if (v < 0 || u + v > 1) return Infinity;
  return (bx * qx + by * qy + bz * qz) / det;
}

function frontFacing(data, i, ux, uy, uz) {
  const ax = data[i + 1], ay = data[i + 4], az = data[i + 7];
  const bx = data[i + 2], by = data[i + 5], bz = data[i + 8];
  return (ay * bz - az * by) * ux + (az * bx - ax * bz) * uy + (ax * by - ay * bx) * uz < 0;
}

// Apertures receive the world-space hit and the scaled widths along the geometry's local X/Z axes.
export function createOcclusion(root) {
  const nodes = [], packed = [], openings = [];
  const triangles = readTriangles(root);
  if (!triangles.length) return { min: null, max: null, blocked: () => false, surface: () => Infinity };
  const mirroredFaces = new Set();
  buildTree(triangles, nodes, packed, openings, mirroredFaces);
  const data = Float64Array.from(packed);
  const { min, max } = nodes[0];

  function blocked(x, y, z, ux, uy, uz, length) {
    const far = length - endpointMargin;
    if (far <= endpointMargin) return false;
    const ix = 1 / ux, iy = 1 / uy, iz = 1 / uz;
    for (let n = 0; n < nodes.length;) {
      const node = nodes[n];
      if (!hitsBounds(node, x, y, z, ix, iy, iz, endpointMargin, far)) {
        n = node.skip;
        continue;
      }
      for (let j = node.first; j < node.last; j++) {
        const t = hitDistance(data, j * 9, x, y, z, ux, uy, uz);
        if (t <= endpointMargin || t >= far) continue;
        const opening = openings[j];
        if (!opening || !opening.aperture(x + ux * t, y + uy * t, z + uz * t, opening.dx, opening.dz)) return true;
      }
      n++;
    }
    return false;
  }

  function surface(x, y, z, ux, uy, uz, length) {
    const far = length - endpointMargin;
    if (far <= endpointMargin) return Infinity;
    const ix = 1 / ux, iy = 1 / uy, iz = 1 / uz;
    let nearest = Infinity;
    for (let n = 0; n < nodes.length;) {
      const node = nodes[n];
      if (!hitsBounds(node, x, y, z, ix, iy, iz, endpointMargin, Math.min(far, nearest))) {
        n = node.skip;
        continue;
      }
      for (let j = node.first; j < node.last; j++) {
        const i = j * 9;
        const t = hitDistance(data, i, x, y, z, ux, uy, uz);
        if (t <= endpointMargin || t >= far || t >= nearest) continue;
        if (frontFacing(data, i, ux, uy, uz) === mirroredFaces.has(j)) continue;
        const opening = openings[j];
        if (!opening || !opening.aperture(x + ux * t, y + uy * t, z + uz * t, opening.dx, opening.dz)) nearest = t;
      }
      n++;
    }
    return nearest;
  }

  return { min, max, blocked, surface };
}
