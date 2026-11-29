import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright';
import { createArcServer } from '../server/main.js';
import { until } from './browser.mjs';

const dist = process.env.QA_DIST ?? 'dist';
const profile = await mkdtemp(join(tmpdir(), 'neon-pwa-'));
const app = createArcServer({ dist });
app.server.listen(0, '127.0.0.1');
await once(app.server, 'listening');
const origin = `http://127.0.0.1:${app.server.address().port}`;
const manifestId = `${origin}/`;
const chrome = spawn(process.env.CHROME_BIN ?? chromium.executablePath(), [
  `--user-data-dir=${join(profile, 'profile')}`, '--remote-debugging-port=0',
  '--no-first-run', '--no-default-browser-check', '--enable-unsafe-swiftshader',
  '--enable-devtools-pwa-handler',
], {
  env: { ...process.env, XDG_DATA_HOME: join(profile, 'data'), XDG_CONFIG_HOME: join(profile, 'config') },
  stdio: 'ignore',
});
const closed = once(chrome, 'exit');
let browser;
let system;

async function checkShortMenu(context) {
  const page = await context.newPage();
  try {
    await page.setViewportSize({ width: 568, height: 150 });
    await page.goto(origin);
    const overlay = page.locator('#overlay');
    const start = page.locator('#start:not([disabled])');
    await start.waitFor();
    assert.equal(await overlay.evaluate(el => el.scrollHeight > el.clientHeight), true);
    await page.locator('.invert-option').tap();
    assert.equal(await page.locator('#invert-y').isChecked(), true);
    await start.tap();
    await overlay.waitFor({ state: 'hidden' });
  } finally {
    await page.close();
  }
}

async function checkTouchLayout(context, viewport, insets, engine) {
  const page = await context.newPage();
  try {
    await page.setViewportSize(viewport);
    if (engine === 'chromium') {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
    }
    await page.goto(origin);
    if (engine === 'webkit') {
      await page.evaluate(insets => {
        for (const [side, value] of Object.entries(insets)) {
          document.documentElement.style.setProperty(`--safe-${side}`, `${value}px`);
        }
      }, insets);
    }
    await page.locator('#start:not([disabled]), #startup-error:not([hidden])').waitFor();
    assert.equal(await page.locator('#startup-error').textContent(), '');
    const bounds = selector => page.locator(selector).boundingBox();
    const inside = async selector => {
      const { x, y, width, height } = await bounds(selector);
      assert.ok(x > insets.left && y > insets.top, `${selector} clear of top/left safe area`);
      assert.ok(x + width < viewport.width - insets.right, `${selector} clear of right safe area`);
      assert.ok(y + height < viewport.height - insets.bottom, `${selector} clear of bottom safe area`);
    };
    const fullBleed = { x: 0, y: 0, ...viewport };
    assert.deepEqual(await bounds('#overlay'), fullBleed);
    await inside('.invert-option');
    await inside('#start');
    const inverted = page.locator('#invert-y');
    const before = await inverted.isChecked();
    await page.locator('.invert-option').tap();
    assert.equal(await inverted.isChecked(), !before);
    await page.locator('.invert-option').tap();
    assert.equal(await inverted.isChecked(), before);
    await page.locator('#start').tap();
    await page.locator('#overlay.hidden').waitFor({ state: 'hidden' });
    await inside('#score');
    await inside('#health');
    await inside('#weapon');
    await inside('#stick');
    await inside('#jump');
    assert.deepEqual(await bounds('#game canvas'), fullBleed);
    assert.deepEqual(await bounds('.damage-ink'), fullBleed);
    assert.deepEqual(await bounds('.death-blink'), fullBleed);
    assert.equal(await page.evaluate(() => Boolean(document.fullscreenElement)), false);
  } finally {
    await page.close();
  }
}

try {
  const debuggingPort = await until('Chromium debugging endpoint', async () => {
    try {
      return (await readFile(join(profile, 'profile', 'DevToolsActivePort'), 'utf8')).split('\n')[0];
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  });
  const endpoint = `http://127.0.0.1:${debuggingPort}`;
  browser = await chromium.connectOverCDP(endpoint);
  const context = browser.contexts()[0];
  const page = await context.newPage();
  await page.goto(origin);
  const response = await page.request.get(`${origin}/manifest.webmanifest`);
  assert.equal(response.headers()['content-type'], 'application/manifest+json');
  assert.equal(response.headers()['cache-control'], 'no-cache');
  const cdp = await context.newCDPSession(page);
  const manifest = await cdp.send('Page.getAppManifest');
  assert.deepEqual(manifest.errors, []);
  assert.equal(manifest.url, `${origin}/manifest.webmanifest`);
  const data = JSON.parse(manifest.data);
  for (const field of ['id', 'start_url', 'scope']) assert.equal(data[field], '/');
  assert.equal(data.display, 'standalone');
  for (const icon of data.icons) {
    const size = await page.evaluate(async src => {
      const image = new Image();
      image.src = src;
      await image.decode();
      return `${image.naturalWidth}x${image.naturalHeight}`;
    }, icon.src);
    assert.equal(size, icon.sizes);
  }
  const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  assert.equal((await page.request.get(`${origin}${apple}`)).headers()['content-type'], 'image/png');
  system = await browser.newBrowserCDPSession();
  await cdp.send('PWA.install', { manifestId });
  await cdp.send('PWA.changeAppUserSettings', { manifestId, displayMode: 'standalone' });
  await cdp.send('PWA.launch', { manifestId });
  const standalone = await until('launched standalone app window', async () => {
    for (const candidate of context.pages()) {
      if (candidate !== page && candidate.url() === manifestId &&
          await candidate.evaluate(() => matchMedia('(display-mode: standalone)').matches)) return candidate;
    }
  });
  assert.equal(await standalone.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);
  await standalone.close();
  await cdp.send('PWA.uninstall', { manifestId });
  await page.close();
  console.log('Chromium installed and launched the real standalone PWA without a service worker');
  await system.send('Browser.close');
  await closed;
  system = undefined;
  await browser.close();
  browser = undefined;

  for (const engine of ['chromium', 'webkit']) {
    const touchBrowser = engine === 'chromium'
      ? await chromium.launch({ executablePath: process.env.CHROME_TOUCH_BIN, args: ['--enable-unsafe-swiftshader'] })
      : await webkit.launch({ executablePath: process.env.QA_WEBKIT_BIN });
    try {
      const mobile = await touchBrowser.newContext({ isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
      await checkTouchLayout(mobile, { width: 390, height: 844 }, { top: 47, bottom: 34, left: 0, right: 0 }, engine);
      await checkTouchLayout(mobile, { width: 844, height: 390 }, { top: 0, bottom: 21, left: 47, right: 47 }, engine);
      await checkShortMenu(mobile);
      await mobile.close();
    } finally { await touchBrowser.close(); }
    console.log(`${engine} touch portrait and landscape: full-bleed render/effects, inset HUD and controls, scrollable short menu`);
  }
} finally {
  if (system) await system.send('Browser.close');
  else if (chrome.exitCode === null) chrome.kill();
  await closed;
  await browser?.close();
  await app.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
