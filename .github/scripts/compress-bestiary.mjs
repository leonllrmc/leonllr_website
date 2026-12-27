#!/usr/bin/env node
// Shrinks the deployed spellbook data for the 10 MB Infomaniak quota:
// spells.json (2.2 MB of repetitive JSON) becomes spells.json.gz, a gzip stream
// (~500 KB). The uncompressed copy is not uploaded; app.js fetches the gzip file
// and inflates it with the native DecompressionStream('gzip'), which every
// current browser supports (brotli, though smaller, is not supported there).
//
// Run on the built site, after the spellbook is in dist (build-site-root.mjs).
// Usage: node compress-spells.mjs <dist_dir>
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: node compress-bestiary.mjs <dist_dir>");
  process.exit(2);
}

const json = path.join(dir, "bestiary", "bestiary.json");
if (!fs.existsSync(json)) {
  console.log("no bestiary/bestiary.json in this build, nothing to compress");
  process.exit(0);
}

const raw = fs.readFileSync(json);
JSON.parse(raw.toString("utf8")); // fail the build if the source is corrupt
const compressed = zlib.gzipSync(raw, { level: 9 });
fs.writeFileSync(json + ".gz", compressed);
fs.unlinkSync(json); // the app never reads the plain file again

const kb = (n) => (n / 1024).toFixed(1) + " KB";
console.log(`bestiary.json: ${kb(raw.length)} -> ${kb(compressed.length)} gzip (${(raw.length / compressed.length).toFixed(1)}x), plain copy removed from dist`);
