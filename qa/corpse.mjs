import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import WebSocket from 'ws';
import { arenaById } from '../shared/arena.js';
const arena = arenaById('dispatch');
import { Game } from '../server/game.js';
import { botBrain } from '../server/bots.js';
import { EYE_HEIGHT } from '../shared/motion.js';
import { WEAPONS } from '../shared/weapons.js';
import { WEBSOCKET_PROTOCOL_VERSION } from '../shared/protocol.js';
import { until } from './browser.mjs';
import { shoot } from './visual.mjs';

const view = { width: 640, height: 360 };
const targetPose = { x: 0, y: 0, z: -6, yaw: Math.PI };
const attackPose = { x: 0, y: 0, z: 0, yaw: 0 };
const witnessPose = { x: 2, y: 0, z: -1.8, yaw: Math.atan2(2, 4.2) - 0.20, pitch: -0.18 };
const returnPose = { x: 2, y: 0, z: -7.8, yaw: Math.PI };

class CorpseMatch extends Game {
  count = 0;
  constructor(bot) {
    super({ bots: 0, arena: { ...arena, pads: [], spawns: [returnPose] } });
    this.bot = bot;
    this.roles = bot ? [attackPose, witnessPose] : [targetPose, witnessPose, attackPose];
  }
  join(id) {
    this.nextSpawn = this.roles[this.count++] ?? returnPose;
    super.join(id);
    const player = this.players.get(id);
    if (this.nextSpawn.pitch !== undefined) player.pitch = this.nextSpawn.pitch;
    if ((this.bot && this.count === 1) || (!this.bot && this.count === 3)) player.weapon = 'lance';
  }
  spawn(p) {
    const preferred = !p.life ? this.nextSpawn : returnPose;
    const previous = this.arena.spawns;
    this.arena.spawns = [preferred];
    super.spawn(p);
    this.arena.spawns = previous;
  }
  command(player) {
    const command = super.command(player);
    return player.bot ? { ...command, fire: false, firePressed: false } : command;
  }
  addLoader() {
    this.nextSpawn = targetPose;
    this.add('bot:0', true);
    this.players.get('bot:0').hp = WEAPONS.lance.damage;
    this.brains.set('bot:0', botBrain(0));
  }
}

async function wire(origin) {
  const socket = new WebSocket(`${origin.replace('http:', 'ws:')}/socket?v=${WEBSOCKET_PROTOCOL_VERSION}`, { origin });
  const c = { socket, states: [], seq: 0,
    get snapshots() { return this.states; },
    player(id = this.id) { return this.states.at(-1)?.players.find(p => p.id === id); },
    fire(target) {
      const me = this.player();
      const dx = me.x - target.x, dz = me.z - target.z;
      const yaw = Math.atan2(dx, dz);
      const pitch = Math.atan2(target.y + 0.95 - me.y - EYE_HEIGHT, Math.hypot(dx, dz));
      socket.send(JSON.stringify({ t: 'input', seq: ++this.seq, life: me.life, roomId: this.states.at(-1).roomId, arenaEpoch: this.states.at(-1).arenaEpoch, yaw, pitch,
        x: 0, z: 0, jump: false, fire: true, firePressed: false }));
    },
    stop() {
      const { life, yaw, pitch } = this.player();
      socket.send(JSON.stringify({ t: 'input', seq: ++this.seq, life, roomId: this.states.at(-1).roomId, arenaEpoch: this.states.at(-1).arenaEpoch, yaw, pitch,
        x: 0, z: 0, jump: false, fire: false, firePressed: false }));
    },
  };
  socket.on('message', raw => {
    const msg = JSON.parse(raw);
    if (msg.t === 'hello') c.id = msg.id;
    if (msg.t === 'state') c.states.push(msg);
  });
  await until('private wire-only actor looks at authoritative match', () => c.player());
  return c;
}

function observeRenderedCorpses() {
  const frames = [];
  const devtools = window.__THREE_DEVTOOLS__ = new EventTarget();
  devtools.addEventListener('observe', ({ detail: renderer }) => {
    if (!renderer.isWebGLRenderer) return;
    const render = renderer.render;
    renderer.render = function (scene, camera) {
      render.call(this, scene, camera);
      const bodies = scene.children.filter(root => root.visible && /^fallen-/.test(root.name)).map(root => {
        const opacity = [];
        const bones = [];
        root.traverse(object => {
          if (object.isMesh) opacity.push(object.material.opacity);
          if (object.isBone) bones.push(...object.matrixWorld.elements.slice(12, 15).map(n => +n.toFixed(3)));
        });
        return { name: root.name, opacity: Math.min(...opacity), bones };
      });
      frames.push({ time: performance.now(), bodies });
    };
  });
  window.nativeCorpseFrames = () => frames;
}

const corpseFrames = c => c.page.evaluate(() => window.nativeCorpseFrames());
async function joinWitness(c, origin, reduced) {
  await c.page.addInitScript(observeRenderedCorpses);
  await c.page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
  await c.page.goto(origin);
  await c.pad(undefined, { 9: 1 });
  await until('real rendered witness joins', () => c.player());
  await c.pad();
}

async function aftermath(c, id, life, label, capture, phaseObserver = c, after = 0) {
  const dead = await until(`${label} has actual old-life corpse state`, () => phaseObserver.snapshots.find(state =>
    state.players.some(p => p.id === id && p.life === life && p.hp === 0 && p.respawnAt > 0)));
  const body = dead.players.find(p => p.id === id);
  const kind = label.startsWith('loader') ? 'fallen-loader' : 'fallen-fighter';
  const drawn = await until(`${label} corpse enters the rendered scene`, async () =>
    (await corpseFrames(c)).find(frame => frame.time > after && frame.bodies.some(body => body.name === kind)));
  const fresh = await until(`${label} has real fresh avatar`, () => c.snapshots.find(state => state.tick >= body.respawnAt &&
    state.players.some(p => p.id === id && p.life !== life && p.hp === 100)));
  assert.ok(fresh.tick - body.respawnAt <= 1);
  const observed = await until(`${label} fade expires in the renderer`, async () => {
    const frames = (await corpseFrames(c)).filter(frame => frame.time >= drawn.time);
    return frames.length > 1 && !frames.at(-1).bodies.length && frames;
  });
  await capture(c, `${label}-clear`);
  const bodies = observed.flatMap(frame => frame.bodies).filter(part => part.name === kind);
  const reduced = label.includes('reduced');
  const fadeSampled = bodies.some(part => part.opacity > 0 && part.opacity < 0.98);
  const maxFrameGapMs = Math.max(...observed.slice(1).map((frame, i) => frame.time - observed[i].time));
  const missedReducedWindow = reduced && maxFrameGapMs >= 400;
  assert.ok(fadeSampled || missedReducedWindow,
    `${label} visible fading samples; ${JSON.stringify(observed.map(frame => [Math.round(frame.time - drawn.time), frame.bodies.map(part => part.opacity)]))}`);
  const actualPoses = new Set(bodies.map(part => part.bones.join(',')));
  assert.ok(bodies.some(part => part.bones.length > 3), `${label} skinned pose rendered`);
  assert.equal(actualPoses.size > 1, !reduced, `${label} collapse animation follows reduced motion preference`);
  return { deadTick: dead.tick, respawnAt: body.respawnAt, shownSpawnTick: fresh.tick, before: life,
    newLife: fresh.players.find(p => p.id === id).life, observedMs: observed.at(-1).time - drawn.time,
    renderedFrames: bodies.length, opacities: bodies.map(part => part.opacity), distinctPoses: actualPoses.size,
    fadeSampled, maxFrameGapMs };
}

async function runHuman({ createOrigin, client, capture }) {
  const tag = 'human';
  const origin = await createOrigin(new CorpseMatch(false));
  const victim = await wire(origin);
  const witness = await client(origin, `${tag}-witness`, view);
  await joinWitness(witness, origin, false);
  const shooter = await client(origin, `${tag}-attacker`, view);
  await shooter.page.addInitScript(observeRenderedCorpses);
  await shooter.go();
  await shooter.page.waitForFunction(() => Boolean(document.pointerLockElement));
  await until('attacker and spectator see healthy target', () => shooter.player(victim.id)?.hp === 100 && witness.player(victim.id)?.hp === 100);
  await capture(witness, `${tag}-witness-before`);
  await capture(shooter, `${tag}-attacker-before`);
  const before = victim.player().life;
  const first = await shoot(shooter, victim, 0);
  assert.equal(first.kill, false);
  await sleep(900);
  const proof = Promise.all([
    aftermath(witness, victim.id, before, `${tag}-witness`, capture, shooter),
    aftermath(shooter, victim.id, before, `${tag}-attacker`, capture),
  ]);
  void proof.catch(() => {});
  assert.equal((await shoot(shooter, victim, first.id)).kill, true);
  const pair = await proof;
  const previous = victim.id;
  const beforeDeparture = (await corpseFrames(witness)).length;
  await capture(witness, `${tag}-witness-live-return`);
  const closed = once(victim.socket, 'close');
  victim.socket.close();
  await closed;
  await until('connected live target leaves without a lethal state', () => !witness.player(previous));
  await capture(witness, `${tag}-witness-live-departure`);
  const rejoin = await wire(origin);
  assert.notEqual(rejoin.id, previous);
  await until('explicit new peer is fresh, alive and unscored', () => witness.player(rejoin.id)?.hp === 100 && witness.player(rejoin.id).deaths === 0);
  assert.ok((await corpseFrames(witness)).slice(beforeDeparture).every(frame => !frame.bodies.length),
    'live departure and new admission render no corpse');
  rejoin.socket.close();
  await Promise.all([witness, shooter].map(c => c.context.close()));
  return { pair, oldId: previous, rejoined: rejoin.id };
}

async function runLoader({ createOrigin, client, capture }) {
  const game = new CorpseMatch(true);
  const origin = await createOrigin(game);
  const gunner = await wire(origin);
  const witness = await client(origin, 'loader-witness', view);
  await joinWitness(witness, origin, false);
  const witnessLife = witness.player().life;
  game.addLoader();
  const id = 'bot:0';
  const bot = await until('real nav bot appears', () => witness.player(id));
  const beforeStanding = (await corpseFrames(witness)).length;
  await until('witness renders two standing loader frames', async () => (await corpseFrames(witness)).length >= beforeStanding + 2);
  const proof = aftermath(witness, id, bot.life, 'loader-witness', capture);
  void proof.catch(() => {});
  await until('ordinary LANCE commands kill moving bot', () => {
    if (witness.snapshots.some(s => s.players.some(p => p.id === id && p.life === bot.life && p.hp === 0))) return true;
    const target = gunner.player(id);
    if (target && gunner.player().hp > 0) gunner.fire(target);
  });
  gunner.stop();
  const timings = await proof;
  assert.equal(witness.player().life, witnessLife, 'loader witness stays at original viewpoint');
  const beforeDeparture = (await corpseFrames(witness)).length;
  assert.equal(witness.player(id).hp, 100);
  game.remove(id);
  await until('healthy loader leaves the roster', () => !witness.player(id));
  await capture(witness, 'loader-witness-live-departure');
  assert.ok((await corpseFrames(witness)).slice(beforeDeparture).every(frame => !frame.bodies.length),
    'live loader removal is not a death');
  gunner.socket.close();
  await witness.context.close();
  return timings;
}

async function wireKill(gunner, victim, life) {
  await until('wire lancer reaches authoritative lethal state', () => {
    if (gunner.states.some(state => state.players.some(p => p.id === victim.id && p.life === life && p.hp === 0))) return true;
    const target = gunner.player(victim.id);
    if (target?.life === life) gunner.fire(target);
  });
  gunner.stop();
}

async function runReduced({ createOrigin, client, capture }) {
  const origin = await createOrigin(new CorpseMatch(false));
  const victim = await wire(origin);
  const witness = await client(origin, 'human-reduced-witness', { width: 360, height: 204 });
  await joinWitness(witness, origin, true);
  const gunner = await wire(origin);
  const life = victim.player().life;
  const after = (await corpseFrames(witness)).at(-1).time;
  let droppedDead = 0;
  witness.skipSnapshot = snapshot => {
    const dead = snapshot.players.some(p => p.id === victim.id && p.life === life && p.hp === 0);
    if (dead) droppedDead++;
    return dead;
  };
  await capture(witness, 'human-reduced-witness-before');
  const proof = aftermath(witness, victim.id, life, 'human-reduced-witness', capture, gunner, after);
  void proof.catch(() => {});
  await wireKill(gunner, victim, life);
  const timings = await proof;
  assert.ok(droppedDead >= 5, 'real reduced witness skipped the authoritative dead interval');
  assert.ok(!witness.snapshots.some(state => state.players.some(p => p.id === victim.id && p.life === life && p.hp === 0)));
  await witness.context.close();
  victim.socket.close();
  gunner.socket.close();
  return { ...timings, droppedDead };
}

export async function runCorpse(harness) {
  if (process.env.QA_CORPSE_REDUCED_ONLY) return { reduced: await runReduced(harness) };
  return { human: await runHuman(harness), bot: await runLoader(harness), reduced: await runReduced(harness) };
}
