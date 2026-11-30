import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { build } from 'vite';
import { openClient, startTouch, until } from './browser.mjs';
import { installDrawProbe, measureDraws } from './arena-measure.mjs';

const [sourceArg, outputArg] = process.argv.slice(2);
assert.ok(outputArg, 'node qa/fighter-native.mjs SOURCE OUTPUT');
const [source, output] = [sourceArg, outputArg].map(path => resolve(path));
assert.ok(output !== source && !output.startsWith(`${source}/`), 'evidence must be outside the source checkout');
const fromSource = path => import(pathToFileURL(join(source, path)));
const [{ arenaById }, { Game }, { createArcServer }, { standable }] = await Promise.all([
  fromSource('shared/arena.js'), fromSource('server/game.js'), fromSource('server/main.js'), fromSource('shared/motion.js'),
]);
const roster = existsSync(join(source, 'client/fighter-models.js')) ? (await fromSource('shared/fighters.js')).FIGHTERS : [];
const arena = arenaById('dispatch');
const start = { x: 0, y: 0, z: -13, yaw: Math.PI, pitch: 0, grounded: true, vy: 0 };
const closeMotion = process.env.QA_FIGHTER_MOTION_CLOSE === '1';
const near = closeMotion
  ? { x: -2.95, y: 0, z: -11.65, yaw: Math.atan2(-2.95, 1.35), pitch: -0.22, grounded: true, vy: 0 }
  : { x: 3, y: 0, z: -10, yaw: Math.PI / 4, pitch: -0.13, grounded: true, vy: 0 };
const far = { ...near, x: 6, z: -7 };
const side = { ...near, x: -2.2, z: -13, yaw: -Math.PI / 2, pitch: -0.14 };
const rear = { ...side, z: -14.8, yaw: Math.atan2(-2.2, -1.8) };
for (const pose of [start, near, far, side, rear]) assert.ok(standable(pose, arena.boxes));

function addObserver() {
  return { name: 'qa-fighter-observer', transform(code, id) {
    if (id === join(source, 'client/fighter-models.js')) {
      const marker = 'return worker.scene;';
      assert.equal(code.split(marker).length, 2);
      return code.replace(marker, `
        const asset = new URL(art[name][0], location.href).pathname.split('/').at(-1);
        worker.scene.traverse(part => { if (part.isSkinnedMesh) part.userData.qaAsset = asset; });
        ${marker}`);
    }
    const marker = 'renderer.render(scene, camera);';
    if (id !== join(source, 'client/main.js')) return;
    assert.equal(code.split(marker).length, 2);
    return code.replace(marker, `${marker}
      const qa = window.fighterQA;
      const actor = qa?.on && avatars.get(qa.id);
      if (actor && state) {
        const pose = state.players.find(p => p.id === qa.id);
        let rig;
        let skinIndices = 0;
        const legs = [];
        actor.traverseVisible(part => {
          if (part.isSkinnedMesh) {
            skinIndices += part.geometry.index?.count ?? part.geometry.attributes.position.count;
            if (part.userData.qaAsset) rig = part.userData.qaAsset;
          }
          if (part.name === 'Body' || /^(thigh|calf|foot)_[lr]$/.test(part.name)) legs.push([part.name, ...part.quaternion.toArray()]);
        });
        const frame = { time: performance.now(), tick: state.tick, rig, skinIndices, legs,
          camera: camera.position.toArray(), rendered: actor.position.toArray(), pose: [pose.x, pose.y, pose.z],
          grounded: pose.grounded, look: pose.look, distant: actor.userData.distant };
        qa.frames.push(frame);
        if (qa.capture && !qa.picture && (frame.rendered[qa.capture.axis] - qa.capture.base) * qa.capture.sign > qa.capture.min) {
          qa.picture = renderer.domElement.toDataURL('image/png');
          qa.pictureFrame = frame;
        }
      }`);
  } };
}

const git = (...args) => execFileSync('git', args, { cwd: source, encoding: 'utf8' }).trim();
const preview = process.env.QA_FIGHTER_PREVIEW === '1';
const visualOnly = process.env.QA_FIGHTER_VISUAL_ONLY === '1';
assert.ok(!(visualOnly && closeMotion), 'close-motion and visual-only require different captures');
const receipt = { sha: git('rev-parse', 'HEAD'), status: git('status', '--porcelain', '--untracked-files=no'), preview, visualOnly, runs: [] };
if (!preview) {
  assert.equal(receipt.status, '', 'use a clean revision');
  assert.equal(git('ls-files', '--others', '--exclude-standard', '--', 'client', 'server', 'shared', 'public'), '', 'commit all runtime assets');
}
await mkdir(output);
const dist = join(output, 'observer-dist');
await build({ root: source, plugins: [addObserver()], build: { outDir: dist } });
const files = (await readdir(dist, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile());
receipt.instrumentedDist = Object.fromEntries((await Promise.all(files.map(async entry => {
  const path = join(entry.parentPath, entry.name);
  return [path.slice(dist.length + 1), createHash('sha256').update(await readFile(path)).digest('hex')];
}))).sort());

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: [
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--no-proxy-server',
] });
receipt.chromium = browser.version();
const cdp = await browser.newBrowserCDPSession();
receipt.renderer = (await cdp.send('SystemInfo.getInfo')).gpu.auxAttributes?.glRenderer;
await cdp.detach();

const pos = ({ x, y, z }) => [x, y, z];
const dist3 = (a, b) => Math.hypot(...a.map((value, i) => value - b[i]));
const same = (a, b) => dist3(pos(a), pos(b)) < 0.015;
const steps = [
  ['forward', 'KeyW', 0, -1, 2, 1], ['back', 'KeyS', 0, 1, 2, -1],
  ['left', 'KeyA', -1, 0, 0, 1], ['right', 'KeyD', 1, 0, 0, -1],
];

async function withPair(mobile, look, label, cameraPose, run, botFixture = false) {
  const game = new Game({ arena, bots: botFixture ? 1 : 0, random: () => 0 });
  let jumpBot = false;
  if (botFixture) {
    const command = game.command.bind(game);
    game.command = actor => {
      if (!actor.bot) return command(actor);
      const jump = jumpBot;
      jumpBot = false;
      return { x: 0, z: 0, yaw: start.yaw, pitch: 0, jump, fire: false };
    };
  }
  if (roster.length) game.nextLook = (look + roster.length - 1) % roster.length;
  const joinPlayer = game.join.bind(game);
  game.join = id => {
    const pose = game.players.size === 0 ? cameraPose : start;
    joinPlayer(id);
    Object.assign(game.players.get(id), pose);
    if (botFixture) Object.assign(game.players.get('bot:0'), start);
  };
  const app = createArcServer({ game, dist, transport: { now: () => 1 } });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const clients = [];
  const result = { mobile, fighter: roster[look] ?? 'riveter', motions: {} };
  let video;
  try {
    const camera = mobile ? { width: 393, height: 695 } : closeMotion ? { width: 840, height: 540 } : { width: 640, height: 400 };
    const views = [['viewer', camera]];
    if (!botFixture) views.push(['actor', closeMotion ? { width: 304, height: 260 } : { width: 390, height: 360 }]);
    for (const [name, viewport] of views) {
      const client = await openClient(browser, origin, name, viewport, {
        mobile, direct: true,
        videoDir: process.env.QA_VIDEO === '1' && name === 'viewer' && look === 0 && cameraPose === near ? join(output, 'video') : undefined,
      });
      clients.push(client);
      const session = await client.context.newCDPSession(client.page);
      await session.send('Emulation.setFocusEmulationEnabled', { enabled: true });
      await session.detach();
      if (name === 'viewer') await client.page.addInitScript(installDrawProbe);
      await client.go();
    }
    const [viewer, actor = { id: 'bot:0' }] = clients;
    video = viewer.page.video();
    if (!mobile && !botFixture) await actor.page.waitForFunction(() => Boolean(document.pointerLockElement));
    await until('viewer sees the remote actor', () => viewer.player(actor.id) && (botFixture || actor.player().ack > 2));
    await run({ viewer, actor, game, mobile, label, trigger: botFixture ? () => { jumpBot = true; } : undefined }, result);
    assert.deepEqual(clients.flatMap(client => client.errors), []);
    for (const client of clients) assert.deepEqual(client.joins, [client.id], 'one socket for the full capture');
  } finally {
    await Promise.all(clients.map(client => client.context.close()));
    await app.close();
    if (video) result.video = await video.path();
  }
  return result;
}

async function observe({ game, actor, viewer }, camera = near, capture) {
  const tick = game.tick;
  Object.assign(game.players.get(actor.id), start);
  Object.assign(game.players.get(viewer.id), camera);
  await viewer.page.evaluate(({ id }) => { window.fighterQA = { id, on: true, frames: [] }; }, { id: actor.id });
  await until('fresh authoritative fixture poses', () => viewer.last.tick > tick &&
    same(viewer.player(), camera) && same(viewer.player(actor.id), start));
  await viewer.page.waitForFunction(({ actor, camera, tick }) => {
    const frame = fighterQA.frames.at(-1);
    return frame?.tick > tick && frame.skinIndices > 0 &&
      Math.hypot(frame.rendered[0] - actor.x, frame.rendered[1] - actor.y, frame.rendered[2] - actor.z) < 0.015 &&
      Math.hypot(frame.camera[0] - camera.x, frame.camera[2] - camera.z) < 0.04;
  }, { actor: start, camera, tick });
  const idle = await viewer.page.evaluate(capture => {
    const idle = fighterQA.frames.at(-1);
    fighterQA.frames = [];
    fighterQA.capture = capture;
    return idle;
  }, capture);
  return { tick: viewer.last.tick, idle };
}

async function save(test, label) {
  const result = await test.viewer.page.evaluate(() => {
    fighterQA.on = false;
    return fighterQA;
  });
  assert.ok(result.picture?.startsWith('data:image/png;base64,'), `${label} has a rendered-frame capture`);
  await writeFile(join(output, `${test.label}-${label}.png`), Buffer.from(result.picture.split(',')[1], 'base64'));
  return { frames: result.frames, pictureFrame: result.pictureFrame };
}

function wire({ actor, viewer }, tick) {
  return viewer.snapshots.filter(frame => frame.tick > tick).map(frame => {
    const p = frame.players.find(player => player.id === actor.id);
    return { tick: frame.tick, position: pos(p), grounded: p.grounded, ack: p.ack };
  });
}

function articulated(standing, frame) {
  return frame.legs.some(([name, ...quat]) => {
    const base = standing.legs.find(([other]) => name === other).slice(1);
    return Math.min(dist3(base, quat), dist3(base, quat.map(value => -value))) > 0.035;
  });
}

async function hold({ actor, mobile }, key, x, y) {
  if (!mobile) {
    await actor.page.keyboard.down(key);
    return () => actor.page.keyboard.up(key);
  }
  const stick = await actor.page.locator('#stick').boundingBox();
  const cx = stick.x + stick.width / 2, cy = stick.y + stick.height / 2;
  const touch = startTouch(actor);
  await touch('touchStart', 1, cx, cy);
  await touch('touchMove', 1, cx + 42 * x, cy + 42 * y);
  return () => touch('touchEnd', 1);
}

async function walk(test, [name, key, x, y, axis, sign]) {
  const capture = { axis, base: pos(start)[axis], sign, min: 0.6 };
  const { tick, idle } = await observe(test, near, capture);
  const release = await hold(test, key, x, y);
  const { actor, viewer } = test;
  let movingFrames;
  const progress = frame => (frame.rendered[axis] - capture.base) * sign;
  const changesWhileMoving = (frames, pose) => pose?.grounded && articulated(idle, pose) &&
    frames.some(f => f.grounded && progress(f) > 0.15 &&
      Math.abs(f.rendered[axis] - pose.rendered[axis]) > 0.15 && articulated(pose, f));
  try {
    movingFrames = await until(`${name}: travelling poses while directional control is held`, async () => {
      const { frames, pictureFrame } = await viewer.page.evaluate(() => ({
        frames: fighterQA.frames, pictureFrame: fighterQA.pictureFrame,
      }));
      if (!frames.some(f => progress(f) > 1)) return false;
      return (!roster.length || changesWhileMoving(frames, pictureFrame)) && frames.length;
    });
  } finally {
    const last = actor.inputs.length;
    await release();
    await until('server acknowledges released directional control', () => {
      const stop = actor.inputs.slice(last).find(input => input.x === 0 && input.z === 0);
      return stop && actor.player().ack >= stop.seq;
    });
  }
  const result = await save(test, name);
  result.movingFrames = movingFrames;
  result.wire = wire(test, tick);
  assert.ok(result.wire.some(p => (p.position[axis] - capture.base) * sign > 1));
  assert.ok(result.frames.every(f => dist3(f.pose, f.rendered) < 0.001));
  if (roster.length) assert.ok(changesWhileMoving(result.frames.slice(0, movingFrames), result.pictureFrame));
  return result;
}

async function jump(test) {
  const { tick, idle } = await observe(test, near, { axis: 1, base: start.y, sign: 1, min: 0.42 });
  if (test.trigger) test.trigger();
  else if (test.mobile) await test.actor.page.locator('#jump').tap();
  else await test.actor.page.keyboard.press('Space', { delay: 85 });
  try {
    await test.viewer.page.waitForFunction(() => fighterQA.picture && fighterQA.frames.at(-1)?.grounded);
  } catch (error) {
    const authority = wire(test, tick);
    const render = await test.viewer.page.evaluate(() => fighterQA.frames.map(frame => [frame.rendered[1], frame.grounded]));
    console.error('jump witness', { wireApex: Math.max(...authority.map(frame => frame.position[1])),
      actualPulse: test.actor.inputs?.filter(input => input.jump).at(-1),
      renderApex: Math.max(...render.map(([y]) => y)), landed: render.at(-1), samples: render.length });
    throw error;
  }
  const result = await save(test, 'jump');
  result.wire = wire(test, tick);
  assert.ok(result.wire.some(p => !p.grounded && p.position[1] > 0.9));
  assert.ok(!result.pictureFrame.grounded && result.pictureFrame.skinIndices > 0);
  if (roster.length) assert.ok(result.frames.some(frame => !frame.grounded && articulated(idle, frame)),
    test.trigger ? 'airborne loader tilts its chassis' : 'airborne fighter tucks or extends its legs');
  return result;
}

async function still(test, place, label) {
  const { idle } = await observe(test, place);
  await test.viewer.page.evaluate(() => { fighterQA.on = false; });
  await test.viewer.page.screenshot({ path: join(output, `${test.label}-${label}.png`) });
  return idle;
}

async function measure(test, place, label) {
  return { frame: await still(test, place, label), metrics: await measureDraws(test.viewer.page) };
}

async function scenario(test, result, look) {
  if (!closeMotion) {
    result.near = await measure(test, near, 'near');
    result.far = await measure(test, far, 'far');
    const close = result.near.frame, distant = result.far.frame;
    assert.ok(!close.distant && distant.distant && close.skinIndices > distant.skinIndices);
    if (roster.length) for (const frame of [close, distant]) {
      assert.equal(frame.look, look);
      assert.match(frame.rig, new RegExp(`^${roster[look]}(?:-[^.]+)?\\.glb$`));
    }
  }
  if (visualOnly) return;
  for (const step of look === 0 ? steps : [steps[0]]) result.motions[step[0]] = await walk(test, step);
  result.motions.jump = await jump(test);
}

try {
  const selected = process.env.QA_FIGHTER_LAYOUT;
  const selectedLook = process.env.QA_FIGHTER_LOOK;
  for (const mobile of [false, true]) {
    const layout = mobile ? 'mobile' : 'desktop';
    if (selected && selected !== layout) continue;
    for (let look = 0; look < (mobile ? Math.max(1, roster.length) : 1); look++) {
      const fighter = roster[look] ?? 'riveter';
      if (selectedLook && selectedLook !== fighter) continue;
      const label = `${layout}-${fighter}`;
      const result = await withPair(mobile, look, label, near, (test, result) => scenario(test, result, look));
      receipt.runs.push(result);
      if (mobile) for (const [view, pose] of [['side', side], ['rear', rear]]) {
        await withPair(mobile, look, label, pose, async test => {
          result[view] = await still(test, pose, `grip-${view}`);
        });
      }
      console.log(label, 'pass');
    }
    if (!visualOnly && mobile && (!selectedLook || selectedLook === 'loader')) receipt.loader = await withPair(true, 0, 'mobile-loader', near, async (test, result) => {
      result.fighter = 'loader';
      result.motions.jump = await jump(test);
    }, true);
  }
  assert.ok(receipt.runs.length || receipt.loader);
  receipt.pass = true;
} finally {
  await browser.close();
  await writeFile(join(output, 'fighter-native.json'), JSON.stringify(receipt, null, 2));
}
