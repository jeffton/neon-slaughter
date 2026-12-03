import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bindGamepad } from './gamepad.js';

test('life transitions keep held sticks but require a fresh jump or trigger press', (t) => {
  const window = new EventTarget();
  const pad = {
    index: 0, id: 'pad', connected: true, axes: [0.7, 0, 0.4, 0],
    buttons: Array.from({ length: 10 }, () => ({ pressed: false })),
  };
  const globals = {
    addEventListener: window.addEventListener.bind(window),
    document: new EventTarget(),
    navigator: { getGamepads: () => [pad] },
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const gamepad = bindGamepad();
  pad.buttons[0].pressed = true;
  gamepad.poll();
  const [lookX, lookY] = gamepad.controls.slice(2, 4);
  assert.ok(lookX > 0);
  assert.equal(lookY, 0);
  assert.deepEqual(gamepad.controls.slice(0, 6), [0.7, 0, lookX, lookY, 1, 0]);
  pad.buttons[7].pressed = true;
  gamepad.clearActions();
  assert.deepEqual(gamepad.controls.slice(0, 6), [0.7, 0, lookX, lookY, 0, 0]);
  for (let frame = 0; frame < 2; frame++) {
    gamepad.poll();
    assert.deepEqual(gamepad.controls.slice(0, 6), [0.7, 0, lookX, lookY, 0, 0]);
  }
  pad.buttons[0].pressed = false;
  pad.buttons[7].pressed = false;
  gamepad.poll();
  pad.buttons[0].pressed = true;
  pad.buttons[7].pressed = true;
  gamepad.poll();
  assert.deepEqual(gamepad.controls.slice(0, 6), [0.7, 0, lookX, lookY, 1, 1]);
});
