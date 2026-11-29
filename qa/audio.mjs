import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, symlink, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';
import { createArcServer } from '../server/main.js';
import { Game } from '../server/game.js';
import { until } from './browser.mjs';

const baseline = process.env.QA_EXPECT_BASELINE === '1';
const runChromium = process.env.AUDIO_CHROMIUM !== '0';
const webKitDriver = process.env.AUDIO_WEBKIT_WEBDRIVER;
assert.ok(runChromium || webKitDriver, 'enable at least one audio QA browser');
const viewport = { width: 360, height: 420 };
const invoke = (method, ...args) => window.audioQA[method](...args);

async function chromiumRun(origin) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN,
    ignoreDefaultArgs: ['--mute-audio'], args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 0.5, hasTouch: true, isMobile: true });
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    await check(`Chromium ${browser.version()}`, {
      eval: (method, ...args) => page.evaluate(([method, ...args]) => window.audioQA[method](...args), [method, ...args]),
      tap: (x, y) => page.touchscreen.tap(x, y),
      key: value => page.keyboard.press(value),
      reload: () => page.reload({ waitUntil: 'domcontentloaded' }),
      pointer: () => 'touch',
    });
  } finally { await browser.close(); }
}

async function webKitRun(address, origin) {
  async function request(method, path, body) {
    const response = await fetch(`${address}${path}`, { method,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const { value } = await response.json();
    if (!response.ok) throw new Error(`${method} ${path}: ${JSON.stringify(value)}`);
    return value;
  }
  const wpe = process.env.AUDIO_WPE_BIN;
  const alwaysMatch = wpe ? { 'wpe:browserOptions': { binary: wpe, args: ['--automation', '--headless'] } } : {};
  const { sessionId, capabilities } = await request('POST', '/session', { capabilities: { alwaysMatch } });
  const session = `/session/${sessionId}`;
  const execute = (script, args = []) => request('POST', `${session}/execute/sync`, { script, args });
  const actions = source => request('POST', `${session}/actions`, { actions: [source] });
  const tap = (pointer, x, y) => actions({ type: 'pointer', id: pointer, parameters: { pointerType: pointer }, actions: [
    ...(x === undefined ? [] : [{ type: 'pointerMove', x, y, duration: 0, origin: 'viewport' }]),
    { type: 'pointerDown', button: 0 },
    { type: 'pause', duration: 55 },
    { type: 'pointerUp', button: 0 },
  ] });
  try {
    await request('POST', `${session}/window/rect`, { ...viewport, width: 600, height: 520 });
    await request('POST', `${session}/url`, { url: origin });
    const pointer = wpe || process.env.AUDIO_WEBKIT_TOUCH === '1' ? 'touch' : 'mouse';
    await check(`${capabilities.browserName} ${capabilities.browserVersion} (${pointer})`, {
      eval: async (method, ...args) => method === 'interrupt'
        ? request('POST', `${session}/execute/async`, { script: 'const done = arguments[arguments.length - 1]; window.audioQA.interrupt(...Array.from(arguments).slice(0, -1)).then(done, error => done(String(error)));', args })
        : execute(`return (${invoke})(...arguments);`, [method, ...args]),
      tap: (x, y) => tap(pointer, x, y),
      fire: (x, y) => pointer === 'touch' ? tap(pointer, x, y) : xClick(),
      key: key => {
        const value = key === 'Escape' ? '\uE00C' : key;
        return actions({ type: 'key', id: 'keyboard', actions: [{ type: 'keyDown', value }, { type: 'keyUp', value }] });
      },
      reload: () => request('POST', `${session}/refresh`, {}),
      pointer: () => pointer,
    });
  } finally { await request('DELETE', session); }
}

function xClick() {
  execFileSync('python3', ['-c', `
from ctypes import CDLL, c_void_p
from time import sleep
x = CDLL('libX11.so.6')
test = CDLL('libXtst.so.6')
x.XOpenDisplay.restype = c_void_p
display = c_void_p(x.XOpenDisplay(None))
if not display:
    raise RuntimeError('WebKitGTK mouse playback needs the same DISPLAY as WebKitWebDriver')
for down in (1, 0):
    test.XTestFakeButtonEvent(display, 1, down, 0)
    x.XSync(display, 0)
    sleep(0.025)
`]);
}

const peak = frames => Math.max(0, ...frames.map(frame => frame.peak));
const shots = state => state.voices.filter(voice => !voice.loop);

async function check(name, browser) {
  const read = () => browser.eval('read');
  const wait = (label, fn) => until(`${name}: ${label}`, async () => {
    const state = await read();
    assert.deepEqual(state.errors, []);
    return fn(state) && state;
  }, 20_000);
  async function play({ signal = true, initialM = false } = {}) {
    const menu = await wait('game loads', value => value.play && value.playButton && !value.playing);
    if (initialM) {
      await browser.key('m');
      const beforePlay = await read();
      assert.ok(beforePlay.events.slice(menu.events.length).some(([kind, key]) => kind === 'keydown' && key === 'KeyM'),
        'trusted M reached title');
      assert.equal(beforePlay.state ?? null, null, 'title M does not start a context');
    }
    await browser.tap(...menu.playButton);
    const joined = await wait('joined match and audio matches expected state', state => state.health === '100' &&
      state.playing && game.players.size === 1 && (signal
        ? state.state === 'running' && state.rendered.length > 30 && peak(state.rendered) > 0.002
        : state.state === 'suspended')).catch(async error => {
      const state = await read();
      throw new Error(`${error.message}: ${JSON.stringify({ state: state.state, health: state.health,
        playing: state.playing, hidden: state.hidden, events: state.events, time: state.time, resumes: state.resumes,
        samples: state.rendered.length, samplePeak: peak(state.rendered), voices: state.voices, errors: state.errors })}`);
    });
    assert.ok(joined.events.slice(menu.events.length).some(([kind, type]) => kind === 'pointerup' && type === browser.pointer()),
      'trusted Play gesture');
    return joined.aim;
  }
  const aim = await play({ initialM: !baseline });
  const fire = () => (browser.fire ?? browser.tap)(...aim);
  async function audible(label) {
    const before = await read();
    const serverBefore = game.shotCount;
    await fire();
    const next = await wait(`${label}: first gesture schedules one shot and renders it`, state => {
      const shot = shots(state)[shots(before).length];
      return game.shotCount > serverBefore && shot && state.rendered.at(-1)?.at > shot.at + 0.12;
    }).catch(async error => {
      const state = await read();
      throw new Error(`${error.message}: ${JSON.stringify({ state: state.state, blocked: state.blocked,
        resumeMs: state.resumes.slice(before.resumes.length), trustedInput: state.events.slice(before.events.length),
        newShots: shots(state).length - shots(before).length,
        authoritativeShots: game.shotCount - serverBefore, newPCMFrames: state.rendered.length - before.rendered.length })}`);
    });
    const at = shots(next)[shots(before).length].at;
    const pcm = next.rendered.filter(frame => frame.at >= at && frame.at < at + 0.12);
    const bed = peak(before.rendered.filter(frame => frame.at > before.time - 0.12));
    assert.ok(peak(pcm) > Math.max(0.025, bed * 1.35), `${label}: post-compressor shot ${peak(pcm)}, preceding ambience ${bed}`);
    assert.equal(shots(next).length, shots(before).length + 1, `${label}: one shot per tap`);
    if (browser.pointer() === 'touch') assert.equal(game.shotCount, serverBefore + 1, `${label}: one authoritative shot`);
    if (!baseline && next.audioSession != null) assert.equal(next.audioSession, 'playback');
    console.log(`${name} ${label}: post-compressor peak ${peak(pcm).toFixed(4)} (preceding ambience ${bed.toFixed(4)}), resumes ${next.resumes.slice(before.resumes.length).join(', ') || 'none'} ms, session API ${next.audioSession ?? 'absent'}`);
    await sleep(480);
    assert.equal(shots(await read()).length, shots(before).length + 1, `${label}: no delayed duplicate`);
    return next.resumes.slice(before.resumes.length);
  }
  async function silent(label, action) {
    await sleep(160);
    const before = await read();
    await action();
    await sleep(320);
    const after = await read();
    assert.equal(shots(after).length, shots(before).length, `${label}: no shot source`);
    assert.equal(after.state, 'suspended', label);
    assert.equal(after.time, before.time, `${label}: real audio clock remains frozen`);
    assert.ok(peak(after.rendered.filter(frame => frame.at >= before.time)) < 0.001, `${label}: no audible PCM at or after suspension`);
    if (!baseline) {
      if (after.audioSession && label !== 'external interruption') assert.equal(after.audioSession, 'auto');
    }
  }

  await audible('Play starts audio; first shot audible');
  assert.equal(await browser.eval('interrupt', baseline ? 0 : 300), null, 'real context suspension succeeded');
  await silent('external interruption', async () => {});
  if (baseline) {
    const serverBefore = game.shotCount;
    await silent('baseline remains suspended after trusted fire gesture', fire);
    assert.equal(game.shotCount, serverBefore + 1, 'baseline registered the shot despite suspended sound');
    assert.equal((await read()).state, 'suspended');
    console.log(`${name}: trusted ${browser.pointer()} exposed baseline interruption gap`);
    return;
  }
  const resumeTimes = await audible('first shot after interruption and 300 ms simulated wake');
  assert.ok(resumeTimes.some(ms => ms >= 300), 'simulated wake actually delayed resume');
  async function mutedShot(label) {
    const before = game.shotCount;
    await silent(label, async () => {
      await fire();
      await until('server accepted muted shot', () => game.shotCount > before);
    });
  }
  await browser.key('m');
  await wait('M suspends active audio', state => state.state === 'suspended');
  await mutedShot('muted shot');
  await browser.key('m');
  await wait('second M resumes active audio', state => state.state === 'running');
  await audible('unmuted shot');
  await browser.eval('visibility', true);
  await wait('background suspends context', state => state.state === 'suspended');
  await silent('background', async () => {});
  await browser.eval('interrupt');
  await browser.eval('visibility', false);
  await wait('foreground resume without an activation is blocked', state => state.blocked > 0 && state.state === 'suspended');
  await audible('first foreground shot after gesture-required resume');
  await browser.key('m');
  await wait('muted before exit', state => state.state === 'suspended');
  await browser.key('Escape');
  const menu = await wait('returned to the start or resume menu', state => !state.playing);
  await browser.key('m');
  assert.ok((await read()).events.slice(menu.events.length).some(([kind, key]) => kind === 'keydown' && key === 'KeyM'),
    'trusted M reached return-to-menu screen');
  await play({ signal: false });
  await mutedShot('menu M did not unmute this page');
  await browser.reload();
  await play();
  await audible('fresh page plays audio after reload from mute');
  console.log(`${name}: trusted ${browser.pointer()}, active-only M, fresh page default audio and background/foreground passed`);
}

const source = resolve(process.env.QA_DIST ?? 'dist');
const dist = await mkdtemp(join(tmpdir(), 'arena-audio-'));
class TraceGame extends Game {
  shotCount = 0;
  shot(...args) {
    this.shotCount++;
    super.shot(...args);
  }
}
const game = new TraceGame({ bots: 0 });
const app = createArcServer({ game, dist });
try {
  const fixtures = ['audio-probe.js', 'audio-meter.js'];
  const html = await readFile(join(source, 'index.html'), 'utf8');
  await Promise.all([
    symlink(join(source, 'assets'), join(dist, 'assets')),
    ...fixtures.map(name => symlink(new URL(name, import.meta.url).pathname, join(dist, name))),
    writeFile(join(dist, 'index.html'), html.replace('<head>', '<head><script src="/audio-probe.js"></script>')),
  ]);
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  if (runChromium) await chromiumRun(origin);
  if (webKitDriver) await webKitRun(webKitDriver, origin);
} finally {
  await app.close();
  await rm(dist, { recursive: true });
}
