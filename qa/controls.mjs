import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { arenaById } from '../shared/arena.js';
import { move, DT } from '../shared/motion.js';
import { distance, frames, until } from './browser.mjs';

export function movement(player) {
  const choices = [['KeyW', 0, 1], ['KeyA', -1, 0], ['KeyS', 0, -1], ['KeyD', 1, 0]];
  const yaw = player.yaw;
  return choices.map(([key, x, z]) => {
    let pose = player;
    for (let i = 0; i < 24; i++) pose = move(pose, { yaw, pitch: 0, x, z, jump: false }, DT, arenaById('dispatch').boxes);
    return { key, x, z, room: distance(player, pose) };
  }).sort((a, b) => b.room - a.room)[0];
}

export async function layout(page, mobile) {
  const geometry = await page.evaluate(() => {
    const rect = selector => {
      const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
      return { x, y, width, height };
    };
    return { viewport: { x: 0, y: 0, width: innerWidth, height: innerHeight }, canvas: rect('canvas'),
      crosshair: rect('#crosshair'), health: rect('#health'), score: rect('#score'), weapon: rect('#weapon'),
      stick: rect('#stick'), fireButtonPresent: !!document.querySelector('#fire'), jump: rect('#jump') };
  });
  const { viewport, canvas, crosshair } = geometry;
  assert.deepEqual(canvas, viewport, 'canvas covers viewport');
  assert.ok(Math.abs(crosshair.x + crosshair.width / 2 - viewport.width / 2) < 2, 'crosshair centered horizontally');
  assert.ok(Math.abs(crosshair.y + crosshair.height / 2 - viewport.height / 2) < 2, 'crosshair centered vertically');
  assert.equal(geometry.fireButtonPresent, false, 'dedicated fire button has been removed');
  const names = ['health', 'score', 'weapon', ...(mobile ? ['stick', 'jump'] : [])];
  for (const name of names) {
    const { x, y, width, height } = geometry[name];
    assert.ok(width > 0 && height > 0 && x >= 0 && y >= 0 && x + width <= viewport.width && y + height <= viewport.height, `${name} inside ${viewport.width}×${viewport.height}`);
  }
  for (const [i, name] of names.entries()) {
    const a = geometry[name];
    for (const other of names.slice(i + 1)) {
      const b = geometry[other];
      const intersection = Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) &&
        Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y);
      assert.ok(!intersection, `${name} must not overlap ${other}`);
    }
  }
  return geometry;
}

export async function desktop(client, capture) {
  const { page } = client;
  await page.waitForFunction(() => document.pointerLockElement === document.querySelector('canvas'));
  await layout(page, false);
  const sceneClip = { x: 290, y: 160, width: 380, height: 170 };
  const before = await capture(client, 'desktop-before-look', { clip: sceneClip });
  await page.mouse.move(510, 275);
  const yaw = client.inputs.at(-1).yaw;
  await page.mouse.move(640, 310, { steps: 4 });
  const aimed = await until('locked pointer changes yaw and pitch', () => {
    const command = client.inputs.at(-1);
    return Math.abs(command.yaw - yaw) > 0.16 && Math.abs(command.pitch) > 0.025 && command;
  });
  const after = await capture(client, 'desktop-after-look', { clip: sceneClip });
  await capture(client, 'desktop-gameplay');
  assert.notDeepEqual(await readFile(before), await readFile(after), 'actual compositor image changes after looking');
  const start = client.player();
  const choice = movement(start);
  await page.keyboard.down(choice.key.slice(-1).toLowerCase());
  const walked = await until('authoritative player moves through keyboard', () => {
    const p = client.player();
    return p?.life === start.life && distance(p, start) > 1 && p;
  });
  await page.keyboard.up(choice.key.slice(-1).toLowerCase());
  await page.keyboard.down('Space');
  const jumped = await until('upward trajectory from Space', () => client.player()?.y > walked.y + 0.45 && client.player());
  await page.keyboard.up('Space');
  const beforeShot = lastShotId(client);
  await page.mouse.down();
  const shot = await until('authoritative shot from mouse', () => shotSince(client, beforeShot));
  await page.mouse.up();
  return { look: aimed, groundMeters: distance(start, walked), jumpMeters: jumped.y - walked.y, shot, raf: await frames(client) };
}

function lastShotId(client) {
  return Math.max(0, ...client.snapshots.flatMap(s => (s.shots ?? []).map(shot => shot.id)));
}

function shotSince(client, id) {
  return client.last.shots.find(shot => shot.id > id && shot.player === client.id);
}

export async function controller(client) {
  const start = client.player();
  const { x, z } = movement(start);
  const beforeShot = lastShotId(client);
  await client.pad([x * 0.65, -z * 0.65, 0, 0], { 7: 1 });
  const shot = await until('controller R2 shoots', () => shotSince(client, beforeShot));
  const moved = await until('controller analog movement is authoritative', () => {
    const p = client.player();
    return p?.life === start.life && distance(start, p) > 1 && p;
  });
  const first = client.inputs.length;
  const yaw = client.inputs.at(-1).yaw;
  await client.pad([0, 0, -0.45, 0.34], { 0: 1 });
  const look = await until('controller right stick and A reach simulation', () => {
    const recent = client.inputs.slice(first);
    return recent.some(input => input.jump) && recent.find(input => Math.abs(input.yaw - yaw) > 0.12);
  });
  await client.pad();
  return { meters: distance(start, moved), shot, look };
}
