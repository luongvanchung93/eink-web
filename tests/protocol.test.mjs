import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';

function loadScripts(files, bindings, globals = {}) {
  const context = createContext(globals);
  for (const filename of files) {
    const source = readFileSync(new URL(`../${filename}`, import.meta.url), 'utf8');
    runInContext(source, context, { filename });
  }
  return runInContext(bindings, context);
}

const { EpdLink, crc16 } = loadScripts(['ble.js'], '({ EpdLink, crc16 })', {
  setTimeout, clearTimeout,
});
const { dynamicLines, unpackPlanes } = loadScripts(
  ['font.js', 'render.js'], '({ dynamicLines, unpackPlanes })',
);

function captureWrites() {
  const link = new EpdLink(() => {});
  const writes = [];
  link.chr = {
    async writeValueWithResponse(packet) {
      writes.push(Array.from(packet));
      link.onNotify([packet[0] | 0x80, 0]);
    },
    async writeValueWithoutResponse(packet) {
      writes.push(Array.from(packet));
    },
  };
  return { link, writes };
}

test('CRC-16/CCITT-FALSE matches the standard and empty vectors', () => {
  assert.equal(crc16(Buffer.from('123456789', 'ascii')), 0x29B1);
  assert.equal(crc16(new Uint8Array()), 0xFFFF);
});

test('SET_TIME writes the local date, time, and weekday', async () => {
  const { link, writes } = captureWrites();
  await link.setTime(new Date(2024, 0, 7, 14, 5, 9));
  assert.deepEqual(writes, [[0x01, 24, 1, 7, 14, 5, 9, 0]]);
});

test('image upload writes 16-byte chunks with little-endian offsets', async () => {
  const { link, writes } = captureWrites();
  const data = Uint8Array.from({ length: 259 }, (_, i) => i & 0xFF);
  await link.uploadPlane(1, data, true);

  assert.equal(writes.length, 19);
  assert.ok(writes.every((packet) => packet.length <= 20));
  assert.deepEqual(writes[0], [0x03, 1, 0x03, 0x01]);
  for (const [i, packet] of writes.slice(1, -1).entries()) {
    const offset = i * 16;
    assert.deepEqual(packet, [0x04, offset & 0xFF, offset >> 8,
      ...data.slice(offset, offset + 16)]);
  }
  const crc = crc16(data);
  assert.deepEqual(writes.at(-1), [0x05, 1, crc & 0xFF, crc >> 8]);
});

test('clock formats 24-hour and 12-hour time', () => {
  const now = new Date(2024, 0, 7, 14, 5);
  assert.deepEqual(Array.from(dynamicLines({ type: 'clock' }, now)), ['14:05']);
  assert.deepEqual(Array.from(dynamicLines({ type: 'clock', h12: true }, now)), ['02:05']);
});

test('calendar formats the date with an optional Vietnamese weekday', () => {
  const weekdays = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  for (const [i, weekday] of weekdays.entries()) {
    const day = 7 + i;
    const now = new Date(2024, 0, day, 8, 5);
    const date = `${String(day).padStart(2, '0')}/01/2024`;
    assert.deepEqual(Array.from(dynamicLines({ type: 'calendar', weekday: true }, now)),
      ['08:05', `${weekday} ${date}`]);
  }
  const now = new Date(2024, 0, 7, 8, 5);
  assert.deepEqual(Array.from(dynamicLines({ type: 'calendar' }, now)), ['08:05', '07/01/2024']);
});

test('countdown switches from HH:MM to days at 24 hours and clamps at zero', () => {
  const now = new Date('2024-01-01T00:00:00Z');
  for (const [target, expected] of [
    ['2024-01-01T23:59:00Z', '23:59'],
    ['2024-01-02T00:00:00Z', '1 ngày'],
    ['2024-01-03T01:00:00Z', '2 ngày'],
    ['2023-12-31T23:59:00Z', '00:00'],
  ]) {
    assert.deepEqual(Array.from(dynamicLines({ type: 'countdown', target }, now)), [expected]);
  }
});

test('unpackPlanes rotates native bits and gives red precedence', () => {
  const black = new Uint8Array(212 * 13);
  const red = new Uint8Array(black.length);
  black[0] = 0x80; // (0, 103): px = 0
  black[13 + 12] = 0x01; // (1, 0): px = 103
  red[13 + 11] = 0x80; // (1, 15): px = 88
  red[13 + 12] = 0x01; // (1, 0): overlaps black

  const expected = new Array(212 * 104).fill(0);
  expected[103 * 212] = 1;
  expected[1] = 2;
  expected[15 * 212 + 1] = 2;
  assert.deepEqual(Array.from(unpackPlanes(black, red)), expected);
});
