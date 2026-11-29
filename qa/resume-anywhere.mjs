import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { arenas } from '../shared/arena.js';
import { Game } from '../server/game.js';
import { createArcServer } from '../server/main.js';
import { openClient, startTouch, until } from './browser.mjs';

const out = process.env.QA_OUTPUT ?? 'test-results/resume-anywhere';
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: [
  '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
] });
const spawns = [{ x: -7, y: 0, z: -10, yaw: 0 }, { x: 7, y: 0, z: 10, yaw: 0 }];
let clock = 0;
const game = new Game({ bots: 0, arena: { ...arenas[0], spawns, pads: [] } });
const app = createArcServer({ game, dist: process.env.QA_DIST ?? 'dist', transport: { now: () => clock } });

const unlocked = page => page.waitForFunction(() => !document.pointerLockElement);
const locked = page => page.waitForFunction(() => document.pointerLockElement === document.querySelector('canvas'));
const active = page => page.locator('#overlay').waitFor({ state: 'hidden' });
const menu = (page, name) => page.getByRole('button', { name, exact: true }).waitFor();

async function testInitialMenu(client, mobile) {
  const page = client.page;
  await page.locator('#start:not([disabled])').waitFor();
  const logo = page.locator('#overlay h1');
  const invert = page.getByRole('checkbox', { name: 'Invert Y' });
  if (mobile) {
    await page.touchscreen.tap(357, 570);
    await logo.tap();
    await invert.tap();
  } else {
    await page.mouse.click(700, 410);
    await logo.click();
    await invert.click();
  }
  assert.deepEqual(client.joins, [], 'background, logo, and settings do not join');
  assert.ok(await invert.isChecked());
  await menu(page, 'PLAY');
}

async function main(origin) {
  const mobile = await openClient(browser, origin, 'native-mobile', { width: 390, height: 640 }, { mobile: true });
  await mobile.page.goto(origin);
  await testInitialMenu(mobile, true);
  await mobile.page.getByRole('button', { name: 'PLAY' }).tap();
  await until('mobile joined by the explicit button', () => mobile.player()?.ack > 3);
  const desktop = await openClient(browser, origin, 'native-desktop', { width: 760, height: 460 });
  const page = desktop.page;
  await page.goto(origin);
  await testInitialMenu(desktop, false);
  await page.getByRole('button', { name: 'PLAY' }).focus();
  await page.keyboard.press('Enter');
  await locked(page);
  await until('both sockets see the same two participants', () => desktop.player()?.ack > 3 && mobile.player(desktop.id));
  const id = desktop.id;
  const life = desktop.player().life;
  const shots = () => [...new Set(mobile.snapshots.flatMap(state => state.shots.filter(s => s.player === id).map(s => s.id)))];
  const checkSameSession = () => {
    assert.deepEqual(desktop.joins, [id]);
    assert.deepEqual(desktop.closes, []);
    assert.equal(mobile.player(id).life, life);
  };
  const resumes = [];
  async function resume(label, trigger, pointer = true) {
    await menu(page, 'RESUME');
    await unlocked(page);
    const ack = desktop.player().ack;
    await until('server continues the same match while awaiting resume', () => desktop.player().ack > ack + 2);
    assert.equal(await page.getByRole('checkbox', { name: 'Invert Y' }).isVisible(), false);
    checkSameSession();
    const first = desktop.inputs.length;
    const count = shots().length;
    await trigger();
    await active(page);
    if (pointer) await locked(page);
    else await unlocked(page);
    await until(`${label} traffic reaches the second peer after resume`, () => mobile.player(id).ack > ack + 4);
    assert.ok(desktop.inputs.slice(first).every(i => !i.fire && !i.firePressed), `${label} does not fire`);
    assert.equal(shots().length, count);
    checkSameSession();
    resumes.push({ label, id, life, ack: mobile.player(id).ack, shots: shots().length });
  }
  await page.keyboard.press('Escape');
  await resume('Escape, then background mouse release', async () => {
    await page.mouse.move(660, 360);
    await page.mouse.down();
    await menu(page, 'RESUME');
    await unlocked(page);
    await page.mouse.up();
  });
  await page.screenshot({ path: join(out, 'resumed-match.png') });
  const cdp = await desktop.context.newCDPSession(page);
  const click = { x: 380, y: 230, button: 'left', clickCount: 1 };
  await Promise.all([
    cdp.send('Input.dispatchMouseEvent', { ...click, type: 'mousePressed', buttons: 1 }),
    cdp.send('Input.dispatchMouseEvent', { ...click, type: 'mouseReleased', buttons: 0 }),
  ]);
  await cdp.detach();
  await until('next explicit click creates an authoritative shot', () => shots().length > 0);
  assert.equal(shots().length, 1, 'one explicit shot after resume');
  await page.evaluate(() => document.exitPointerLock());
  await menu(page, 'RESUME');
  await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    const original = canvas.requestPointerLock;
    canvas.requestPointerLock = () => {
      canvas.requestPointerLock = original;
      window.resumeDenied = true;
      return Promise.reject(new DOMException('Browser relock cooldown', 'NotAllowedError'));
    };
  });
  await page.mouse.click(678, 356);
  await page.waitForFunction(() => window.resumeDenied);
  await menu(page, 'RESUME');
  await unlocked(page);
  assert.equal(shots().length, 1);
  checkSameSession();
  await resume('mouse retry after denied lock', () => page.mouse.click(640, 370));
  await page.evaluate(() => document.exitPointerLock());
  await resume('unlocked pointer, then background touch tap', async () => {
    const touch = startTouch(desktop);
    await touch('touchStart', 1, 655, 345);
    await touch('touchEnd', 1);
  });
  await page.evaluate(() => document.exitPointerLock());
  await resume('focused Resume button and Enter', async () => {
    await page.getByRole('button', { name: 'RESUME' }).focus();
    await page.keyboard.press('Enter');
  });
  await page.evaluate(() => document.exitPointerLock());
  await resume('gamepad Start', () => desktop.pad(undefined, { 9: 1 }), false);
  await desktop.pad();

  clock = 60_000;
  await until('server sends the terminal inactivity close', () => desktop.closes.some(e => e.code === 4001));
  await menu(page, 'PLAY');
  await page.mouse.click(700, 410);
  await page.locator('#overlay h1').click();
  await menu(page, 'PLAY');
  assert.deepEqual(desktop.joins, [id]);
  assert.ok(await page.getByRole('checkbox', { name: 'Invert Y' }).isChecked());
  assert.deepEqual(desktop.errors, []);
  assert.deepEqual(mobile.errors, []);
  await page.screenshot({ path: join(out, 'title-after-inactivity.png') });
  return { browser: browser.version(), resumes, explicitShots: shots().length, terminalClose: desktop.closes.find(e => e.code === 4001) };
}

try {
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  await mkdir(out, { recursive: true });
  const result = await main(`http://127.0.0.1:${app.server.address().port}`);
  await writeFile(join(out, 'resume.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(`PASS ${join(out, 'resume.json')}`);
} finally {
  await browser.close();
  await app.close();
}
