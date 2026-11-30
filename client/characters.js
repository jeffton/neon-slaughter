import * as T from 'three';
import { cloneFighter, cloneLoader } from './fighter-models.js';
export { prepareAvatars } from './fighter-models.js';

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
  const bend = side === 'r'
    ? new T.Vector3(-0.58, -0.82, 0.27)
    : new T.Vector3(0.43, -0.89, 0.16);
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

function solveLimb(upper, lower, end, poleDirection, frame) {
  upper.bone.quaternion.copy(upper.rotation);
  lower.bone.quaternion.copy(lower.rotation);
  const [start, middle, finish, pointer, axis, pole] = work;
  upper.bone.getWorldPosition(start);
  lower.bone.getWorldPosition(middle);
  end.bone.getWorldPosition(finish);
  const upperLength = start.distanceTo(middle);
  const lowerLength = finish.distanceTo(middle);
  axis.copy(pointer).sub(start);
  const span = T.MathUtils.clamp(axis.length(), Math.abs(upperLength - lowerLength) + 0.001, upperLength + lowerLength - 0.001);
  axis.normalize();
  const along = (span ** 2 + upperLength ** 2 - lowerLength ** 2) / (2 * span);
  pole.copy(poleDirection).applyQuaternion(frame);
  pole.addScaledVector(axis, -pole.dot(axis)).normalize();
  middle.copy(start).addScaledVector(axis, along)
    .addScaledVector(pole, Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2)));
  finish.copy(start).addScaledVector(axis, span);
  direct(upper, lower, middle);
  direct(lower, end, finish);
}

function aimArm(arm, mount, pitch) {
  const { upper, fore, palm, bend, twist } = arm;
  mount.localToWorld(work[3].copy(arm.target));
  solveLimb(upper, fore, palm, bend, humanoidWorld);
  palm.bone.parent.getWorldQuaternion(inverse).invert();
  tilt.setFromAxisAngle(pitchAxis, -pitch);
  palm.bone.quaternion.copy(inverse.multiply(humanoidWorld).multiply(tilt).multiply(twist).multiply(palm.world));
}

const bodyWorld = new T.Quaternion();
const bodyAxes = new T.Euler();

function moveJoint(joint, pitch, yaw, bank) {
  tilt.setFromEuler(bodyAxes.set(pitch, yaw, bank));
  inverse.copy(joint.world).invert();
  joint.bone.quaternion.copy(joint.rotation).multiply(inverse.multiply(tilt).multiply(joint.world));
}

function buildLeg(scene, side) {
  const [upper, lower, foot] = ['thigh', 'calf', 'foot'].map(name => joint(scene, `${name}_${side}`));
  return {
    upper, lower, foot, anchor: foot.bone.getWorldPosition(new T.Vector3()),
    bend: new T.Vector3(side === 'r' ? 0.16 : -0.16, 0, -1),
  };
}

function placeLeg({ upper, lower, foot, anchor, bend }, pack, pose) {
  pack.localToWorld(work[3].set(anchor.x + pose.x, anchor.y + pose.y, anchor.z + pose.z));
  solveLimb(upper, lower, foot, bend, bodyWorld);
  foot.bone.parent.getWorldQuaternion(inverse).invert();
  tilt.setFromAxisAngle(pitchAxis, pose.toe);
  foot.bone.quaternion.copy(inverse.multiply(bodyWorld).multiply(tilt).multiply(foot.world));
}

function slackArm(arm, pack, side) {
  const { upper, fore, palm } = arm;
  const nodes = [upper, fore];
  const from = nodes.map(({ bone }) => bone.quaternion.clone());
  direct(upper, fore, pack.localToWorld(new T.Vector3(side * 0.37, 1.18, 0.11)));
  direct(fore, palm, pack.localToWorld(new T.Vector3(side * 0.45, 0.98, 0.12)));
  const to = nodes.map(({ bone }) => bone.quaternion.clone());
  nodes.forEach(({ bone }, i) => bone.quaternion.copy(from[i]));
  return progress => nodes.forEach(({ bone }, i) => bone.quaternion.slerpQuaternions(from[i], to[i], progress));
}

function collapseRiveter(scene, pack, mount, arms, side) {
  arms[0].palm.bone.attach(mount);
  const looseArms = arms.map((arm, i) => slackArm(arm, pack, i === 0 ? 1 : -1));
  const hip = new T.Vector3(0, 0.85, 0);
  const rotatedHip = new T.Vector3();
  const axis = new T.Vector3(0.95, 0, -side * 0.31).normalize();
  const startY = pack.position.y;
  const stanceY = scene.position.y;
  const posture = [
    ['pelvis', 0.10, 0.02, side * 0.08],
    ['spine_01', 0.23, -0.07, -side * 0.08],
    ['spine_03', 0.12, 0.09, side * 0.13],
    ['Head', 0.18, 0.16, side * 0.19],
    ['thigh_r', 0.48, 0.12, -0.16], ['calf_r', -0.90, -0.09, 0], ['foot_r', 0.24, 0.05, 0],
    ['thigh_l', 0.34, 0.10, 0.20], ['calf_l', -0.69, -0.19, 0], ['foot_l', 0.18, 0.09, 0],
  ].map(([name, load, rest, roll]) => {
    const bone = scene.getObjectByName(name);
    return { bone, base: bone.quaternion.clone(), load, rest, roll };
  });
  const contact = [['foot_r', 0.10], ['foot_l', 0.10], ['ball_r', 0.05], ['ball_l', 0.05],
    ['spine_03', 0.14], ['lowerarm_r', 0.045], ['lowerarm_l', 0.045]]
    .map(([name, radius]) => [scene.getObjectByName(name), radius]);
  const point = new T.Vector3();
  return (progress) => {
    const { smoothstep } = T.MathUtils;
    const yieldKnees = smoothstep(progress, 0, 0.32) * (1 - smoothstep(progress, 0.38, 0.92));
    const fall = smoothstep(progress, 0.12, 0.92);
    const sink = smoothstep(progress, 0, 0.88);
    const settle = 0.025 * Math.sin(Math.PI * smoothstep(progress, 0.84, 1));
    for (const { bone, base, load, rest, roll } of posture) {
      bone.quaternion.copy(base);
      bone.rotateX(yieldKnees * load + fall * rest);
      bone.rotateZ(fall * roll);
    }
    for (const arm of looseArms) arm(smoothstep(progress, 0.20, 0.94));
    scene.position.y = stanceY * (1 - fall);
    pack.quaternion.setFromAxisAngle(axis, 1.60 * fall);
    pack.position.copy(hip).sub(rotatedHip.copy(hip).applyQuaternion(pack.quaternion));
    pack.position.x += side * 0.17 * fall;
    pack.position.y += startY * (1 - fall) - 0.64 * sink + settle;
    pack.position.z += 0.15 * fall;
    let bottom = 0;
    for (const [bone, radius] of contact) {
      bottom = Math.min(bottom, bone.getWorldPosition(point).y - pack.parent.position.y - radius);
    }
    pack.position.y -= Math.min(0, bottom + 0.028) * smoothstep(progress, 0, 0.17);
  };
}

function buildRiveter(look) {
  const { scene, setDistant } = cloneFighter(look);
  const pack = new T.Group();
  const mount = new T.Group();
  const arms = ['r', 'l'].map(side => buildArm(scene, side));
  scene.scale.setScalar(0.933);
  scene.rotation.y = Math.PI;
  mount.position.set(0.104, 1.204, -0.245);
  pack.add(scene, mount);
  const head = joint(scene, 'Head');
  const hips = joint(scene, 'pelvis');
  const chest = joint(scene, 'spine_03');
  const legs = ['r', 'l'].map(side => buildLeg(scene, side));
  return { pack, mount, setDistant,
    collapse: side => collapseRiveter(scene, pack, mount, arms, side),
    animate(pitch, _dt, gait) {
      const { drop, lean, twist, bank } = gait;
      scene.position.y = -drop;
      moveJoint(hips, -lean * 0.48, -twist * 0.52, bank);
      moveJoint(chest, -lean * 0.52, twist * 1.52, -bank * 0.36);
      moveJoint(head, pitch * 0.35 + lean * 0.65, -twist * 0.60, -bank * 0.45);
      const highAim = T.MathUtils.smoothstep(pitch, 0.65, Math.PI / 2);
      mount.position.y = 1.204 - drop * 0.34 + highAim * 0.018;
      mount.position.z = -0.245 + highAim * 0.044;
      mount.rotation.x = pitch;
      pack.getWorldQuaternion(bodyWorld);
      scene.getWorldQuaternion(humanoidWorld);
      for (let i = 0; i < legs.length; ++i) placeLeg(legs[i], pack, gait.legs[i]);
      for (const arm of arms) aimArm(arm, mount, pitch);
    },
  };
}

function buildLoader() {
  const { scene, animations } = cloneLoader();
  scene.scale.set(0.246, 0.685, 0.230);
  scene.rotation.y = Math.PI;
  scene.position.z = -0.072;
  const pack = new T.Group();
  const mount = new T.Group();
  const joint = scene.getObjectByName('GunR');
  const chassis = scene.getObjectByName('Body');
  const chassisMix = chassis.quaternion.clone();
  const offset = new T.Vector3(0.025, 1.398, -0.233);
  pack.add(scene, mount);
  joint.worldToLocal(offset);
  const mixer = new T.AnimationMixer(scene);
  const action = name => mixer.clipAction(animations.find(clip => clip.name === name));
  const idle = action('Idle').play();
  const run = action('Run').play();
  function aimTool(pitch) {
    joint.localToWorld(mount.position.copy(offset));
    pack.worldToLocal(mount.position);
    mount.rotation.x = pitch;
  }
  return { pack, mount,
    collapse() {
      chassis.quaternion.copy(chassisMix);
      const off = action('TurnOff').reset().setLoop(T.LoopOnce, 1).play();
      const walking = run.getEffectiveWeight();
      const pitch = mount.rotation.x;
      off.paused = true;
      return progress => {
        const blend = T.MathUtils.smoothstep(progress, 0, 0.24);
        idle.setEffectiveWeight((1 - walking) * (1 - blend));
        run.setEffectiveWeight(walking * (1 - blend));
        off.setEffectiveWeight(blend);
        off.time = progress * off.getClip().duration;
        mixer.update(0);
        aimTool(pitch * (1 - blend) - 0.28 * progress);
      };
    },
    animate(pitch, dt, gait) {
      const walking = Math.min(1, gait.speed * 0.8) * (1 - gait.air);
      idle.setEffectiveWeight(1 - walking);
      run.setEffectiveWeight(walking).setEffectiveTimeScale(0.83 + walking * 0.25);
      chassis.quaternion.copy(chassisMix);
      mixer.update(dt);
      chassisMix.copy(chassis.quaternion);
      chassis.rotateX(gait.chassisTilt);
      aimTool(pitch);
    },
  };
}

export function createCharacter(bot, look = 0) {
  return bot ? buildLoader() : buildRiveter(look);
}
