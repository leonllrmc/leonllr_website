# Spellbook

Run: `python3 -m http.server 8000` in this folder, open http://localhost:8000.
Installing on a phone needs HTTPS (e.g. GitHub Pages). Bump CACHE in sw.js after changes.

Spell data: SRD 5.1, CC BY 4.0, via 5e-bits/5e-database.

## Importing your own spells
JSON array. Required: name, level (0-9), school. Optional: source, classes, time, range, duration, comp (["V","S","M"]), material, conc, ritual, damage, save ("DEX"), desc, higher.

`[{"name":"My spell","level":1,"school":"Evocation","source":"Homebrew","desc":["..."]}]`

## Printing spell sheets (58 mm ESC/POS, e.g. T7-A1X)
Open a spell and tap Print, or use "Print spell sheet" in My spellbook. (C) = concentration, (R) = ritual.

- Serial: USB-TTL adapter TX to J2 RXD, GND to GND. Needs Web Serial (desktop Chrome/Edge). Match the baud rate on the test page.
- USB: the printer's own port through WebUSB. On Windows its driver usually blocks this; use System print.
- System print: needs an installed printer driver; set 58 mm paper, no margins, 100% scale.
- Save .bin: raw ESC/POS, e.g. `cat spells.bin > /dev/usb/lp0`.

Power the printer from its own 5-9 V supply, following the board silkscreen (GND / VIN) for polarity.
