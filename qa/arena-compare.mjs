import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { openClient, until } from './browser.mjs';
import { installDrawProbe, measureDraws } from './arena-measure.mjs';

const [sourceArg, distArg, evidenceArg, posesArg] = process.argv.slice(2);
assert.ok(posesArg, 'node qa/arena-compare.mjs SOURCE DIST OUTPUT POSES_JSON');
const [source, dist, output] = [sourceArg, distArg, evidenceArg].map(p => resolve(p));
const fromSource = name => import(pathToFileURL(join(source, name)));
const [{ arenaById }, { Game }, { createArcServer }, { EYE_HEIGHT, standable }] = await Promise.all([
  fromSource('shared/arena.js'), fromSource('server/game.js'), fromSource('server/main.js'), fromSource('shared/motion.js'),
]);
const poseBytes = await readFile(posesArg);
const poses = JSON.parse(poseBytes);
const pose = ([x, y, z]) => ({ x, y, z });
const layouts = {
  desktop: { width: 960, height: 540, mobile: false },
  portrait: { width: 390, height: 640, mobile: true },
};
const git = (...args) => execFileSync('git', args, { cwd: source, encoding: 'utf8' }).trim();
const files = (await readdir(dist, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile());
const hashes = await Promise.all(files.map(async entry => {
  const path = join(entry.parentPath, entry.name);
  return [path.slice(dist.length + 1), createHash('sha256').update(await readFile(path)).digest('hex')];
}));
const receipt = { git: git('rev-parse', 'HEAD'), status: git('status', '--porcelain', '--untracked-files=no'),
  poseHash: createHash('sha256').update(poseBytes).digest('hex'), poses, dist: Object.fromEntries(hashes.sort()), pairs: [] };
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: [
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--no-proxy-server',
] });
receipt.chromium = browser.version();
const cdp = await browser.newBrowserCDPSession();
receipt.renderer = (await cdp.send('SystemInfo.getInfo')).gpu.auxAttributes?.glRenderer;
await cdp.detach();

function views(arena, from, target, peer) {
  for (const p of [from, peer]) assert.ok(standable(p, arena.boxes), `${arena.id}: player pose must be standable: ${JSON.stringify(p)}`);
  function looking(p, at, height = EYE_HEIGHT) {
    const dx = at.x - p.x, dz = at.z - p.z;
    return { ...p, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(at.y - p.y - height, Math.hypot(dx, dz)), grounded: true };
  }
  return [looking(from, target), looking(peer, { ...from, y: from.y + EYE_HEIGHT })];
}

async function openPair(arena, camera, layout) {
  const game = new Game({ arena, bots: 0 });
  const locations = views(arena, ...camera);
  const actors = [undefined, undefined];
  const join = game.join.bind(game);
  game.join = (id, name) => {
    const role = game.players.has(actors[0]) ? 1 : 0;
    join(id, name);
    actors[role] = id;
    Object.assign(game.players.get(id), locations[role]);
  };
  const app = createArcServer({ game, dist, transport: { now: () => 1 } });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const viewport = { width: layout.width, height: layout.height };
  const clients = [];
  try {
    for (const name of ['camera', 'opponent']) {
      const actor = name === 'camera'
        ? await openClient(browser, origin, name, viewport, { mobile: layout.mobile, direct: true })
        : await openClient(browser, origin, name, layouts.portrait, { mobile: true, direct: true });
      clients.push(actor);
      await actor.page.addInitScript(installDrawProbe);
      const cdp = await actor.context.newCDPSession(actor.page);
      await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
      await cdp.detach();
      if (name === 'camera' && !layout.mobile) {
        await actor.page.goto(origin);
        await actor.page.locator('#start').waitFor();
        await actor.pad();
        await actor.pad(undefined, { 9: 1 });
        await until('desktop starts through the gamepad menu path', () => actor.player());
        await actor.pad();
      } else await actor.go();
    }
    const [a, b] = clients;
    await a.page.bringToFront();
    return { app, a, b };
  } catch (error) {
    await Promise.all(clients.map(c => c.context.close()));
    await app.close();
    throw error;
  }
}

async function action(a, b, image) {
  const tick = a.last.tick;
  const hp = b.player().hp;
  await a.page.touchscreen.tap(195, 210);
  const shot = await until('real native shot hits the peer', () => a.snapshots.flatMap(s => s.tick >= tick ? s.shots : [])
    .find(shot => shot.player === a.id && shot.hit === b.id));
  const damaged = await until('peer sees health decrease', () => b.player().hp < hp && b.player().hp);
  await until('opponent HUD shows post-hit health', async () => (await b.page.locator('#health').textContent()) === String(damaged));
  await b.page.screenshot({ path: image });
  return { shot, sawHealth: damaged };
}

async function capture(spec, label, layout) {
  const { map, name, from, at, opponent, fight } = spec;
  const arena = arenaById(map);
  const camera = [pose(from), pose(at), pose(opponent)];
  const [expected] = views(arena, ...camera);
  const { app, a, b } = await openPair(arena, camera, layout);
  try {
    await until('both actors acknowledge input at the recorded positions and the camera keeps its heading', () => {
      const p = a.player(), peer = a.player(b.id);
      if (!peer || p.ack <= 2 || b.player().ack <= 2 || a.last.arenaId !== map || b.last.arenaId !== map) return false;
      const yawDelta = p.yaw - expected.yaw;
      const positionError = (actor, spot) => Math.hypot(actor.x - spot.x, actor.y - spot.y, actor.z - spot.z);
      return positionError(p, camera[0]) < 0.002 && positionError(peer, camera[2]) < 0.002 &&
        Math.abs(Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta))) < 0.0002 && Math.abs(p.pitch - expected.pitch) < 0.0002;
    });
    const metrics = await measureDraws(a.page);
    const picture = join(output, `${map}-${name}-${label}.png`);
    await a.page.screenshot({ path: picture });
    let combat;
    if (fight && layout.mobile) {
      const combatPicture = join(output, `${map}-${name}-${label}-post-hit.png`);
      combat = { ...(await action(a, b, combatPicture)), picture: combatPicture };
    }
    for (const client of [a, b]) assert.deepEqual(client.errors, [], 'browser runtime errors');
    return { map, name, label, picture, camera: expected, metrics, combat };
  } catch (error) {
    console.error(JSON.stringify({ map, name, label, expected, a: a.last, b: b.last, input: a.inputs.at(-1), errors: [...a.errors, ...b.errors] }, null, 2));
    throw error;
  } finally {
    await Promise.all([a.context.close(), b.context.close()]);
    await app.close();
  }
}

try {
  for (const view of poses) for (const [label, layout] of Object.entries(layouts)) {
    const result = await capture(view, label, layout);
    receipt.pairs.push(result);
    console.log(view.map, view.name, label, result.metrics.drawCalls.median, result.metrics.submittedTriangles.median);
  }
  receipt.pass = true;
} finally {
  await browser.close();
  await writeFile(join(output, 'arena-compare.json'), JSON.stringify(receipt, null, 2));
}
