import assert from 'node:assert/strict';
import { until } from './browser.mjs';
import { checkCss } from './touch-viewport-observe.mjs';

export async function checkWebKit(driver, app) {
  async function request(method, path, body) {
    const response = await fetch(`${driver}${path}`, { method,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const { value } = await response.json();
    if (!response.ok) throw new Error(`${method} ${path}: ${JSON.stringify(value)}`);
    return value;
  }
  const { sessionId, capabilities } = await request('POST', '/session', { capabilities: { alwaysMatch: {} } });
  const session = `/session/${sessionId}`;
  const execute = script => request('POST', `${session}/execute/sync`, { script, args: [] });
  const read = () => execute('return window.viewportQA.read()');
  const pointer = (type, actions) => request('POST', `${session}/actions`, { actions: [{
    type: 'pointer', id: type, parameters: { pointerType: type }, actions,
  }] });
  const move = ([x, y], duration = 0) => ({ type: 'pointerMove', x, y, duration, origin: 'viewport' });
  const down = { type: 'pointerDown', button: 0 };
  const up = { type: 'pointerUp', button: 0 };
  const tap = (type, point) => pointer(type, [move(point), down, up]);
  try {
    await request('POST', `${session}/window/rect`, { width: 600, height: 720 });
    await request('POST', `${session}/url`, { url: app.url });
    await until('WebKitGTK menu is available', () => execute("return !document.querySelector('#start').disabled"));
    const menu = await read();
    checkCss(menu);
    assert.ok(menu.touchPoints > 0, 'touch-capable branch enabled before application startup');
    assert.deepEqual(await execute('return window.viewportQA.gestures()'), [true, true], 'synthetic Safari gesture events are cancellable');

    const type = process.env.QA_VIEWPORT_WEBKIT_TOUCH === '1' ? 'touch' : 'mouse';
    const [x, y] = menu.title;
    const held = await read();
    await pointer(type, [move([x - 50, y]), down, { type: 'pause', duration: 650 }, move([x + 50, y], 160), up]);
    const dragged = await read();
    assert.equal(dragged.selected, '', 'native long press/deliberate drag leaves the title unselected');
    const dragEvents = dragged.events.slice(held.events.length);
    assert.ok(dragEvents.some(event => event.name === 'pointerdown' && event.pointer === type));
    assert.ok(!dragEvents.some(event => event.name === 'selectstart'));
    await tap(type, menu.invert);
    assert.equal((await read()).inverted, !menu.inverted);
    await tap(type, menu.invert);
    assert.equal((await read()).inverted, menu.inverted);
    const prePlay = await read();
    await tap(type, menu.start);
    await until('trusted WebKit Play joins local match', () => app.game.players.size === 1);
    const final = await read();
    assert.ok(final.events.slice(prePlay.events.length).some(event => event.name === 'pointerup' && event.pointer === type && event.target === 'start'));
    assert.equal(final.scale, 1);
    assert.ok(final.scales.slice(menu.scales.length).every(scale => scale === 1));
    console.log(`${capabilities.browserName} ${capabilities.browserVersion}: native ${type} selection, Invert Y and Play passed; synthetic gesturestart/gesturechange canceled with touch capability emulated on non-touch hosts. Callout CSS support: ${menu.iOSQuery}.`);
  } finally { await request('DELETE', session); }
}
