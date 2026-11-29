import assert from 'node:assert/strict';
import { DT, EYE_HEIGHT, coverDistance, move, standable } from '../shared/motion.js';
import { distance, startTouch, until } from './browser.mjs';

const headings = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const offsets = [-2, -1, 0, 1, 2];
const angle = n => Math.atan2(Math.sin(n), Math.cos(n));

function groundPose(position, yaw = 0) {
  return { x: position.x, y: position.y, z: position.z, yaw, pitch: 0, grounded: true, vy: 0 };
}

export function fightLane(arena) {
  for (const node of [...arena.spawns, ...arena.navNodes]) {
    for (const dx of offsets) for (const dz of offsets) for (const [x, z] of headings) {
      let target = groundPose({ ...node, x: node.x + dx, z: node.z + dz });
      if (!standable(target, arena.boxes)) continue;
      const command = { yaw: 0, pitch: 0, x, z: -z };
      for (let i = 0; i < 10; i++) target = move(target, command, DT, arena.boxes);
      if (!target.grounded || arena.pads.some(pad => Math.abs(pad.y - target.y) < 1 && distance(pad, target) < 1.2)) continue;
      const next = move(target, command, DT, arena.boxes);
      if (distance(next, target) > 0.001 || next.y !== target.y) continue;
      const shooter = { ...target, x: target.x - x * 4, z: target.z - z * 4 };
      if (!standable(shooter, arena.boxes)) continue;
      if (arena.pads.some(pad => Math.abs(pad.y - shooter.y) < 1 && distance(pad, shooter) < 1.2)) continue;
      if (coverDistance({ ...shooter, y: shooter.y + EYE_HEIGHT }, { x, y: 0, z }, 4.2, arena.boxes) < 4.1) continue;
      return { target, shooter, x, z };
    }
  }
  assert.fail(`${arena.id}: no clear fixture lane with the target near solid cover`);
}

export function pickupApproach(arena) {
  for (const pad of arena.pads) for (const [x, z] of headings) {
    const start = groundPose({ ...pad, x: pad.x - x * 1.65, z: pad.z - z * 1.65 });
    if (!standable(start, arena.boxes)) continue;
    let pose = start;
    for (let i = 0; i < 12; i++) pose = move(pose, { yaw: 0, pitch: 0, x, z: -z }, DT, arena.boxes);
    if (distance(pose, pad) < 0.6 && Math.abs(pose.y - pad.y) < 0.5) return { pad, start, x, z };
  }
  assert.fail(`${arena.id}: no reachable pad approach found`);
}

export function setFixturePosition(game, client, spot) {
  const actor = game.players.get(client.id);
  Object.assign(actor, { x: spot.x, y: spot.y, z: spot.z, vy: 0, grounded: true });
}

export async function aimAtLane(client, x, z) {
  const touch = startTouch(client);
  const yaw = Math.atan2(-x, -z);
  for (;;) {
    const command = client.inputs.at(-1);
    const dx = angle(command.yaw - yaw) / 0.006;
    const dy = command.pitch / 0.006;
    if (Math.hypot(dx, dy) < 3) return;
    const scale = Math.max(1, Math.abs(dx) / 125, Math.abs(dy) / 90);
    const horizontal = dx / scale;
    const vertical = dy / scale;
    await touch('touchStart', 11, 190, 210);
    await touch('touchMove', 11, 190 + Math.sign(horizontal || 1) * 12, 210);
    await touch('touchMove', 11, 190 + horizontal, 210 + vertical);
    await touch('touchEnd', 11);
    await until('native swipe reaches the expected angle', () => {
      const next = client.inputs.at(-1);
      return next.seq > command.seq && Math.abs(angle(next.yaw - command.yaw + horizontal * 0.006)) < 0.008 &&
        Math.abs(next.pitch - command.pitch + vertical * 0.006) < 0.008;
    });
  }
}

export async function holdStick(client, x, z) {
  const stick = await client.page.locator('#stick').boundingBox();
  const [cx, cy] = [stick.x + stick.width / 2, stick.y + stick.height / 2];
  const { yaw } = client.inputs.at(-1);
  const horizontal = x * Math.cos(yaw) - z * Math.sin(yaw);
  const vertical = x * Math.sin(yaw) + z * Math.cos(yaw);
  const touch = startTouch(client);
  await touch('touchStart', 1, cx, cy);
  await touch('touchMove', 1, cx + horizontal * 39, cy + vertical * 39);
  await until('native stick drives gameplay input', () => Math.hypot(client.inputs.at(-1).x, client.inputs.at(-1).z) > 0.3);
  return async () => {
    const seq = client.inputs.at(-1).seq;
    await touch('touchEnd', 1);
    await until('released native stick goes neutral', () => {
      const next = client.inputs.at(-1);
      return next.seq > seq && next.x === 0 && next.z === 0;
    });
  };
}
