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

`flags`: bit0 = 12-hour clock, bit1 = draw a white box behind the text (2 px margin), bit2 = show weekday.
Glyphs use the firmware font (bold 12×20, ASCII + Vietnamese, magnified by `scale`).

Layout (the web preview in `render.js` uses exactly the same rule):
- line 1 at (`x`, `y`), magnified by `scale`:
  - clock / calendar: `HH:MM` (12-hour: hour 1–12, no AM/PM)
  - countdown: `N ngày` while ≥ 1 day is left, otherwise `HH:MM` left (00:00 when reached)
- calendar only, line 2 at scale 1, `y + 20*scale + 2`, centred on line 1:
  `x2 = x + (w1 - w2) / 2` where `w = characters * 12 * scale`;
  text `DD/MM/YYYY`, prefixed with `T2`…`T7` / `CN` + space when bit2 is set.

### Options (SET_OPTIONS)
`flags`: bit0 = invert colours, bit1 = rotate 180°, bit2 = night sleep enabled
(no refresh between `sleep_start_hour` and `sleep_end_hour`).

## Typical session (web page)
1. Connect, subscribe to notifications.
2. `SET_TIME` (automatic), `GET_INFO`.
3. Upload: for plane in (black, red): `IMG_BEGIN` → `IMG_DATA` × 173 → `IMG_END`.
4. `SET_MODE` (0 for a picture, 1–3 for clock/calendar/countdown) – the tag refreshes.
