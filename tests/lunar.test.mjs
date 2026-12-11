import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';

const EPD_W = 212;
const BLACK = 1;
const RED = 2;
const context = createContext({ EPD_W, BLACK, RED, CSS: ['#fff', '#000', '#dc0000'] });
for (const filename of ['font_ui.js', 'lunar_tab.js', 'layouts.js']) {
  const source = readFileSync(new URL(`../${filename}`, import.meta.url), 'utf8');
  runInContext(source, context, { filename });
}
const { lunarDate, canChi, UiFont, drawSimpleLayout } = runInContext(
  '({ lunarDate, canChi, UiFont, drawSimpleLayout })', context,
);

for (const [label, solar, expected] of [
  ['2026-02-17', [2026, 2, 17], { day: 1, month: 1, year: 2026, leap: 0 }],
  ['2027-02-06', [2027, 2, 6], { day: 1, month: 1, year: 2027, leap: 0 }],
  ['2026-10-20', [2026, 10, 20], { day: 11, month: 9, year: 2026, leap: 0 }],
  ['2026-06-01', [2026, 6, 1], { day: 16, month: 4, year: 2026, leap: 0 }],
  ['2026-01-01', [2026, 1, 1], { day: 13, month: 11, year: 2025, leap: 0 }],
  ['2026-12-11', [2026, 12, 11], { day: 3, month: 11, year: 2026, leap: 0 }],
  ['2025-07-25', [2025, 7, 25], { day: 1, month: 6, year: 2025, leap: 1 }],
]) {
  test(`lunarDate converts ${label}`, () => {
    const actual = lunarDate(...solar);
    assert.ok(actual, 'expected a lunar date');
    assert.deepEqual({ ...actual }, expected);
  });
}

test('lunarDate returns null outside 2020–2100', () => {
  assert.equal(lunarDate(2019, 12, 31), null);
  assert.equal(lunarDate(2101, 1, 1), null);
});

test('canChi returns Vietnamese names for lunar years', () => {
  assert.equal(canChi(2026), 'Bính Ngọ');
  assert.equal(canChi(2025), 'Ất Tỵ');
  assert.equal(canChi(2027), 'Đinh Mùi');
});

test('the Vietnamese date header has a positive width under 160 pixels', () => {
  const width = UiFont.width('M', 'Thứ hai 01-06-2026');
  assert.ok(width > 0 && width < 160, `header width was ${width}`);
});

test('drawSimpleLayout stays within 212 × 104 pixels and uses the red accent', () => {
  const pixels = [];
  drawSimpleLayout((x, y, color) => pixels.push({ x, y, color }), {
    now: new Date(2026, 5, 1, 20, 43),
    color: BLACK,
    accent: RED,
    showBatt: true,
    mv: 3200,
    showTemp: true,
    temp: 28,
  });

  for (const { x, y } of pixels) {
    assert.ok(x >= 0 && x <= 211 && y >= 0 && y <= 103,
      `pixel (${x}, ${y}) is outside the display`);
  }
  assert.ok(pixels.some(({ color }) => color === RED), 'expected red accent pixels');
});
