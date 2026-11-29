import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { move, DT } from '../shared/motion.js';
import { distance, frames, startTouch, until } from './browser.mjs';

function movement(player) {
  const choices = [['KeyW', 0, 1], ['KeyA', -1, 0], ['KeyS', 0, -1], ['KeyD', 1, 0]];
  const yaw = player.yaw;
  return choices.map(([key, x, z]) => {
    let pose = player;
    for (let i = 0; i < 24; i++) pose = move(pose, { yaw, pitch: 0, x, z, jump: false }, DT);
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
      stick: rect('#stick'), fire: rect('#fire'), jump: rect('#jump') };
  });
  const { viewport, canvas, crosshair } = geometry;
  assert.deepEqual(canvas, viewport, 'canvas covers viewport');
  assert.ok(Math.abs(crosshair.x + crosshair.width / 2 - viewport.width / 2) < 2, 'crosshair centered horizontally');
  assert.ok(Math.abs(crosshair.y + crosshair.height / 2 - viewport.height / 2) < 2, 'crosshair centered vertically');
  const names = ['health', 'score', 'weapon', ...(mobile ? ['stick', 'fire', 'jump'] : [])];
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
  const yaw = client.inputs.at(-1).yaw;
  await client.pad([0, 0, -0.45, 0.34], { 0: 1 });
  const look = await until('controller right stick and A reach simulation', () => {
    const input = client.inputs.at(-1);
    return Math.abs(input.yaw - yaw) > 0.12 && input.jump && input;
  });
  await client.pad();
  return { meters: distance(start, moved), shot, look };
}

export async function mobile(client, capture) {
  const { page } = client;
  const touch = startTouch(client);
  const geometry = await layout(page, true);
  const center = rect => [rect.x + rect.width / 2, rect.y + rect.height / 2];
  const [sx, sy] = center(geometry.stick);
  const [fx, fy] = center(geometry.fire);
  const start = client.player();
  const yaw = client.inputs.at(-1).yaw;
  const { x, z } = movement(start);
  await touch('touchStart', 1, sx, sy);
  await touch('touchMove', 1, sx + x * 32, sy - z * 32);
  const walked = await until('authoritative mobile stick move', () => {
    const p = client.player();
    return p?.life === start.life && distance(start, p) > 0.75 && p;
  });
  const beforeShot = lastShotId(client);
  await touch('touchStart', 2, fx, fy);
  const shot = await until('multitouch fire while stick active', () => shotSince(client, beforeShot));
  assert.ok(client.inputs.some(command => command.fire && Math.hypot(command.x, command.z) > 0.25), 'stick and touch fire remain active together');
  await touch('touchEnd');
  const { viewport } = geometry;
  await touch('touchStart', 3, viewport.width * 0.72, viewport.height * 0.33);
  await touch('touchMove', 3, viewport.width * 0.72 + 54, viewport.height * 0.33 + 19);
  const look = await until('touch look changes yaw and pitch', () => {
    const input = client.inputs.at(-1);
    return Math.abs(input.yaw - yaw) > 0.2 && Math.abs(input.pitch) > 0.05 && input;
  });
  await touch('touchEnd', 3);
  await touch('touchStart', 4, ...center(geometry.jump));
  await until('touch jump arrives', () => client.inputs.at(-1).jump);
  await touch('touchEnd', 4);
  await capture(client, 'mobile-portrait');
  const raf = await frames(client);
  await page.setViewportSize({ width: 640, height: 360 });
  await page.waitForFunction(() => document.querySelector('canvas').width === innerWidth);
  const landscape = await layout(page, true);
  const [lx, ly] = center(landscape.stick);
  const landscapeBefore = client.player();
  const direction = movement(landscapeBefore);
  await touch('touchStart', 5, lx, ly);
  await touch('touchMove', 5, lx + direction.x * 32, ly - direction.z * 32);
  const landscapeAfter = await until('landscape stick moves same life', () => {
    const p = client.player();
    return p?.life === landscapeBefore.life && distance(landscapeBefore, p) > 0.75 && p;
  });
  await touch('touchEnd');
  await capture(client, 'mobile-landscape');
  const landscapeRaf = await frames(client);
  return { meters: distance(start, walked), shot, look, landscapeMeters: distance(landscapeBefore, landscapeAfter), raf, landscapeRaf };
}
