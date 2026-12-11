// Advertising command generator (PROTOCOL.md "Advertising commands").
// The tag (firmware main_lich.c) listens for BLE advertisements whose manufacturer data is
//   company 0xFFFF, 'E' 'K', cmd, seq, args..., sum   (sum = (cmd + seq + args) & 0xFF)
// nRF Connect's Advertiser sends it: Company ID = FFFF, Data = advTimeHex(...).
'use strict';

const ADV_CMD_TIME = 0x01;

// d: Date (local time), color: 1 black / 2 red, flags: SET_MODE 4 flags
function advTimeBytes(d, seq, color, flags) {
  const b = [0x45, 0x4B, ADV_CMD_TIME, seq & 0xFF,
    d.getFullYear() - 2000, d.getMonth() + 1, d.getDate(),
    d.getHours(), d.getMinutes(), d.getSeconds(), d.getDay(),
    color & 3, flags & 0xFF];
  let sum = 0;
  for (let i = 2; i < b.length; i++) sum += b[i];
  b.push(sum & 0xFF);
  return b;
}

function advHex(bytes) {
  return bytes.map((x) => x.toString(16).padStart(2, '0').toUpperCase()).join('');
}

if (typeof module !== 'undefined') module.exports = { advTimeBytes, advHex };

// ---------------------------------------------------------------- UI
if (typeof document !== 'undefined') {
  (() => {
    const q = (s) => document.querySelector(s);
    if (!q('#adv-card')) return;
    let seq = Math.floor(Math.random() * 256);
    let hex = '';
    const update = () => {
      const delay = Math.max(0, Math.min(120, +q('#adv-delay').value || 0));
      const d = new Date(Date.now() + delay * 1000);
      const flags = (q('#adv-12h').checked ? 1 : 0) | (q('#adv-nobatt').checked ? 8 : 0) |
        (q('#adv-notemp').checked ? 16 : 0) | ((+q('#adv-accent').value & 3) << 5);
      hex = advHex(advTimeBytes(d, seq, +q('#adv-color').value, flags));
      q('#adv-hex').textContent = hex;
      q('#adv-when').textContent = 'Giờ trong mã: ' + d.toLocaleString('vi-VN') + ' (seq ' + seq + ')';
    };
    q('#adv-copy').onclick = async () => {
      seq = (seq + 1) & 0xFF;   // new seq → the tag accepts it even if the time looks the same
      update();
      try {
        await navigator.clipboard.writeText(hex);
        q('#adv-copy').textContent = '✅ Đã chép';
      } catch (e) {
        window.prompt('Chép mã này:', hex);
      }
      setTimeout(() => { q('#adv-copy').textContent = '📋 Chép'; }, 1500);
    };
    for (const id of ['#adv-color', '#adv-accent', '#adv-delay', '#adv-12h', '#adv-nobatt', '#adv-notemp'])
      q(id).addEventListener('input', update);
    update();
    setInterval(update, 1000);
  })();
}
