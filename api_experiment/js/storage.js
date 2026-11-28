// File System Access API and Origin Private File System
"use strict";

/* ---------- tiny IndexedDB key/value store (file handles are cloneable) ---------- */
function idbOpen() {
   return new Promise((res, rej) => {
      const r = indexedDB.open("api-bench", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
   });
}
async function idbSet(key, value) {
   const db = await idbOpen();
   return new Promise((res, rej) => {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").put(value, key);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
   });
}
async function idbGet(key) {
   const db = await idbOpen();
   return new Promise((res, rej) => {
      const r = db.transaction("kv").objectStore("kv").get(key);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
   });
}

const fmtSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);

function looksText(bytes, type) {
   if (/^text\/|json|javascript|xml|svg|csv|yaml/.test(type)) return true;
   const b = bytes.subarray(0, 4096);
   if (b.includes(0)) return false;
   try { new TextDecoder("utf-8", { fatal: true }).decode(b.subarray(0, Math.max(0, b.length - 4))); return true; } catch { return false; }
}

/* =====================================================================
   File System Access
   ===================================================================== */
(() => {
   const log = getLog("fsa");
   let cur = null;        // { handle?, parent?, file }
   let dirHandle = null;  // folder shown in the tree
   let targetDir = null;  // folder where "new file/folder" go
   let shownAs = "text";
   const TYPES = {
      text: [{ description: "Text and code", accept: { "text/plain": [".txt", ".md", ".json", ".csv", ".log", ".js", ".ts", ".css", ".html", ".xml", ".yaml", ".yml", ".ini", ".c", ".h", ".cpp", ".ino", ".py", ".gcode", ".sh"] } }],
      image: [{ description: "Images", accept: { "image/*": [".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg", ".bmp", ".ico"] } }],
   };
   const pickerOpts = () => {
      const o = {};
      if (val("fsa-start")) o.startIn = val("fsa-start");
      if (val("fsa-types")) { o.types = TYPES[val("fsa-types")]; o.excludeAcceptAllOption = false; }
      return o;
   };

   async function permText(h) {
      if (!h?.queryPermission) return "";
      const r = await h.queryPermission({ mode: "read" });
      const w = await h.queryPermission({ mode: "readwrite" });
      return `read: ${r} · readwrite: ${w}`;
   }

   async function showFile(handle, parent = null, fileObj = null) {
      const file = fileObj || (await handle.getFile());
      cur = { handle, parent, file };
      const bytes = new Uint8Array(await file.slice(0, 4 * 1048576).arrayBuffer());
      kv($("fsa-meta"), {
         name: file.name,
         size: `${fmtSize(file.size)} (${file.size} B)`,
         type: file.type || "(unknown)",
         "last modified": new Date(file.lastModified).toLocaleString(),
         source: handle ? `FileSystemFileHandle (kind ${handle.kind})` : "File object only (read only)",
         "relative path": file.webkitRelativePath || "—",
      });
      $("fsa-perm").textContent = await permText(handle);
      const view = val("fsa-view");
      const img = $("fsa-img"), ta = $("fsa-text");
      img.hidden = true;
      if (view === "auto" && file.type.startsWith("image/")) {
         img.src = URL.createObjectURL(file);
         img.hidden = false;
      }
      shownAs = view === "hex" || (view === "auto" && !looksText(bytes, file.type)) ? "hex" : "text";
      if (shownAs === "hex") {
         ta.value = hexdump(bytes, 65536);
         ta.readOnly = true;
      } else {
         ta.value = new TextDecoder().decode(bytes);
         ta.readOnly = false;
         if (file.size > bytes.length) log.warn(`Only the first ${fmtSize(bytes.length)} are shown`);
      }
      log.ok(`Read "${file.name}" (${fmtSize(file.size)}) as ${shownAs}`);
   }

   const needHandle = () => {
      if (!cur) throw new Error("Open a file first");
      if (!cur.handle) throw new Error("This file came from <input type=file> or a drop without handle: it is read only");
   };
   async function ensureWrite(h) {
      if (!h.requestPermission) return;
      if ((await h.queryPermission({ mode: "readwrite" })) !== "granted" && (await h.requestPermission({ mode: "readwrite" })) !== "granted") {
         throw new Error("Write permission was refused");
      }
   }

   on("fsa-open", log, async () => {
      need(window.showOpenFilePicker, "showOpenFilePicker()");
      const handles = await showOpenFilePicker({ ...pickerOpts(), multiple: checked("fsa-multi") });
      log.info(`${handles.length} file(s) picked: ${handles.map((h) => h.name).join(", ")}`);
      if (handles.length > 1) listFlat(handles);
      await showFile(handles[0]);
   });

   on("fsa-save", log, async () => {
      need(window.showSaveFilePicker, "showSaveFilePicker()");
      const opts = { ...pickerOpts(), suggestedName: cur?.file?.name || "test-bench.txt" };
      if (!opts.types) opts.types = TYPES.text;
      const h = await showSaveFilePicker(opts);
      const w = await h.createWritable();
      await w.write($("fsa-text").value);
      await w.close();
      log.ok(`Saved ${$("fsa-text").value.length} characters to new file "${h.name}"`);
      await showFile(h);
   });

   on("fsa-dir", log, async () => {
      need(window.showDirectoryPicker, "showDirectoryPicker()");
      const o = { mode: val("fsa-dirmode") };
      if (val("fsa-start")) o.startIn = val("fsa-start");
      dirHandle = targetDir = await showDirectoryPicker(o);
      log.ok(`Folder "${dirHandle.name}" opened (${await permText(dirHandle)})`);
      await renderTree();
   });

   function listFlat(handles) {
      const tree = $("fsa-tree");
      tree.textContent = "";
      for (const h of handles) tree.append(entryEl(h, 0, null));
   }

   function entryEl(h, depth, parent, extra = "") {
      const el = document.createElement("div");
      el.className = "entry" + (h.kind === "directory" ? " dir" : "");
      el.style.paddingLeft = depth * 14 + 4 + "px";
      el.textContent = (h.kind === "directory" ? "📁 " : "📄 ") + h.name + extra;
      el.onclick = async () => {
         try {
            if (h.kind === "file") await showFile(h, parent);
            else { targetDir = h; log.info(`New files and folders will go into "${h.name}"`); }
         } catch (e) { log.err(e); }
      };
      return el;
   }

   async function renderTree() {
      if (!dirHandle) throw new Error("Open a folder first");
      const tree = $("fsa-tree");
      tree.textContent = "";
      let count = 0, bytes = 0;
      const MAX = 800;
      async function walk(dir, depth) {
         const entries = [];
         for await (const h of dir.values()) entries.push(h);
         entries.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "directory" ? -1 : 1));
         for (const h of entries) {
            if (++count > MAX) return;
            let extra = "";
            if (h.kind === "file") {
               try { const f = await h.getFile(); bytes += f.size; extra = `  (${fmtSize(f.size)})`; } catch { /* locked file */ }
            }
            tree.append(entryEl(h, depth, dir, extra));
            if (h.kind === "directory" && depth < 3) await walk(h, depth + 1);
         }
      }
      tree.append(entryEl(dirHandle, 0, null));
      await walk(dirHandle, 1);
      log.info(`Listed ${Math.min(count, MAX)} entries${count > MAX ? " (truncated)" : ""}, ${fmtSize(bytes)} in files (3 levels deep)`);
   }
   on("fsa-dir-refresh", log, renderTree);

   on("fsa-newfile", log, async () => {
      if (!targetDir) throw new Error("Open a folder first");
      await ensureWrite(targetDir);
      const h = await targetDir.getFileHandle(val("fsa-newname") || "new-file.txt", { create: true });
      log.ok(`Created file "${h.name}" in "${targetDir.name}"`);
      await renderTree();
      await showFile(h, targetDir);
   });
   on("fsa-newdir", log, async () => {
      if (!targetDir) throw new Error("Open a folder first");
      await ensureWrite(targetDir);
      const h = await targetDir.getDirectoryHandle(val("fsa-newname") || "new-folder", { create: true });
      log.ok(`Created folder "${h.name}" in "${targetDir.name}"`);
      await renderTree();
   });

   on("fsa-write", log, async () => {
      needHandle();
      if (shownAs === "hex") throw new Error("The file is shown as hex, switch the view to text to edit it");
      await ensureWrite(cur.handle);
      const t = performance.now();
      const w = await cur.handle.createWritable();
      await w.write($("fsa-text").value);
      await w.close();
      log.ok(`Saved "${cur.handle.name}" in ${(performance.now() - t).toFixed(0)} ms`);
      await showFile(cur.handle, cur.parent);
   });
   on("fsa-append", log, async () => {
      needHandle();
      await ensureWrite(cur.handle);
      const size = (await cur.handle.getFile()).size;
      const w = await cur.handle.createWritable({ keepExistingData: true });
      await w.seek(size);
      await w.write(`\nappended by the API test bench on ${new Date().toISOString()}`);
      await w.close();
      log.ok("Line appended");
      await showFile(cur.handle, cur.parent);
   });
   on("fsa-rename", log, async () => {
      needHandle();
      need(cur.handle.move, "FileSystemHandle.move()");
      const n = prompt("New name", cur.handle.name);
      if (!n) return;
      await ensureWrite(cur.handle);
      await cur.handle.move(n);
      log.ok(`Renamed to "${cur.handle.name}"`);
      if (dirHandle) await renderTree();
   });
   on("fsa-delete", log, async () => {
      needHandle();
      if (!confirm(`Delete "${cur.handle.name}" from your disk? It does not go to the recycle bin.`)) return;
      if (cur.parent) { await ensureWrite(cur.parent); await cur.parent.removeEntry(cur.handle.name); }
      else if (cur.handle.remove) { await ensureWrite(cur.handle); await cur.handle.remove(); }
      else throw new Error("Open the file through its folder to delete it");
      log.ok(`Deleted "${cur.handle.name}"`);
      cur = null;
      if (dirHandle) await renderTree();
   });
   on("fsa-view", log, () => cur && showFile(cur.handle, cur.parent, cur.handle ? null : cur.file), "change");

   on("fsa-remember", log, async () => {
      const h = cur?.handle || dirHandle;
      if (!h) throw new Error("Open a file or a folder first");
      await idbSet("fsa-handle", h);
      log.ok(`Stored the handle of "${h.name}" in IndexedDB. Reload the page and click "Reopen".`);
   });
   on("fsa-recall", log, async () => {
      const h = await idbGet("fsa-handle");
      if (!h) throw new Error("Nothing remembered yet");
      log.info(`Remembered: ${h.kind} "${h.name}", permission ${await h.queryPermission({ mode: "read" })}`);
      if ((await h.requestPermission({ mode: "read" })) !== "granted") throw new Error("Permission refused");
      if (h.kind === "file") await showFile(h);
      else { dirHandle = targetDir = h; await renderTree(); }
   });

   on("fsa-input", log, async (e) => {
      const files = [...e.target.files];
      log.info(`<input type=file>: ${files.length} file(s): ${files.map((f) => `${f.name} (${fmtSize(f.size)})`).join(", ")}`);
      if (files[0]) await showFile(null, null, files[0]);
   }, "change");

   const drop = $("fsa-drop");
   drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
   drop.addEventListener("dragleave", () => drop.classList.remove("over"));
   drop.addEventListener("drop", async (e) => {
      e.preventDefault();
      drop.classList.remove("over");
      // the items must all be read synchronously, before the first await
      const items = [...e.dataTransfer.items].filter((i) => i.kind === "file");
      const pending = items.map((i) => (i.getAsFileSystemHandle ? i.getAsFileSystemHandle() : Promise.resolve(null)));
      const files = items.map((i) => i.getAsFile());
      try {
         const handles = await Promise.all(pending);
         log.info(`Dropped ${items.length} item(s)`);
         handles.forEach((h, i) => log.data(h ? `${h.kind} handle "${h.name}"` : `File "${files[i]?.name}" (no handle support)`));
         const dir = handles.find((h) => h?.kind === "directory");
         if (dir) { dirHandle = targetDir = dir; await renderTree(); }
         const fh = handles.findIndex((h) => h?.kind === "file");
         if (fh >= 0) await showFile(handles[fh]);
         else if (!dir && files[0]) await showFile(null, null, files[0]);
      } catch (err) { log.err(err); }
   });
})();

/* =====================================================================
   Origin Private File System
   ===================================================================== */
const OPFS_WORKER = `
async function walk(path, create) {
   let d = await navigator.storage.getDirectory();
   const parts = path.split("/").filter(Boolean);
   const name = parts.pop();
   for (const p of parts) d = await d.getDirectoryHandle(p, { create });
   return [d, name];
}
onmessage = async (e) => {
   const m = e.data;
   try {
      if (m.op === "write") {
         const [d, n] = await walk(m.path, true);
         const h = await (await d.getFileHandle(n, { create: true })).createSyncAccessHandle();
         const b = new TextEncoder().encode(m.text);
         h.truncate(0);
         h.write(b, { at: 0 });
         h.flush();
         h.close();
         postMessage({ bytes: b.length });
      } else if (m.op === "bench") {
         const root = await navigator.storage.getDirectory();
         const name = "__bench_sync.bin";
         const h = await (await root.getFileHandle(name, { create: true })).createSyncAccessHandle();
         const chunk = new Uint8Array(1 << 20);
         for (let i = 0; i < chunk.length; i += 65536) crypto.getRandomValues(chunk.subarray(i, i + 65536));
         let t = performance.now();
         for (let off = 0; off < m.size; off += chunk.length) h.write(chunk, { at: off });
         h.flush();
         const write = performance.now() - t;
         const buf = new Uint8Array(chunk.length);
         t = performance.now();
         for (let off = 0; off < m.size; off += buf.length) h.read(buf, { at: off });
         const read = performance.now() - t;
         t = performance.now();
         for (let i = 0; i < 2000; i++) h.write(chunk.subarray(0, 4096), { at: ((i * 7919) % (m.size >> 12)) * 4096 });
         h.flush();
         const random = performance.now() - t;
         h.close();
         await root.removeEntry(name);
         postMessage({ write, read, random });
      }
   } catch (err) {
      postMessage({ error: (err.name || "Error") + ": " + err.message });
   }
};`;

function runOpfsWorker(msg) {
   return new Promise((res, rej) => {
      const url = URL.createObjectURL(new Blob([OPFS_WORKER], { type: "text/javascript" }));
      const w = new Worker(url);
      const done = () => { w.terminate(); URL.revokeObjectURL(url); };
      w.onmessage = (e) => { done(); e.data.error ? rej(new Error(e.data.error)) : res(e.data); };
      w.onerror = (e) => { done(); rej(new Error(e.message || "worker failed")); };
      w.postMessage(msg);
   });
}

(() => {
   const log = getLog("opfs");
   const root = () => { need(navigator.storage?.getDirectory, "navigator.storage.getDirectory()"); return navigator.storage.getDirectory(); };

   async function walkTo(path, create) {
      let d = await root();
      const parts = path.split("/").filter(Boolean);
      if (!parts.length) throw new Error("Empty path");
      const name = parts.pop();
      for (const p of parts) d = await d.getDirectoryHandle(p, { create });
      return [d, name];
   }

   async function renderTree() {
      const tree = $("opfs-tree");
      tree.textContent = "";
      let files = 0, total = 0;
      async function walk(dir, depth, prefix) {
         for await (const [name, h] of dir.entries()) {
            const el = document.createElement("div");
            el.className = "entry" + (h.kind === "directory" ? " dir" : "");
            el.style.paddingLeft = depth * 14 + 4 + "px";
            let extra = "";
            if (h.kind === "file") {
               try { const f = await h.getFile(); extra = `  (${fmtSize(f.size)})`; total += f.size; files++; } catch { extra = "  (locked)"; }
            }
            el.textContent = (h.kind === "directory" ? "📁 " : "📄 ") + name + extra;
            const path = prefix + name;
            el.onclick = () => { $("opfs-path").value = path; if (h.kind === "file") read().catch((e) => log.err(e)); };
            tree.append(el);
            if (h.kind === "directory") await walk(h, depth + 1, path + "/");
         }
      }
      await walk(await root(), 0, "");
      if (!tree.childElementCount) tree.textContent = "(empty)";
      log.info(`${files} file(s), ${fmtSize(total)}`);
   }

   async function read() {
      const [d, n] = await walkTo(val("opfs-path"), false);
      const f = await (await d.getFileHandle(n)).getFile();
      const bytes = new Uint8Array(await f.arrayBuffer());
      $("opfs-text").value = looksText(bytes, f.type) ? new TextDecoder().decode(bytes) : hexdump(bytes);
      log.ok(`Read ${val("opfs-path")} (${fmtSize(f.size)}, modified ${new Date(f.lastModified).toLocaleString()})`);
   }

   on("opfs-refresh", log, renderTree);
   on("opfs-read", log, read);
   on("opfs-write", log, async () => {
      const path = val("opfs-path"), text = $("opfs-text").value;
      const [d, n] = await walkTo(path, true);
      const fh = await d.getFileHandle(n, { create: true });
      if (fh.createWritable) {
         const w = await fh.createWritable();
         await w.write(text);
         await w.close();
         log.ok(`Wrote ${path} with createWritable()`);
      } else {
         const r = await runOpfsWorker({ op: "write", path, text });
         log.ok(`Wrote ${path} (${r.bytes} B) with a sync access handle in a worker (no createWritable here)`);
      }
      await renderTree();
   });
   on("opfs-mkdir", log, async () => {
      const [d, n] = await walkTo(val("opfs-path"), true);
      await d.getDirectoryHandle(n, { create: true });
      log.ok(`Created folder ${val("opfs-path")}`);
      await renderTree();
   });
   on("opfs-rm", log, async () => {
      const [d, n] = await walkTo(val("opfs-path"), false);
      await d.removeEntry(n, { recursive: true });
      log.ok(`Removed ${val("opfs-path")}`);
      await renderTree();
   });
   on("opfs-wipe", log, async () => {
      if (!confirm("Delete every file of this site's private file system?")) return;
      const r = await root();
      const names = [];
      for await (const name of r.keys()) names.push(name);
      for (const name of names) await r.removeEntry(name, { recursive: true });
      log.ok(`Removed ${names.length} top-level entries`);
      await renderTree();
   });
   on("opfs-estimate", log, async () => {
      need(navigator.storage?.estimate, "navigator.storage.estimate()");
      const e = await navigator.storage.estimate();
      log.data(`usage ${fmtSize(e.usage)} of quota ${fmtSize(e.quota)} (${((e.usage / e.quota) * 100).toFixed(3)}%)` + (e.usageDetails ? "\n" + json(e.usageDetails) : ""));
   });
   on("opfs-persist", log, async () => {
      need(navigator.storage?.persist, "navigator.storage.persist()");
      log.info(`persisted() before: ${await navigator.storage.persisted()}`);
      log.ok(`persist() → ${await navigator.storage.persist()} (true = the browser will not evict this site's data under storage pressure)`);
   });

   const mbps = (bytes, ms) => `${(bytes / 1048576 / (ms / 1000)).toFixed(0)} MB/s`;
   on("opfs-bench-main", log, async () => {
      const size = num(val("opfs-size")) * 1048576;
      const r = await root();
      const fh = await r.getFileHandle("__bench_main.bin", { create: true });
      need(fh.createWritable, "FileSystemFileHandle.createWritable()");
      const chunk = new Uint8Array(1 << 20);
      for (let i = 0; i < chunk.length; i += 65536) crypto.getRandomValues(chunk.subarray(i, i + 65536));
      log.info(`Writing ${fmtSize(size)}…`);
      let t = performance.now();
      const w = await fh.createWritable();
      for (let off = 0; off < size; off += chunk.length) await w.write(chunk);
      await w.close();
      const wt = performance.now() - t;
      t = performance.now();
      const buf = await (await fh.getFile()).arrayBuffer();
      const rt = performance.now() - t;
      await r.removeEntry("__bench_main.bin");
      log.ok(`main thread: write ${wt.toFixed(0)} ms (${mbps(size, wt)}), read ${rt.toFixed(0)} ms (${mbps(buf.byteLength, rt)})`);
   });
   on("opfs-bench-worker", log, async () => {
      need(navigator.storage?.getDirectory, "OPFS");
      const size = num(val("opfs-size")) * 1048576;
      log.info(`Worker: writing ${fmtSize(size)} with createSyncAccessHandle()…`);
      const r = await runOpfsWorker({ op: "bench", size });
      log.ok(`sync handle: write ${r.write.toFixed(0)} ms (${mbps(size, r.write)}), read ${r.read.toFixed(0)} ms (${mbps(size, r.read)}), 2000 random 4 KB writes ${r.random.toFixed(0)} ms (${(2000 / (r.random / 1000)).toFixed(0)} IOPS)`);
   });
})();
