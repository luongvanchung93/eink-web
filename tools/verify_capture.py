#!/usr/bin/env python3
"""
Rebuild what a tag would receive from an Android HCI snoop capture (protocol v1, PROTOCOL.md):
reassemble the two image planes from IMG_DATA writes, check them against IMG_END's CRC,
decode the other commands and render the planes to a PNG (as the tag would show them).

  python verify_capture.py btsnoop_hci.log [conn_handle_hex] [out.png]
"""
import os, struct, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'EinkClock_APK', 'tools'))
from btsnoop_att import att_packets  # noqa: E402

PLANE = 2756


def crc16(data):
    crc = 0xFFFF
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc


def main():
    log = sys.argv[1]
    conn = int(sys.argv[2], 16) if len(sys.argv) > 2 else None
    out = sys.argv[3] if len(sys.argv) > 3 else 'capture.png'
    writes = []
    for t, d, h, att in att_packets(open(log, 'rb').read()):
        if d == 'RX' and att[0] in (0x12, 0x52) and (conn is None or h == conn):
            writes.append((t, struct.unpack('<H', att[1:3])[0], att[3:]))
    if not writes:
        sys.exit('no writes')
    # the data characteristic = handle that received the most writes
    handles = {}
    for _, ah, _ in writes:
        handles[ah] = handles.get(ah, 0) + 1
    data_handle = max(handles, key=handles.get)
    pkts = [(t, v) for t, ah, v in writes if ah == data_handle]
    print('data handle 0x%04X: %d writes' % (data_handle, len(pkts)))

    planes = {0: bytearray(PLANE), 1: bytearray(PLANE)}
    got = {0: set(), 1: set()}
    cur = None
    ok = True
    for t, v in pkts:
        cmd = v[0]
        if cmd == 0x01:
            print('%s SET_TIME 20%02d-%02d-%02d %02d:%02d:%02d wday %d' % ((t.strftime('%H:%M:%S'),) + tuple(v[1:8])))
        elif cmd == 0x03:
            cur = v[1]
            print('%s IMG_BEGIN plane %d len %d' % (t.strftime('%H:%M:%S'), cur, v[2] | v[3] << 8))
        elif cmd == 0x04 and cur is not None:
            off = v[1] | v[2] << 8
            planes[cur][off:off + len(v) - 3] = v[3:]
            got[cur].update(range(off, off + len(v) - 3))
        elif cmd == 0x05:
            p, crc = v[1], v[2] | v[3] << 8
            calc = crc16(planes[p])
            good = calc == crc and len(got[p]) == PLANE
            ok &= good
            print('%s IMG_END plane %d crc %04X calc %04X bytes %d/%d -> %s' %
                  (t.strftime('%H:%M:%S'), p, crc, calc, len(got[p]), PLANE, 'OK' if good else 'FAIL'))
        elif cmd == 0x07:
            x, y = v[2] | v[3] << 8, v[4] | v[5] << 8
            print('%s SET_MODE mode %d x %d y %d scale %d color %d flags %d' % (t.strftime('%H:%M:%S'), v[1], x, y, v[6], v[7], v[8]))
        elif cmd in (0x02, 0x06, 0x08, 0x09, 0x0A):
            print('%s cmd %02X %s' % (t.strftime('%H:%M:%S'), cmd, v[1:].hex(' ')))

    from PIL import Image
    img = Image.new('RGB', (212, 104), 'white')
    px = img.load()
    for y in range(104):
        for x in range(212):
            n = 103 - y
            idx, mask = x * 13 + (n >> 3), 0x80 >> (n & 7)
            if planes[1][idx] & mask:
                px[x, y] = (220, 0, 0)
            elif planes[0][idx] & mask:
                px[x, y] = (0, 0, 0)
    img.resize((636, 312), Image.NEAREST).save(out)
    print('image ->', out, '| result:', 'ALL OK' if ok else 'ERRORS')


if __name__ == '__main__':
    main()
