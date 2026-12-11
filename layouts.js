// Firmware-drawn full-screen layouts (SET_MODE 4+). Every pixel here must match the firmware:
// same fonts (font_ui.js), same lunar table (lunar_tab.js), same integer geometry. See PROTOCOL.md.
'use strict';

// ---------------------------------------------------------------- proportional bitmap fonts
const UiFont = (() => {
  const fonts = {};
  for (const [name, f] of Object.entries(UI_FONTS)) {
    fonts[name] = { ...f, bytes: new Uint8Array(f.data.match(/../g).map((h) => parseInt(h, 16))), index: new Map(f.codes.map((c, i) => [c, i])) };
  }
  const gi = (f, ch) => f.index.get(ch.codePointAt(0)) ?? f.index.get(0x3F);
  return {
    get: (n) => fonts[n],
    width(n, s) { const f = fonts[n]; let w = 0; for (const ch of s) w += f.widths[gi(f, ch)]; return w; },
    // (x, y) = top-left of the text cell; returns the x after the text
    draw(px, n, s, x, y, color) {
      const f = fonts[n];
      for (const ch of s) {
        const i = gi(f, ch), w = f.widths[i], rb = (w + 7) >> 3;
        let o = f.offs[i];
        for (let row = 0; row < f.h; row++, o += rb)
          for (let col = 0; col < w; col++)
            if (f.bytes[o + (col >> 3)] & (0x80 >> (col & 7))) px(x + col, y + row, color);
        x += w;
      }
      return x;
    },
  };
})();

// ---------------------------------------------------------------- lunar calendar (integer only)
function solarDoy(y, m, d) {
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const md = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let n = d - 1;
  for (let i = 0; i < m - 1; i++) n += md[i];
  return n;
}
// -> { day, month, year, leap } or null outside the table
function lunarDate(y, m, d) {
  if (y < LUNAR_FIRST || y > LUNAR_FIRST + LUNAR_TAB.length - 1) return null;
  let ly = y, n = solarDoy(y, m, d);
  if (n < ((LUNAR_TAB[y - LUNAR_FIRST] >> 17) & 63)) {
    ly = y - 1;
    if (ly < LUNAR_FIRST) return null;
    n += solarDoy(ly, 12, 31) + 1;
  }
  const e = LUNAR_TAB[ly - LUNAR_FIRST];
  n -= (e >> 17) & 63;
  const leapAfter = (e >> 13) & 15;
  let month = 1, leap = 0;
  for (let i = 0; ; i++) {
    const len = (e >> i) & 1 ? 30 : 29;
    if (n < len) return { day: n + 1, month, year: ly, leap };
    n -= len;
    if (!leap && month === leapAfter) leap = 1;
    else { leap = 0; month++; }
  }
}
const CAN = ['Canh', 'Tân', 'Nhâm', 'Quý', 'Giáp', 'Ất', 'Bính', 'Đinh', 'Mậu', 'Kỷ'];
const CHI = ['Thân', 'Dậu', 'Tuất', 'Hợi', 'Tý', 'Sửu', 'Dần', 'Mão', 'Thìn', 'Tỵ', 'Ngọ', 'Mùi'];
const canChi = (lunarYear) => CAN[lunarYear % 10] + ' ' + CHI[lunarYear % 12];
const WEEKDAY_FULL = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];

// ---------------------------------------------------------------- 7-segment digits
//   bit0 a (top) bit1 b (top right) bit2 c (bottom right) bit3 d (bottom) bit4 e (bottom left) bit5 f (top left) bit6 g (middle)
const SEG7 = [0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F];

// Hexagonal segments of thickness T in a W x H box at (x, y); 1 px gap at the joints.
function drawSeg7(px, digit, x, y, W, H, T, color) {
  const c = (T - 1) >> 1, G = 1;
  const yMid = y + ((H - T) >> 1);
  const hseg = (yy) => {
    for (let r = 0; r < T; r++) {
      const d = Math.abs(r - c);
      for (let xx = x + c + d + G; xx <= x + W - 1 - c - d - G; xx++) px(xx, yy + r, color);
    }
  };
  const vseg = (xx, yTop, yBot) => {             // yTop / yBot = centre rows of the horizontal neighbours
    for (let k = 0; k < T; k++) {
      const d = Math.abs(k - c);
      for (let yy = yTop + d + G; yy <= yBot - d - G; yy++) px(xx + k, yy, color);
    }
  };
  const s = SEG7[digit];
  if (s & 1) hseg(y);
  if (s & 2) vseg(x + W - T, y + c, yMid + c);
  if (s & 4) vseg(x + W - T, yMid + c, y + H - T + c);
  if (s & 8) hseg(y + H - T);
  if (s & 16) vseg(x, yMid + c, y + H - T + c);
  if (s & 32) vseg(x, y + c, yMid + c);
  if (s & 64) hseg(yMid);
}

function fillRectPx(px, x, y, w, h, color) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, color); }

// Battery: 13x8 body outline + 2x4 nub, inner bar 0..9 px for 2.2 .. 3.0 V
function drawBattery(px, x, y, mv, color) {
  fillRectPx(px, x, y, 13, 1, color); fillRectPx(px, x, y + 7, 13, 1, color);
  fillRectPx(px, x, y, 1, 8, color); fillRectPx(px, x + 12, y, 1, 8, color);
  fillRectPx(px, x + 13, y + 2, 2, 4, color);
  const bar = Math.max(0, Math.min(9, Math.trunc((mv - 2200) * 9 / 800)));
  fillRectPx(px, x + 2, y + 2, bar, 4, color);
}

// ---------------------------------------------------------------- mode 4: "Đồng hồ âm lịch"
// st = { now: Date, h12, color (digits), accent (colon + "Âm"), mv (battery mV), temp (°C or null), showBatt, showTemp }
const SIMPLE = { W: 34, H: 56, T: 7, PAIR_GAP: 6, COLON_GAP: 9, Y: 22 };
function drawSimpleLayout(px, st) {
  const p2 = (n) => String(n).padStart(2, '0');
  const now = st.now;
  const y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate();
  // header: "Thứ hai 01-06-2026"            "3.2V [bat]"
  UiFont.draw(px, 'M', WEEKDAY_FULL[now.getDay()] + ' ' + p2(d) + '-' + p2(m) + '-' + y, 3, 1, BLACK);
  if (st.showBatt) {
    drawBattery(px, 194, 6, st.mv, BLACK);
    const v = (Math.trunc(st.mv / 100) / 10).toFixed(1) + 'V';
    UiFont.draw(px, 'S', v, 191 - UiFont.width('S', v), 3, BLACK);
  }
  // clock
  let h = now.getHours();
  if (st.h12) h = (h % 12) || 12;
  const { W, H, T, PAIR_GAP, COLON_GAP, Y } = SIMPLE;
  const total = 4 * W + 2 * PAIR_GAP + 2 * COLON_GAP + T;
  let x = (EPD_W - total) >> 1;
  const digits = [h / 10 | 0, h % 10, now.getMinutes() / 10 | 0, now.getMinutes() % 10];
  drawSeg7(px, digits[0], x, Y, W, H, T, st.color); x += W + PAIR_GAP;
  drawSeg7(px, digits[1], x, Y, W, H, T, st.color); x += W + COLON_GAP;
  fillRectPx(px, x, Y + ((H / 3) | 0) - (T >> 1), T, T, st.accent);          // dots at 1/3 and 2/3 of the height
  fillRectPx(px, x, Y + ((2 * H / 3) | 0) - (T >> 1), T, T, st.accent);
  x += T + COLON_GAP;
  drawSeg7(px, digits[2], x, Y, W, H, T, st.color); x += W + PAIR_GAP;
  drawSeg7(px, digits[3], x, Y, W, H, T, st.color);
  // footer: "Âm 16-04" (bold "Âm")            "28°C"
  const L = lunarDate(y, m, d);
  if (L) {
    const B = UiFont.get('B'), M = UiFont.get('M');
    const yb = 84, yM = yb + B.base - M.base;
    let fx = UiFont.draw(px, 'B', 'Âm', 40, yb, st.accent);
    UiFont.draw(px, 'M', ' ' + p2(L.day) + '-' + p2(L.month) + (L.leap ? 'N' : ''), fx, yM, BLACK);
  }
  if (st.showTemp && st.temp != null) {
    const t = Math.round(st.temp) + '°C';
    UiFont.draw(px, 'M', t, 207 - UiFont.width('M', t), 85, BLACK);
  }
}

// Draw a firmware layout onto a 2D context
function drawLayout(ctx, el, now = new Date()) {
  const px = (x, y, c) => { ctx.fillStyle = CSS[c]; ctx.fillRect(x, y, 1, 1); };
  if (el.type === 'simple')
    drawSimpleLayout(px, { now, h12: el.h12, color: el.color, accent: el.accent, mv: 3000, temp: 25, showBatt: !el.noBatt, showTemp: !el.noTemp });
}
