import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createArcServer } from '../server/main.js';
import { Game } from '../server/game.js';
import { arenaById } from '../shared/arena.js';
const arena = arenaById('dispatch');
import { openClient, startTouch, until } from './browser.mjs';

const output = process.env.QA_OUTPUT ?? 'test-results/invert-y';
const game = new Game({ bots: 0, arena: { ...arena, spawns: [{ x: -2, y: 0, z: 8, yaw: 0 }] } });
const app = createArcServer({ game, dist: process.env.QA_DIST ?? 'dist' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--enable-unsafe-swiftshader'] });
const angle = n => Math.atan2(Math.sin(n), Math.cos(n));

async function heard(client, before, minPitch, minYaw) {
  return until('server reports both deliberate aim axes', () => {
    const p = client.player();
    if (!p) return;
    const pitch = p.pitch - before.pitch;
    const yaw = angle(p.yaw - before.yaw);
    if (p.ack > before.ack && Math.abs(pitch) >= minPitch && Math.abs(yaw) >= minYaw) return { pitch, yaw };
  });
}

async function play(client, mobile) {
  const { page } = client;
  const previous = client.id;
  await page.locator('#start')[mobile ? 'tap' : 'click']();
  await until('fresh authoritative player', () => client.id !== previous && client.player()?.ack >= 2);
  await page.getByRole('checkbox', { name: 'Invert Y' }).waitFor({ state: 'hidden' });
  assert.equal(client.player().pitch, 0, 'spawn itself is not inverted');
}

async function controller(client) {
  const before = client.player();
  await client.pad([0, 0, 0.55, 0.60]);
  const aim = await heard(client, before, 0.06, 0.07);
  await client.pad();
  return aim;
}

async function desktop(client) {
  const { page } = client;
  await play(client, false);
  await page.waitForFunction(() => document.pointerLockElement === document.querySelector('canvas'));
  await page.mouse.move(480, 270);
  const centeredAt = client.inputs.at(-1).seq;
  const before = await until('center setup reaches simulation', () => {
    const p = client.player();
    return p?.ack >= centeredAt + 3 && p;
  });
  await page.mouse.move(537, 310, { steps: 4 });
  const mouse = await heard(client, before, 0.08, 0.1);
  const pad = await controller(client);
  await page.evaluate(() => document.exitPointerLock());
  await page.getByRole('button', { name: 'RESUME' }).waitFor();
  assert.equal(await page.getByRole('checkbox', { name: 'Invert Y' }).isVisible(), false);
  return { mouse, pad };
}

async function touch(client) {
  const swipe = startTouch(client);
  const before = client.player();
  await swipe('touchStart', 1, 264, 245);
  await swipe('touchMove', 1, 311, 289);
  await swipe('touchEnd', 1);
  return heard(client, before, 0.15, 0.2);
}

async function mobileAim(client) {
  await play(client, true);
  return { touch: await touch(client), pad: await controller(client) };
}

try {
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  await mkdir(output, { recursive: true });
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const results = {};
  for (const [name, mobile, viewport, aim] of [
    ['desktop', false, { width: 960, height: 540 }, desktop],
    ['mobile', true, { width: 390, height: 640 }, mobileAim],
  ]) {
    const client = await openClient(browser, origin, name, viewport, { mobile });
    const { page } = client;
    const option = page.getByRole('checkbox', { name: 'Invert Y' });
    const ready = page.locator('#start:not([disabled])');
    await page.goto(origin);
    await ready.waitFor();
    assert.equal(await option.isChecked(), false);
    await page.screenshot({ path: join(output, `${name}-normal.png`) });
    const normal = await aim(client);
    await page.reload();
    await ready.waitFor();
    if (mobile) await page.locator('.invert-option').tap();
    else {
      await option.focus();
      await page.keyboard.press('Space');
    }
    assert.equal(await option.isChecked(), true);
    const joins = client.joins.length;
    await page.reload();
    await ready.waitFor();
    assert.equal(await option.isChecked(), true, 'local preference survives reload');
    assert.equal(client.joins.length, joins, 'toggle does not join or send gameplay commands');
    await page.screenshot({ path: join(output, `${name}-inverted.png`) });
    const inverted = await aim(client);
    for (const name of Object.keys(normal)) {
      assert.ok(normal[name].pitch < 0 && inverted[name].pitch > 0, `vertical reverses for ${name}`);
      assert.ok(normal[name].yaw < 0 && inverted[name].yaw < 0, `horizontal stays normal for ${name}`);
      const slope = a => a.pitch / a.yaw;
      assert.ok(Math.abs(slope(normal[name]) + slope(inverted[name])) < 0.04, `${name} unchanged axis scaling`);
    }
    assert.deepEqual(client.errors, []);
    results[name] = { normal, inverted };
    await client.context.close();
  }
  for (const mode of ['storage-disabled', 'storage-denied']) {
    const blocked = await openClient(browser, origin, mode, { width: 390, height: 640 }, { mobile: true });
    await blocked.page.addInitScript(denied => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          if (denied) throw new DOMException('Site storage blocked', 'SecurityError');
          return null;
        },
      });
    }, mode === 'storage-denied');
    await blocked.page.goto(origin);
    await blocked.page.locator('#start:not([disabled])').waitFor();
    assert.equal(await blocked.page.getByRole('checkbox', { name: 'Invert Y' }).isChecked(), false);
    await blocked.page.locator('.invert-option').tap();
    await play(blocked, true);
    const temporary = await touch(blocked);
    assert.ok(temporary.pitch > 0, `${mode} does not block gameplay or in-session inversion`);
    assert.deepEqual(blocked.errors, []);
    results[mode] = { touch: temporary };
    await blocked.context.close();
  }
  await writeFile(join(output, 'invert-y.json'), JSON.stringify(results, null, 2) + '\n');
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
  await app.close();
}
