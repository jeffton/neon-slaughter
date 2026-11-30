import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gaitPose, trackGait } from './locomotion.js';

function pose(state) {
  const out = { legs: [{}, {}] };
  gaitPose(state, out);
  return out;
}

const ground = { x: 0, y: 2, z: 0, yaw: 0, vy: 0, grounded: true, life: 4 };

test('running has alternating stance contacts and reverses the direction of leading legs and shoulder counterpose', () => {
  const run = (vx, vz, phase = 0.13) => {
    const state = {};
    trackGait(state, ground, 0);
    trackGait(state, { ...ground, x: vx / 2, z: vz / 2 }, 0.5);
    state.phase = phase;
    return pose(state);
  };
  const forward = run(0, -8.4);
  assert.equal(forward.legs[0].y, 0);
  assert.ok(forward.legs[1].y > 0.2);
  assert.ok(forward.legs[0].z < forward.legs[1].z);
  assert.ok(forward.twist < 0);
  const backward = run(0, 8.4);
  assert.ok(backward.legs[0].z > backward.legs[1].z);
  assert.ok(backward.twist > 0);
  const nextStep = run(0, -8.4, 0.63);
  assert.equal(nextStep.legs[1].y, 0);
  assert.ok(nextStep.legs[0].y > 0.2);
  const right = run(8.4, 0);
  assert.ok(right.legs[0].x > right.legs[1].x);
  assert.ok(right.legs[0].x - right.legs[1].x > 0.12);
});

test('established stance holds the planted boot at analog speed and through a strafe', () => {
  for (const [vx, vz] of [[0, -3], [8.4, 0]]) {
    const dt = 1 / 60;
    const state = {};
    trackGait(state, ground, 0);
    trackGait(state, { ...ground, x: vx, z: vz }, 1);
    state.phase = 0.05;
    const planted = pose(state).legs[0];
    trackGait(state, { ...ground, x: vx * (1 + dt), z: vz * (1 + dt) }, 1 + dt);
    const next = pose(state).legs[0];
    assert.equal(next.y, 0);
    assert.ok(Math.hypot(vx * dt + next.x - planted.x, vz * dt + next.z - planted.z) < 0.001);
  }
});

test('choppy frames still travel through the gait cycle', () => {
  const state = {};
  trackGait(state, ground, 0);
  trackGait(state, { ...ground, z: -1.7 }, 0.25);
  const phase = state.phase;
  trackGait(state, { ...ground, z: -3.4 }, 0.5);
  assert.notEqual(state.phase, phase);
  assert.ok(pose(state).speed > 6);
});

test('airborne travel does not pump the ground gait, falling extends the legs, and landing compresses once', () => {
  const state = {};
  trackGait(state, ground, 0);
  trackGait(state, { ...ground, z: -0.12 }, 1 / 60);
  const phase = state.phase;
  const rising = { ...ground, grounded: false, y: 2.15, z: -0.24, vy: 7 };
  trackGait(state, rising, 2 / 60);
  const ascent = pose(state);
  trackGait(state, { ...rising, y: 3.1, vy: 0 }, 3 / 60);
  const apex = pose(state);
  trackGait(state, { ...rising, y: 2.12, vy: -7 }, 4 / 60);
  const fall = pose(state);
  assert.equal(state.phase, phase);
  assert.ok(ascent.legs[0].y < apex.legs[0].y);
  assert.ok(fall.legs[0].y < ascent.legs[0].y);
  assert.ok(apex.legs[0].z < apex.legs[1].z);
  trackGait(state, ground, 5 / 60);
  assert.ok(pose(state).drop >= 0.14);
  trackGait(state, ground, 6 / 60);
  assert.ok(state.impact < 1);
  trackGait(state, { ...ground, grounded: false, life: 5, x: 30 }, 7 / 60);
  assert.equal(state.impact, 0);
  assert.equal(state.phase, 0);
  assert.equal(pose(state).speed, 0);
});
