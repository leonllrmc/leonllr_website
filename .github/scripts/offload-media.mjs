#!/usr/bin/env node
// Moves every media file of the built blog off the deployment (the host of
// leonllr.ch only has 10 MB): links to images, videos, audio and downloads are
// pointed at the same path on the blog's Vercel deployment, then the files are
// removed from the build output.
//
// It works on the built pages, whatever the markdown looks like, so any image
// added to the blog later is handled with no change here:
//   - any folder (img/, files/, articles/, the blog root...)
//   - absolute (/blog/x.png, https://<site>/blog/x.png) or relative (img/x.png)
//   - src, href, poster, srcset, data-src, meta content (og:image...),
//     inline style / CSS url(), JSON-LD
// Then it checks that Vercel serves every rewritten URL (warnings only: the
// Vercel deployment may lag a few seconds behind a new blog commit).
//
// Usage: node offload-media.mjs <blog_out_dir> --prefix /blog --host https://llrblog.vercel.app
//        [--site-url https://leonllr.ch] [--no-check]
import fs from "node:fs";
import path from "node:path";

const MEDIA = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico|tiff?|heic|mp4|webm|mov|m4v|ogv|mp3|ogg|wav|flac|m4a|pdf|zip|7z|rar|tar|gz|tgz|bz2|xz)$/i;

function usage(msg) {
  if (msg) console.error(`error: ${msg}`);
  console.error("usage: node offload-media.mjs <blog_out_dir> --prefix /blog --host https://llrblog.vercel.app [--site-url https://example.com] [--no-check]");
  process.exit(2);
}

const args = process.argv.slice(2);
const opts = { prefix: "", host: "", "site-url": "", check: true };
const positional = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--no-check") { opts.check = false; continue; }
  const m = args[i].match(/^--([a-z-]+)(?:=(.*))?$/);
  if (!m) positional.push(args[i]);
  else if (!(m[1] in opts)) usage(`unknown option --${m[1]}`);
  else opts[m[1]] = m[2] ?? args[++i] ?? usage(`--${m[1]} needs a value`);
}
if (positional.length !== 1) usage();
const outDir = path.resolve(positional[0]);
const prefix = ("/" + opts.prefix.replace(/^\/+|\/+$/g, "")).replace(/^\/$/, "");
const host = opts.host.replace(/\/+$/, "");
const siteUrl = opts["site-url"].replace(/\/+$/, "");
if (!/^https?:\/\/[^/]+/.test(host)) usage("--host must be a URL like https://llrblog.vercel.app");

const files = fs.readdirSync(outDir, { recursive: true }).map((f) => path.join(outDir, f)).filter((f) => fs.statSync(f).isFile());
const rel = (f) => "/" + path.relative(outDir, f).split(path.sep).join("/");

// URL path on the site for a built file ("/blog/projects/p/index.html" -> page "/blog/projects/p/")
const pageUrlOf = (f) => `https://site.invalid${prefix}${rel(f)}`.replace(/index\.html$/, "");

const rewritten = new Map(); // vercel URL -> first page using it
let linkCount = 0;

// Resolve one URL found in a page or stylesheet; return the Vercel URL when it
// is a media file of the blog, otherwise undefined.
function toVercel(raw, baseUrl) {
  const value = raw.trim().replace(/&amp;/g, "&");
  if (!value || value.startsWith("data:") || value.startsWith("#") || value.startsWith("mailto:")) return undefined;
  let url;
  try {
    const abs = siteUrl && value.startsWith(siteUrl + "/") ? value.slice(siteUrl.length) : value;
    url = new URL(abs, baseUrl);
  } catch { return undefined; }
  if (url.hostname !== "site.invalid") return undefined; // external (incl. Vercel already)
  if (!MEDIA.test(url.pathname)) return undefined;
  let blogPath = url.pathname;
  if (prefix && blogPath.startsWith(prefix + "/")) {
    blogPath = blogPath.slice(prefix.length);
  } else if (prefix) {
    // a root path the prefix was never added to (/projects/p/x.png): a blog
    // file if the blog has it, otherwise not ours (e.g. the main site's)
    let decoded = blogPath;
    try { decoded = decodeURIComponent(blogPath); } catch { /* keep as is */ }
    if (!fs.existsSync(path.join(outDir, decoded))) return undefined;
  }
  return host + blogPath + url.search;
}

function rewriteText(text, baseUrl, from) {
  const swap = (value) => {
    const target = toVercel(value, baseUrl);
    if (!target) return value;
    linkCount++;
    if (!rewritten.has(target)) rewritten.set(target, from);
    return target;
  };
  return text
    // attributes holding one URL
    .replace(/(\s(?:src|href|poster|data-src|content|background)\s*=\s*)(["'])([^"']*)\2/gi,
      (m, attr, q, value) => `${attr}${q}${swap(value)}${q}`)
    // srcset / data-srcset: "a.png 1x, b.png 2x"
    .replace(/(\s(?:srcset|data-srcset)\s*=\s*)(["'])([^"']*)\2/gi,
      (m, attr, q, value) => `${attr}${q}${value.split(",").map((part) => {
        const [u, ...rest] = part.trim().split(/\s+/);
        return [swap(u), ...rest].join(" ");
      }).join(", ")}${q}`)
    // CSS url(...) in <style>, style="" and .css files
    .replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (m, q, value) => `url(${q}${swap(value)}${q})`)
    // JSON-LD / inline JSON strings ("image":"...")
    .replace(/("(?:image|url|contentUrl|thumbnailUrl)"\s*:\s*")([^"]+)(")/g, (m, a, value, b) => `${a}${swap(value)}${b}`);
}

for (const f of files) {
  if (!/\.(html|css)$/i.test(f)) continue;
  const text = fs.readFileSync(f, "utf8");
  const out = rewriteText(text, pageUrlOf(f), rel(f));
  if (out !== text) fs.writeFileSync(f, out);
}

// Drop every media file from the deployment
let removed = 0;
let removedBytes = 0;
for (const f of files) {
  if (!MEDIA.test(f)) continue;
  removedBytes += fs.statSync(f).size;
  fs.rmSync(f);
  removed++;
}
// and the folders left empty
for (const d of fs.readdirSync(outDir, { recursive: true }).map((x) => path.join(outDir, x)).sort().reverse()) {
  if (fs.statSync(d).isDirectory() && fs.readdirSync(d).length === 0) fs.rmdirSync(d);
}

console.log(`Media: ${linkCount} links to ${rewritten.size} files pointed at ${host}, ` +
  `${removed} files (${(removedBytes / 1048576).toFixed(1)} MB) removed from the deployment`);

// Check that Vercel serves them
if (opts.check && rewritten.size) {
  const missing = [];
  const queue = [...rewritten.keys()];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let u = queue.shift(); u; u = queue.shift()) {
      try {
        const res = await fetch(u, { method: "HEAD", redirect: "follow" });
        if (!res.ok) missing.push(`${u} (HTTP ${res.status}, used in ${rewritten.get(u)})`);
      } catch (err) {
        missing.push(`${u} (${err.message}, used in ${rewritten.get(u)})`);
      }
    }
  }));
  for (const m of missing.sort()) console.warn(`warning: not on Vercel: ${m}`);
  console.log(`Vercel check: ${rewritten.size - missing.length}/${rewritten.size} files found`);
}
