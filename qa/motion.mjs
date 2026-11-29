import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { readFile } from 'node:fs/promises';
import { arenaById } from '../shared/arena.js';
const arena = arenaById('dispatch');
import { Game } from '../server/game.js';
import { WEAPONS } from '../shared/weapons.js';
import { distance, until } from './browser.mjs';
import { score } from './presentation.mjs';
import { match, observeAudio, shoot } from './visual.mjs';

const viewport = { width: 960, height: 540 };

function observeBlink() {
  const events = [];
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (keyframes, options) {
    const animation = animate.call(this, keyframes, options);
    const part = ['upper', 'lower', 'shade'].find(name => this.classList.contains(`death-blink-${name}`));
    if (part) {
      const now = performance.now();
      const event = { part, timeMs: now, elapsed: null, durationMs: animation.effect.getTiming().duration,
        hp: document.querySelector('#health').textContent.trim(), deaths: document.querySelector('#deaths').textContent.trim(),
      };
      events.push(event);
      animation.finished.then(() => { event.elapsed = performance.now() - now; }, () => { event.canceled = true; });
    }
    return animation;
  };
  window.nativeBlinkEvents = () => events;
}

function tryDeadControls() {
  const Socket = window.WebSocket;
  const events = [];
  window.WebSocket = class extends Socket {
    constructor(...args) {
      super(...args);
      let id;
      let death;
      this.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (message.t === 'hello') id = message.id;
        const player = message.players?.find(p => p.id === id);
        if (!player) return;
        if (player.hp === 0 && !death) {
          death = { life: player.life, from: performance.now(), inputSeqs: [] };
          this.nativeDeadWindow = death;
          events.push(death);
          window.nativeQA.controller([0.5, -0.5, 0, 0], { 7: 1 });
        } else if (player.hp > 0 && death) {
          death.to = performance.now();
          death = undefined;
          this.nativeDeadWindow = undefined;
          window.nativeQA.controller([0, 0, 0, 0], {});
        }
      });
    }
    send(data) {
      if (this.nativeDeadWindow) {
        const packet = JSON.parse(data);
        if (packet.t === 'input') this.nativeDeadWindow.inputSeqs.push(packet.seq);
      }
      return super.send(data);
    }
  };
  window.nativeDeadControls = () => events;
}

const blinkEvents = client => client.page.evaluate(() => window.nativeBlinkEvents());

async function runBlink({ cuttableOrigin, client }) {
  const { origin, drop } = await cuttableOrigin(match('lance', Math.PI));
  const victim = await client(origin, 'blink-victim', viewport);
  const shooter = await client(origin, 'blink-shooter', viewport);
  await Promise.all([
    victim.page.addInitScript(observeBlink), victim.page.addInitScript(tryDeadControls),
    victim.page.addInitScript(observeAudio), shooter.page.addInitScript(observeBlink),
  ]);
  await victim.page.goto(origin);
  await victim.pad(undefined, { 9: 1 });
  await until('dying player joined', () => victim.player());
  await victim.pad();
  await shooter.go();
  await shooter.page.waitForFunction(() => Boolean(document.pointerLockElement));
  await until('both real peers see the victim', () => shooter.player(victim.id) && victim.player(shooter.id));
  const layer = victim.page.locator('.death-blink');
  assert.equal(await layer.getAttribute('aria-hidden'), 'true');
  assert.equal(await layer.evaluate(element => getComputedStyle(element).pointerEvents), 'none');
  const deaths = [];
  let priorId = 0;
  for (let i = 1; i <= 4; i++) {
    const reduced = i === 3;
    const hidden = i === 4;
    await victim.page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    const before = (await blinkEvents(victim)).length;
    const initial = victim.player();
    const shot = await shoot(shooter, victim, priorId);
    assert.equal(shot.kill, false);
    assert.equal(victim.player().life, initial.life);
    assert.equal(victim.player().hp, 100 - WEAPONS.lance.damage);
    await victim.page.waitForFunction(() => document.querySelector('#health').textContent.trim() === '32');
    assert.equal((await blinkEvents(victim)).length, before, 'nonlethal injury never blinks');
    await sleep(WEAPONS.lance.cooldown * 1000);
    if (hidden) await victim.page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const lethal = await shoot(shooter, victim, shot.id);
    priorId = lethal.id;
    assert.equal(lethal.kill, true);
    const deadSnapshot = await until('lethal shot leaves the old life dead for a server phase', () => victim.snapshots.find(s =>
      s.shots.some(event => event.id === lethal.id) && s.players.some(p => p.id === victim.id && p.life === initial.life && p.hp === 0)));
    const corpse = deadSnapshot.players.find(p => p.id === victim.id);
    assert.equal(corpse.deaths, i);
    assert.ok(corpse.respawnAt - deadSnapshot.tick >= 12 && corpse.respawnAt - deadSnapshot.tick <= 14);
    const respawn = await until('scheduled authoritative respawn', () => victim.snapshots.find(s => s.tick >= corpse.respawnAt &&
      s.players.some(p => p.id === victim.id && p.life !== initial.life && p.hp === 100 && p.respawnAt === 0)));
    assert.ok(respawn.tick - corpse.respawnAt <= 1);
    const deadSnapshots = victim.snapshots.filter(s => s.tick >= deadSnapshot.tick && s.tick < respawn.tick);
    for (const state of deadSnapshots) {
      const pose = state.players.find(p => p.id === victim.id);
      assert.equal(pose.hp, 0);
      assert.equal(pose.life, initial.life);
      assert.equal(pose.deaths, i);
      assert.equal(distance(pose, corpse), 0, 'dead pose ignores attempted movement');
      assert.equal(pose.y, corpse.y);
      assert.ok(!state.shots.some(event => event.player === victim.id), 'dead player cannot produce shots');
    }
    const held = await until('native simulated controller was held during actual dead phase', async () => {
      const phases = await victim.page.evaluate(() => window.nativeDeadControls());
      return phases.find(phase => phase.life === initial.life && phase.to);
    });
    assert.deepEqual(held.inputSeqs, [], 'no gameplay input packets during the dead phase');
    const localFire = await victim.page.evaluate(({ from, to }) => window.nativeAudioReceipt().filter(
      event => event.timeMs >= from && event.timeMs < to && event.asset?.includes('/stitch-')), held);
    assert.deepEqual(localFire, [], 'no predicted local shot sound during the authoritative dead phase');
    await Promise.all([score(shooter.page, i, 0), score(victim.page, 0, i)]);
    if (hidden) await victim.page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const lids = duration => [['upper', duration], ['lower', duration]];
    const expected = hidden ? [] : reduced ? [['shade', 0], ['shade', 70]]
      : [...lids(130), ...lids(92)];
    const observed = await until('real WAAPI blink starts and completes in victim only', async () => {
      const events = (await blinkEvents(victim)).slice(before);
      return events.length >= expected.length && events.every(event => event.elapsed !== null || event.canceled) && events;
    });
    assert.deepEqual(observed.map(event => [event.part, event.durationMs]), expected);
    if (!hidden) {
      const reopen = observed.at(-1);
      assert.ok(reopen.timeMs >= held.to, 'view does not reopen before authoritative respawn');
      assert.ok(reopen.elapsed !== null && reopen.elapsed < 600, 'view reopens within bounded renderer time');
    }
    assert.deepEqual(await blinkEvents(shooter), [], 'non-dying peer never blinks');
    const beforeNeutral = victim.inputs.at(-1).seq;
    await victim.pad();
    const neutral = await until('fresh life polls neutral gamepad', () => {
      const input = victim.inputs.at(-1);
      return input.seq > beforeNeutral && input.life === victim.player().life && input;
    });
    await victim.pad([0, 0, 0.38, 0]);
    const aimed = await until('new controller aim is sent on fresh life', () => {
      const input = victim.inputs.at(-1);
      const delta = Math.abs(Math.atan2(Math.sin(input.yaw - neutral.yaw), Math.cos(input.yaw - neutral.yaw)));
      return input.seq > neutral.seq && input.life === neutral.life && delta > 0.035 && input;
    });
    await victim.pad();
    const resumed = await until('server acknowledges actual fresh-life input', () => {
      const pose = victim.player();
      return pose.life === aimed.life && pose.ack >= aimed.seq && pose.hp === 100 && pose;
    });
    if (hidden) assert.equal((await blinkEvents(victim)).length, before, 'hidden death never replays after resuming');
    deaths.push({ reduced, visibilityOverride: hidden, newLife: resumed.life, deathCount: resumed.deaths,
      lethalTick: deadSnapshot.tick, respawnTick: respawn.tick, deadSnapshots: deadSnapshots.length, held, observed });
    await sleep(WEAPONS.lance.cooldown * 1000);
  }
  const beforeCut = (await blinkEvents(victim)).length;
  const id = victim.id;
  drop(id);
  await until('victim genuinely rejoins after TCP cut', () => victim.id !== id && victim.player());
  await score(victim.page, 0, 0);
  assert.equal((await blinkEvents(victim)).length, beforeCut, 'disconnect and new player entry never blink');
  await Promise.all([victim, shooter].map(c => c.context.close()));
  return { deaths, oldId: id, rejoined: victim.id };
}

async function weaponPixels(page, file) {
  return page.evaluate(async encoded => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${encoded}`)).blob());
    const canvas = new OffscreenCanvas(image.width, image.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const x = Math.floor(image.width * 0.58), y = Math.floor(image.height * 0.64);
    const { width, height, data } = ctx.getImageData(x, y, Math.floor(image.width * 0.20), Math.floor(image.height * 0.20));
    let sumX = 0, sumY = 0, pixels = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (r < 155 || r - g < 52 || g - b < 22) continue;
      const index = i / 4;
      sumX += index % width;
      sumY += Math.floor(index / width);
      pixels++;
    }
    return { x: x + sumX / pixels, y: y + sumY / pixels, pixels };
  }, (await readFile(file)).toString('base64'));
}

function observeViewgun() {
  let phase = 'idle';
  const frames = [];
  const devtools = window.__THREE_DEVTOOLS__ = new EventTarget();
  devtools.addEventListener('observe', ({ detail: renderer }) => {
    if (!renderer.isWebGLRenderer) return;
    const render = renderer.render;
    renderer.render = function (scene, camera) {
      const result = render.call(this, scene, camera);
      const gun = camera.children.find(object => object.userData.foreground && object.visible);
      if (gun) frames.push({ phase, time: performance.now(), gun: [...gun.position.toArray(), gun.rotation.z] });
      return result;
    };
  });
  window.nativeViewgunPhase = name => { phase = name; };
  window.nativeViewgunFrames = () => frames;
}

async function runBob({ createOrigin, client, capture }, reduced) {
  const origin = await createOrigin(new Game({ bots: 0, arena: { ...arena,
    spawns: [{ x: -2, y: 0, z: -5.5, yaw: 0 }], pads: [],
  } }));
  const c = await client(origin, reduced ? 'bob-reduced' : 'bob-normal', viewport);
  await c.page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
  await c.page.addInitScript(observeViewgun);
  await c.go();
  const phases = [];
  const setPhase = name => c.page.evaluate(name => window.nativeViewgunPhase(name), name);
  const drawn = name => until(`${name} actual gun rendered`, () =>
    c.page.evaluate(name => window.nativeViewgunFrames().some(frame => frame.phase === name), name));
  async function mark(name) {
    const phase = { name, timeMs: await c.page.evaluate(() => performance.now()), pose: c.player() };
    phase.file = await capture(c, `${c.name}-${name}`);
    phases.push(phase);
  }
  await drawn('idle');
  await mark('idle');
  const original = c.player();
  await setPhase('forward');
  await c.page.keyboard.down('w');
  await until('forward input advances before striking wall', () => c.player().z < original.z - 0.65);
  await mark('forward');
  await until('forward reaches north wall', () => c.player().z <= -15.54);
  await sleep(420);
  const wall = c.player();
  await setPhase('wall');
  await drawn('wall');
  await mark('wall');
  assert.ok(Math.abs(c.player().z - wall.z) < 0.04, 'holding forward against wall makes no ground progress');
  await c.page.keyboard.up('w');
  await setPhase('strafe');
  await c.page.keyboard.down('d');
  await until('lateral input strafes along wall', () => c.player().x > wall.x + 0.65);
  await mark('strafe');
  await c.page.keyboard.up('d');
  await sleep(420);
  const stopped = c.player();
  await setPhase('stop');
  await drawn('stop');
  await mark('stop');
  assert.ok(distance(c.player(), stopped) < 0.04);
  assert.ok(c.snapshots.every(snapshot => !snapshot.shots.length), 'no recoil contaminates gun bob sample');
  assert.ok(phases.every(({ pose }) => Math.abs(pose.yaw) < 0.001 && Math.abs(pose.pitch) < 0.001));
  for (const phase of phases) phase.gunPixels = await weaponPixels(c.page, phase.file);
  const initialGun = phases[0].gunPixels;
  for (const phase of phases) {
    const pixel = phase.gunPixels;
    assert.ok(pixel.pixels > 150, 'recognizable viewgun casing in real compositor capture');
    phase.gunOffsetPx = Math.hypot(pixel.x - initialGun.x, pixel.y - initialGun.y);
  }
  const draws = await c.page.evaluate(() => window.nativeViewgunFrames());
  const originGun = draws.filter(frame => frame.phase === 'idle').at(-1).gun;
  const rendered = {};
  for (const { name } of phases) {
    const samples = draws.filter(frame => frame.phase === name);
    assert.ok(samples.length > 0, `${name} captured actual render frames`);
    const peakMeters = Math.max(...samples.map(sample => Math.hypot(sample.gun[0] - originGun[0], sample.gun[1] - originGun[1])));
    rendered[name] = { samples: samples.length, peakMeters };
    if (reduced || name === 'wall' || name === 'stop') {
      assert.ok(peakMeters < 0.003, `${name} stays at rendered viewgun resting anchor: ${peakMeters} m`);
    }
  }
  if (!reduced) assert.ok(Math.max(rendered.forward.peakMeters, rendered.strafe.peakMeters) > 0.003,
    'ordinary collision-resolved movement offsets the viewgun in actual rendered frames');
  await c.context.close();
  return { reduced, phases, rendered };
}

export async function runMotion(harness) {
  const normal = await runBob(harness, false);
  const reduced = await runBob(harness, true);
  const blink = process.env.QA_BOB_ONLY ? undefined : await runBlink(harness);
  return { normal, reduced, blink };
}
