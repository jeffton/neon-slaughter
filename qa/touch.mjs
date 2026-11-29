import assert from 'node:assert/strict';
import { DT } from '../shared/motion.js';
import { STARTER, WEAPONS } from '../shared/weapons.js';
import { distance, frames, startTouch, until } from './browser.mjs';
import { layout, movement } from './controls.mjs';

const settleTicks = Math.ceil(WEAPONS[STARTER].cooldown / DT) + 2;
const center = rect => [rect.x + rect.width / 2, rect.y + rect.height / 2];
const aimDelta = (a, b) => Math.hypot(Math.atan2(Math.sin(a.yaw - b.yaw), Math.cos(a.yaw - b.yaw)), a.pitch - b.pitch);

async function canvasPoint(page, widthFraction, heightFraction) {
  const point = await page.evaluate(([x, y]) => [Math.round(innerWidth * x), Math.round(innerHeight * y)],
    [widthFraction, heightFraction]);
  assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, point), 'CANVAS', 'touch starts on gameplay canvas');
  return point;
}

function observe(client) {
  const inputIndex = client.inputs.length;
  const snapshotIndex = client.snapshots.length;
  const previousShots = new Set(client.last.shots.map(s => s.id));
  return async label => {
    const tick = client.last.tick;
    const seq = client.inputs.at(-1).seq;
    await until(`${label}: subsequent browser input reaches server after cooldown`, () =>
      client.last.tick >= tick + settleTicks && client.player().ack > seq);
    return {
      inputs: client.inputs.slice(inputIndex),
      shots: [...new Map(client.snapshots.slice(snapshotIndex).flatMap(s => s.shots)
        .filter(s => s.player === client.id && !previousShots.has(s.id)).map(s => [s.id, s])).values()],
    };
  };
}

function fireInputs({ inputs }) {
  return inputs.filter(i => i.fire || i.firePressed);
}

function noShot(trace, label) {
  assert.deepEqual(fireInputs(trace), [], `${label}: no input fires`);
  assert.deepEqual(trace.shots, [], `${label}: no authoritative shot`);
}

async function centeredTap(client, touch, point, victim) {
  const before = client.inputs.at(-1);
  const hp = client.player(victim.id).hp;
  const resolve = observe(client);
  await touch('touchStart', 1, ...point);
  noShot(await resolve('finger still down'), 'touchdown');
  await touch('touchEnd', 1);
  const trace = await resolve('released tap');
  const commands = fireInputs(trace);
  assert.equal(commands.length, 1, 'tap sends one fire command');
  assert.equal(trace.shots.length, 1, 'tap creates one authoritative shot');
  const [shot] = trace.shots;
  assert.ok(aimDelta(before, commands[0]) < 0.0001, 'screen tap does not change the current aim');
  assert.ok(aimDelta(before, client.inputs.at(-1)) < 0.0001, 'camera stays aimed after tap');
  assert.equal(shot.hit, victim.id, 'tap hits the player under the crosshair, not the tapped point');
  assert.equal(client.player(victim.id).hp, hp - WEAPONS[STARTER].damage);
  await until('victim sees exact damage for this hit', () => victim.player().hp === hp - WEAPONS[STARTER].damage);
  return { point, aim: { yaw: before.yaw, pitch: before.pitch }, shot, victimHp: hp - WEAPONS[STARTER].damage };
}

export async function touchCombat(client, victim, capture) {
  const { page } = client;
  await page.bringToFront();
  const touch = startTouch(client);
  await until('both touch fixture players settle on the lane', () => client.player()?.grounded &&
    client.player(victim.id)?.grounded && client.player().ack > 4);
  assert.equal(client.player().weapon, STARTER);
  assert.ok(distance(client.player(), client.player(victim.id)) > 3);
  assert.ok(Math.abs(client.player().x - client.player(victim.id).x) < 0.01, 'target centered in spawn lane');
  const proof = {};
  for (const [name, size] of [ ['portrait', { width: 390, height: 640 }], ['landscape', { width: 640, height: 360 }] ]) {
    await page.setViewportSize(size);
    await page.waitForFunction(() => document.querySelector('canvas').width === innerWidth);
    await layout(page, true);
    const left = await centeredTap(client, touch, await canvasPoint(page, 0.2, 0.38), victim);
    const right = await centeredTap(client, touch, await canvasPoint(page, 0.8, 0.38), victim);
    proof[name] = { ...size, left, right, screenshot: await capture(client, `touch-center-hit-${name}`) };
  }
  return proof;
}

async function dragAndMultitouch(client, touch, geometry) {
  const { page } = client;
  const [sx, sy] = center(geometry.stick);
  const [lx, ly] = await canvasPoint(page, 0.21, 0.34);
  const [rx, ry] = await canvasPoint(page, 0.68, 0.32);
  const leftDrag = observe(client);
  await touch('touchStart', 1, lx, ly);
  await touch('touchMove', 1, lx + 52, ly + 23);
  await touch('touchEnd', 1);
  noShot(await leftDrag('left canvas drag'), 'left drag');

  const stick = observe(client);
  const start = client.player();
  const { x, z } = movement(start);
  await touch('touchStart', 1, sx, sy);
  await touch('touchMove', 1, sx + x * 32, sy - z * 32);
  const walked = await until('authoritative mobile stick move', () => {
    const p = client.player();
    return p.life === start.life && distance(start, p) > 0.75 && p;
  });
  noShot(await stick('stick moving'), 'stick alone');

  const rightDrag = observe(client);
  const before = client.inputs.at(-1);
  await touch('touchStart', 2, rx, ry);
  await touch('touchMove', 2, rx + 54, ry + 24);
  const look = await until('right canvas drag changes both angles without taking the stick', () => {
    const i = client.inputs.at(-1);
    return Math.hypot(i.x, i.z) > 0.25 && aimDelta(i, before) > 0.2 && Math.abs(i.pitch - before.pitch) > 0.07 && i;
  });
  noShot(await rightDrag('right drag on second finger'), 'right drag');

  const multi = observe(client);
  await touch('touchStart', 3, lx, ly);
  await touch('touchEnd', 3);
  const fired = await multi('third finger tap');
  const [command] = fireInputs(fired);
  assert.equal(fireInputs(fired).length, 1);
  assert.equal(fired.shots.length, 1);
  assert.ok(aimDelta(look, command) < 0.0001 && Math.hypot(command.x, command.z) > 0.25,
    'third finger fires at current aim while movement remains active');
  const dragAgain = observe(client);
  await touch('touchMove', 2, rx + 79, ry + 32);
  const continued = await until('same look contact can continue after the tap', () => {
    const i = client.inputs.at(-1);
    return Math.hypot(i.x, i.z) > 0.25 && aimDelta(i, look) > 0.09 && i;
  });
  await touch('touchEnd', 2);
  await touch('touchEnd', 1);
  noShot(await dragAgain('ending remaining contacts'), 'ending drag and stick');
  assert.equal(Math.hypot(client.inputs.at(-1).x, client.inputs.at(-1).z), 0);
  return { meters: distance(start, walked), look, continued, shot: fired.shots[0] };
}

async function interruptedTaps(client, touch) {
  const { page } = client;
  const point = await canvasPoint(page, 0.72, 0.3);
  const cancelled = observe(client);
  await touch('touchStart', 1, ...point);
  await touch('touchCancel');
  noShot(await cancelled('native touchCancel'), 'cancelled contact');

  const blurred = observe(client);
  await touch('touchStart', 2, ...point);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await touch('touchEnd', 2);
  noShot(await blurred('blur then release'), 'contact interrupted by blur');

  await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    canvas.addEventListener('pointerdown', event => {
      window.qaPointer = event.pointerId;
      window.qaPointerCaptured = window.qaPointerLost = false;
      canvas.addEventListener('gotpointercapture', () => { window.qaPointerCaptured = true; }, { once: true });
      canvas.addEventListener('lostpointercapture', () => { window.qaPointerLost = true; }, { once: true });
    }, { once: true });
  });
  const lost = observe(client);
  await touch('touchStart', 3, ...point);
  await touch('touchMove', 3, point[0] + 1, point[1]);
  await page.waitForFunction(() => window.qaPointerCaptured);
  assert.equal(await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    if (!canvas.hasPointerCapture(window.qaPointer)) return false;
    canvas.releasePointerCapture(window.qaPointer);
    return true;
  }), true, 'capture existed before being explicitly lost');
  await touch('touchMove', 3, point[0] + 2, point[1]);
  await page.waitForFunction(() => window.qaPointerLost);
  await touch('touchEnd', 3);
  noShot(await lost('capture lost before finger release'), 'contact interrupted by capture loss');

  const recovered = observe(client);
  await touch('touchStart', 4, ...point);
  await touch('touchEnd', 4);
  const trace = await recovered('new contact after interruptions');
  assert.equal(trace.shots.length, 1, 'fresh contact can shoot after cancellations');
  return { touchCancel: true, blur: true, lostCapture: true, recoveredShot: trace.shots[0] };
}

export async function mobile(client, capture) {
  const { page } = client;
  const touch = startTouch(client);
  const portrait = await layout(page, true);
  const gestures = await dragAndMultitouch(client, touch, portrait);
  const interruptions = await interruptedTaps(client, touch);
  const jump = observe(client);
  await touch('touchStart', 1, ...center(portrait.jump));
  await until('jump button sends jump', () => client.inputs.at(-1).jump);
  await touch('touchEnd', 1);
  noShot(await jump('jump button'), 'jump button');
  await capture(client, 'mobile-portrait');
  const raf = await frames(client);
  await page.setViewportSize({ width: 640, height: 360 });
  await page.waitForFunction(() => document.querySelector('canvas').width === innerWidth);
  const landscape = await layout(page, true);
  const stick = observe(client);
  const [sx, sy] = center(landscape.stick);
  const start = client.player();
  const { x, z } = movement(start);
  await touch('touchStart', 1, sx, sy);
  await touch('touchMove', 1, sx + 32 * x, sy - 32 * z);
  const walked = await until('same life moves with landscape stick', () => {
    const p = client.player();
    return p.life === start.life && distance(start, p) > 0.75 && p;
  });
  await touch('touchEnd', 1);
  noShot(await stick('landscape stick'), 'landscape stick');
  await capture(client, 'mobile-landscape');
  return { gestures, interruptions, landscapeMeters: distance(start, walked), raf, landscapeRaf: await frames(client) };
}
