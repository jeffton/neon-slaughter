import * as THREE from "three";

export const front = new THREE.Vector3(0, 0, 1);

export function silhouette(points) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

// Local Z is flight direction; the sharp tail dies into the trajectory.
export function flightShape(profile) {
  const positions = [],
    indices = [];
  for (const [z, width] of profile)
    positions.push(width, 0, z, 0, width, z, -width, 0, z, 0, -width, z);
  for (let i = 0; i < positions.length / 3 - 4; i += 4)
    for (let side = 0; side < 4; side++) {
      const a = i + side,
        b = i + ((side + 1) % 4);
      indices.push(a, b, a + 4, b, b + 4, a + 4);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setIndex(indices);
  return geometry;
}

export function batch(scene, geometry, capacity, material = {}) {
  const mesh = new THREE.InstancedMesh(
    geometry,
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, ...material }),
    capacity,
  );
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  scene.add(mesh);
  const pose = new THREE.Object3D(),
    tint = new THREE.Color();
  const items = [];
  function put(position, direction, x, y, z, color, roll = 0) {
    if (mesh.count === capacity) return;
    pose.position.copy(position);
    pose.quaternion.setFromUnitVectors(front, direction);
    pose.rotateZ(roll);
    pose.scale.set(x, y, z);
    pose.updateMatrix();
    mesh.setMatrixAt(mesh.count, pose.matrix);
    mesh.setColorAt(mesh.count, tint.set(color));
    mesh.count++;
  }
  function flush() {
    if (!mesh.count) return;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  }
  function emit(
    p,
    direction,
    size,
    color,
    life,
    roll = 0,
    animate = null,
    visible = true,
  ) {
    if (items.length === capacity) items.shift();
    items.push({
      p,
      direction,
      size,
      color,
      life,
      duration: life,
      roll,
      animate,
      visible,
      fresh: true,
    });
  }
  function update(dt) {
    mesh.count = 0;
    let n = 0;
    for (const item of items) {
      if (!item.fresh) {
        item.life -= dt;
        if (item.life <= 0) continue;
        item.animate?.(item, dt);
      }
      item.fresh = false;
      if (item.life <= 0) continue;
      items[n++] = item;
      if (!item.visible) continue;
      const { p, direction, size, color, roll } = item;
      const fade = Math.min(1, item.life / (item.duration * 0.45));
      put(p, direction, size[0] * fade, size[1] * fade, size[2], color, roll);
    }
    items.length = n;
    flush();
  }
  function reset() {
    mesh.count = items.length = 0;
  }
  return {
    emit,
    update,
    reset,
    put,
    flush,
    clear: () => {
      mesh.count = 0;
    },
  };
}
