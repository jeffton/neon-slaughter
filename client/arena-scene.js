import * as T from 'three';
import { arenas } from '../shared/arena.js';
import { buildArena, dispatchGeometry } from './art.js';
import { finishArena } from './finish.js';
import { buildNewArena } from './arena-art/index.js';
import { attachArenaContact } from './arena-art/contact.js';
import { createKeyLighting } from './arena-art/key-light.js';

const dispatchCamera = { x: -13, y: 4.6, z: 5.8, pitch: 0.06, yaw: -0.99 };

async function createView(arena, key) {
  const root = new T.Group();
  root.name = arena.id;
  if (arena.id !== 'dispatch') {
    const camera = buildNewArena(root, arena, key);
    return { root, key, camera, field: attachArenaContact(root, arena) };
  }

  buildArena(root);
  const originalMaterials = new Set();
  root.traverse(mesh => { if (mesh.isMesh) originalMaterials.add(mesh.material); });
  const field = await finishArena(root, key);
  return { root, key, camera: dispatchCamera, field, originalMaterials };
}

function releaseView({ root, field, originalMaterials = [] }) {
  const geometries = new Set();
  const materials = new Set(originalMaterials);
  const textures = new Set();
  root.removeFromParent();
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    if (mesh.isInstancedMesh) mesh.dispose();
    if (!dispatchGeometry.has(mesh.geometry)) geometries.add(mesh.geometry);
    materials.add(mesh.material);
    if (mesh.customDepthMaterial) materials.add(mesh.customDepthMaterial);
    if (mesh.material.map) textures.add(mesh.material.map);
  });
  for (const resource of [...geometries, ...materials, ...textures]) resource.dispose();
  field.dispose();
}

export async function createArenaViews(scene, renderer) {
  const lighting = createKeyLighting(renderer);
  const views = new Map(await Promise.all(arenas.map(async arena => [arena.id, await createView(arena, lighting.forArena(arena))])));
  let active;
  return {
    show(id) {
      const view = views.get(id);
      if (view === active) return;
      active?.root.removeFromParent();
      active = view;
      scene.add(view.root);
      scene.background = view.root.background;
      scene.fog = view.root.fog;
    },
    prepareFrame() {
      active.key.refresh(active.root);
    },
    invalidateLighting: lighting.invalidate,
    menuView: id => views.get(id).camera,
    dispose() {
      for (const view of views.values()) releaseView(view);
      views.clear();
      lighting.dispose();
      active = undefined;
      scene.background = scene.fog = null;
    },
  };
}
