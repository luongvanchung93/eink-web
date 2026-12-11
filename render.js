// Rendering of a design to the 212x104 black/white/red panel + packing to the tag's planes.
'use strict';

const EPD_W = 212, EPD_H = 104;
const NATIVE_W = 104, LINE_BYTES = 13, PLANE_SIZE = LINE_BYTES * 212;   // 2756
const WHITE = 0, BLACK = 1, RED = 2;
const RGB = [[255, 255, 255], [0, 0, 0], [220, 0, 0]];
const CSS = ['#ffffff', '#000000', '#dc0000'];
const COLOR_NAMES = ['Trắng', 'Đen', 'Đỏ'];
const DYNAMIC = ['clock', 'calendar', 'countdown', 'simple'];
const MODE_OF = { clock: 1, calendar: 2, countdown: 3, simple: 4 };
const FULLSCREEN = ['simple'];          // firmware-drawn full-screen layouts (layouts.js)
const WEEKDAY_VN = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

// ---------------------------------------------------------------- tag bitmap font
const TagFont = (() => {
  const data = new Uint8Array(TAG_FONT.data.match(/../g).map((h) => parseInt(h, 16)));
  const index = new Map(TAG_FONT.codes.map((c, i) => [c, 95 + i]));
  const glyph = (cp) => (cp >= 0x20 && cp <= 0x7E) ? cp - 0x20 : (index.has(cp) ? index.get(cp) : 0x3F - 0x20);
  // Smooth glyphs for scale 2..4 (font_big.js, same cell size as the magnified base font)
  const big = {};
  if (typeof BIG_FONT !== 'undefined')
    for (const s of [2, 3, 4]) if (BIG_FONT[s]) big[s] = { ...BIG_FONT[s], bytes: new Uint8Array(BIG_FONT[s].data.match(/../g).map((h) => parseInt(h, 16))) };
  const bigIndex = typeof BIG_FONT !== 'undefined' ? new Map(BIG_FONT.codes.map((c, i) => [c, i])) : new Map();
  return {
    w: TAG_FONT.w, h: TAG_FONT.h,
    width: (s, scale) => Array.from(s).length * TAG_FONT.w * scale,
    draw(ctx, s, x, y, scale, color) {
      ctx.fillStyle = CSS[color];
      for (const ch of s) {
        const f = big[scale], bi = bigIndex.get(ch.codePointAt(0));
        if (f && bi !== undefined) {
          for (let row = 0; row < f.h; row++) {
            const o = (bi * f.h + row) * f.rb;
            for (let col = 0; col < f.w; col++)
              if (f.bytes[o + (col >> 3)] & (0x80 >> (col & 7))) ctx.fillRect(x + col, y + row, 1, 1);
          }
          x += f.w;
          continue;
        }
        const g = glyph(ch.codePointAt(0)) * TAG_FONT.h * 2;
        for (let row = 0; row < TAG_FONT.h; row++) {
          const bits = (data[g + row * 2] << 8) | data[g + row * 2 + 1];
          for (let col = 0; col < TAG_FONT.w; col++)
            if (bits & (0x8000 >> col)) ctx.fillRect(x + col * scale, y + row * scale, scale, scale);
        }
        x += TAG_FONT.w * scale;
      }
    },
  };
})();

// Text lines a dynamic element shows (must match the firmware, see PROTOCOL.md)
function dynamicLines(el, now = new Date()) {
  const p2 = (n) => String(n).padStart(2, '0');
  let h = now.getHours();
  if (el.h12) h = (h % 12) || 12;
  const time = p2(h) + ':' + p2(now.getMinutes());
  if (el.type === 'clock') return [time];
  if (el.type === 'calendar') {
    const date = p2(now.getDate()) + '/' + p2(now.getMonth() + 1) + '/' + now.getFullYear();
    return [time, (el.weekday ? WEEKDAY_VN[now.getDay()] + ' ' : '') + date];
  }
  const target = el.target ? new Date(el.target) : now;
  let mins = Math.max(0, Math.floor((target - now) / 60000));
  const days = Math.floor(mins / 1440);
  return [days >= 1 ? days + ' ngày' : p2(Math.floor(mins / 60)) + ':' + p2(mins % 60)];
}

// Layout rule shared with the firmware: line 1 at (x, y) magnified by scale; optional line 2
// (date) at scale 1, 2 px below, horizontally centred on line 1: x2 = x + (w1 - w2) / 2 (integer division).
function dynamicBox(el) {
  if (FULLSCREEN.includes(el.type)) return { x: 0, y: 0, w: EPD_W, h: EPD_H, lines: [] };
  const lines = dynamicLines(el);
  const w1 = TagFont.width(lines[0], el.scale);
  let x = el.x, w = w1, h = TagFont.h * el.scale, x2 = el.x;
  if (lines[1]) {
    const w2 = TagFont.width(lines[1], 1);
    x2 = el.x + Math.trunc((w1 - w2) / 2);
    x = Math.min(x, x2);
    w = Math.max(el.x + w1, x2 + w2) - x;
    h += 2 + TagFont.h;
  }
  return { x, y: el.y, w, h, lines, x2 };
}

function drawDynamic(ctx, el) {
  if (FULLSCREEN.includes(el.type)) return drawLayout(ctx, el);
  const b = dynamicBox(el);
  if (el.box) { ctx.fillStyle = CSS[WHITE]; ctx.fillRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4); }
  TagFont.draw(ctx, b.lines[0], el.x, el.y, el.scale, el.color);
  if (b.lines[1]) TagFont.draw(ctx, b.lines[1], b.x2, el.y + TagFont.h * el.scale + 2, 1, el.color);
}

// ---------------------------------------------------------------- colour reduction
// Distance in a luma/chroma space (Y, B-Y, R-Y): neutral greys never land on red,
// only clearly reddish pixels do.
const yuv = (r, g, b) => { const y = 0.299 * r + 0.587 * g + 0.114 * b; return [y, b - y, r - y]; };
const PAL_YUV = RGB.map(([r, g, b]) => yuv(r, g, b));
function nearest(r, g, b, palette) {
  const [y, u, v] = yuv(r, g, b);
  let best = 0, bd = 1e12;
  for (const i of palette) {
    const [py, pu, pv] = PAL_YUV[i];
    const d = (y - py) ** 2 + (u - pu) ** 2 + (v - pv) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

// Process a photo into a canvas of pure panel colours (Floyd–Steinberg dithering optional)
function processImage(img, w, h, opt) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  const s = opt.fit === 'cover' ? Math.max(w / img.width, h / img.height) : Math.min(w / img.width, h / img.height);
  const dw = img.width * s, dh = img.height * s;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  const id = ctx.getImageData(0, 0, w, h), d = id.data;
  const k = (opt.contrast ?? 0) / 100 + 1, br = (opt.brightness ?? 0) * 2.55;
  const buf = new Float32Array(w * h * 3);
  for (let i = 0, j = 0; i < d.length; i += 4, j += 3)
    for (let ch = 0; ch < 3; ch++) buf[j + ch] = (d[i + ch] - 128) * k + 128 + br;
  const palette = opt.colors === 'bw' ? [WHITE, BLACK] : [WHITE, BLACK, RED];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const j = (y * w + x) * 3;
      const r = buf[j], g = buf[j + 1], b = buf[j + 2];
      const ci = nearest(r, g, b, palette), [pr, pg, pb] = RGB[ci];
      const i4 = (y * w + x) * 4;
      d[i4] = pr; d[i4 + 1] = pg; d[i4 + 2] = pb; d[i4 + 3] = 255;
      if (!opt.dither) continue;
      const er = r - pr, eg = g - pg, eb = b - pb;
      const spread = (dx, dy, f) => {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || xx >= w || yy >= h) return;
        const t = (yy * w + xx) * 3;
        buf[t] += er * f; buf[t + 1] += eg * f; buf[t + 2] += eb * f;
      };
      spread(1, 0, 7 / 16); spread(-1, 1, 3 / 16); spread(0, 1, 5 / 16); spread(1, 1, 1 / 16);
    }
  }
  ctx.putImageData(id, 0, 0);
  return c;
}

// ---------------------------------------------------------------- design rendering
// ---- pre-rendered, monochrome-hinted bitmap fonts (fonts/*.js, tools/make_textfonts.py) ----
const BITMAP_FAMILY = { '▣ Tahoma': 'tahoma', '▣ Arial': 'arial', '▣ Verdana': 'verdana', '▣ Segoe UI': 'segoe', '▣ Times New Roman': 'times' };
const isBitmapFont = (name) => name in BITMAP_FAMILY;
const bitmapFontId = (el) => BITMAP_FAMILY[el.font] + (el.bold ? '-b' : '');
const _bmCache = {};
// -> { S (size record), bytes, index } or null while the font file is not loaded yet
function bitmapFace(el) {
  const id = bitmapFontId(el), F = (typeof window !== 'undefined' && window.BITMAP_FONTS || {})[id];
  if (!F) return null;
  const sizes = Object.keys(F.sizes).map(Number);
  const px = sizes.reduce((a, b) => Math.abs(b - el.size) < Math.abs(a - el.size) ? b : a);
  const key = id + '/' + px;
  if (!_bmCache[key]) {
    const S = F.sizes[px];
    _bmCache[key] = { S, px, bytes: Uint8Array.from(atob(S.data), (c) => c.charCodeAt(0)), index: new Map(F.codes.map((c, i) => [c, i])) };
  }
  return _bmCache[key];
}
const bmGlyph = (f, ch) => f.index.get(ch.codePointAt(0)) ?? f.index.get(0x3F);
const bmLineH = (f) => Math.max(f.S.h, Math.round(f.px * 1.2));
function bmWidth(f, line) { let w = 0; for (const ch of line) w += f.S.adv[bmGlyph(f, ch)]; return w; }

function drawTextBitmap(ctx, el, f) {
  const id = ctx.getImageData(0, 0, EPD_W, EPD_H), d = id.data;
  const [r, g, b] = RGB[el.color ?? BLACK];
  const S = f.S, lh = bmLineH(f);
  String(el.text).split('\n').forEach((line, li) => {
    const w = bmWidth(f, line);
    let pen = Math.round(el.align === 'center' ? el.x - w / 2 : el.align === 'right' ? el.x - w : el.x);
    const top = Math.round(el.y) + li * lh;
    for (const ch of line) {
      const i = bmGlyph(f, ch), gw = S.w[i], rb = (gw + 7) >> 3;
      let o = S.offs[i];
      for (let row = 0; row < S.h; row++, o += rb) {
        const y = top + row;
        if (y < 0 || y >= EPD_H) continue;
        for (let col = 0; col < gw; col++) {
          if (!(f.bytes[o + (col >> 3)] & (0x80 >> (col & 7)))) continue;
          const x = pen + S.x0[i] + col;
          if (x < 0 || x >= EPD_W) continue;
          const k = (y * EPD_W + x) * 4;
          d[k] = r; d[k + 1] = g; d[k + 2] = b; d[k + 3] = 255;
        }
      }
      pen += S.adv[i];
    }
  });
  ctx.putImageData(id, 0, 0);
}

function fontCss(el) { return (el.bold ? 'bold ' : '') + el.size + 'px "' + String(el.font).replace('▣ ', '') + '", sans-serif'; }

function elementBox(ctx, el) {
  switch (el.type) {
    case 'text': {
      const f = isBitmapFont(el.font) && bitmapFace(el);
      if (f) {
        const lines = String(el.text).split('\n');
        const w = Math.max(...lines.map((l) => bmWidth(f, l)), 4);
        const x = el.align === 'center' ? el.x - w / 2 : el.align === 'right' ? el.x - w : el.x;
        return { x, y: el.y, w, h: (lines.length - 1) * bmLineH(f) + f.S.h };
      }
      ctx.font = fontCss(el);
      const lines = String(el.text).split('\n');
      const w = Math.max(...lines.map((l) => ctx.measureText(l).width), 4);
      const h = lines.length * el.size * 1.15;
      const x = el.align === 'center' ? el.x - w / 2 : el.align === 'right' ? el.x - w : el.x;
      return { x, y: el.y, w, h };
    }
    case 'rect': case 'image': return { x: el.x, y: el.y, w: el.w, h: el.h };
    case 'line': return { x: Math.min(el.x, el.x2) - 2, y: Math.min(el.y, el.y2) - 2, w: Math.abs(el.x2 - el.x) + 4, h: Math.abs(el.y2 - el.y) + 4 };
    default: return dynamicBox(el);
  }
}

// Text: draw the anti-aliased glyphs into a coverage mask, then ink every pixel whose coverage
// reaches the threshold set by el.weight (1 = thin ... 9 = heavy, default 5) in one pure colour.
// Keeps thin strokes connected and red text free of pink/black fringes.
function drawTextCrisp(ctx, el) {
  if (isBitmapFont(el.font)) {
    const f = bitmapFace(el);
    if (f) return drawTextBitmap(ctx, el, f);
    return;                                   // font file still loading - app.js redraws when ready
  }
  const m = document.createElement('canvas');
  m.width = EPD_W; m.height = EPD_H;
  const mc = m.getContext('2d');
  mc.font = fontCss(el);
  mc.textBaseline = 'top';
  mc.textAlign = el.align || 'left';
  mc.fillStyle = '#000';
  String(el.text).split('\n').forEach((line, i) => mc.fillText(line, el.x, el.y + i * el.size * 1.15));
  const cut = Math.round(255 * (0.95 - (el.weight ?? 5) * 0.1));
  const md = mc.getImageData(0, 0, EPD_W, EPD_H).data;
  const id = ctx.getImageData(0, 0, EPD_W, EPD_H), d = id.data;
  const [r, g, b] = RGB[el.color ?? BLACK];
  for (let i = 3; i < md.length; i += 4)
    if (md[i] >= cut) { d[i - 3] = r; d[i - 2] = g; d[i - 1] = b; d[i] = 255; }
  ctx.putImageData(id, 0, 0);
}

// Returns a 212x104 canvas with only white/black/red pixels.
// withDynamic: draw clock/calendar/countdown preview (true for the screen preview, false for upload).
function renderDesign(design, images, withDynamic) {
  const c = document.createElement('canvas');
  c.width = EPD_W; c.height = EPD_H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = CSS[design.background ?? WHITE];
  ctx.fillRect(0, 0, EPD_W, EPD_H);
  for (const el of design.elements) {
    if (el.hidden || DYNAMIC.includes(el.type)) continue;
    ctx.fillStyle = ctx.strokeStyle = CSS[el.color ?? BLACK];
    if (el.type === 'text') {
      drawTextCrisp(ctx, el);
    } else if (el.type === 'rect') {
      if (el.fill) ctx.fillRect(el.x, el.y, el.w, el.h);
      else { ctx.lineWidth = el.thick; ctx.strokeRect(el.x + el.thick / 2, el.y + el.thick / 2, el.w - el.thick, el.h - el.thick); }
    } else if (el.type === 'line') {
      ctx.lineWidth = el.thick;
      const o = el.thick % 2 ? 0.5 : 0;           // odd widths: stroke through pixel centres (crisp, no grey rows)
      ctx.beginPath(); ctx.moveTo(el.x + o, el.y + o); ctx.lineTo(el.x2 + o, el.y2 + o); ctx.stroke();
    } else if (el.type === 'image' && images[el.id]) {
      ctx.drawImage(processImage(images[el.id], Math.max(1, el.w | 0), Math.max(1, el.h | 0), el), el.x, el.y);
    }
  }
  // snap anti-aliased edges to the three panel colours (threshold, no dithering)
  const id = ctx.getImageData(0, 0, EPD_W, EPD_H), d = id.data;
  const palette = design.colors === 'bw' ? [WHITE, BLACK] : [WHITE, BLACK, RED];
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = RGB[nearest(d[i], d[i + 1], d[i + 2], palette)];
    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
  }
  ctx.putImageData(id, 0, 0);
  if (withDynamic) for (const el of design.elements) if (!el.hidden && DYNAMIC.includes(el.type)) drawDynamic(ctx, el);
  return c;
}

// Pack a rendered canvas to the tag's native planes (rotation 1: px = 103 - y, line = x)
function packPlanes(canvas) {
  const d = canvas.getContext('2d').getImageData(0, 0, EPD_W, EPD_H).data;
  const black = new Uint8Array(PLANE_SIZE), red = new Uint8Array(PLANE_SIZE);
  for (let y = 0; y < EPD_H; y++) {
    for (let x = 0; x < EPD_W; x++) {
      const i = (y * EPD_W + x) * 4;
      const c = nearest(d[i], d[i + 1], d[i + 2], [WHITE, BLACK, RED]);
      if (c === WHITE) continue;
      const px = NATIVE_W - 1 - y, idx = x * LINE_BYTES + (px >> 3), mask = 0x80 >> (px & 7);
      (c === BLACK ? black : red)[idx] |= mask;
    }
  }
  return { black, red };
}

// Inverse of packPlanes – used by the self-test
function unpackPlanes(black, red) {
  const out = [];
  for (let y = 0; y < EPD_H; y++) for (let x = 0; x < EPD_W; x++) {
    const px = NATIVE_W - 1 - y, idx = x * LINE_BYTES + (px >> 3), mask = 0x80 >> (px & 7);
    out.push(red[idx] & mask ? RED : black[idx] & mask ? BLACK : WHITE);
  }
  return out;
}
