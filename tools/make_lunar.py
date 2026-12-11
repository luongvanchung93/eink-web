#!/usr/bin/env python3
"""
Vietnamese lunar calendar table (UTC+7, Ho Ngoc Duc's astronomical algorithm) for 2020..2100,
packed so the firmware (8051, no floating point) and the web page decode it with integers only.

One u32 per lunar year Y (the year that starts at Tet of solar year Y):
  bits  0..12  month lengths, bit i = 1 -> month i (in order, leap month included) has 30 days, else 29
  bits 13..16  leap month: 0 = none, else the leap month follows month L
  bits 17..22  Tet = day-of-year index (0 = 1 Jan) of lunar 1/1 in solar year Y

Writes ../lunar.js and ../../CC2541_EPD_Text/src/lunar_tab.h, and self-checks known dates.
"""
import math, os

HERE = os.path.dirname(os.path.abspath(__file__))
FIRST, LAST = 2020, 2100
TZ = 7.0


def jd_from_date(dd, mm, yy):
    a = (14 - mm) // 12
    y = yy + 4800 - a
    m = mm + 12 * a - 3
    jd = dd + (153 * m + 2) // 5 + 365 * y + y // 4 - y // 100 + y // 400 - 32045
    if jd < 2299161:
        jd = dd + (153 * m + 2) // 5 + 365 * y + y // 4 - 32083
    return jd


def new_moon(k):
    T = k / 1236.85
    T2, T3 = T * T, T * T * T
    dr = math.pi / 180
    Jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3
    Jd1 += 0.00033 * math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr)
    M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3
    Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3
    F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3
    C1 = (0.1734 - 0.000393 * T) * math.sin(M * dr) + 0.0021 * math.sin(2 * dr * M)
    C1 -= 0.4068 * math.sin(Mpr * dr) - 0.0161 * math.sin(dr * 2 * Mpr)
    C1 -= 0.0004 * math.sin(dr * 3 * Mpr)
    C1 += 0.0104 * math.sin(dr * 2 * F) - 0.0051 * math.sin(dr * (M + Mpr))
    C1 -= 0.0074 * math.sin(dr * (M - Mpr)) - 0.0004 * math.sin(dr * (2 * F + M))
    C1 -= 0.0004 * math.sin(dr * (2 * F - M)) + 0.0006 * math.sin(dr * (2 * F + Mpr))
    C1 += 0.0010 * math.sin(dr * (2 * F - Mpr)) + 0.0005 * math.sin(dr * (2 * Mpr + M))
    deltat = (0.5 + 0.000297 * T - 0.0000015 * T2) / 1440 if T < -11 else -0.000278 + 0.000265 * T + 0.000262 * T2
    return Jd1 + C1 - deltat


def new_moon_day(k):
    return int(math.floor(new_moon(k) + 0.5 + TZ / 24))


def sun_longitude(jdn):
    T = (jdn - 2451545.5 - TZ / 24) / 36525
    T2 = T * T
    dr = math.pi / 180
    M = 357.52910 + 35999.05030 * T - 0.0001559 * T2 - 0.00000048 * T * T2
    L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2
    DL = (1.914600 - 0.004817 * T - 0.000014 * T2) * math.sin(dr * M)
    DL += (0.019993 - 0.000101 * T) * math.sin(dr * 2 * M) + 0.000290 * math.sin(dr * 3 * M)
    L = (L0 + DL) * dr
    L -= math.pi * 2 * int(L / (math.pi * 2))
    if L < 0:
        L += 2 * math.pi
    return int(L / math.pi * 6)


def lunar_month11(yy):
    off = jd_from_date(31, 12, yy) - 2415021
    k = int(off / 29.530588853)
    nm = new_moon_day(k)
    if sun_longitude(nm) >= 9:
        nm = new_moon_day(k - 1)
    return nm


def leap_offset(a11):
    k = int((a11 - 2415021.076998695) / 29.530588853 + 0.5)
    i = 1
    arc = sun_longitude(new_moon_day(k + i))
    while True:
        last = arc
        i += 1
        arc = sun_longitude(new_moon_day(k + i))
        if not (arc != last and i < 14):
            break
    return i - 1


def solar2lunar(dd, mm, yy):
    day = jd_from_date(dd, mm, yy)
    k = int((day - 2415021.076998695) / 29.530588853)
    ms = new_moon_day(k + 1)
    if ms > day:
        ms = new_moon_day(k)
    a11 = lunar_month11(yy)
    b11 = a11
    if a11 >= ms:
        ly = yy
        a11 = lunar_month11(yy - 1)
    else:
        ly = yy + 1
        b11 = lunar_month11(yy + 1)
    ld = day - ms + 1
    diff = int((ms - a11) / 29)
    leap = 0
    lm = diff + 11
    if b11 - a11 > 365:
        lo = leap_offset(a11)
        if diff >= lo:
            lm = diff + 10
            if diff == lo:
                leap = 1
    if lm > 12:
        lm -= 12
    if lm >= 11 and diff < 4:
        ly -= 1
    return ld, lm, ly, leap


def build():
    import datetime
    d = datetime.date(FIRST - 1, 12, 1)
    end = datetime.date(LAST + 1, 3, 1)
    starts = []  # (lunar year, month, leap, date)
    while d < end:
        ld, lm, ly, leap = solar2lunar(d.day, d.month, d.year)
        if ld == 1:
            starts.append((ly, lm, leap, d))
        d += datetime.timedelta(days=1)
    table = []
    for Y in range(FIRST, LAST + 1):
        months = [s for s in starts if s[0] == Y]
        nxt = [s for s in starts if s[0] == Y + 1][0]
        tet = months[0][3]
        assert months[0][1] == 1 and not months[0][2] and tet.year == Y
        bits, leapm = 0, 0
        for i, m in enumerate(months):
            stop = months[i + 1][3] if i + 1 < len(months) else nxt[3]
            n = (stop - m[3]).days
            assert n in (29, 30)
            if n == 30:
                bits |= 1 << i
            if m[2]:
                leapm = months[i - 1][1]
        doy = (tet - datetime.date(Y, 1, 1)).days
        assert doy < 64
        table.append(bits | leapm << 13 | doy << 17)
    return table


# --- integer decoder (mirrors lunar.js / firmware) ---------------------------------------------
def is_leap(y): return y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)


def doy(y, m, d):
    md = [31, 29 if is_leap(y) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    return sum(md[:m - 1]) + d - 1


def decode(table, y, m, d):
    ly, n = y, doy(y, m, d)
    if n < (table[y - FIRST] >> 17 & 63):          # before Tet: still last lunar year
        ly = y - 1
        n += 366 if is_leap(ly) else 365
    e = table[ly - FIRST]
    n -= e >> 17 & 63                              # days since Tet of lunar year ly
    leapm = e >> 13 & 15
    month, leap, i = 1, 0, 0
    while True:
        ln = 30 if e >> i & 1 else 29
        if n < ln:
            return n + 1, month, ly, leap
        n -= ln
        i += 1
        if leap or month != leapm:
            if leap:
                leap = 0
            month += 1
        else:
            leap = 1


def main():
    import datetime
    t = build()
    # self-check: decoder == astronomical algorithm for every day
    skipped = 0
    d = datetime.date(FIRST, 3, 1)
    while d < datetime.date(LAST, 12, 31):
        ref = solar2lunar(d.day, d.month, d.year)
        if ref[0] == 0:      # known glitch of the reference at a new-moon boundary (2054-05-07): day 0
            skipped += 1
        else:
            assert decode(t, d.year, d.month, d.day) == ref, d
        d += datetime.timedelta(days=1)
    for (s, l) in [((2026, 2, 17), (1, 1, 2026, 0)), ((2027, 2, 6), (1, 1, 2027, 0)),
                   ((2026, 10, 20), (11, 9, 2026, 0)), ((2026, 6, 1), (16, 4, 2026, 0))]:
        assert decode(t, *s) == l, (s, decode(t, *s))
    hexs = ','.join('0x%06X' % v for v in t)
    open(os.path.join(HERE, '..', 'lunar_tab.js'), 'w', encoding='ascii').write(
        '// Generated by tools/make_lunar.py - do not edit. Lunar years %d..%d, see that script for the bit layout.\n'
        'const LUNAR_FIRST = %d;\nconst LUNAR_TAB = [%s];\n' % (FIRST, LAST, FIRST, hexs))
    open(os.path.join(HERE, '..', '..', 'CC2541_EPD_Text', 'src', 'lunar_tab.h'), 'w', encoding='ascii').write(
        '/* Generated by EinkWeb/tools/make_lunar.py - do not edit. Lunar years %d..%d.\n'
        ' * bits 0..12 month lengths (1 = 30 days), 13..16 leap-after month, 17..22 Tet day-of-year. */\n'
        '#ifndef LUNAR_TAB_H\n#define LUNAR_TAB_H\n#define LUNAR_FIRST %d\n#define LUNAR_LAST %d\n'
        'static __code const unsigned long lunar_tab[%d] = {%s};\n#endif\n' % (FIRST, LAST, FIRST, LAST, len(t), hexs))
    print('lunar table: %d years, every day %d..%d matches the reference (%d reference glitches skipped)' % (len(t), FIRST, LAST, skipped))


if __name__ == '__main__':
    main()
