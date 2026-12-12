import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium, webkit } from 'playwright';
import { until } from './browser.mjs';

const fixture = `<canvas></canvas><div class="hidden" id="overlay"></div>
<div id="stick"><i></i></div><button id="jump"></button>
<script type="module">
  import { createInput } from '/input.js';
  const canvas = document.querySelector('canvas');
  const modes = [];
  const input = createInput(canvas, mode => modes.push(mode));
  input.start(false);
  let pads = [];
  let hidden = false;
  Object.defineProperty(navigator, 'getGamepads', { value: () => pads });
  Object.defineProperty(document, 'hidden', { get: () => hidden });
  window.qa = {
    canvas, input, modes,
    pad(index, { id = 'Controller', axes = [0, 0, 0, 0], down = [], connected = true } = {}) {
      return { index, id, axes, connected, buttons: Array.from({length: 17}, (_, i) => ({ pressed: down.includes(i) })) };
    },
    show(...list) { pads = list; },
    visibility(value) {
      hidden = value;
      document.dispatchEvent(new Event('visibilitychange'));
    },
    connection(type, pad) {
      dispatchEvent(Object.assign(new Event('gamepad' + type), { gamepad: pad }));
    },
    tick(dt = 1 / 60) {
      const start = input.pollGamepad();
      input.lookWithGamepad(dt);
      return { start, ...input.sample() };
    },
    invertY(value) { input.setInvertY(value); },
    sample() { return input.sample(); },
  };
</script>`;

function simulate() {
  const { canvas, pad, show, tick, sample, visibility, connection } = window.qa;
  const out = {};
  const idle = pad(0, { id: 'Idle', axes: [0.1, 0, 0, 0] });
  const two = pad(2, { axes: [0, -1, 0.5, 0], down: [9, 7, 0] });
  show(idle, null, two);
  out.join = tick();
  out.held = tick();
  const updated = pad(2, { axes: [0.45, 0, -0.3, 0], down: [7] });
  show(idle, null, updated);
  out.freshSnapshot = tick();
  connection('disconnected', updated);
  out.disconnectBeforePoll = sample();
  out.staleSlot = tick();
  show(idle, null, pad(2, { connected: false, down: [7] }));
  out.disconnectedObject = tick();
  show(idle, null, null, pad(3, { axes: [0, -1, 0, 0], down: [7] }));
  out.newIndex = tick();
  show(pad(0, { id: 'Idle', axes: [-1, 0, 0, 0] }), null, null, pad(3, { down: [7] }));
  out.takeover = tick();
  show(idle, null, null, pad(3, { down: [7] }));
  out.heldInactive = tick();
  show(idle, null, null, pad(3, { id: 'Replacement', axes: [0, -1, 0, 0], down: [7] }));
  out.replacement = tick();
  visibility(true);
  out.hidden = tick();
  visibility(false);
  out.returnHeld = tick();
  show(idle, null, null, pad(3, { id: 'Replacement', axes: [1, 1, 0, 0], down: [7] }));
  out.newAxisAndReversalWhileHeld = tick();
  show(idle, null, null, pad(3, { id: 'Replacement' }));
  tick();
  const rearmed = pad(3, { id: 'Replacement', axes: [0, -1, 0, 0], down: [7] });
  show(idle, null, null, rearmed);
  out.rearmed = tick();
  dispatchEvent(new Event('blur'));
  out.blurred = tick();
  dispatchEvent(new Event('focus'));
  show(idle, null, null, pad(3, { id: 'Replacement' }));
  tick();
  show(idle, null, null, rearmed);
  out.focused = tick();
  connection('disconnected', rearmed);
  out.staleSameSlot = tick();
  const back = pad(3, { id: rearmed.id, axes: [-1, 0, 0, 0], down: [7, 9] });
  show(idle, null, null, back);
  out.sameSlotPollOnly = tick();
  show(idle, null, null, pad(3, { id: rearmed.id, axes: [-1, 0, 0, 0] }));
  tick();
  show(idle, null, null, back);
  out.pollOnlyTriggerRearmed = tick();
  connection('disconnected', back);
  tick();
  connection('connected', back);
  out.sameSlotReconnected = tick();
  show(idle, null, null, null);
  out.silentDisconnect = tick();
  show(idle, null, null, pad(3, { id: rearmed.id, axes: [-0.5, 0, 0, 0] }));
  Object.defineProperty(document, 'pointerLockElement', { value: canvas });
  dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
  dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
  out.keyboardMouse = tick();
  dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
  dispatchEvent(new MouseEvent('mouseup', { button: 0 }));
  canvas.setPointerCapture = () => {};
  for (const event of ['pointerdown', 'pointerup']) {
    canvas.dispatchEvent(new PointerEvent(event, { pointerType: 'touch', pointerId: 42 }));
  }
  out.touch = tick();
  const first = pad(0, { axes: [0, 0, 1, 0] });
  const second = pad(1);
  show(first, second);
  out.firstAims = tick();
  second.axes = [0, 0, 0.1, 0.1];
  out.secondJitters = tick();
  second.axes = [0, 0, 0, 0];
  out.firstStillAims = tick();
  second.axes = [0, 0, -0.8, 0];
  out.secondAims = tick();
  first.axes = [0, 0, -1, 0];
  out.firstReverses = tick();
  show();
  tick();
  const idleFirst = pad(0);
  const idleSecond = pad(1);
  show(idleFirst, idleSecond);
  tick();
  idleFirst.axes = [0, 0, 0.1, 0.1];
  idleSecond.buttons[9].pressed = true;
  out.jitterAndStart = tick();
  return out;
}

function simulateRumble() {
  const { input, pad, show, tick, visibility, connection } = window.qa;
  const calls = [];
  const first = pad(0, { down: [7] });
  const second = pad(1);
  Object.defineProperty(navigator, 'vibrate', { value: () => { calls.push('phone'); return true; } });
  first.vibrationActuator = {
    async playEffect(type, cue) { calls.push(cue.duration); },
    async reset() { calls.push('reset'); },
  };
  show(first, second);
  tick();
  input.injury();
  input.shot('stitch');
  input.frag();
  dispatchEvent(new Event('blur'));
  dispatchEvent(new Event('focus'));
  first.buttons[7].pressed = false;
  tick();
  first.buttons[7].pressed = true;
  tick();
  input.shot('orb');
  visibility(true);
  visibility(false);
  first.buttons[7].pressed = false;
  tick();
  first.buttons[7].pressed = true;
  tick();
  input.shot('fan');
  input.clearForRespawn();
  first.buttons[7].pressed = false;
  tick();
  first.buttons[7].pressed = true;
  tick();
  input.shot('lance');
  connection('disconnected', first);
  show(null, second);
  second.buttons[7].pressed = true;
  tick();
  input.shot('stitch');
  input.injury();
  input.clear();
  return calls;
}

function verifyRumble(calls) {
  assert.deepEqual(calls, [90, 'reset', 62, 'reset', 50, 'reset', 38, 'reset'],
    'injury wins overlap; blur, hidden, respawn and disconnect stop the motor; unsupported pad stays silent');
}

function simulateHybrid() {
  const { canvas, input, modes, pad, show, tick, visibility } = window.qa;
  const calls = [];
  const controller = pad(0, { down: [8] });
  controller.vibrationActuator = {
    effects: [],
    playEffect() { calls.push('requested'); return new Promise(resolve => this.complete = resolve); },
    async reset() { calls.push('reset'); this.complete('preempted'); },
  };
  Object.defineProperty(navigator, 'vibrate', { value: ms => { calls.push(ms); return true; } });
  show(controller);
  tick();
  controller.buttons[8].pressed = false;
  controller.buttons[7].pressed = true;
  tick();
  input.shot('stitch');
  visibility(true);
  tick();
  visibility(false);
  controller.buttons[7].pressed = false;
  tick();
  dispatchEvent(new Event('blur'));
  tick();
  dispatchEvent(new Event('focus'));
  tick();
  canvas.setPointerCapture = () => {};
  const touch = type => canvas.dispatchEvent(new PointerEvent(type, {
    bubbles: true, pointerId: 7, pointerType: 'touch',
  }));
  touch('pointerdown');
  tick();
  controller.buttons[0].pressed = true;
  const jump = tick();
  touch('pointerup');
  const tap = tick();
  if (tap.firePressed) input.shot('stitch');
  input.release();
  tick();
  const tapModes = [...modes];
  controller.buttons[7].pressed = true;
  tick();
  touch('pointerdown');
  touch('pointerup');
  const cooling = tick();
  const ready = tick();
  if (ready.fire && !ready.firePressed) input.shot('stitch');
  input.clear();
  return { calls, modes: tapModes, jump: jump.jump, fired: tap.firePressed, cooling: cooling.firePressed };
}

function verifyHybrid({ calls, modes, jump, fired, cooling }) {
  assert.deepEqual(modes, ['gamepad', 'touch'], 'View selects controller; focus and held touch do not flicker');
  assert.ok(jump && fired && cooling);
  assert.deepEqual(calls, ['requested', 'reset', 22, 0, 'requested', 'reset'],
    'cancel pending rumble; tap fires on phone; expired tap does not reroute the held trigger');
}

function simulateAim() {
  const { pad, show, tick, sample, invertY, connection } = window.qa;
  const controller = pad(0);
  show(controller);
  const aim = (x, y) => controller.axes = [0, 0, x, y];
  const integrate = (x, y, hz = 60) => {
    const before = tick(0);
    aim(x, y);
    let after;
    const frames = Math.round(hz / 10);
    for (let frame = 0; frame < frames; frame++) after = tick(1 / hz);
    aim(0, 0);
    return { yaw: (after.yaw - before.yaw) * hz / frames, pitch: (after.pitch - before.pitch) * hz / frames };
  };
  const neutral = integrate(0.09, -0.09);
  const diagonal = integrate(0.5 / Math.SQRT2, 0.5 / Math.SQRT2);
  const smallDiagonal = integrate(0.12, -0.12);
  const [fine, low, medium] = [0.18, 0.34, 0.5].map(x => integrate(x, 0));
  const full = integrate(1, 0);
  const squareCorner = integrate(1, -1);
  const yawAtRates = [30, 60, 120, 144].map(hz => integrate(0.5, 0, hz).yaw);
  aim(0.6, 0.05);
  const heldPose = tick();
  connection('disconnected', controller);
  aim(0.6, -0.05);
  const stale = tick();
  aim(0, 0);
  tick();
  aim(0.6, 0.05);
  const resumed = tick();
  const sampled = sample();
  aim(0, 0);
  const released = tick();
  const normal = integrate(0.5, 0.5);
  invertY(true);
  const inverted = integrate(0.5, 0.5);
  return { neutral, diagonal, smallDiagonal, fine, low, medium, full, squareCorner, yawAtRates, heldPose, stale, resumed, sampled, released, normal, inverted };
}

function verifyAim({ neutral, diagonal, smallDiagonal, fine, low, medium, full, squareCorner, yawAtRates, heldPose, stale, resumed, sampled, released, normal, inverted }) {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} vs ${b}`);
  const pitchScale = -full.yaw / squareCorner.pitch / Math.SQRT2;
  assert.deepEqual(neutral, { yaw: 0, pitch: 0 });
  assert.ok(smallDiagonal.yaw < 0 && smallDiagonal.yaw > medium.yaw);
  near(low.yaw - fine.yaw, medium.yaw - low.yaw);
  near(diagonal.yaw * Math.SQRT2, medium.yaw);
  near(diagonal.pitch * pitchScale, diagonal.yaw);
  near(Math.hypot(squareCorner.yaw, squareCorner.pitch * pitchScale), -full.yaw);
  assert.ok(full.yaw < medium.yaw);
  for (const speed of yawAtRates) near(speed, medium.yaw);
  near(stale.yaw, heldPose.yaw);
  assert.ok(resumed.yaw < stale.yaw);
  near(sampled.yaw, resumed.yaw);
  near(released.yaw, sampled.yaw);
  near(released.pitch, sampled.pitch);
  assert.ok(inverted.pitch > 0 && normal.pitch < 0);
  near(inverted.pitch, -normal.pitch);
  near(inverted.yaw, normal.yaw);
}

function verify(traces) {
  const flat = ({ x, z, fire, jump }) => [x, z, fire, jump];
  const neutral = [0, 0, false, false];
  assert.equal(traces.join.start, true);
  assert.equal(traces.held.start, false);
  assert.deepEqual(flat(traces.join), [0, 1, true, true]);
  assert.deepEqual(flat(traces.held), [0, 1, true, false]);
  assert.equal(traces.freshSnapshot.x, 0.45);
  assert.ok(traces.freshSnapshot.yaw > traces.held.yaw);
  for (const key of ['disconnectBeforePoll', 'staleSlot', 'disconnectedObject', 'heldInactive', 'hidden', 'returnHeld', 'blurred', 'staleSameSlot', 'silentDisconnect']) {
    assert.deepEqual(flat(traces[key]), neutral, key);
  }
  for (const key of ['newIndex', 'replacement', 'rearmed', 'focused']) {
    assert.deepEqual(flat(traces[key]), [0, 1, true, false], key);
  }
  assert.deepEqual(flat(traces.takeover), [-1, 0, false, false]);
  const diagonal = 1 / Math.SQRT2;
  assert.deepEqual(flat(traces.newAxisAndReversalWhileHeld), [diagonal, -diagonal, false, false]);
  assert.equal(traces.sameSlotPollOnly.start, true);
  assert.deepEqual(flat(traces.sameSlotPollOnly), [-1, 0, false, false]);
  assert.deepEqual(flat(traces.pollOnlyTriggerRearmed), [-1, 0, true, false]);
  assert.deepEqual(flat(traces.sameSlotReconnected), [-1, 0, true, false]);
  const mixedLength = Math.hypot(0.5, 1);
  assert.deepEqual(flat(traces.keyboardMouse), [-0.5 / mixedLength, 1 / mixedLength, true, false]);
  assert.equal(traces.touch.firePressed, true);
  assert.equal(traces.touch.x, -0.5);
  const firstTurn = traces.firstAims.yaw - traces.touch.yaw;
  assert.ok(firstTurn < 0);
  assert.ok(Math.abs(traces.secondJitters.yaw - traces.firstAims.yaw - firstTurn) < 1e-10);
  assert.ok(Math.abs(traces.firstStillAims.yaw - traces.secondJitters.yaw - firstTurn) < 1e-10);
  assert.ok(traces.secondAims.yaw > traces.firstStillAims.yaw);
  assert.ok(Math.abs(traces.firstReverses.yaw - traces.secondAims.yaw + firstTurn) < 1e-10);
  assert.equal(traces.jitterAndStart.start, true);
  assert.equal(traces.jitterAndStart.yaw, traces.firstReverses.yaw);
}

const scenarios = [
  [simulate, verify], [simulateAim, verifyAim],
  [simulateRumble, verifyRumble], [simulateHybrid, verifyHybrid],
];

async function playwright(engine, origin) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage();
    for (const [run, check] of scenarios) {
      await page.goto(origin);
      check(await page.evaluate(run));
    }
    return `${engine.name()} ${browser.version()}`;
  } finally {
    await browser.close();
  }
}

async function webDriver(address, origin) {
  async function request(method, path, body) {
    const response = await fetch(`${address}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const { value } = await response.json();
    assert.ok(response.ok, JSON.stringify(value));
    return value;
  }
  const { sessionId, capabilities } = await request('POST', '/session', { capabilities: { alwaysMatch: {} } });
  const session = `/session/${sessionId}`;
  try {
    for (const [run, check] of scenarios) {
      await request('POST', `${session}/url`, { url: origin });
      await until('controller fixture modules loaded', () =>
        request('POST', `${session}/execute/sync`, { script: 'return Boolean(window.qa);', args: [] }));
      check(await request('POST', `${session}/execute/sync`, { script: `return (${run})();`, args: [] }));
    }
    return `${capabilities.browserName} ${capabilities.browserVersion}`;
  } finally {
    await request('DELETE', session);
  }
}

const modules = new Map(await Promise.all([
  ...['input', 'gamepad', 'touch', 'haptics'].map(name => [`/${name}.js`, `client/${name}.js`]),
  ...['motion', 'arena'].map(name => [`/shared/${name}.js`, `shared/${name}.js`]),
].map(async ([path, file]) => [path, await readFile(new URL(`../${file}`, import.meta.url))])));
const server = createServer((req, res) => {
  if (req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html' }).end(fixture);
  } else if (modules.has(req.url)) {
    res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(modules.get(req.url));
  } else {
    res.writeHead(404).end();
  }
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
const webkitDriver = process.env.GAMEPAD_WEBKIT_WEBDRIVER;
try {
  for (const run of [() => playwright(chromium, origin), () => webkitDriver ? webDriver(webkitDriver, origin) : playwright(webkit, origin)]) {
    console.log(`${await run()}: simulated pad lifecycle, frame-rate-independent aim and mixed input passed`);
  }
} finally {
  server.close();
}
