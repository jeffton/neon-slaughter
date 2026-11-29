import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { arenaById } from '../shared/arena.js';
const arena = arenaById('dispatch');
import { Game } from '../server/game.js';
import { WEAPONS } from '../shared/weapons.js';
import { until } from './browser.mjs';
import { menuPresentation, presentation, score } from './presentation.mjs';

const desktop = { width: 960, height: 540 };
const portrait = { width: 390, height: 640 };

export function observeAudio() {
  const played = [];
  const decoded = new WeakSet();
  const bytesFrom = new WeakMap();
  const assets = new WeakMap();
  const scan = source => {
    const signal = source.buffer?.getChannelData(0);
    let peak = 0;
    if (signal) for (let i = 0; i < signal.length; i++) peak = Math.max(peak, Math.abs(signal[i]));
    played.push({ timeMs: performance.now(), duration: source.buffer?.duration, peak,
      decoded: decoded.has(source.buffer), asset: assets.get(source.buffer), context: source.context.state });
  };
  const arrayBuffer = Response.prototype.arrayBuffer;
  Response.prototype.arrayBuffer = async function () {
    const bytes = await arrayBuffer.call(this);
    if (this.url) bytesFrom.set(bytes, new URL(this.url).pathname);
    return bytes;
  };
  const decodeAudioData = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = function (data, success, fail) {
    const asset = bytesFrom.get(data);
    const tag = buffer => { decoded.add(buffer); assets.set(buffer, asset); return buffer; };
    return decodeAudioData.call(this, data, success && (buffer => success(tag(buffer))), fail).then(tag);
  };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args) {
    const result = start.apply(this, args);
    scan(this);
    return result;
  };
  window.nativeAudioReceipt = () => played;
}

function observeWounds() {
  const frames = [];
  let previous;
  const observer = new MutationObserver(() => {
    const hp = Number(document.querySelector('#health')?.textContent);
    if (hp === previous || !Number.isFinite(hp)) return;
    previous = hp;
    const canvas = document.querySelector('.damage-ink');
    if (!canvas) return;
    const { width, height } = canvas;
    const rgba = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    let alpha = 0, weightedX = 0, weightedY = 0, centerPeak = 0, coveredPixels = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const a = rgba[(y * width + x) * 4 + 3];
      if (!a) continue;
      alpha += a;
      weightedX += x * a;
      weightedY += y * a;
      coveredPixels++;
      if (x > width * 0.38 && x < width * 0.62 && y > height * 0.36 && y < height * 0.64) {
        centerPeak = Math.max(centerPeak, a);
      }
    }
    frames.push({ hp, timeMs: performance.now(), alpha,
      x: alpha ? weightedX / (alpha * width) : null, y: alpha ? weightedY / (alpha * height) : null,
      centerPeak, fraction: coveredPixels / (width * height) });
  });
  addEventListener('DOMContentLoaded', () => {
    observer.observe(document.querySelector('#health'), { childList: true, subtree: true, characterData: true });
  });
  window.nativeWoundReceipt = () => frames;
}

export function match(weapon, victimYaw = Math.PI, bots = 0, range = 5.5) {
  const spawns = [
    { x: -2, y: 0, z: 8 - range, yaw: victimYaw },
    { x: -2, y: 0, z: 8, yaw: 0 },
  ];
  class VisualFixture extends Game {
    join(id) {
      super.join(id);
      if (this.inputs.size === 2) this.players.get(id).weapon = weapon;
    }
  }
  return new VisualFixture({ bots, arena: { ...arena, spawns, pads: [] } });
}

const health = (page, n) => page.waitForFunction(number => Number(document.querySelector('#health').textContent.trim()) === number, n);
const readAudio = c => c.page.evaluate(() => window.nativeAudioReceipt());
const hasCue = (events, cue) => events.some(source => source.decoded && source.asset?.includes(`/${cue}-`) &&
  source.peak > 0.001 && source.context === 'running');

async function viewEvidence({ createOrigin, client, capture }) {
  const origin = await createOrigin(match('stitch', Math.PI, 1));
  const a = await client(origin, 'visual-solo', desktop);
  const b = await client(origin, 'visual-mobile-menu', portrait, true);
  for (const c of [a, b]) {
    await c.page.goto(origin);
    await menuPresentation(c.page);
  }
  await capture(a, 'menu-desktop');
  await capture(b, 'menu-mobile');
  const title = await a.page.title();
  assert.equal(a.joins.length + b.joins.length, 0);
  await a.go();
  const bot = await until('solo bot appears in the authoritative match', () => a.last.players.find(p => p.bot));
  await a.page.waitForFunction(() => Number(document.querySelector('#health').textContent) > 0);
  await capture(a, 'floor-bot');
  await a.context.close();
  await b.context.close();
  return { title, bot: bot.id };
}

export async function shoot(a, b, priorId) {
  const ack = a.player().ack;
  const previous = b.player();
  await a.page.mouse.down();
  await a.page.mouse.up();
  const shot = await until('real fire command produces a shot against another browser', () => {
    for (const snapshot of a.snapshots) {
      const impacts = snapshot.shots.filter(s => s.id > priorId && s.player === a.id && s.hit === b.id);
      if (impacts.length) return impacts.find(s => s.kill) ?? impacts[0];
    }
  });
  await until('second player receives authoritative damage or respawn', () => {
    const next = b.player();
    return next.hp < previous.hp || next.life !== previous.life;
  });
  await until('shooter command applied', () => a.player().ack > ack);
  return shot;
}

async function duel({ createOrigin, client, capture }, { weapon, turn, mobile = false, range = 5.5 }) {
  const key = `${weapon}-${turn}${range < 5 ? '-close' : ''}`;
  const muzzleOnly = Boolean(process.env.QA_WEAPON_POSES);
  const origin = await createOrigin(match(weapon, Math.PI + (muzzleOnly ? 0 : turn === 'left' ? 0.64 : -0.64), 0, range));
  const a = await client(origin, `${key}-shooter`, desktop);
  const b = await client(origin, `${key}-victim`, mobile ? portrait : desktop, mobile);
  if (!muzzleOnly) {
    await Promise.all([a, b].flatMap(c => [c.page.addInitScript(observeAudio), c.page.addInitScript(observeWounds)]));
  }
  await b.page.goto(origin);
  if (mobile) await b.page.locator('#start').tap();
  else await b.pad(undefined, { 9: 1 });
  await until('victim entered first', () => b.player());
  if (!mobile) await b.pad();
  await a.go();
  await a.page.waitForFunction(() => document.pointerLockElement === document.querySelector('canvas'));
  await until('both browsers see each other', () => a.player(b.id) && b.player(a.id));
  await a.page.waitForFunction(expected => document.querySelector('#weapon').textContent.trim().toLowerCase() === expected, weapon);
  const before = b.player();
  await capture(a, `${key}-third-before`);
  await capture(b, `${key}-first-before`);
  if (muzzleOnly) {
    await a.context.close();
    await b.context.close();
    return { weapon, range, mobile };
  }
  let shot = await shoot(a, b, 0);
  const injured = b.player();
  assert.equal(injured.life, before.life, `${key} first hit must leave victim alive for the capture`);
  assert.ok(injured.hp < 100);
  await Promise.all([capture(a, `${key}-third-hit`), capture(b, `${key}-first-hit`)]);
  await health(b.page, injured.hp);
  const initialShot = shot;
  const initialSnapshot = a.snapshots.find(s => s.shots.some(event => event.id === initialShot.id));
  const firstBurst = initialSnapshot.shots.filter(event => event.player === a.id);
  if (weapon === 'fan') {
    assert.equal(firstBurst.length, WEAPONS.fan.spread.length);
    assert.ok(firstBurst.every((event, i) => event.id === firstBurst[0].id + i &&
      event.x === initialShot.x && event.y === initialShot.y && event.z === initialShot.z), 'one trigger submits one contiguous shared-origin FAN burst');
  }
  let flightFrames = 0;
  if (weapon === 'orb') {
    const beforeImpact = a.snapshots.filter(s => s.tick <= initialSnapshot.tick);
    flightFrames = beforeImpact.filter(s => s.projectiles.some(orb => orb.player === a.id)).length;
    assert.ok(flightFrames > 0, 'ORB actually exists in flight before it hits');
    const segment = s => Math.hypot(s.endX - s.x, s.endY - s.y, s.endZ - s.z);
    assert.ok(beforeImpact.some(s => s.shots.some(event => event.player === a.id && segment(event) > 0.35)));
    assert.ok(segment(initialShot) < 0.03, 'ORB impact is separate from its launch event');
  }
  const wound = await b.page.evaluate(() => window.nativeWoundReceipt().find(frame => frame.alpha && frame.hp > 0 && frame.hp < 100));
  const shooterWound = await a.page.evaluate(() => window.nativeWoundReceipt().some(frame => frame.alpha));
  const issues = [];
  const check = (value, message) => { if (!value) issues.push(`${key}: ${message}`); };
  const audioBeforeRespawn = await readAudio(a);
  if (presentation.separateScore) {
    check(hasCue(audioBeforeRespawn, 'hit'), 'shooter starts the isolated nonlethal hit cue');
    check(wound, 'victim ink is visible on the actual pre-respawn HUD frame');
    if (wound) {
      check((wound.x > 0.5) === (turn === 'left'), 'ink side tracks attacker as victim looks left and right');
      check(wound.centerPeak === 0, 'wound cannot cover reticle region');
      check(wound.fraction < 0.28, 'wound stays local even on a pellet volley');
    }
    check(!shooterWound, 'attacker does not get self-wound ink for target damage');
  }
  for (let count = 1; count < 7 && !shot.kill && b.player().life === before.life && b.player().hp > 0; count++) {
    await sleep(WEAPONS[weapon].cooldown * 1000);
    shot = await shoot(a, b, Math.max(...a.last.shots.map(s => s.id), shot.id));
  }
  await until('duel ends with an authoritative lethal hit', () => a.snapshots.some(snapshot =>
    snapshot.shots.some(event => event.kill && event.player === a.id && event.hit === b.id)));
  const respawn = await until('victim respawns with full health', () => b.snapshots.find(snapshot =>
    snapshot.tick > initialSnapshot.tick && snapshot.players.some(p => p.id === b.id && p.life !== before.life && p.hp === 100)));
  assert.equal(respawn.players.find(p => p.id === b.id).deaths, 1);
  await Promise.all([score(a.page, 1, 0), score(b.page, 0, 1)]);
  await Promise.all([capture(a, `${key}-third-frag`), capture(b, `${key}-first-respawn`)]);
  const spread = [...new Map(a.snapshots.flatMap(s => s.shots).filter(s => s.player === a.id).map(s => [s.id, s])).values()];
  assert.ok(spread.some(s => s.kill && s.hit === b.id), 'shooter socket observes a real frag event');
  const audio = { shooter: await readAudio(a), victim: await readAudio(b) };
  if (presentation.separateScore) {
    const firing = [weapon, 'exchange'];
    const cues = { shooter: [...firing, 'kill'], victim: [...firing, 'injury', 'death', 'respawn'] };
    for (const [role, expected] of Object.entries(cues)) for (const cue of expected) {
      check(hasCue(audio[role], cue), `${role} starts decoded, non-silent ${cue}`);
    }
  }
  await a.context.close();
  await b.context.close();
  return { weapon, turn, mobile, range, initialShot, priorHP: before.hp, injuredHP: injured.hp,
    firstLife: before.life, injuredLife: injured.life, victimYaw: before.yaw, projectiles: a.snapshots.flatMap(s => s.projectiles).length,
    receivedShotEvents: spread.length, firstBurst: firstBurst.length, flightFrames, wound, shooterWound, audioBeforeRespawn, audio, issues };
}

async function poseEvidence({ createOrigin, client, capture }) {
  const poses = [['front', Math.PI], ['front-mobile', Math.PI], ['side', Math.PI / 2], ['back', 0]];
  for (const [side, yaw] of poses) {
    const origin = await createOrigin(match('stitch', yaw, 0, 2));
    const isMobile = side === 'front-mobile';
    const a = await client(origin, 'pose-' + side, isMobile ? portrait : desktop, isMobile);
    const b = await client(origin, 'pose-target-' + side, desktop);
    await b.page.goto(origin);
    await b.pad(undefined, { 9: 1 });
    await until('posing remote client entered first', () => b.player());
    await b.pad();
    await a.go();
    await until('authoritative pose visible', () => a.player(b.id)?.ack > 1);
    const { x, z } = a.player();
    const target = a.player(b.id);
    assert.ok(Math.abs(Math.hypot(x - target.x, z - target.z) - 2) < 0.01, 'rig capture is two meters from target');
    await capture(a, 'rig-' + side + '-2m');
    await a.context.close();
    await b.context.close();
  }
  return poses.map(([side, yaw]) => ({ side, yaw, separation: 2 }));
}

export async function runVisuals(harness) {
  if (process.env.QA_VISUAL_POSES) {
    return { scenery: await viewEvidence(harness), poses: await poseEvidence(harness) };
  }
  const scenery = process.env.QA_WEAPON_POSES ? undefined : await viewEvidence(harness);
  const modes = process.env.QA_WEAPON_POSES
    ? Object.keys(WEAPONS).map(weapon => ({ weapon, turn: 'front', range: 2 }))
    : [
      { weapon: 'stitch', turn: 'left' }, { weapon: 'stitch', turn: 'right' },
      { weapon: 'stitch', turn: 'left', mobile: true, range: 2 },
      { weapon: 'fan', turn: 'left', mobile: true }, { weapon: 'lance', turn: 'right' },
      { weapon: 'orb', turn: 'left' },
    ];
  const duels = [];
  for (const mode of modes.filter(m => !process.env.QA_WEAPON || m.weapon === process.env.QA_WEAPON)) {
    console.log(`Native visual duel: ${mode.weapon} / ${mode.turn}`);
    duels.push(await duel(harness, mode));
  }
  assert.ok(duels.length > 0, 'at least one known weapon fixture selected');
  return { scenery, duels };
}
