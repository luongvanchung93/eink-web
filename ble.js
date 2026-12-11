// BLE transport + protocol v1 for the IFT-22132 tag (see PROTOCOL.md).
'use strict';

const EPD_SERVICE = 'e1c80001-5b3a-4c8e-9d2f-21a3b7c4d5e6';
const EPD_DATA_CHR = 'e1c80002-5b3a-4c8e-9d2f-21a3b7c4d5e6';

const CMD = {
  SET_TIME: 0x01, GET_INFO: 0x02, IMG_BEGIN: 0x03, IMG_DATA: 0x04, IMG_END: 0x05,
  REFRESH: 0x06, SET_MODE: 0x07, SET_OPTIONS: 0x08, SET_COUNTDOWN: 0x09, CLEAR: 0x0A,
};
const CMD_NAME = Object.fromEntries(Object.entries(CMD).map(([k, v]) => [v, k]));
const STATUS = ['OK', 'sai độ dài', 'sai tham số', 'sai CRC', 'đang bận'];

const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join(' ');

function crc16(data) {               // CRC-16/CCITT-FALSE
  let crc = 0xFFFF;
  for (const b of data) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
  }
  return crc;
}

class EpdLink {
  constructor(log) {
    this.log = log;
    this.device = null;
    this.chr = null;
    this.demo = false;
    this.queue = Promise.resolve();
    this.waiters = {};               // cmd -> {resolve, reject, timer}
    this.onState = () => {};
  }

  get connected() { return this.demo || (this.chr && this.device && this.device.gatt.connected); }

  async connect() {
    if (!navigator.bluetooth) throw new Error('Trình duyệt không hỗ trợ Web Bluetooth (dùng Chrome/Edge, trên iPhone dùng Bluefy).');
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [EPD_SERVICE] }, { namePrefix: 'EPD-' }],
      optionalServices: [EPD_SERVICE],
    });
    this.device.addEventListener('gattserverdisconnected', () => {
      this.chr = null;
      this.log('Đã ngắt kết nối', 'warn');
      this.onState();
    });
    await this.reconnect();
  }

  async reconnect() {
    if (!this.device) throw new Error('Chưa chọn thiết bị');
    this.log('Đang kết nối ' + (this.device.name || this.device.id) + '...');
    const server = await this.device.gatt.connect();
    const svc = await server.getPrimaryService(EPD_SERVICE);
    this.chr = await svc.getCharacteristic(EPD_DATA_CHR);
    this.chr.addEventListener('characteristicvaluechanged', (e) => this.onNotify(new Uint8Array(e.target.value.buffer)));
    await this.chr.startNotifications();
    this.log('Đã kết nối ' + (this.device.name || ''), 'ok');
    this.onState();
  }

  disconnect() {
    if (this.device && this.device.gatt.connected) this.device.gatt.disconnect();
  }

  onNotify(v) {
    const cmd = v[0] & 0x7F;
    const st = v[1];
    this.log('← ' + (CMD_NAME[cmd] || cmd) + ' ' + (STATUS[st] || st) + (v.length > 2 ? ' [' + hex(v.slice(2)) + ']' : ''),
      st === 0 ? 'rx' : 'err');
    const w = this.waiters[cmd];
    if (w) {
      clearTimeout(w.timer);
      delete this.waiters[cmd];
      st === 0 ? w.resolve(v) : w.reject(new Error(CMD_NAME[cmd] + ': ' + (STATUS[st] || st)));
    }
  }

  waitReply(cmd, ms) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { delete this.waiters[cmd]; reject(new Error(CMD_NAME[cmd] + ': hết thời gian chờ')); }, ms);
      this.waiters[cmd] = { resolve, reject, timer };
    });
  }

  // Send one packet (≤ 20 bytes). opts: {reply: ms to wait for the notification, fast: write without response, quiet}
  send(bytes, opts = {}) {
    const pkt = Uint8Array.from(bytes);
    if (pkt.length > 20) throw new Error('Gói > 20 byte');
    const job = async () => {
      if (!opts.quiet) this.log('→ ' + (CMD_NAME[pkt[0]] || pkt[0]) + ' [' + hex(pkt) + ']', 'tx');
      if (this.demo) {
        await new Promise((r) => setTimeout(r, opts.quiet ? 0 : 30));
        if (opts.reply) {
          const fake = [pkt[0] | 0x80, 0];
          if (pkt[0] === CMD.GET_INFO) fake.push(1, 0, 212, 0, 104, 0, 3, 0xB8, 0x0B, 0);
          this.onNotify(Uint8Array.from(fake));
          return Uint8Array.from(fake);
        }
        return null;
      }
      if (!this.chr) throw new Error('Chưa kết nối');
      const wait = opts.reply && !this.noReply ? this.waitReply(pkt[0], opts.reply) : null;
      if (opts.fast && this.chr.writeValueWithoutResponse) await this.chr.writeValueWithoutResponse(pkt);
      else await this.chr.writeValueWithResponse(pkt);
      return wait ? await wait : null;
    };
    const p = this.queue.then(job, job);
    this.queue = p.catch(() => {});
    return p;
  }

  // ---- protocol helpers ----
  setTime(d = new Date()) {
    return this.send([CMD.SET_TIME, d.getFullYear() - 2000, d.getMonth() + 1, d.getDate(),
      d.getHours(), d.getMinutes(), d.getSeconds(), d.getDay()], { reply: 3000 });
  }

  async getInfo() {
    const v = await this.send([CMD.GET_INFO], { reply: 3000 });
    if (!v || v.length < 12) return null;
    const u16 = (i) => v[i] | (v[i + 1] << 8);
    return { fw: v[2] + '.' + v[3], width: u16(4), height: u16(6), colors: v[8], battery: u16(9), mode: v[11] };
  }

  async uploadPlane(plane, data, fast, progress) {
    const len = data.length;
    await this.send([CMD.IMG_BEGIN, plane, len & 0xFF, len >> 8], { reply: 3000 });
    for (let off = 0; off < len; off += 16) {
      const chunk = data.slice(off, off + 16);
      await this.send([CMD.IMG_DATA, off & 0xFF, off >> 8, ...chunk], { fast, quiet: true });
      if (progress) progress(off + chunk.length, len);
    }
    const crc = crc16(data);
    this.log(`  ${Math.ceil(len / 16)} gói dữ liệu, CRC ${crc.toString(16).padStart(4, '0')}`);
    await this.send([CMD.IMG_END, plane, crc & 0xFF, crc >> 8], { reply: 5000 });
  }

  setMode(mode, p = {}) {
    const x = p.x | 0, y = p.y | 0;
    return this.send([CMD.SET_MODE, mode, x & 0xFF, x >> 8, y & 0xFF, y >> 8, p.scale || 1, p.color || 0, p.flags || 0],
      { reply: 40000 });                     // the tag answers after the refresh
  }

  setOptions(flags, sleepStart, sleepEnd) {
    return this.send([CMD.SET_OPTIONS, flags, sleepStart, sleepEnd], { reply: 3000 });
  }

  setCountdown(d) {
    return this.send([CMD.SET_COUNTDOWN, d.getFullYear() - 2000, d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()],
      { reply: 3000 });
  }

  clear(color) { return this.send([CMD.CLEAR, color], { reply: 40000 }); }
  refresh() { return this.send([CMD.REFRESH], { reply: 40000 }); }
}
