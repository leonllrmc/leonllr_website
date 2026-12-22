# Spellbook

Run: `python3 -m http.server 8000` in this folder, open http://localhost:8000.
Installing on a phone needs HTTPS (e.g. GitHub Pages).

Spell data: SRD 5.1 and SRD 5.2 (2024 rules), CC BY 4.0, via 5e-bits/5e-database and open5e/open5e-api. Both versions of a spell are listed; use the Source filter to keep one edition, or "Other versions" inside a spell.

`#id` in the address opens a spell, e.g. `/spellbook/#fireball` or `#srd52-fireball`.

## Offline
After one visit the app opens from a copy on the device, with no network or a bad one. Each time it opens online it compares that copy with the site and offers to reload when something changed, so there is no version to bump. A new file must be added to FILES in sw.js.

## Backup
The spellbook, imported spells and notes only live in the browser. Filters > Save a backup downloads them; importing that file merges it back.

## Importing your own spells
JSON array. Required: name, level (0-9), school. Optional: source, classes, time, range, duration, comp (["V","S","M"]), material, conc, ritual, damage, save ("DEX"), desc, higher.

`[{"name":"My spell","level":1,"school":"Evocation","source":"Homebrew","desc":["..."]}]`

## Printing spell sheets (58 mm ESC/POS, e.g. T7-A1X)
Open a spell and tap Print, or use "Print spell sheet" in My spellbook. (C) = concentration, (R) = ritual.

Options: distances, dice, saves and durations in bold, underlined or white on black; order by level, name or school; divider; spell slot boxes; materials. Choices are remembered.

- Serial: USB-TTL adapter TX to J2 RXD, GND to GND. Needs Web Serial (desktop Chrome/Edge). Match the baud rate on the test page.
- USB: the printer's own port through WebUSB. On Windows its driver usually blocks this; use System print.
- System print: needs an installed printer driver; set 58 mm paper, no margins, 100% scale.
- Save .bin: raw ESC/POS, e.g. `cat spells.bin > /dev/usb/lp0`.

Power the printer from its own 5-9 V supply, following the board silkscreen (GND / VIN) for polarity.
