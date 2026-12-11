// UI of the EPD tag web controller.
'use strict';

const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

// ---------------------------------------------------------------- log
const logEl = $('#log');
function log(msg, cls = '') {
  const t = new Date().toLocaleTimeString('vi-VN');
  const line = document.createElement('span');
  if (cls) line.className = cls;
  line.textContent = t + '  ' + msg + '\n';
  logEl.appendChild(line);
  logEl.scrollTop = logEl.scrollHeight;
}
$('#btn-clear-log').onclick = () => { logEl.textContent = ''; };

const link = new EpdLink(log);

// ---------------------------------------------------------------- tabs
$$('.tabs button').forEach((b) => b.onclick = () => {
  $$('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
  $$('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
  if (b.dataset.tab === 'design') redraw();
});

// ---------------------------------------------------------------- connection
function updateState() {
  const st = $('#conn-state');
  if (link.demo) { st.textContent = 'Chế độ thử'; st.className = 'pill demo'; }
  else if (link.connected) { st.textContent = 'Đã kết nối: ' + (link.device.name || ''); st.className = 'pill on'; }
  else { st.textContent = 'Chưa kết nối'; st.className = 'pill off'; }
}
link.onState = updateState;

if (!navigator.bluetooth)
  $('#bt-support').textContent = '⚠️ Trình duyệt này không có Web Bluetooth. Dùng Chrome/Edge trên máy tính hoặc Android; trên iPhone dùng trình duyệt Bluefy. Vẫn có thể thiết kế và dùng chế độ thử.';
else
  $('#bt-support').textContent = 'Web Bluetooth sẵn sàng. Trang phải mở qua https:// (hoặc localhost).';

async function afterConnect() {
  try {
    if ($('#auto-time').checked) await link.setTime();
    const info = await link.getInfo();
    if (info) $('#info').textContent = `Firmware ${info.fw} · màn ${info.width}×${info.height} · ${info.colors} màu · pin ${(info.battery / 1000).toFixed(2)} V · chế độ ${info.mode}`;
  } catch (e) { log(e.message, 'err'); }
}

async function guard(fn) {
  try { await fn(); } catch (e) { log(e.message || String(e), 'err'); }
}

$('#btn-connect').onclick = () => guard(async () => { await link.connect(); await afterConnect(); });
$('#btn-reconnect').onclick = () => guard(async () => { await link.reconnect(); await afterConnect(); });
$('#btn-disconnect').onclick = () => link.disconnect();
$('#demo').onchange = (e) => {
  link.demo = e.target.checked;
  updateState();
  log(link.demo ? 'Bật chế độ thử: các gói lệnh chỉ được ghi vào nhật ký' : 'Tắt chế độ thử', 'warn');
  if (link.demo) afterConnect();
};
$('#no-reply').onchange = (e) => { link.noReply = e.target.checked; };
$('#btn-time').onclick = () => guard(() => link.setTime());
$('#btn-options').onclick = () => guard(() => {
  const flags = ($('#opt-invert').checked ? 1 : 0) | ($('#opt-rotate').checked ? 2 : 0) | ($('#opt-sleep').checked ? 4 : 0);
  return link.setOptions(flags, +$('#opt-sleep-start').value, +$('#opt-sleep-end').value);
});
$$('[data-clear]').forEach((b) => b.onclick = () => guard(() => link.clear(+b.dataset.clear)));
$('#btn-refresh').onclick = () => guard(() => link.refresh());

// ---------------------------------------------------------------- design model
const FONTS = [...Object.keys(BITMAP_FAMILY), 'Be Vietnam Pro', 'Roboto', 'Roboto Condensed', 'Noto Serif', 'Dancing Script', 'Pacifico', 'Arial', 'Tahoma', 'Times New Roman'];
const TYPE_NAME = { text: 'Chữ', rect: 'Khung', line: 'Đường', image: 'Ảnh', clock: 'Đồng hồ', calendar: 'Lịch', countdown: 'Đếm ngược', simple: 'Đồng hồ âm lịch' };
let nextId = 1;
const images = {};            // element id -> HTMLImageElement
let design = null;
let selected = null;

function newElement(type) {
  const id = nextId++;
  const base = { id, type, x: 10, y: 10, color: BLACK };
  switch (type) {
    case 'text': return { ...base, text: 'Xin chào', font: '▣ Tahoma', size: 20, bold: true, weight: 5, align: 'left' };
    case 'rect': return { ...base, x: 0, y: 0, w: 212, h: 104, fill: false, thick: 2 };
    case 'line': return { ...base, x: 10, y: 52, x2: 202, y2: 52, thick: 2 };
    case 'image': return { ...base, x: 0, y: 0, w: 212, h: 104, src: '', fit: 'contain', colors: 'bwr', dither: true, brightness: 0, contrast: 0 };
    case 'clock': return { ...base, x: 46, y: 22, scale: 2, h12: false, box: false };
    case 'calendar': return { ...base, x: 46, y: 10, scale: 2, h12: false, box: false, weekday: true };
    case 'simple': return { ...base, x: 0, y: 0, color: BLACK, accent: RED, h12: false, noBatt: false, noTemp: false };
    case 'countdown': {
      const t = new Date(Date.now() + 7 * 864e5);
      return { ...base, x: 60, y: 30, scale: 2, color: RED, box: false, target: t.toISOString().slice(0, 16) };
    }
  }
}

function preset(name) {
  const E = (type, o) => Object.assign(newElement(type), o);
  const d = { colors: 'bwr', background: WHITE, elements: [] };
  switch (name) {
    case 'clock':
      d.elements = [E('rect', {}), E('clock', { x: 16, y: 10, scale: 3, color: BLACK }),
        E('text', { text: 'Chúc một ngày tốt lành!', x: 106, y: 76, size: 15, align: 'center', color: RED })];
      break;
    case 'calendar':
      d.elements = [E('rect', {}), E('text', { text: 'HÔM NAY', x: 106, y: 6, size: 14, align: 'center', color: RED }),
        E('calendar', { x: 46, y: 26, scale: 2, weekday: true }), E('line', { x: 10, y: 24, x2: 202, y2: 24, thick: 1 })];
      break;
    case 'badge':
      d.elements = [E('rect', { color: RED, thick: 3 }), E('text', { text: 'NGUYỄN VĂN A', x: 106, y: 18, size: 24, align: 'center', color: RED }),
        E('line', { x: 30, y: 52, x2: 182, y2: 52, thick: 2 }), E('text', { text: 'Kỹ sư điện tử', x: 106, y: 62, size: 17, bold: false, align: 'center' })];
      break;
    case 'countdown':
      d.elements = [E('rect', { color: RED, thick: 2 }), E('text', { text: 'Còn', x: 106, y: 6, size: 16, align: 'center' }),
        E('countdown', { x: 22, y: 30, scale: 2, color: RED, target: '2027-02-06T00:00' }),
        E('text', { text: 'đến Tết Đinh Mùi 2027', x: 106, y: 78, size: 15, align: 'center' })];
      break;
    case 'simple':
      d.elements = [E('simple', {})];
      break;
    case 'photo':
      d.elements = [E('image', {})];
      break;
  }
  return d;
}

function save() {
  try { localStorage.setItem('epd-design', JSON.stringify(design)); } catch (e) { log('Không lưu được (ảnh quá lớn?)', 'warn'); }
}

function loadDesign(d) {
  design = d;
  design.elements.forEach((el) => { nextId = Math.max(nextId, el.id + 1); if (el.type === 'image' && el.src) loadImage(el); });
  selected = design.elements.length ? design.elements[design.elements.length - 1].id : null;
  $('#design-colors').value = design.colors || 'bwr';
  $('#design-bg').value = String(design.background ?? 0);
  refreshAll();
}

function loadImage(el) {
  const img = new Image();
  img.onload = () => { images[el.id] = img; redraw(); };
  img.src = el.src;
}

const sel = () => design.elements.find((e) => e.id === selected);

// ---------------------------------------------------------------- preview
const canvas = $('#preview');
const pctx = canvas.getContext('2d');
const SCALE = 3;
canvas.width = EPD_W * SCALE;
canvas.height = EPD_H * SCALE;
let redrawPending = false;

// Load the bitmap font files used by the design (once each), then redraw
const fontLoads = {};
function ensureBitmapFonts() {
  for (const el of design.elements) {
    if (el.type !== 'text' || !isBitmapFont(el.font)) continue;
    const id = bitmapFontId(el);
    if (fontLoads[id] || (window.BITMAP_FONTS || {})[id]) continue;
    fontLoads[id] = new Promise((ok, fail) => {
      const sc = document.createElement('script');
      sc.src = 'fonts/' + id + '.js?v=' + ASSET_V;
      sc.onload = () => { ok(); redraw(); };
      sc.onerror = () => { delete fontLoads[id]; log('Không tải được font ' + id, 'warn'); fail(); };
      document.head.appendChild(sc);
    });
  }
}
const ASSET_V = 8;

function redraw() {
  ensureBitmapFonts();
  if (redrawPending) return;
  redrawPending = true;
  requestAnimationFrame(() => {
    redrawPending = false;
    const img = renderDesign(design, images, true);
    pctx.imageSmoothingEnabled = false;
    pctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    drawPaper(img);
    if ($('#show-grid').checked) {
      pctx.strokeStyle = 'rgba(0,120,255,.15)';
      pctx.lineWidth = 1;
      for (let x = 0; x <= EPD_W; x += 10) { pctx.beginPath(); pctx.moveTo(x * SCALE + .5, 0); pctx.lineTo(x * SCALE + .5, canvas.height); pctx.stroke(); }
      for (let y = 0; y <= EPD_H; y += 10) { pctx.beginPath(); pctx.moveTo(0, y * SCALE + .5); pctx.lineTo(canvas.width, y * SCALE + .5); pctx.stroke(); }
    }
    const el = sel();
    if (el) {
      const b = elementBox(pctx, el);
      pctx.setLineDash([6, 4]);
      pctx.strokeStyle = '#2563eb';
      pctx.lineWidth = 2;
      pctx.strokeRect(b.x * SCALE - 2, b.y * SCALE - 2, b.w * SCALE + 4, b.h * SCALE + 4);
      pctx.setLineDash([]);
    }
  });
}
setInterval(() => { if (design.elements.some((e) => DYNAMIC.includes(e.type))) redraw(); }, 20000);

// Real-size e-paper look: paper grey, dark ink, slightly soft edges (as the panel looks in hand)
const rcanvas = $('#preview-real'), rctx = rcanvas.getContext('2d');
function drawPaper(img) {
  const c = document.createElement('canvas');
  c.width = EPD_W; c.height = EPD_H;
  const cx = c.getContext('2d');
  cx.drawImage(img, 0, 0);
  const id = cx.getImageData(0, 0, EPD_W, EPD_H), d = id.data;
  const PAPER = [[233, 232, 225], [38, 38, 42], [178, 34, 38]];
  for (let i = 0; i < d.length; i += 4) {
    const k = d[i + 1] > 128 ? 0 : d[i] > 128 ? 2 : 1;
    [d[i], d[i + 1], d[i + 2]] = PAPER[k];
  }
  cx.putImageData(id, 0, 0);
  rctx.imageSmoothingEnabled = true;
  rctx.imageSmoothingQuality = 'high';
  rctx.drawImage(c, 0, 0, rcanvas.width, rcanvas.height);
}

// drag to move
let drag = null;
function canvasPos(ev) {
  const r = canvas.getBoundingClientRect();
  return { x: (ev.clientX - r.left) / r.width * EPD_W, y: (ev.clientY - r.top) / r.height * EPD_H };
}
canvas.addEventListener('pointerdown', (ev) => {
  const p = canvasPos(ev);
  const mctx = document.createElement('canvas').getContext('2d');
  const hit = [...design.elements].reverse().find((el) => {
    if (el.hidden) return false;
    const b = elementBox(mctx, el);
    return p.x >= b.x - 2 && p.x <= b.x + b.w + 2 && p.y >= b.y - 2 && p.y <= b.y + b.h + 2;
  });
  if (!hit) return;
  selected = hit.id;
  if (FULLSCREEN.includes(hit.type)) { selected = hit.id; refreshAll(); return; }
  drag = { el: hit, sx: p.x, sy: p.y, ox: hit.x, oy: hit.y, ox2: hit.x2, oy2: hit.y2 };
  canvas.setPointerCapture(ev.pointerId);
  refreshAll();
});
canvas.addEventListener('pointermove', (ev) => {
  if (!drag) return;
  const p = canvasPos(ev);
  const dx = Math.round(p.x - drag.sx), dy = Math.round(p.y - drag.sy);
  drag.el.x = drag.ox + dx; drag.el.y = drag.oy + dy;
  if (drag.el.type === 'line') { drag.el.x2 = drag.ox2 + dx; drag.el.y2 = drag.oy2 + dy; }
  redraw();
});
canvas.addEventListener('pointerup', () => { if (drag) { drag = null; save(); renderProps(); } });

// ---------------------------------------------------------------- element list
function elementLabel(el) {
  if (el.type === 'text') return '🔤 ' + el.text.split('\n')[0];
  return { rect: '▭ ', line: '╱ ', image: '🖼️ ', clock: '🕒 ', calendar: '📆 ', countdown: '⏳ ', simple: '📟 ' }[el.type] + TYPE_NAME[el.type];
}

function renderList() {
  const ul = $('#elements');
  ul.textContent = '';
  design.elements.forEach((el, i) => {
    const li = document.createElement('li');
    li.className = el.id === selected ? 'sel' : '';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = elementLabel(el) + (el.hidden ? ' (ẩn)' : '');
    li.appendChild(name);
    const btn = (txt, title, fn) => {
      const b = document.createElement('button');
      b.textContent = txt; b.title = title;
      b.onclick = (ev) => { ev.stopPropagation(); fn(); save(); refreshAll(); };
      li.appendChild(b);
    };
    btn('▲', 'Lên trên', () => { if (i < design.elements.length - 1) design.elements.splice(i + 1, 0, design.elements.splice(i, 1)[0]); });
    btn('▼', 'Xuống dưới', () => { if (i > 0) design.elements.splice(i - 1, 0, design.elements.splice(i, 1)[0]); });
    btn(el.hidden ? '👁️' : '🙈', 'Ẩn/hiện', () => { el.hidden = !el.hidden; });
    btn('✖', 'Xoá', () => { design.elements.splice(i, 1); delete images[el.id]; if (selected === el.id) selected = null; });
    li.onclick = () => { selected = el.id; refreshAll(); };
    ul.prepend(li);                     // top of the list = drawn last (on top)
  });
}

// ---------------------------------------------------------------- property editor
const COLOR_OPTS = [[BLACK, 'Đen'], [RED, 'Đỏ'], [WHITE, 'Trắng']];
const FIELDS = {
  common: [['x', 'X', 'num'], ['y', 'Y', 'num']],
  text: [['text', 'Nội dung', 'area'], ['font', 'Font', 'sel', FONTS.map((f) => [f, f])], ['size', 'Cỡ chữ (px)', 'num', 6, 104],
    ['bold', 'Đậm', 'chk'], ['weight', 'Độ đậm nét (1–9)', 'num', 1, 9], ['color', 'Màu', 'sel', COLOR_OPTS], ['align', 'Căn lề', 'sel', [['left', 'Trái (X là mép trái)'], ['center', 'Giữa (X là tâm)'], ['right', 'Phải (X là mép phải)']]]],
  rect: [['w', 'Rộng', 'num'], ['h', 'Cao', 'num'], ['color', 'Màu', 'sel', COLOR_OPTS], ['fill', 'Tô kín', 'chk'], ['thick', 'Độ dày viền', 'num', 1, 20]],
  line: [['x2', 'X cuối', 'num'], ['y2', 'Y cuối', 'num'], ['color', 'Màu', 'sel', COLOR_OPTS], ['thick', 'Độ dày', 'num', 1, 20]],
  image: [['file', 'Chọn ảnh', 'file'], ['w', 'Rộng', 'num'], ['h', 'Cao', 'num'], ['fit', 'Cách đặt', 'sel', [['contain', 'Vừa khung'], ['cover', 'Phủ kín (cắt bớt)']]],
    ['colors', 'Màu', 'sel', [['bwr', 'Đen/trắng/đỏ'], ['bw', 'Đen/trắng']]], ['dither', 'Dither (chấm mịn)', 'chk'],
    ['brightness', 'Độ sáng', 'range', -100, 100], ['contrast', 'Tương phản', 'range', -100, 100]],
  clock: [['scale', 'Cỡ (1–4)', 'num', 1, 4], ['color', 'Màu', 'sel', COLOR_OPTS], ['h12', 'Giờ 12h', 'chk'], ['box', 'Nền trắng dưới số', 'chk']],
  calendar: [['scale', 'Cỡ giờ (1–4)', 'num', 1, 4], ['color', 'Màu', 'sel', COLOR_OPTS], ['weekday', 'Hiện thứ', 'chk'], ['h12', 'Giờ 12h', 'chk'], ['box', 'Nền trắng dưới số', 'chk']],
  simple: [['color', 'Màu số', 'sel', COLOR_OPTS], ['accent', 'Màu dấu : và chữ Âm', 'sel', COLOR_OPTS], ['h12', 'Giờ 12h', 'chk'], ['noBatt', 'Ẩn pin', 'chk'], ['noTemp', 'Ẩn nhiệt độ', 'chk']],
  countdown: [['target', 'Đến lúc', 'datetime'], ['scale', 'Cỡ (1–4)', 'num', 1, 4], ['color', 'Màu', 'sel', COLOR_OPTS], ['box', 'Nền trắng dưới số', 'chk']],
};

function renderProps() {
  const box = $('#props');
  box.textContent = '';
  const el = sel();
  if (!el) { box.innerHTML = '<p class="hint">Chọn một đối tượng trong danh sách hoặc bấm vào hình xem trước.</p>'; return; }
  for (const [key, label, kind, a, b] of [...(FULLSCREEN.includes(el.type) ? [] : FIELDS.common), ...FIELDS[el.type]]) {
    if (key === 'weight' && isBitmapFont(el.font)) continue;   // only for browser fonts
    const lab = document.createElement('label');
    lab.textContent = label;
    let inp;
    if (kind === 'area') { inp = document.createElement('textarea'); inp.value = el[key]; }
    else if (kind === 'sel') {
      inp = document.createElement('select');
      for (const [v, t] of a) { const o = document.createElement('option'); o.value = v; o.textContent = t; inp.appendChild(o); }
      inp.value = String(el[key]);
    } else if (kind === 'file') {
      inp = document.createElement('button');
      inp.textContent = el.src ? 'Đổi ảnh…' : 'Chọn ảnh…';
      inp.onclick = () => pickImage(el);
    } else {
      inp = document.createElement('input');
      inp.type = { num: 'number', chk: 'checkbox', range: 'range', datetime: 'datetime-local' }[kind];
      if (a !== undefined) inp.min = a;
      if (b !== undefined) inp.max = b;
      if (kind === 'chk') inp.checked = !!el[key]; else inp.value = el[key];
    }
    if (kind !== 'file') {
      inp.oninput = () => {
        let v = kind === 'chk' ? inp.checked : inp.value;
        if (kind === 'num' || kind === 'range' || (kind === 'sel' && key === 'color')) v = Number(v);
        if (kind === 'num' && a !== undefined) v = Math.min(b ?? 9999, Math.max(a, v));
        el[key] = v;
        if (el.type === 'text') document.fonts.load(fontCss(el), el.text).then(redraw);
        save(); redraw(); if (key === 'text') renderList();
      };
    }
    box.append(lab, inp);
  }
}

function refreshAll() { renderList(); renderProps(); redraw(); }

// ---------------------------------------------------------------- adding elements / images
function pickImage(el) {
  const f = $('#image-file');
  f.value = '';
  f.onchange = () => {
    const file = f.files[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      // keep a reduced copy (enough for 212x104) so the design fits in localStorage
      const s = Math.min(1, 640 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      el.src = c.toDataURL('image/jpeg', 0.9);
      URL.revokeObjectURL(img.src);
      loadImage(el); save(); renderProps();
    };
    img.src = URL.createObjectURL(file);
  };
  f.click();
}

$$('[data-add]').forEach((b) => b.onclick = () => {
  const type = b.dataset.add;
  if (DYNAMIC.includes(type) && design.elements.some((e) => DYNAMIC.includes(e.type))) {
    log('Mỗi thiết kế chỉ có một ô đồng hồ/lịch/đếm ngược (tag tự vẽ ô này mỗi phút).', 'warn');
    return;
  }
  const el = newElement(type);
  design.elements.push(el);
  selected = el.id;
  save(); refreshAll();
  if (type === 'image') pickImage(el);
});

$('#preset').onchange = (e) => {
  if (!e.target.value) return;
  loadDesign(preset(e.target.value));
  save();
  if (e.target.value === 'photo') pickImage(design.elements[0]);
  e.target.value = '';
};
$('#design-colors').onchange = (e) => { design.colors = e.target.value; save(); redraw(); };
$('#design-bg').onchange = (e) => { design.background = +e.target.value; save(); redraw(); };
$('#show-grid').onchange = redraw;

// ---------------------------------------------------------------- save / load / png
function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('#btn-export').onclick = () => download('thiet-ke-epd.json', new Blob([JSON.stringify(design, null, 1)], { type: 'application/json' }));
$('#import').onchange = (e) => {
  const f = e.target.files[0];
  if (!f) return;
  f.text().then((t) => { loadDesign(JSON.parse(t)); save(); log('Đã mở ' + f.name, 'ok'); }).catch((er) => log('File lỗi: ' + er.message, 'err'));
};
$('#btn-png').onclick = () => renderDesign(design, images, true).toBlob((b) => download('man-hinh-epd.png', b));

// ---------------------------------------------------------------- send
$('#btn-send').onclick = () => guard(async () => {
  if (!link.connected) throw new Error('Chưa kết nối (hoặc bật Chế độ thử ở tab Thiết bị)');
  const btn = $('#btn-send');
  btn.disabled = true;
  const prog = $('#progress');
  try {
    const t0 = performance.now();
    await link.setTime();
    const bg = renderDesign(design, images, false);
    const { black, red } = packPlanes(bg);
    const total = black.length + red.length;
    const fast = $('#fast').checked;
    log(`Gửi ảnh nền: 2 lớp × ${black.length} byte`);
    await link.uploadPlane(0, black, fast, (n) => { prog.value = n / total * 100; });
    await link.uploadPlane(1, red, fast, (n) => { prog.value = (black.length + n) / total * 100; });
    const dyn = design.elements.find((e) => !e.hidden && DYNAMIC.includes(e.type));
    if (dyn) {
      if (dyn.type === 'countdown') await link.setCountdown(new Date(dyn.target));
      const flags = dyn.type === 'simple'
        ? (dyn.h12 ? 1 : 0) | (dyn.noBatt ? 8 : 0) | (dyn.noTemp ? 16 : 0) | ((dyn.accent & 3) << 5)
        : (dyn.h12 ? 1 : 0) | (dyn.box ? 2 : 0) | (dyn.weekday ? 4 : 0);
      log(FULLSCREEN.includes(dyn.type) ? `Chế độ ${TYPE_NAME[dyn.type]} (tag tự vẽ) – màn hình đang làm mới (~15 s)…`
        : `Chế độ ${TYPE_NAME[dyn.type]} tại (${dyn.x},${dyn.y}) cỡ ${dyn.scale} – màn hình đang làm mới (~15 s)…`);
      await link.setMode(MODE_OF[dyn.type], { x: dyn.x, y: dyn.y, scale: dyn.scale, color: dyn.color, flags });
    } else {
      log('Chế độ ảnh tĩnh – màn hình đang làm mới (~15 s)…');
      await link.setMode(0);
    }
    log(`Xong sau ${((performance.now() - t0) / 1000).toFixed(1)} s`, 'ok');
  } finally {
    btn.disabled = false;
  }
});

// ---------------------------------------------------------------- self test (console: selfTest())
window.selfTest = () => {
  const c = renderDesign(design, images, false);
  const { black, red } = packPlanes(c);
  const back = unpackPlanes(black, red);
  const d = c.getContext('2d').getImageData(0, 0, EPD_W, EPD_H).data;
  let bad = 0;
  for (let i = 0; i < back.length; i++) if (nearest(d[i * 4], d[i * 4 + 1], d[i * 4 + 2], [WHITE, BLACK, RED]) !== back[i]) bad++;
  return { planeBytes: black.length, mismatches: bad, crcBlack: crc16(black).toString(16), crcRed: crc16(red).toString(16) };
};

// ---------------------------------------------------------------- start
try {
  const saved = JSON.parse(localStorage.getItem('epd-design'));
  loadDesign(saved && saved.elements ? saved : preset('clock'));
} catch (e) { loadDesign(preset('clock')); }
document.fonts.ready.then(redraw);
updateState();
log('Sẵn sàng. Chọn mẫu ở tab "Thiết kế & gửi" hoặc kết nối thiết bị ở tab "Thiết bị".');
