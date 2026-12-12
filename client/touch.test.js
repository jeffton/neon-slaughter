import test from 'node:test';
import assert from 'node:assert/strict';
import { bindTouch } from './touch.js';

test('respawn preserves only a captured walking touch and follows drag, release and cancellation', (t) => {
  const canvas = new EventTarget();
  const stick = new EventTarget();
  const jumpButton = new EventTarget();
  const knob = { style: {} };
  const captured = new Set();
  for (const element of [canvas, stick, jumpButton]) element.setPointerCapture = id => captured.add(id);
  stick.hasPointerCapture = id => captured.has(id);
  stick.querySelector = () => knob;
  stick.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 });
  globalThis.document = { querySelector: selector => selector === '#stick' ? stick : jumpButton };
  t.after(() => { delete globalThis.document; });
  let axis, jumping;
  let shots = 0;
  const { clear } = bindTouch(canvas, {
    aim() { assert.fail('pre-death aiming pointer leaks'); },
    shoot() { shots++; },
    move(x, z) { axis = [x, z]; },
    jump(down) { jumping = down; },
  });
  const pointer = (element, type, pointerId, clientX, clientY, pointerType = 'touch') => {
    element.dispatchEvent(Object.assign(new Event(type), { pointerId, clientX, clientY, pointerType }));
  };
  pointer(stick, 'pointerdown', 1, 50, 10);
  pointer(canvas, 'pointerdown', 2, 200, 200);
  pointer(jumpButton, 'pointerdown', 3, 200, 200);
  clear(true);
  assert.deepEqual(axis, [0, 0.8]);
  assert.equal(jumping, false);
  pointer(canvas, 'pointermove', 2, 230, 220);
  pointer(canvas, 'pointerup', 2, 230, 220);
  assert.equal(shots, 0);
  pointer(stick, 'pointermove', 1, 10, 50);
  clear(true);
  assert.ok(axis[0] < -0.79 && axis[1] === 0);
  pointer(stick, 'pointerup', 1);
  assert.deepEqual(axis, [0, 0]);

  for (const type of ['pointercancel', 'lostpointercapture']) {
    pointer(stick, 'pointerdown', 1, 50, 10);
    clear(true);
    pointer(stick, type, 1);
    clear(true);
    assert.deepEqual(axis, [0, 0]);
  }
  pointer(stick, 'pointerdown', 1, 50, 10);
  captured.delete(1);
  clear(true);
  assert.deepEqual(axis, [0, 0]);
  pointer(stick, 'pointerdown', 1, 50, 10, 'mouse');
  clear(true);
  assert.deepEqual(axis, [0, 0]);
  pointer(stick, 'pointerdown', 1, 50, 10);
  clear();
  assert.deepEqual(axis, [0, 0]);
  assert.equal(knob.style.transform, '');
});
