import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

import { FIGHTERS } from '../shared/fighters.js';

const art = {
  riveter: [new URL('./character-art/riveter.glb', import.meta.url),
    new URL('./character-art/riveter-hair.glb', import.meta.url)],
  marshal: [new URL('./character-art/marshal.glb', import.meta.url),
    new URL('./character-art/marshal-hair.glb', import.meta.url)],
  tech: [new URL('./character-art/tech.glb', import.meta.url),
    new URL('./character-art/tech-hair.glb', import.meta.url)],
};
const loaderUrl = new URL('./character-art/yard-loader.glb', import.meta.url);

const bands = new T.DataTexture(new Uint8Array([32, 84, 151, 194]), 4, 1, T.RedFormat);
bands.needsUpdate = true;
const ink = new T.MeshBasicMaterial({ color: 0x201822, side: T.BackSide });
ink.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader.replace(
    '#include <begin_vertex>',
    '#include <begin_vertex>\n transformed += normal * 0.0042;',
  );
};

function inkModel(scene) {
  const outlines = [];
  scene.traverse((part) => {
    if (!part.isMesh) return;
    part.material = new T.MeshToonMaterial({ map: part.material.map, gradientMap: bands });
    if (part.isSkinnedMesh) {
      part.geometry.computeBoundingSphere();
      part.boundingSphere = part.geometry.boundingSphere.clone();
      part.boundingSphere.radius += 0.32;
    }
    if (part.name === 'Eyes' || part.name === 'Eyebrows') return;
    const edge = part.isSkinnedMesh
      ? new T.SkinnedMesh(part.geometry, ink)
      : new T.Mesh(part.geometry, ink);
    if (part.isSkinnedMesh) {
      edge.bind(part.skeleton, part.bindMatrix);
      edge.boundingSphere = part.boundingSphere.clone();
    }
    edge.name = 'Ink';
    outlines.push([part, edge]);
  });
  for (const [part, edge] of outlines) part.add(edge);
}

const distantGeometry = new Map();
function loadFighterLod(asset) {
  const jobs = [];
  asset.scene.traverse(part => {
    if (!part.isMesh) return;
    jobs.push(asset.parser.getDependency('accessor', part.userData.lodIndex).then(indices => {
      const geometry = new T.BufferGeometry();
      for (const [name, attribute] of Object.entries(part.geometry.attributes)) {
        geometry.setAttribute(name, attribute);
      }
      geometry.setIndex(indices);
      distantGeometry.set(part.geometry, geometry);
    }));
  });
  return Promise.all(jobs);
}

let fighters;
let yard;
let preparation;
export function prepareAvatars() {
  preparation ??= Promise.all([
    ...FIGHTERS.map(prepareFighter),
    new GLTFLoader().loadAsync(loaderUrl.href),
  ]).then(assets => {
    yard = assets.pop();
    inkModel(yard.scene);
    fighters = assets;
  });
  return preparation;
}

async function prepareFighter(name) {
  const loader = new GLTFLoader();
  const [worker, hair] = await Promise.all(art[name].map(url => loader.loadAsync(url.href)));
  await Promise.all([loadFighterLod(worker), loadFighterLod(hair)]);
  worker.scene.getObjectByName('Head').attach(hair.scene);
  inkModel(worker.scene);
  return worker.scene;
}

export function cloneFighter(index = 0) {
  const scene = clone(fighters[index]);
  const meshes = [];
  scene.traverse(part => {
    if (part.name !== 'Ink' && distantGeometry.has(part.geometry)) {
      meshes.push({ part, near: part.geometry, far: distantGeometry.get(part.geometry) });
    }
  });
  let distant = false;
  return { scene, setDistant(next) {
    if (next === distant) return;
    distant = next;
    for (const { part, near, far } of meshes) part.geometry = distant ? far : near;
  } };
}

export function cloneLoader() {
  return { scene: clone(yard.scene), animations: yard.animations };
}
