import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, webkit } from 'playwright';
import { createArcServer } from '../server/main.js';
import { Game } from '../server/game.js';
import { arenaById } from '../shared/arena.js';
const arena = arenaById('dispatch');
import { WEAPONS } from '../shared/weapons.js';
import { distance, startTouch, until } from './browser.mjs';

const out = resolve(process.env.QA_OUTPUT ?? 'test-results/hands');
const dist = resolve(process.env.QA_DIST ?? 'dist');
const engine = process.env.QA_HANDS_ENGINE ?? 'chromium';
const scale = Number(process.env.QA_HANDS_DPR ?? 3);
const variants = [
  { label: 'portrait-open', width: 393, height: 695, x: -2, z: 8, yaw: 0 },
  { label: 'portrait-wall', width: 393, height: 695, x: -2, z: -15.15, yaw: 0 },
  { label: 'landscape-open', width: 695, height: 393, x: -2, z: 8, yaw: 0 },
  { label: 'landscape-wall', width: 695, height: 393, x: -2, z: -15.15, yaw: 0 },
];

const caseName = process.env.QA_HANDS_CASE;
const chosenWeapon = process.env.QA_HANDS_WEAPON;
const control = process.env.QA_HANDS_CONTROL;
const selected = variants.filter(v => !caseName || v.label === caseName);
const weapons = Object.keys(WEAPONS).filter(weapon => !chosenWeapon || weapon === chosenWeapon);
assert.ok(selected.length, `Unknown QA_HANDS_CASE: ${caseName}`);
assert.ok(weapons.length, `Unknown QA_HANDS_WEAPON: ${chosenWeapon}`);
if (control) {
  assert.ok(['tan-tag', 'ordinary-depth'].includes(control), `Unknown QA_HANDS_CONTROL: ${control}`);
  assert.equal(caseName, 'portrait-open', 'Diagnostic controls require QA_HANDS_CASE=portrait-open');
}

function observeGun() {
  const draws = [];
  const devtools = window.__THREE_DEVTOOLS__ = new EventTarget();
  devtools.addEventListener('observe', ({ detail: renderer }) => {
    if (!renderer.isWebGLRenderer) return;
    const render = renderer.render;
    renderer.render = function (scene, camera) {
      const result = render.call(this, scene, camera);
      const gun = camera.children.find(object => object.userData.foreground && object.visible);
      if (gun) {
        window.qaObservedGun = gun;
        draws.push({ at: performance.now(), camera: camera.position.toArray(), gun: gun.position.toArray(),
          roll: gun.rotation.z, weapon: document.querySelector('#weapon').textContent.trim() });
      }
      return result;
    };
  });
  window.qaHands = () => draws;
  window.qaHandsControl = name => {
    const gun = window.qaObservedGun;
    if (name === 'tan-tag') {
      const wrist = gun.children.at(-1);
      const linear = byte => ((byte / 255 + 0.055) / 1.055) ** 2.4;
      const tan = [0xb2, 0x8a, 0x68].map(linear);
      let count = 0;
      wrist.traverse(mesh => {
        if (!mesh.isMesh) return;
        mesh.geometry = mesh.geometry.clone();
        const colors = mesh.geometry.getAttribute('color');
        for (let i = 0; i < colors.count; i++) {
          if ([colors.getX(i), colors.getY(i), colors.getZ(i)].every((v, j) => Math.abs(v - tan[j]) < 0.0001)) {
            colors.setXYZ(i, 0.02, 1, 0.12);
            count++;
          }
        }
        colors.needsUpdate = true;
      });
      return count;
    }
    gun.traverse(mesh => {
      if (mesh.isMesh) mesh.material = mesh.material.clone();
    });
  };
}

class Fixture extends Game {
  constructor({ x, z, yaw }) { super({ bots: 0, arena: { ...arena, pads: [], spawns: [{ x, y: 0, z, yaw }] } }); }
  events = [];
  step() {
    const state = super.step();
    for (const shot of state.shots) if (!this.events.some(event => event.id === shot.id)) this.events.push(shot);
    return state;
  }
}

async function walk({ page, context, draws, player }, side) {
  const first = (await draws()).at(-1);
  const start = { ...player() };
  const proof = () => until('real walking displaces server pose, camera, and rendered viewgun', async () =>
    distance(start, player()) > 0.55 && (await draws()).find(draw => draw.at > first.at &&
      Math.hypot(draw.camera[0] - first.camera[0], draw.camera[2] - first.camera[2]) > 0.28 &&
      Math.abs(draw.roll - first.roll) > 0.002));
  if (engine === 'chromium') {
    const touch = startTouch({ page, context });
    const stick = await page.locator('#stick').boundingBox();
    const x = Math.round(stick.x + stick.width / 2), y = Math.round(stick.y + stick.height / 2);
    await touch('touchStart', 1, x, y);
    await touch('touchMove', 1, x + side * 24, y);
    try { return await proof(); }
    finally { await touch('touchEnd', 1); }
  }
  const key = side > 0 ? 'd' : 'a';
  await page.keyboard.down(key);
  try { return await proof(); }
  finally { await page.keyboard.up(key); }
}

async function scenario(browser, variant) {
  const { label, width, height } = variant;
  const game = new Fixture(variant);
  const app = createArcServer({ game, dist });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, isMobile: true, hasTouch: true,
    ...(process.env.QA_VIDEO && { recordVideo: { dir: out, size: { width, height } } }) });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(observeGun);
  const draws = () => page.evaluate(() => window.qaHands());
  const capture = name => page.screenshot({ path: join(out, `${label}-${name}.png`), timeout: 20_000 });
  const marks = [];
  const report = { label, width, height, scale, marks };
  try {
    await page.goto(`http://127.0.0.1:${app.server.address().port}`);
    await page.locator('#start').tap();
    assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]), [width, height, scale]);
    const player = () => game.players.values().next().value;
    await until('native foreground enters the rendered match', async () => player()?.ack > 2 && (await draws()).length > 2);
    if (control) {
      await capture('stock');
      report.control = control;
      report.diagnostic = await page.evaluate(value => window.qaHandsControl(value), control);
      if (control === 'tan-tag') assert.ok(report.diagnostic > 0, 'baseline baked tan color was tagged');
      const before = (await draws()).length;
      await until('diagnostic render completed', async () => (await draws()).length > before + 1);
      await capture(control);
      return report;
    }
    for (const [index, weapon] of weapons.entries()) {
      player().weapon = weapon;
      player().readyAt = 0;
      const hud = page.locator('#weapon');
      await until(`${weapon} is equipped in native HUD`, async () => await hud.textContent() === weapon.toUpperCase());
      await page.waitForFunction(() => window.qaHands().slice(-3).every(draw => draw.gun[2] < -0.46));
      await capture(`${weapon}-rest`);
      const before = (await draws()).at(-1);
      const shotBefore = game.events.at(-1)?.id ?? 0;
      const touching = page.touchscreen.tap(Math.round(width * 0.24), Math.round(height * 0.42));
      await touching;
      const shot = await until(`${weapon} accepted a genuine native canvas tap`, () => game.events.find(event => event.id > shotBefore && event.weapon === weapon));
      const recoil = await until(`${weapon} recoil moved the rendered foreground`, async () => (await draws()).find(draw =>
        draw.at > before.at && draw.weapon === weapon.toUpperCase() && draw.gun[2] > before.gun[2] + 0.005));
      await capture(`${weapon}-after-tap`);
      const mark = { weapon, before, recoil, shot, afterTap: (await draws()).at(-1) };
      marks.push(mark);
      if (label.endsWith('open')) {
        await page.waitForFunction(() => window.qaHands().slice(-3).every(draw => draw.gun[2] < -0.468));
        mark.walk = await walk({ page, context, draws, player }, index % 2 ? -1 : 1);
      }
    }
    assert.deepEqual(errors, []);
    return report;
  } finally {
    await context.close();
    const video = page.video();
    if (video) {
      await video.saveAs(join(out, `${label}.webm`));
      await video.delete();
    }
    await app.close();
  }
}

await mkdir(out, { recursive: true });
const root = process.env.QA_WEBKIT_ROOT;
const wpe = root ? {
  executablePath: join(root, 'bin/MiniBrowser'),
  env: { ...process.env, WEBKIT_EXEC_PATH: join(root, 'bin'), WEBKIT_INJECTED_BUNDLE_PATH: join(root, 'lib'),
    WEBKIT_INSPECTOR_RESOURCES_PATH: join(root, 'share'),
    LD_LIBRARY_PATH: [join(root, 'lib'), join(root, 'sys/lib'), process.env.QA_WEBKIT_COMPAT].filter(Boolean).join(':') },
} : {};
const browser = await (engine === 'webkit' ? webkit : chromium).launch(engine === 'webkit' ? wpe : {
  executablePath: process.env.CHROME_BIN, args: ['--enable-unsafe-swiftshader'],
});
const results = [];
try {
  for (const variant of selected) {
    results.push(await scenario(browser, variant));
    console.log(`PASS ${variant.label}`);
  }
} finally {
  await browser.close();
  const entries = await readdir(dist, { recursive: true, withFileTypes: true });
  const manifest = Object.fromEntries(await Promise.all(entries.filter(entry => entry.isFile())
    .map(async entry => {
      const file = join(entry.parentPath, entry.name);
      return [file.slice(dist.length + 1), createHash('sha256').update(await readFile(file)).digest('hex')];
    })));
  await writeFile(join(out, 'hands.json'), JSON.stringify({ engine, dist, version: browser.version(), manifest, weapons, results }, null, 2));
}
