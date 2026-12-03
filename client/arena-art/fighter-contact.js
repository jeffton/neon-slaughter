import * as T from 'three';
import { keyDirection } from './key-light.js';

export function contactPlanes(arena) {
  return arena.boxes.filter(box => box.mat !== 'wall').map(({ x, y, z, w, h, d }) => ({
    left: x - w / 2, right: x + w / 2, near: z - d / 2, far: z + d / 2, top: y + h / 2,
  }));
}

export function clipContact(planes, { x, y, z }, shadowX, shadowZ, emit) {
  for (const plane of planes) {
    const gap = Math.max(0, y - plane.top);
    if (plane.top > y + .025 || gap >= 1.05) continue;
    const spread = .77 + gap * .30;
    const centerX = x + shadowX * (1 + gap);
    const centerZ = z + shadowZ * (1 + gap);
    const left = Math.max(centerX - spread, plane.left), right = Math.min(centerX + spread, plane.right);
    const near = Math.max(centerZ - spread, plane.near), far = Math.min(centerZ + spread, plane.far);
    if (left >= right || near >= far) continue;
    emit(left, right, near, far, plane.top, centerX, centerZ, spread, (1 - gap / 1.05) ** 2);
  }
}

export function createFighterContact(scene) {
  const material = new T.ShaderMaterial({
    uniforms: { axis: { value: new T.Vector2() } },
    vertexShader: `
      attribute vec3 stamp;
      varying vec3 footprint;
      void main() {
        footprint = stamp;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      uniform vec2 axis;
      varying vec3 footprint;
      void main() {
        vec2 q = footprint.xy;
        float reach = dot(q, axis);
        float side = dot(q, vec2(-axis.y,axis.x));
        float body = length(vec2(reach * 1.17,side * 1.73));
        float feet = length(vec2((reach + .29) * 2.4,side * 2.25));
        float alpha = (.39 * (1. - smoothstep(.16,1.,body)) + .24 * (1. - smoothstep(.09,.88,feet))) * footprint.z;
        gl_FragColor = vec4(.017,.018,.032,alpha);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  const mesh = new T.Mesh(new T.BufferGeometry(), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  scene.add(mesh);
  let positions, stamps, count, receivers, shadowX, shadowZ;

  function reserve(required) {
    if (positions?.length >= required) return;
    const size = Math.max(required, (positions?.length ?? 0) * 2);
    const geometry = new T.BufferGeometry();
    const position = new T.BufferAttribute(new Float32Array(size), 3).setUsage(T.DynamicDrawUsage);
    const stamp = new T.BufferAttribute(new Float32Array(size), 3).setUsage(T.DynamicDrawUsage);
    if (positions) {
      position.array.set(positions);
      stamp.array.set(stamps);
    }
    positions = position.array;
    stamps = stamp.array;
    geometry.setAttribute('position', position);
    geometry.setAttribute('stamp', stamp);
    mesh.geometry.dispose();
    mesh.geometry = geometry;
  }

  function vertex(x, y, z, u, v, strength) {
    const i = count * 3;
    positions[i] = x;
    positions[i + 1] = y;
    positions[i + 2] = z;
    stamps[i] = u;
    stamps[i + 1] = v;
    stamps[i + 2] = strength;
    count++;
  }

  function patch(left, right, near, far, top, x, z, spread, strength) {
    reserve((count + 6) * 3);
    const u = (left - x) / spread, v = (right - x) / spread;
    const s = (near - z) / spread, t = (far - z) / spread;
    vertex(left, top, near, u, s, strength);
    vertex(left, top, far, u, t, strength);
    vertex(right, top, near, v, s, strength);
    vertex(right, top, near, v, s, strength);
    vertex(left, top, far, u, t, strength);
    vertex(right, top, far, v, t, strength);
  }

  return {
    setArena(arena) {
      receivers = contactPlanes(arena);
      const key = keyDirection[arena.id];
      const axis = material.uniforms.axis.value.set(-key.x, -key.z).normalize();
      shadowX = axis.x * .21;
      shadowZ = axis.y * .21;
    },
    update(players, localId) {
      count = 0;
      for (const player of players) {
        if (player.id !== localId && !player.respawnAt) clipContact(receivers, player, shadowX, shadowZ, patch);
      }
      mesh.visible = count > 0;
      if (!count) return;
      mesh.geometry.setDrawRange(0, count);
      for (const attribute of Object.values(mesh.geometry.attributes)) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * 3);
        attribute.needsUpdate = true;
      }
    },
  };
}
