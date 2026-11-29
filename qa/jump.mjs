import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, webkit } from 'playwright';
import { createArcServer } from '../server/main.js';
import { Game } from '../server/game.js';
import { arenas } from '../shared/arena.js';
import { openClient, startTouch, until } from './browser.mjs';

const output = resolve(process.env.QA_OUTPUT ?? 'test-results/jump');
const dist = resolve(process.env.QA_DIST ?? 'dist');
const engine = process.env.QA_JUMP_ENGINE ?? 'chromium';
assert.ok(['chromium', 'webkit'].includes(engine), `Unknown QA_JUMP_ENGINE: ${engine}`);
const cases = ['single', 'between', 'held', 'blur', 'touch', 'touch-cancel', 'gamepad'];
const selected = cases.filter(name => process.env.QA_JUMP_CASE ? name === process.env.QA_JUMP_CASE : engine !== 'webkit' || name === 'single');
assert.ok(selected.length, `Unknown QA_JUMP_CASE: ${process.env.QA_JUMP_CASE}`);
assert.ok(engine !== 'webkit' || selected.every(name => !name.startsWith('touch')), 'Raw touch phases require Chromium CDP');

function trackActualBrowserInput() {
  const events = [];
  let seq, sent = 0, frame = 0;
  function draw() { frame++; requestAnimationFrame(draw); }
  requestAnimationFrame(draw);
  const send = WebSocket.prototype.send;
  WebSocket.prototype.send = function (payload) {
    if (typeof payload === 'string') {
      const cmd = JSON.parse(payload);
      if (cmd.t === 'input') { sent++; seq = cmd.seq; }
    }
    return send.call(this, payload);
  };
  for (const type of ['keydown', 'keyup', 'blur', 'focus', 'pointerdown', 'pointerup', 'pointercancel']) {
    window.addEventListener(type, event => {
      if (event.code && event.code !== 'Space') return;
      if (type.startsWith('pointer') && (event.pointerType !== 'touch' || !event.target.closest?.('#jump'))) return;
      events.push({ type, trusted: event.isTrusted, repeat: event.repeat ?? false, frame, sent, seq, at: performance.now() });
    }, true);
  }
  window.jumpInputEvents = () => events;
}

class JumpMatch extends Game {
  constructor() { super({ bots: 0, arena: { ...arenas[0], pads: [], spawns: [{ x: 0, y: 0, z: 7, yaw: 0 }] } }); }
  states = [];
  step() {
    const state = super.step();
    if (state.players.length) this.states.push({ tick: state.tick, ...state.players[0] });
    return state;
  }
}

const flightTicks = 155;
function trace(states) {
  const flights = [], landings = [];
  for (const [index, state] of states.entries()) {
    const prev = states[index - 1];
    if (prev?.grounded && !state.grounded && state.vy > 0) flights.push(state.tick);
    if (prev && !prev.grounded && state.grounded) landings.push(state.tick);
  }
  return { flights, landings, height: Math.max(...states.map(state => state.y)), last: states.at(-1) };
}

async function runCase(browser, name) {
  const match = new JumpMatch();
  const app = createArcServer({ game: match, dist, transport: { now: () => 1 } });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const mobile = name === 'touch' || name === 'touch-cancel';
  const client = await openClient(browser, origin, name, mobile ? { width: 390, height: 640 } : { width: 800, height: 450 },
    { mobile, ...(process.env.QA_VIDEO && { videoDir: output }) });
  const { page } = client;
  await page.addInitScript(trackActualBrowserInput);
  const history = [];
  const requireTicks = async (label, count) => {
    const target = match.tick + count;
    await until(label, () => (match.states.at(-1)?.tick ?? 0) >= target);
  };
  const fresh = () => until('local authority settled on the ground', () => client.player()?.grounded && client.player()?.ack > 3);
  const keyEvents = () => page.evaluate(() => window.jumpInputEvents());
  const freezeClient = async () => page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 5000));
  function start(label, expected = 1) { return { label, expected, tick: match.tick, packetIndex: client.inputs.length }; }
  function finish(mark) {
    const state = trace(match.states.filter(p => p.tick >= mark.tick));
    const inputs = client.inputs.slice(mark.packetIndex);
    const result = { ...mark, ...state, packetCount: inputs.length, jumpSeqs: inputs.filter(input => input.jump).map(input => input.seq) };
    history.push(result);
    return result;
  }
  async function groundPulse(mark) {
    await until('real input becomes an authoritative ascent', () => match.states.some(p => p.tick > mark.tick && p.vy > 2));
  }
  try {
    if (name === 'between' || name === 'touch-cancel') await page.clock.install();
    await page.goto(origin);
    await freshJoin(client, mobile);
    await fresh();
    await requireTicks('initial idle network samples', 12);
    if (name === 'single' || name === 'between') {
      if (name === 'between') await freezeClient();
      const mark = start(name === 'between' ? 'trusted tap entirely between client frames' : 'single trusted Space press and release');
      await page.keyboard.press('Space');
      const [down, up] = (await keyEvents()).filter(e => e.type === 'keydown' || e.type === 'keyup');
      assert.ok(down.trusted && up.trusted && !down.repeat, 'one genuine Space press and release');
      if (name === 'between') {
        assert.ok(down.sent === up.sent && down.frame === up.frame,
          `frozen client proves tap falls between native samples: ${JSON.stringify([down, up])}`);
        await page.clock.resume();
      }
      await groundPulse(mark);
      await requireTicks('observe several possible repeated jumps after releasing Space', flightTicks);
      finish(mark);
    } else if (name === 'held') {
      const mark = start('held Space with native autorepeat');
      await page.keyboard.down('Space');
      await groundPulse(mark);
      for (let i = 0; i < 4; i++) {
        await requireTicks('real time between autorepeats', 12);
        await page.keyboard.down('Space');
      }
      await requireTicks('hold continues well past the first landing', flightTicks - 48);
      await page.keyboard.up('Space');
      await requireTicks('observe released Space', 32);
      finish(mark);
      const events = await keyEvents();
      assert.equal(events.filter(e => e.type === 'keydown' && e.repeat && e.trusted).length, 4);
      const next = start('new Space press after release');
      await page.keyboard.press('Space');
      await groundPulse(next);
      await requireTicks('second launch and landing', 78);
      finish(next);
    } else if (name === 'blur') {
      const mark = start('real foreground loss while holding Space');
      const before = (await keyEvents()).length;
      await page.keyboard.down('Space');
      await groundPulse(mark);
      await page.evaluate(() => {
        const frame = document.createElement('iframe');
        frame.id = 'jump-focus-probe';
        frame.srcdoc = '<input aria-label="External focus" />';
        frame.style.cssText = 'position:absolute;top:6px;left:6px;width:170px;height:48px;z-index:999';
        document.body.append(frame);
      });
      await page.frameLocator('#jump-focus-probe').getByLabel('External focus').click();
      await until('actual trusted browser blur', async () => (await keyEvents()).slice(before).some(e => e.type === 'blur' && e.trusted));
      await page.locator('#game canvas').click({ position: { x: 220, y: 95 } });
      await page.keyboard.down('Space');
      const events = (await keyEvents()).slice(before);
      const lost = events.findIndex(event => event.type === 'blur' && event.trusted);
      assert.ok(events[0].type === 'keydown' && events[0].trusted && !events[0].repeat);
      const recovered = events.findIndex((event, index) => index > lost && event.type === 'focus' && event.trusted);
      const repeat = events.findIndex((event, index) => index > recovered && event.type === 'keydown' && event.repeat && event.trusted);
      assert.ok(lost > 0 && recovered > lost && repeat > recovered, 'native stale repeat reached the refocused page');
      assert.ok(!events.slice(0, repeat).some(event => event.type === 'keyup'), 'the original Space press is still physically held');
      await requireTicks('held repeat after real blur does not jump again', flightTicks);
      await page.keyboard.up('Space');
      assert.ok((await keyEvents()).slice(before).some(event => event.type === 'keyup' && event.trusted));
      await page.evaluate(() => document.querySelector('#jump-focus-probe').remove());
      finish(mark);
      const next = start('fresh press after blur and key release');
      await page.keyboard.press('Space');
      await groundPulse(next);
      await requireTicks('fresh full flight after blur', 78);
      finish(next);
    } else {
      const touch = mobile && startTouch(client);
      const box = mobile && await page.locator('#jump').boundingBox();
      const press = mobile ? () => touch('touchStart', 1, Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)) :
        () => client.pad(undefined, { 0: 1 });
      const release = mobile ? () => touch('touchEnd', 1) : () => client.pad();
      if (name === 'touch-cancel') {
        await freezeClient();
        const mark = start('native touchCancel discards a pending tap before sampling', 0);
        const before = (await keyEvents()).length;
        await press();
        await touch('touchCancel');
        const [down, cancel] = (await keyEvents()).slice(before);
        assert.ok(down.type === 'pointerdown' && cancel.type === 'pointercancel' && down.trusted && cancel.trusted &&
          down.frame === cancel.frame && down.sent === cancel.sent, 'native press and cancel happen before any game input sample');
        await page.clock.resume();
        await requireTicks('cancelled touch never produces a jump', 78);
        finish(mark);
      } else {
        const mark = start(`hold ${name} through landing`);
        await press();
        await groundPulse(mark);
        await requireTicks(`${name} still held after landing`, flightTicks);
        await release();
        await requireTicks('observed button release while grounded', 16);
        finish(mark);
      }
      const next = start(`fresh ${name} press`);
      await press();
      await groundPulse(next);
      await release();
      await requireTicks('fresh full flight after button release', 78);
      finish(next);
    }
    assert.deepEqual(client.errors, []);
    return { case: name, history, events: await keyEvents(), errors: client.errors };
  } finally {
    await client.context.close();
    const video = page.video();
    if (video) {
      await video.saveAs(join(output, `${name}.webm`));
      await video.delete();
    }
    await app.close();
  }
}

async function freshJoin(client, mobile) {
  if (mobile) await client.page.locator('#start').tap();
  else {
    await until('game is ready to join', () => client.page.locator('#start').isEnabled());
    await client.pad(undefined, { 9: 1 });
    await until('join without pointer lock', () => client.player());
    await client.pad();
  }
}

await mkdir(output, { recursive: true });
const files = await readdir(dist, { recursive: true, withFileTypes: true });
const manifest = Object.fromEntries(await Promise.all(files.filter(entry => entry.isFile()).map(async entry => {
  const path = join(entry.parentPath, entry.name);
  return [path.slice(dist.length + 1), createHash('sha256').update(await readFile(path)).digest('hex')];
})));
const wpeRoot = process.env.QA_WEBKIT_ROOT;
const wpe = wpeRoot ? {
  executablePath: join(wpeRoot, 'bin/MiniBrowser'),
  env: { ...process.env, WEBKIT_EXEC_PATH: join(wpeRoot, 'bin'), WEBKIT_INJECTED_BUNDLE_PATH: join(wpeRoot, 'lib'),
    WEBKIT_INSPECTOR_RESOURCES_PATH: join(wpeRoot, 'share'),
    LD_LIBRARY_PATH: [join(wpeRoot, 'lib'), join(wpeRoot, 'sys/lib'), process.env.QA_WEBKIT_COMPAT].filter(Boolean).join(':') },
} : {};
const browser = await (engine === 'webkit' ? webkit : chromium).launch(engine === 'webkit' ? wpe : {
  executablePath: process.env.CHROME_BIN,
  args: ['--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const result = { engine, browser: browser.version(), dist, manifest, cases: [] };
try {
  for (const name of selected) {
    const observed = await runCase(browser, name);
    result.cases.push(observed);
    for (const phase of observed.history) {
      assert.equal(phase.flights.length, phase.expected, `${name}: ${phase.label}; authoritative takeoffs ${phase.flights.join(', ')}`);
      assert.equal(phase.landings.length, phase.expected, `${name}: ${phase.label}; authoritative landings`);
      assert.equal(phase.jumpSeqs.length, phase.expected, `${name}: ${phase.label}; outgoing jump pulses`);
      assert.ok(phase.last.grounded);
    }
    console.log(`PASS ${name}`);
  }
  result.pass = true;
} catch (error) {
  result.failure = error.message;
  process.exitCode = 1;
  console.error(error);
} finally {
  await browser.close();
  await writeFile(join(output, 'jump.json'), JSON.stringify(result, null, 2));
}
