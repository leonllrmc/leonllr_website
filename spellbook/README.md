# Spellbook

Run: `python3 -m http.server 8000` in this folder, open http://localhost:8000.
Installing on a phone needs HTTPS (e.g. GitHub Pages). Bump CACHE in sw.js after changes.

Spell data: SRD 5.1, CC BY 4.0, via 5e-bits/5e-database.

## Importing your own spells
JSON array. Required: name, level (0-9), school. Optional: source, classes, time, range, duration, comp (["V","S","M"]), material, conc, ritual, damage, save ("DEX"), desc, higher.

`[{"name":"My spell","level":1,"school":"Evocation","source":"Homebrew","desc":["..."]}]`
