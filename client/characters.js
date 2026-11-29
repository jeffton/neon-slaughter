import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

const riveterUrl = new URL('./character-art/riveter.glb', import.meta.url).href;
const hairUrl = new URL('./character-art/riveter-hair.glb', import.meta.url).href;
const loaderUrl = new URL('./character-art/yard-loader.glb', import.meta.url).href;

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
function loadRiveterLod(asset) {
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

let models;
let preparation;
export function prepareAvatars() {
  preparation ??= Promise.all([riveterUrl, hairUrl, loaderUrl].map(url => new GLTFLoader().loadAsync(url)))
    .then(async ([worker, hair, yard]) => {
      await Promise.all([loadRiveterLod(worker), loadRiveterLod(hair)]);
      const head = worker.scene.getObjectByName('Head');
      worker.scene.updateMatrixWorld(true);
      hair.scene.updateMatrixWorld(true);
      head.attach(hair.scene);
      inkModel(worker.scene);
      inkModel(yard.scene);
      models = { worker, yard };
    });
  return preparation;
}

const forward = new T.Vector3(0, 0, 1);
const pitchAxis = new T.Vector3(1, 0, 0);
const up = new T.Vector3(0, 1, 0);
const wristTwist = {
  r: new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(
    new T.Vector3(0, 0, -1), new T.Vector3(-1, 0, 0), up,
  )),
  l: new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(
    forward, new T.Vector3(0, -1, 0), new T.Vector3(1, 0, 0),
  )),
};

function joint(scene, name) {
  const bone = scene.getObjectByName(name);
  return {
    bone,
    rotation: bone.quaternion.clone(),
    world: bone.getWorldQuaternion(new T.Quaternion()),
  };
}

function buildArm(scene, side) {
  const upper = joint(scene, 'upperarm_' + side);
  const fore = joint(scene, 'lowerarm_' + side);
  const palm = joint(scene, 'hand_' + side);
  const bend = new T.Vector3(side === 'r' ? -0.93 : 0.99, -0.51, 0.30);
  const target = side === 'r'
    ? new T.Vector3(0.064, -0.083, 0.141)
    : new T.Vector3(-0.086, -0.069, 0.014);
  for (const finger of ['index', 'middle', 'ring', 'pinky']) {
    for (let i = 1; i <= 3; i++) {
      const bone = scene.getObjectByName(`${finger}_0${i}_${side}`);
      const trigger = side === 'r' && finger === 'index';
      bone.rotateX((side === 'r' ? -1 : 1) * (trigger ? 0.29 : i === 1 ? 0.73 : 1.03));
    }
  }
  return { upper, fore, palm, bend, target, twist: wristTwist[side] };
}

const work = Array.from({ length: 9 }, () => new T.Vector3());
const inverse = new T.Quaternion();
const turn = new T.Quaternion();
const orient = new T.Quaternion();
const tilt = new T.Quaternion();
const humanoidWorld = new T.Quaternion();

function direct(joint, child, target) {
  const origin = work[6], current = work[7], aim = work[8];
  joint.bone.getWorldPosition(origin);
  child.bone.getWorldPosition(current).sub(origin).normalize();
  aim.copy(target).sub(origin).normalize();
  turn.setFromUnitVectors(current, aim);
  joint.bone.getWorldQuaternion(orient).premultiply(turn);
  joint.bone.parent.getWorldQuaternion(inverse).invert();
  joint.bone.quaternion.copy(inverse.multiply(orient));
  joint.bone.updateWorldMatrix(false, false);
}

function poseArm(arm, mount, pitch) {
  const { upper, fore, palm, bend, twist } = arm;
  upper.bone.quaternion.copy(upper.rotation);
  fore.bone.quaternion.copy(fore.rotation);
  upper.bone.updateWorldMatrix(true, true);
  const [start, elbow, wrist, pointer, axis, pole] = work;
  upper.bone.getWorldPosition(start);
  fore.bone.getWorldPosition(elbow);
  palm.bone.getWorldPosition(wrist);
  const upperLength = start.distanceTo(elbow);
  const foreLength = wrist.distanceTo(elbow);
  mount.localToWorld(pointer.copy(arm.target));
  axis.copy(pointer).sub(start);
  const span = Math.min(axis.length(), upperLength + foreLength - 0.001);
  axis.normalize();
  const along = (span ** 2 + upperLength ** 2 - foreLength ** 2) / (2 * span);
  pole.copy(bend).applyQuaternion(humanoidWorld);
  pole.addScaledVector(axis, -pole.dot(axis)).normalize();
  elbow.copy(start).addScaledVector(axis, along)
    .addScaledVector(pole, Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2)));
  wrist.copy(start).addScaledVector(axis, span);
  direct(upper, fore, elbow);
  direct(fore, palm, wrist);
  palm.bone.parent.getWorldQuaternion(inverse).invert();
  tilt.setFromAxisAngle(pitchAxis, -pitch);
  palm.bone.quaternion.copy(inverse.multiply(humanoidWorld).multiply(tilt).multiply(twist).multiply(palm.world));
}

function buildRiveter() {
  const scene = clone(models.worker.scene);
  scene.updateMatrixWorld(true);
  const meshes = [];
  scene.traverse(part => {
    if (part.name !== 'Ink' && distantGeometry.has(part.geometry)) {
      meshes.push({ part, near: part.geometry, far: distantGeometry.get(part.geometry) });
    }
  });
  let distant = false;
  function setDistant(next) {
    if (next === distant) return;
    distant = next;
    for (const { part, near, far } of meshes) part.geometry = distant ? far : near;
  }
  const arms = ['r', 'l'].map(side => buildArm(scene, side));
  const head = joint(scene, 'Head');
  const legs = ['r', 'l'].map(side => ['thigh', 'calf', 'foot'].map(bone => joint(scene, `${bone}_${side}`)));
  const pack = new T.Group();
  const mount = new T.Group();
  scene.scale.setScalar(0.933);
  scene.rotation.y = Math.PI;
  mount.position.set(0.104, 1.204, -0.245);
  pack.add(scene, mount);
  let previousPitch;
  return { pack, mount, setDistant, animate(pitch, _dt, speed, phase) {
    const stride = Math.min(speed * 0.15, 0.59);
    pack.position.y = Math.sin(phase * 2) * stride * 0.032;
    legs.forEach(([thigh, knee, foot], i) => {
      const wave = Math.sin(phase + i * Math.PI);
      const flex = 0.07 + Math.max(0, -wave) * stride * 0.77;
      thigh.bone.quaternion.copy(thigh.rotation);
      thigh.bone.rotateX((i ? -0.07 : 0.05) + wave * stride);
      knee.bone.quaternion.copy(knee.rotation);
      knee.bone.rotateX(-flex);
      foot.bone.quaternion.copy(foot.rotation);
      foot.bone.rotateX(flex * 0.66 - wave * stride * 0.38);
    });
    if (pitch === previousPitch) return;
    previousPitch = pitch;
    mount.rotation.x = pitch;
    head.bone.quaternion.copy(head.rotation);
    head.bone.rotateX(-pitch * 0.42);
    scene.getWorldQuaternion(humanoidWorld);
    for (const arm of arms) poseArm(arm, mount, pitch);
  } };
}

function buildLoader() {
  const scene = clone(models.yard.scene);
  scene.scale.set(0.246, 0.685, 0.230);
  scene.rotation.y = Math.PI;
  scene.position.z = -0.072;
  const pack = new T.Group();
  const mount = new T.Group();
  const joint = scene.getObjectByName('GunR');
  const offset = new T.Vector3(0.025, 1.398, -0.233);
  pack.add(scene, mount);
  joint.worldToLocal(offset);
  const mixer = new T.AnimationMixer(scene);
  const idle = mixer.clipAction(models.yard.animations.find(clip => clip.name === 'Idle')).play();
  const run = mixer.clipAction(models.yard.animations.find(clip => clip.name === 'Run')).play();
  return { pack, mount, animate(pitch, dt, speed) {
    const walking = Math.min(1, speed * 0.8);
    idle.setEffectiveWeight(1 - walking);
    run.setEffectiveWeight(walking).setEffectiveTimeScale(0.83 + walking * 0.25);
    mixer.update(dt);
    joint.localToWorld(mount.position.copy(offset));
    pack.worldToLocal(mount.position);
    mount.rotation.x = pitch;
  } };
}

export function createCharacter(bot) {
  return bot ? buildLoader() : buildRiveter();
}
