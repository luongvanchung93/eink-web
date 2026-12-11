import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { advTimeBytes, advHex } = require('../adv.js');
const date = new Date(2026, 11, 11, 20, 45, 30);

test('encodes the known advertising vector as 14 bytes', () => {
  const bytes = advTimeBytes(date, 7, 1, 0x40);
  assert.equal(bytes.length, 14);
  assert.equal(advHex(bytes), '454B01071A0C0B142D1E050140DE');
});

test('checksums bytes from index 2 through the second-to-last byte', () => {
  const bytes = advTimeBytes(date, 255, 1, 0x40);
  const sum = bytes.slice(2, -1).reduce((total, byte) => total + byte, 0);
  assert.equal(bytes.at(-1), sum & 0xFF);
});

test('masks the sequence number to eight bits', () => {
  assert.deepEqual(advTimeBytes(date, 263, 1, 0x40), advTimeBytes(date, 7, 1, 0x40));
});

test('encodes Sunday as weekday zero', () => {
  const sunday = new Date(2026, 11, 13, 20, 45, 30);
  assert.equal(advTimeBytes(sunday, 7, 1, 0x40)[10], 0);
});
