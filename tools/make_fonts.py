#!/usr/bin/env python3
"""
Proportional bitmap fonts (ASCII + Vietnamese) for the firmware-drawn layouts (mode 4 "Lịch Việt").
The same data is written for the web preview and for the firmware, so both draw identical pixels.

Writes ../font_ui.js and ../../CC2541_EPD_Text/src/font_ui.h

Font record: h (cell height), base (baseline row), codes[] (sorted), per glyph: width (u8),
offset (u16) into data; glyph bitmap = h rows x ceil(width/8) bytes, MSB = leftmost, 1 = ink.

  python make_fonts.py                 generate
  python make_fonts.py --preview TEXT  write preview.png with TEXT in every font
"""
import os, sys, unicodedata
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
WF = r'C:\Windows\Fonts'

BASES = 'aăâeêioôơuưy'
TONES = ['', '\u0300', '\u0301', '\u0309', '\u0303', '\u0323']


def vn_letters():
    s = set('đĐ')
    for b in BASES:
        for t in TONES:
            for ch in (b, b.upper()):
                c = unicodedata.normalize('NFC', ch + t)
                if len(c) == 1 and ord(c) > 0x7E:
                    s.add(c)
    return sorted(s, key=ord)


FULL = [chr(c) for c in range(0x20, 0x7F)] + ['\u00b0'] + vn_letters()   # + degree sign
DIGITS = list('0123456789: ')

# name: (ttf, size px, charset, mode, extra letter spacing)
#   mode 'hint' = FreeType hinted monochrome (crisp small text); 'ss' = 4x supersampled + threshold
FONTS = {
    'S': ('tahomabd.ttf', 12, FULL, 'hint', 0),    # small labels (bold: 1 px strokes look grey on the panel)
    'M': ('tahomabd.ttf', 14, FULL, 'hint', 0),    # date + lunar lines (bold)
    'B': ('tahomabd.ttf', 15, FULL, 'hint', 0),    # bold headers (year / month)
}


def render_hint(ttf, size, chars):
    f = ImageFont.truetype(os.path.join(WF, ttf), size)
    asc, desc = f.getmetrics()
    pad = size  # room for stacked diacritics above the ascent
    out = {}
    top, bot = 10 ** 9, -1
    for ch in chars:
        img = Image.new('1', (size * 3, asc + desc + pad * 2), 0)
        d = ImageDraw.Draw(img)
        d.fontmode = '1'
        d.text((size // 2, pad + asc), ch, font=f, fill=1, anchor='ls')
        adv = round(f.getlength(ch))
        out[ch] = (img, adv)
        bb = img.getbbox()
        if bb:
            top, bot = min(top, bb[1]), max(bot, bb[3])
    return out, top, bot, pad + asc, size // 2


def render_ss(ttf, size, chars, ss=4):
    f = ImageFont.truetype(os.path.join(WF, ttf), size * ss)
    asc, desc = f.getmetrics()
    out = {}
    top, bot = 10 ** 9, -1
    for ch in chars:
        big = Image.new('L', (size * 3 * ss, (asc + desc) * 2), 0)
        ImageDraw.Draw(big).text((size // 2 * ss, asc + desc // 2), ch, font=f, fill=255, anchor='ls')
        small = big.resize((big.width // ss, big.height // ss), Image.BOX).point(lambda v: 1 if v >= 110 else 0, '1')
        adv = round(f.getlength(ch) / ss)
        out[ch] = (small, adv)
        bb = small.getbbox()
        if bb:
            top, bot = min(top, bb[1]), max(bot, bb[3])
    return out, top, bot, (asc + desc // 2) // ss, size // 2


def build(name):
    ttf, size, chars, mode, spacing = FONTS[name]
    glyphs, top, bot, baseline, x0 = (render_hint if mode == 'hint' else render_ss)(ttf, size, chars)
    # Hinting puts some digits 1 px off (Tahoma Bold 14: '6' '8' higher, 12: '0' '9'):
    # align every digit's bottom (and top) to the most common position.
    from collections import Counter
    from PIL import ImageChops
    digs = [c for c in '0123456789' if c in glyphs]
    if digs:
        want = Counter(glyphs[c][0].getbbox()[3] for c in digs).most_common(1)[0][0]
        for c in digs:
            img, adv = glyphs[c]
            dy = want - img.getbbox()[3]
            if dy:
                glyphs[c] = (ImageChops.offset(img, 0, dy), adv)
    if name == 'D':                       # digits only: trim to the digit box
        top = min(g[0].getbbox()[1] for c, g in glyphs.items() if c != ' ')
        bot = max(g[0].getbbox()[3] for c, g in glyphs.items() if c != ' ')
    h = bot - top
    recs = []
    for ch in chars:
        img, adv = glyphs[ch]
        bb = img.getbbox()
        # glyph cell: from the pen origin x0 to x0 + advance (+ ink that overhangs)
        left = min(x0, bb[0]) if bb else x0
        right = max(x0 + adv, bb[2]) if bb else x0 + adv
        w = right - left + spacing
        rb = (w + 7) // 8
        px = img.load()
        data = bytearray()
        for y in range(top, bot):
            row = 0
            for x in range(w - spacing):
                if px[left + x, y]:
                    row |= 1 << (rb * 8 - 1 - x)
            data += row.to_bytes(rb, 'big')
        recs.append((ord(ch), w, bytes(data)))
    return {'h': h, 'base': baseline - top, 'recs': recs}


def pack(font):
    offs, data = [], bytearray()
    for _, w, d in font['recs']:
        offs.append(len(data))
        data += d
    return offs, data


def main():
    fonts = {n: build(n) for n in FONTS}
    if '--preview' in sys.argv:
        text = sys.argv[sys.argv.index('--preview') + 1]
        rows = []
        for n, f in fonts.items():
            m = {c: (w, d) for c, w, d in f['recs']}
            W = sum(m.get(ord(c), m[32])[0] for c in text)
            img = Image.new('L', (W + 4, f['h'] + 4), 255)
            p = img.load()
            x = 2
            for c in text:
                w, d = m.get(ord(c), m[32])
                rb = (w + 7) // 8
                for y in range(f['h']):
                    row = int.from_bytes(d[y * rb:(y + 1) * rb], 'big')
                    for xx in range(w):
                        if row >> (rb * 8 - 1 - xx) & 1:
                            p[x + xx, 2 + y] = 0
                x += w
            rows.append(img)
        out = Image.new('L', (max(r.width for r in rows), sum(r.height for r in rows)), 200)
        y = 0
        for r in rows:
            out.paste(r, (0, y)); y += r.height
        out.resize((out.width * 3, out.height * 3), Image.NEAREST).save(os.path.join(HERE, 'preview.png'))
        for n, f in fonts.items():
            print(n, 'h', f['h'], 'base', f['base'], 'bytes', sum(len(d) for _, _, d in f['recs']))
        return

    js = ['// Generated by tools/make_fonts.py - do not edit.', 'const UI_FONTS = {']
    for n, f in fonts.items():
        offs, data = pack(f)
        js.append('  %s: { h: %d, base: %d, codes: [%s], widths: [%s], offs: [%s], data: "%s" },' % (
            n, f['h'], f['base'], ','.join(str(c) for c, _, _ in f['recs']),
            ','.join(str(w) for _, w, _ in f['recs']), ','.join(map(str, offs)), data.hex()))
    js.append('};')
    open(os.path.join(HERE, '..', 'font_ui.js'), 'w', encoding='ascii').write('\n'.join(js) + '\n')

    h = ['/* Generated by EinkWeb/tools/make_fonts.py - do not edit.',
         ' * Proportional fonts for firmware-drawn layouts. Glyph = h rows x ceil(w/8) bytes, MSB = left. */',
         '#ifndef FONT_UI_H', '#define FONT_UI_H', '',
         'typedef struct { unsigned char h, base, n; __code const unsigned int *codes; __code const unsigned char *widths;',
         '                 __code const unsigned int *offs; __code const unsigned char *data; } ui_font_t;', '']
    total = 0
    for n, f in fonts.items():
        offs, data = pack(f)
        total += len(data) + len(offs) * 4 + len(offs)
        k = 'ui_%s' % n.lower()
        h.append('static __code const unsigned int %s_codes[%d] = {%s};' % (k, len(offs), ','.join('0x%04X' % c for c, _, _ in f['recs'])))
        h.append('static __code const unsigned char %s_widths[%d] = {%s};' % (k, len(offs), ','.join(str(w) for _, w, _ in f['recs'])))
        h.append('static __code const unsigned int %s_offs[%d] = {%s};' % (k, len(offs), ','.join(map(str, offs))))
        h.append('static __code const unsigned char %s_data[%d] = {' % (k, len(data)))
        for i in range(0, len(data), 24):
            h.append('  ' + ','.join('0x%02X' % b for b in data[i:i + 24]) + ',')
        h.append('};')
        h.append('static __code const ui_font_t UI_FONT_%s = {%d, %d, %d, %s_codes, %s_widths, %s_offs, %s_data};' %
                 (n, f['h'], f['base'], len(offs), k, k, k, k))
        h.append('')
    h.append('#endif')
    open(os.path.join(HERE, '..', '..', 'CC2541_EPD_Text', 'src', 'font_ui.h'), 'w', encoding='ascii').write('\n'.join(h) + '\n')
    for n, f in fonts.items():
        print('%s: h %d base %d, %d glyphs, %d bytes' % (n, f['h'], f['base'], len(f['recs']), sum(len(d) for _, _, d in f['recs'])))
    print('flash total ~%d bytes' % total)


if __name__ == '__main__':
    main()
