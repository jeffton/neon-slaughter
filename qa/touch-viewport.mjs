import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';
import { DT } from '../shared/motion.js';
import { STARTER, WEAPONS } from '../shared/weapons.js';
import { Game } from '../server/game.js';
import { createArcServer } from '../server/main.js';
import { openClient, startTouch, until } from './browser.mjs';
import { checkCss, observeViewport } from './touch-viewport-observe.mjs';
import { checkWebKit } from './touch-viewport-webkit.mjs';

const runChromium = process.env.QA_VIEWPORT_CHROMIUM !== '0';
const driver = process.env.QA_VIEWPORT_WEBDRIVER;
assert.ok(runChromium || driver, 'enable at least one engine');

class TraceGame extends Game {
  shotCount = 0;
  shot(...args) {
    super.shot(...args);
    ++this.shotCount;
  }
}

async function origin(dist) {
  const game = new TraceGame({ bots: 0 });
  const app = createArcServer({ game, dist });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  return { url: `http://127.0.0.1:${app.server.address().port}`, game, close: app.close };
}

async function chromiumChecks({ url, game }) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--enable-unsafe-swiftshader'] });
  try {
    const viewport = { width: 300, height: 400 };
    const client = await openClient(browser, url, 'touch-viewport', viewport, { mobile: true });
    const { page } = client;
    const cdp = await client.context.newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { ...viewport, deviceScaleFactor: 0.5, mobile: true });
    await page.addInitScript(observeViewport);
    const read = () => page.evaluate(() => window.viewportQA.read());
    const press = point => page.touchscreen.tap(...point);
    await page.goto(url);
    await page.locator('#start:not([disabled])').waitFor();
    const menu = await read();
    checkCss(menu);
    assert.ok(menu.touchPoints > 0);
    assert.deepEqual(await page.evaluate(() => window.viewportQA.gestures()), [true, true]);
    const touch = startTouch(client);

    for (const label of ['menu', 'arena']) {
      const before = await read();
      const baseShots = game.shotCount;
      const [x, y] = label === 'menu' ? before.title : [150, 140];
      const contacts = distance => [-1, 1].map((direction, id) => ({ id: id + 12, x: x + direction * distance, y }));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: contacts(18) });
      for (const spread of [26, 36, 49, 65, 82]) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: contacts(spread) });
        assert.equal((await read()).scale, 1, `${label}: pinch in progress`);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(150);
      const after = await read();
      const events = after.events.slice(before.events.length);
      assert.ok(events.filter(event => event.name === 'pointerdown' && event.pointer === 'touch' &&
        (label !== 'arena' || event.target === 'CANVAS')).length >= 2,
        `${label}: browser delivered both pinch contacts`);
      assert.ok(events.some(event => event.name === 'touchmove' && event.points === 2), `${label}: genuine two-finger motion`);
      assert.equal(after.scale, 1, `${label}: pinch did not zoom`);
      assert.equal(after.selected, '', `${label}: pinch did not select text`);
      assert.equal(game.shotCount, baseShots, `${label}: pinch did not fire`);
      if (label === 'arena') break;

      await touch('touchStart', 1, ...menu.title);
      await sleep(650);
      await touch('touchEnd', 1);
      const held = await read();
      assert.equal(held.selected, '', 'long press leaves text unselected');
      assert.ok(held.events.slice(after.events.length).some(e => e.name === 'pointerdown' && e.pointer === 'touch' && e.target === 'EM'));
      assert.ok(!held.events.slice(after.events.length).some(e => e.name === 'selectstart'));
      for (const inverted of [!menu.inverted, menu.inverted]) {
        await press(menu.invert);
        assert.equal((await read()).inverted, inverted, 'native menu tap toggles Invert Y');
      }
      await press(menu.start);
      await until('touch Play joined authoritative game', () => client.player()?.grounded && client.player()?.ack > 4);
    }

    const beforeTaps = await read();
    const target = [220, 155];
    const shotStart = game.shotCount;
    const inputStart = client.inputs.length;
    const fireIntents = () => client.inputs.slice(inputStart).filter(input => input.firePressed);
    await press(target);
    await until('first tap reaches game transport', () => fireIntents().length === 1);
    await press(target);
    const second = await until('second rapid tap reaches game transport', () => fireIntents()[1]);
    await until('server acknowledges both fire intents', () => client.player().ack >= second.seq);
    const afterPair = game.shotCount;
    assert.ok(afterPair - shotStart >= 1 && afterPair - shotStart <= 2,
      'two fire intents cause one or two authoritative shots according to cooldown');
    const afterTaps = await read();
    const pair = afterTaps.events.slice(beforeTaps.events.length)
      .filter(e => e.name === 'pointerup' && e.pointer === 'touch' && e.target === 'CANVAS');
    assert.equal(pair.length, 2, 'both rapid native releases reach the game');
    const interval = pair[1].at - pair[0].at;
    assert.ok(interval < 300, `taps are inside the double-tap interval (${Math.round(interval)} ms)`);
    const acknowledgedTick = client.last.tick;
    await until('starter cooldown elapses', () => client.last.tick >= acknowledgedTick + Math.ceil(WEAPONS[STARTER].cooldown / DT));
    await press(target);
    await until('a subsequent single tap still fires after starter cooldown', () => game.shotCount > afterPair);
    assert.equal(game.shotCount, afterPair + 1);

    const { stick, jump } = await read();
    const controlCount = game.shotCount;
    await touch('touchStart', 1, ...stick);
    await touch('touchMove', 1, stick[0] + 24, stick[1] - 16);
    await until('game receives stick motion', () => Math.hypot(client.inputs.at(-1)?.x, client.inputs.at(-1)?.z) > 0.4);
    await touch('touchStart', 2, ...jump);
    await until('game receives jump and movement in same input', () => {
      const input = client.inputs.at(-1);
      return input?.jump && Math.hypot(input.x, input.z) > 0.4;
    });
    await until('server starts a genuine stick/jump', () => client.player().vy > 0 && !client.player().grounded);
    await touch('touchEnd', 2);
    await touch('touchEnd', 1);
    await until('release clears both controls', () => {
      const input = client.inputs.at(-1);
      return input && !input.jump && Math.hypot(input.x, input.z) === 0;
    });
    assert.equal(game.shotCount, controlCount);
    const final = await read();
    assert.equal(final.scale, 1);
    assert.ok(final.scales.slice(menu.scales.length).every(scale => scale === 1),
      'viewport resize events after page load never expose transient zoom');
    assert.deepEqual(client.errors, []);
    console.log(`Chromium ${browser.version()}: trusted two-finger pinches preserved scale 1 in menu and arena; long press selected nothing; Invert Y and Play remained tappable; rapid taps ${Math.round(interval)} ms apart registered two fire intents and ${afterPair - shotStart} authoritative shot(s), then one after cooldown; simultaneous native stick+jump passed.`);
  } finally { await browser.close(); }
}

const dist = resolve(process.env.QA_DIST ?? 'dist');
if (runChromium) {
  const app = await origin(dist);
  try { await chromiumChecks(app); }
  finally { await app.close(); }
}
if (driver) {
  const fixture = await mkdtemp(join(tmpdir(), 'neon-webkit-touch-'));
  try {
    const html = await readFile(join(dist, 'index.html'), 'utf8');
    const enableTouch = `<script>if (!navigator.maxTouchPoints) Object.defineProperty(navigator, 'maxTouchPoints', {value: 2});(${observeViewport})();</script>`;
    await Promise.all(['index.html', 'assets', 'favicon.ico'].map(name => name === 'index.html'
      ? writeFile(join(fixture, name), html.replace('<head>', `<head>${enableTouch}`))
      : symlink(join(dist, name), join(fixture, name))));
    const app = await origin(fixture);
    try { await checkWebKit(driver, app); }
    finally { await app.close(); }
  } finally { await rm(fixture, { recursive: true }); }
}
