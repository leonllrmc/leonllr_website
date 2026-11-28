#!/usr/bin/env node
// Cache busting for the built site: every local .css / .js linked from an HTML
// page gets ?v=<hash of its content>. A deploy that changes a file changes its
// URL, so browsers never keep using an old copy (and .htaccess can let them
// cache versioned files for a year).
//
// Usage: node version-assets.mjs <site_dir>
//   <site_dir> is the folder served at the site root (e.g. dist).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const siteDir = path.resolve(process.argv[2] ?? "");
if (process.argv.length !== 3 || !fs.statSync(siteDir, { throwIfNoEntry: false })?.isDirectory()) {
  console.error("usage: node version-assets.mjs <site_dir>");
  process.exit(2);
}

const hashes = new Map();
function hashOf(file) {
  if (!hashes.has(file)) {
    hashes.set(file, crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 10));
  }
  return hashes.get(file);
}

const htmlFiles = fs.readdirSync(siteDir, { recursive: true })
  .map((f) => path.join(siteDir, f))
  .filter((f) => f.endsWith(".html") && fs.statSync(f).isFile());

let pages = 0;
let links = 0;
const missing = new Set();
for (const file of htmlFiles) {
  const html = fs.readFileSync(file, "utf8");
  const out = html.replace(
    /(\s(?:href|src)\s*=\s*["'])([^"'?#]+\.(?:css|js))(?:\?[^"'#]*)?(["'])/gi,
    (match, before, url, after) => {
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) return match; // external
      const target = url.startsWith("/") ? path.join(siteDir, url) : path.join(path.dirname(file), url);
      if (!fs.existsSync(target)) {
        missing.add(`${url} (in ${path.relative(siteDir, file)})`);
        return match;
      }
      links++;
      return `${before}${url}?v=${hashOf(target)}${after}`;
    });
  if (out !== html) {
    fs.writeFileSync(file, out);
    pages++;
  }
}

for (const m of missing) console.warn(`warning: ${m} not found, not versioned`);
console.log(`Versioned ${links} css/js links in ${pages} of ${htmlFiles.length} pages`);
