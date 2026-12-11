# IFT-22132 e-paper tag – BLE protocol v1

Own protocol for the CC2541 tag firmware and the web controller (`index.html`).
Designed for the CC2541 BLE stack limits: ATT_MTU = 23 → **every write ≤ 20 bytes**.

## GATT
| Item | UUID | Properties |
|---|---|---|
| Service | `e1c80001-5b3a-4c8e-9d2f-21a3b7c4d5e6` | primary |
| Data characteristic | `e1c80002-5b3a-4c8e-9d2f-21a3b7c4d5e6` | Write, Write Without Response, Notify |

Advertised name: `EPD-xxxx` (xxxx = last 2 bytes of the MAC, hex).

## Packet
```
byte 0      : command
byte 1..19  : payload (little-endian multi-byte values)
```
Replies are notifications on the same characteristic: `byte0 = command | 0x80`, `byte1 = status`
(0 = OK, 1 = bad length, 2 = bad param, 3 = CRC error, 4 = busy), then optional data.

## Commands
| Cmd | Name | Payload | Reply |
|---|---|---|---|
| 0x01 | SET_TIME | `year-2000, month, day, hour, min, sec, weekday(0=Sun)` | status |
| 0x02 | GET_INFO | – | `fw_major, fw_minor, width(u16), height(u16), colors(3), battery_mV(u16), mode` |
| 0x03 | IMG_BEGIN | `plane (0 black, 1 red), length(u16)` | status |
| 0x04 | IMG_DATA | `offset(u16), data[≤16]` | none (use write-without-response) |
| 0x05 | IMG_END | `plane, crc16(u16)` (CRC-16/CCITT-FALSE over the whole plane) | status (3 = CRC error) |
| 0x06 | REFRESH | – | status after the refresh finished (~15 s) |
| 0x07 | SET_MODE | `mode, x(u16), y(u16), scale, color, flags` | status |
| 0x08 | SET_OPTIONS | `flags, sleep_start_hour, sleep_end_hour` | status |
| 0x09 | SET_COUNTDOWN | `year-2000, month, day, hour, min` | status |
| 0x0A | CLEAR | `color (0 white, 1 black, 2 red)` | status |

### Image planes
Native panel layout, same as the firmware frame buffers (`buf_black`, `buf_red`):
104 px per line (13 bytes, MSB = first pixel), 212 lines → **2756 bytes per plane**, bit 1 = ink.
The web page renders a landscape 212×104 canvas and maps it with the firmware's rotation 1:
`px = 103 - y`, `line = x`. A pixel set in both planes is drawn red.

### Modes (SET_MODE)
| mode | Meaning | Uses x, y, scale, color, flags |
|---|---|---|
| 0 | Static image (last uploaded planes) | – |
| 1 | Clock: image as background + time drawn by the tag every minute | position/scale(1–4)/color of `HH:MM` |
| 2 | Calendar: clock + date line `DD/MM/YYYY` below it | same |
| 3 | Countdown: background + `N ngày` / `HH:MM` left until SET_COUNTDOWN target | same |
| 4 | Đồng hồ âm lịch: whole screen drawn by the tag (date, battery, 7-segment clock, lunar date, temperature) | `color`, `flags` – see below |

`flags`: bit0 = 12-hour clock, bit1 = draw a white box behind the text (2 px margin), bit2 = show weekday.
Glyphs use the firmware font (bold 12×20, ASCII + Vietnamese, magnified by `scale`).

Layout (the web preview in `render.js` uses exactly the same rule):
- line 1 at (`x`, `y`), magnified by `scale`:
  - clock / calendar: `HH:MM` (12-hour: hour 1–12, no AM/PM)
  - countdown: `N ngày` while ≥ 1 day is left, otherwise `HH:MM` left (00:00 when reached)
- calendar only, line 2 at scale 1, `y + 20*scale + 2`, centred on line 1:
  `x2 = x + (w1 - w2) / 2` where `w = characters * 12 * scale`;
  text `DD/MM/YYYY`, prefixed with `T2`…`T7` / `CN` + space when bit2 is set.
- scale 2–4: the characters `0-9 : / space n g à y` come from `font_big.h` (smooth glyphs, cell
  `12*scale × 20*scale`, same box as the magnified base font); other characters use the magnified base font.

### Mode 4 – "Đồng hồ âm lịch" (full screen, drawn entirely by the tag)
The tag redraws the whole screen every minute (on top of the uploaded planes, normally white).
`x`, `y`, `scale` are ignored; `color` = colour of the clock digits;
`flags`: bit0 = 12-hour, bit3 = hide battery, bit4 = hide temperature, bits5–6 = accent colour (colon dots and "Âm").
Reference implementation: `drawSimpleLayout()` in `layouts.js` – the firmware must produce identical pixels.

Fonts `S`, `M`, `B` = `font_ui.h` (proportional; text cell top-left at the given point). Lunar date from `lunar_tab.h`.
- Header: `M`, (3, 1), black: weekday (`Chủ nhật`, `Thứ hai` … `Thứ bảy`) + ` DD-MM-YYYY`.
- Battery (unless bit3): icon at (194, 6) – 13×8 outline, 2×4 nub at (207, 8), inner bar at (196, 8),
  4 px high, `clamp((mV − 2200) × 9 / 800, 0, 9)` px wide; text `S` `"%d.%dV"` (mV truncated to 0.1 V) right-aligned to x = 191, y = 3.
- Clock: 7-segment digits `HH` `:` `MM`, digit box W 35 × H 56, segment thickness T 5, y = 22;
  widths: digit, 7 px, digit, 8 px, colon (T), 8 px, digit, 7 px, digit; total 175 px, x0 = (212 − 175) / 2 = 18.
  Segment (c = (T−1)/2 = 2, gap G = 1, `|k − c|` = bevel): horizontal at row yy: rows r = 0..T−1, columns
  `x + c + |r−c| + G … x + W − 1 − c − |r−c| − G`; vertical at column xx between centre rows yT and yB:
  columns k = 0..T−1, rows `yT + |k−c| + G … yB − |k−c| − G`.
  a = horizontal at y; d = horizontal at y + H − T; g = horizontal at yMid = y + (H − T)/2;
  b/f = vertical at x + W − T / x from y + c to yMid + c; c/e = same from yMid + c to y + H − T + c.
  Digit bits (a..g = bit0..6): 3F 06 5B 4F 66 6D 7D 07 7F 6F. Colon: T×T squares at y + H/3 − T/2 and y + 2H/3 − T/2.
- Footer: `B` "Âm" at (40, 84) in the accent colour, then `M` ` DD-MM` (lunar, `N` appended in a leap month)
  right after it at y = 84 + B.base − M.base, black.
- Temperature (unless bit4): `M` `"%d°C"` (internal CC2541 sensor, rounded) right-aligned to x = 207, y = 85.

### Options (SET_OPTIONS)
`flags`: bit0 = invert colours, bit1 = rotate 180°, bit2 = night sleep enabled
(no refresh between `sleep_start_hour` and `sleep_end_hour`).

## Advertising commands (no connection, e.g. nRF Connect Advertiser)
The mode-4 test firmware (`main_lich.c`) has no BLE stack; it receives legacy advertising packets
(ADV_IND / ADV_NONCONN_IND / ADV_SCAN_IND, 1M PHY) on channels 37/38/39 with its own receiver.
It listens continuously for 10 minutes after power-up, then 3 s after every redraw.

Manufacturer-specific data (AD type 0xFF), company ID `0xFFFF`, then:

| bytes | meaning |
|-------|---------|
| `45 4B` | "EK" magic |
| cmd | 0x01 = set time + mode 4 options |
| seq | the tag acts once per new value (the advertiser repeats the packet) |
| args | cmd 0x01: `yy mm dd hh mi ss wday color flags` (yy = year − 2000, wday 0 = Sunday, color 1 black / 2 red, flags = SET_MODE 4 flags) |
| sum | (cmd + seq + args) & 0xFF |

Example 2026-12-11 (Fri) 20:45:30, black, accent red, seq 7:
`454B01071A0C0B142D1E050140DE` (nRF Connect: Company ID `FFFF`, Data = this hex).
Until the first valid command the tag shows `packets/crc-ok` radio counters in the bottom-right corner.

## Typical session (web page)
1. Connect, subscribe to notifications.
2. `SET_TIME` (automatic), `GET_INFO`.
3. Upload: for plane in (black, red): `IMG_BEGIN` → `IMG_DATA` × 173 → `IMG_END`.
4. `SET_MODE` (0 for a picture, 1–3 for clock/calendar/countdown) – the tag refreshes.
