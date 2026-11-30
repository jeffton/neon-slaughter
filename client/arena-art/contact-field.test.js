import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arenaById } from '../../shared/arena.js';
import { bakeContactField } from './contact-field.js';

function sampler(id) {
  const { min, size, span, data } = bakeContactField(arenaById(id));
  return (...point) => {
    const [x, y, z] = point.map((value, i) => Math.floor((value - min[i]) * size[i] / span[i]));
    return data[(z * size[1] + y) * size[0] + x];
  };
}

test('shaded shelter interiors do not leak onto exposed roofs or glass sky', () => {
  for (const [id, x, z, edge, top] of [
    ['switchyard', 17, 9.3, 2.8, 3.28],
    ['prism', -18, 3, 3.05, 3.78],
    ['prism', -18, -6, 3.05, 3.78],
  ]) {
    const sample = sampler(id);
    assert(sample(x, edge, z) > sample(x, 0.18, z));
    assert(sample(x, 0.18, z) > 0);
    assert.equal(sample(x, top, z), 0);
  }
  assert.equal(sampler('switchyard')(19.5, 2, 0), 0);
});

test('Prism iris contact is localized to the base, not the entire facade or open court', () => {
  const sample = sampler('prism');
  assert(sample(-10.53, 0.18, -11.3) > 0);
  assert.equal(sample(-10.53, 1.5, -11.3), 0);
  assert.equal(sample(-11.3, 0.18, -11.3), 0);
});
