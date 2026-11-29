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
  const input = createInput(canvas);
  input.start(false);
  let pads = [];
  let hidden = false;
  Object.defineProperty(navigator, 'getGamepads', { value: () => pads });
  Object.defineProperty(document, 'hidden', { get: () => hidden });
  window.qa = {
    canvas,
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
    tick() { return { start: input.pollGamepad(), ...input.sample() }; },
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
  return out;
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
}

async function playwright(engine, origin) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage();
    await page.goto(origin);
    verify(await page.evaluate(simulate));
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
    await request('POST', `${session}/url`, { url: origin });
    await until('controller fixture modules loaded', () =>
      request('POST', `${session}/execute/sync`, { script: 'return Boolean(window.qa);', args: [] }));
    verify(await request('POST', `${session}/execute/sync`, { script: `return (${simulate})();`, args: [] }));
    return `${capabilities.browserName} ${capabilities.browserVersion}`;
  } finally {
    await request('DELETE', session);
  }
}

const modules = new Map(await Promise.all([
  ...['input', 'gamepad', 'touch'].map(name => [`/${name}.js`, `client/${name}.js`]),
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
    console.log(`${await run()}: simulated pad lifecycle and mixed input passed without reload`);
  }
} finally {
  server.close();
}
