import { PLAYER_RADIUS } from '../shared/motion.js';
import { collapseAvatar, createAvatar, disposeAvatar, updateAvatar } from './rigs.js';

const COLLAPSE = 0.47;
const FADE = 0.53;
const GRAVITY = 13;

export function fallenPose(previous, current) {
  if (!previous || previous.membership !== current.membership || previous.respawnAt || current.deaths <= previous.deaths) return;
  if (current.life !== previous.life) return { ...previous, deaths: current.deaths };
  if (current.respawnAt) return current;
}

export function floorAt({ x, y, z }, boxes) {
  let floor = 0;
  const lip = PLAYER_RADIUS - 1e-6;
  for (const box of boxes) {
    const top = box.y + box.h / 2;
    if (top <= y && top > floor && Math.abs(x - box.x) < box.w / 2 + lip && Math.abs(z - box.z) < box.d / 2 + lip) {
      floor = top;
    }
  }
  return floor;
}

function privateMaterials(avatar) {
  const materials = new Map();
  avatar.traverse(part => {
    if (!part.isMesh) return;
    const source = part.material;
    if (!materials.has(source)) {
      const fade = source.clone();
      fade.onBeforeCompile = source.onBeforeCompile;
      fade.alphaHash = true;
      materials.set(source, fade);
    }
    part.material = materials.get(source);
  });
  return [...materials.values()];
}

function startBody(scene, takeAvatar, { pose, at }, viewpoint, reduced, boxes) {
  let avatar = takeAvatar(pose.id, pose.life);
  if (!avatar) {
    avatar = createAvatar(pose.bot, pose.look);
    scene.add(avatar);
    updateAvatar(avatar, pose, at, viewpoint);
  }
  avatar.name = pose.bot ? 'fallen-loader' : 'fallen-fighter';
  const start = avatar.position.clone();
  const startYaw = avatar.rotation.y;
  const delta = pose.yaw - startYaw;
  const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
  const fall = collapseAvatar(avatar, pose);
  const floor = pose.grounded ? pose.y : floorAt(pose, boxes);
  const land = Math.max(COLLAPSE, Math.sqrt(2 * (pose.y - floor) / GRAVITY));
  return {
    pose, at, avatar, fall, floor, start, startYaw, turn,
    fadeAt: reduced ? 0.25 : land + 0.08,
    duration: reduced ? 0.40 : FADE,
    materials: privateMaterials(avatar),
    settled: false, reduced,
  };
}

function release(body) {
  disposeAvatar(body.avatar);
  for (const material of body.materials) material.dispose();
}

function presentBody(body, age) {
  if (!body.settled) {
    const progress = body.reduced ? 1 : Math.min(1, age / COLLAPSE);
    const u = body.reduced ? 1 : Math.min(1, age / 0.14);
    const drift = u * u * (3 - 2 * u);
    const { avatar, floor, pose, start } = body;
    const targetY = body.reduced ? floor : Math.max(floor, pose.y - 0.5 * GRAVITY * age ** 2);
    const y = start.y * (1 - drift) + targetY * drift;
    avatar.position.set(start.x + (pose.x - start.x) * drift, y, start.z + (pose.z - start.z) * drift);
    avatar.rotation.y = body.startYaw + body.turn * drift;
    body.fall(progress);
    body.settled = progress === 1 && y === floor;
  }
  const opacity = Math.min(1, 1 - (age - body.fadeAt) / body.duration);
  body.materials.forEach(material => { material.opacity = opacity; });
}

export function createCorpsePresentation(scene, takeAvatar) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let roster = new Map();
  const pending = new Map();
  const bodies = new Set();
  function clear() {
    pending.clear();
    for (const body of bodies) release(body);
    bodies.clear();
  }
  return {
    observe(players, self, active, at) {
      if (!active) pending.clear();
      const next = new Map();
      for (const player of players) {
        if (player.id === self) continue;
        next.set(player.id, player);
        const pose = active && fallenPose(roster.get(player.id), player);
        if (pose) pending.set(player.id, { pose, at });
      }
      roster = next;
    },
    present(now, viewpoint, boxes) {
      for (const event of pending.values()) {
        const current = roster.get(event.pose.id);
        if (current && current.membership === event.pose.membership && event.pose.y >= 0 && current.deaths >= event.pose.deaths && now - event.at < COLLAPSE) {
          bodies.add(startBody(scene, takeAvatar, event, viewpoint, reduced.matches, boxes));
        }
      }
      pending.clear();
      for (const body of bodies) {
        const age = Math.max(0, now - body.at);
        const current = roster.get(body.pose.id);
        if (!current || current.membership !== body.pose.membership || current.deaths < body.pose.deaths || age >= body.fadeAt + body.duration) {
          release(body);
          bodies.delete(body);
        } else presentBody(body, age);
      }
    },
    clear,
    reset() {
      clear();
      roster.clear();
    },
  };
}
