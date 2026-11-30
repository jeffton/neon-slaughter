import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeName } from './names.js';

test('normalizes controls and whitespace without trailing space at the limit', () => {
  assert.equal(normalizeName('  123456789012345 abc\u202e  '), '123456789012345');
  assert.equal(normalizeName('😀'.repeat(17)), '😀'.repeat(16));
});
