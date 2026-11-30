import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';

export async function until(label, fn, timeout = 10_000) {
  const end = performance.now() + timeout;
  do {
    const value = await fn();
    if (value) return value;
    await sleep(40);
  } while (performance.now() < end);
  assert.fail(`Timed out: ${label}`);
}

function installBrowserObservers() {
  let previous;
  let times = [];
  function frame(t) {
    if (previous !== undefined) times.push(t - previous);
    previous = t;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  const pad = {
    index: 0, id: 'QA Standard Controller', mapping: 'standard', connected: true,
    axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    get timestamp() { return performance.now(); },
  };
  let gamepadConnected = false;
  const readPads = navigator.getGamepads.bind(navigator);
  Object.defineProperty(navigator, 'getGamepads', { value: () => gamepadConnected ? [pad] : readPads() });
  window.nativeQA = {
    startFrames() { times = []; previous = undefined; },
    frames: () => times,
    controller(axes, buttons) {
      const first = !gamepadConnected;
      gamepadConnected = true;
      pad.axes = axes;
      pad.buttons.forEach((button, i) => {
        const value = buttons[i] ?? 0;
        Object.assign(button, { value, pressed: value > 0.5, touched: value > 0 });
      });
      if (first) dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }));
    },
  };
}

function traceSocket(client, route) {
  const upstream = route.connectToServer();
  client.routes.push(route);
  let active = true;
  const pending = new Set();
  function forward(raw, sender, side) {
    const message = JSON.parse(raw.toString());
    if (side === 'in' && Array.isArray(message.players) && client.skipSnapshot?.(message)) return;
    const impaired = client.fault && (side === 'out' ? message.t === 'input' : Array.isArray(message.players));
    if (impaired && ++client.fault[side] % 5 === 0) {
      client.fault.dropped[side]++;
      return;
    }
    const send = () => {
      if (!active) return;
      recordPacket(client, message, side);
      sender.send(raw);
    };
    if (!impaired) return send();
    const timer = setTimeout(() => {
      pending.delete(timer);
      send();
    }, client.fault.delay);
    pending.add(timer);
  }
  function close() {
    active = false;
    for (const timer of pending) clearTimeout(timer);
    pending.clear();
  }
  route.onMessage(raw => forward(raw, upstream, 'out'));
  upstream.onMessage(raw => forward(raw, route, 'in'));
  route.onClose((code, reason) => {
    client.closes.push({ side: 'browser', code, reason });
    close();
    upstream.close({ code, reason });
  });
  upstream.onClose((code, reason) => {
    client.closes.push({ side: 'server', code, reason });
    close();
    route.close({ code, reason });
  });
}

function recordPacket(client, message, side) {
  if (side === 'out' && message.t === 'input') client.inputs.push(message);
  if (side !== 'in') return;
  if (message.t === 'hello') {
    client.id = message.id;
    client.joins.push(message.id);
  }
  if (Array.isArray(message.players)) client.snapshots.push(message);
}

async function observeSocket(client) {
  const cdp = await client.context.newCDPSession(client.page);
  await cdp.send('Network.enable');
  const match = new Set();
  cdp.on('Network.webSocketCreated', ({ requestId, url }) => {
    if (new URL(url).pathname === '/socket') match.add(requestId);
  });
  for (const [event, side] of [['Sent', 'out'], ['Received', 'in']]) {
    cdp.on(`Network.webSocketFrame${event}`, ({ requestId, response }) => {
      if (match.has(requestId) && response.opcode === 1) recordPacket(client, JSON.parse(response.payloadData), side);
    });
  }
}

export async function openClient(browser, origin, name, viewport, { mobile = false, videoDir, direct = false } = {}) {
  const context = await browser.newContext({
    viewport, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile,
    ...(videoDir && { recordVideo: { dir: videoDir, size: viewport } }),
  });
  const page = await context.newPage();
  const client = {
    name, page, context, routes: [], joins: [], closes: [], inputs: [], snapshots: [], errors: [],
    get last() { return this.snapshots.at(-1); },
    player(id = this.id) { return this.last?.players.find(player => player.id === id); },
    async go() {
      const count = client.joins.length;
      await page.goto(origin);
      await page.locator('#start').click();
      await until(`${name} joined`, () => client.joins.length > count && client.player());
    },
    pad(axes = [0, 0, 0, 0], buttons = {}) {
      return page.evaluate(([axes, buttons]) => window.nativeQA.controller(axes, buttons), [axes, buttons]);
    },
  };
  page.on('pageerror', error => client.errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') client.errors.push(msg.text()); });
  page.on('response', response => { if (response.status() >= 400) client.errors.push(`${response.status()} ${response.url()}`); });
  await page.addInitScript(installBrowserObservers);
  if (direct) await observeSocket(client);
  else await page.routeWebSocket(url => url.pathname === '/socket', route => traceSocket(client, route));
  return client;
}

export function startFault(client, delay = 90) {
  const fault = { delay, in: 0, out: 0, dropped: { in: 0, out: 0 } };
  client.fault = fault;
  return fault;
}

export function startTouch(client) {
  const points = new Map();
  const cdp = client.context.newCDPSession(client.page);
  return async (type, id, x, y) => {
    if (type === 'touchEnd' || type === 'touchCancel') {
      const touchPoints = id === undefined ? [] : [points.get(id)];
      await (await cdp).send('Input.dispatchTouchEvent', { type, touchPoints });
      if (id === undefined) points.clear();
      else points.delete(id);
      return;
    }
    const point = { id, x, y };
    points.set(id, point);
    await (await cdp).send('Input.dispatchTouchEvent', { type, touchPoints: [point] });
  };
}

export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export async function frames(client, duration = 2000) {
  await client.page.bringToFront();
  await client.page.evaluate(() => window.nativeQA.startFrames());
  await sleep(duration);
  const values = await client.page.evaluate(() => window.nativeQA.frames());
  values.sort((a, b) => a - b);
  assert.ok(values.length > 1, 'Chromium delivered frame callbacks');
  return { intervals: values.length, medianMs: values[Math.floor(values.length / 2)],
    p95Ms: values[Math.floor(values.length * 0.95)], maxMs: values.at(-1) };
}
