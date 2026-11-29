// Shared helpers for the API test bench: DOM shortcuts, loggers, byte
// formatting, the support matrix and the permission overview.
"use strict";

const $ = (id) => document.getElementById(id);
const enc = new TextEncoder();
const val = (id) => $(id).value.trim();
const checked = (id) => $(id).checked;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- bytes ---------- */

function toBytes(x) {
   if (x == null) return new Uint8Array(0);
   if (x instanceof Uint8Array) return x;
   if (x instanceof ArrayBuffer) return new Uint8Array(x);
   if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
   return new Uint8Array(0);
}
const hex = (x) => [...toBytes(x)].map((b) => b.toString(16).padStart(2, "0")).join(" ");
const ascii = (x) => [...toBytes(x)].map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : ".")).join("");
function dump(x, max = 512) {
   const b = toBytes(x);
   if (!b.length) return "(0 bytes)";
   const s = b.length > max ? b.subarray(0, max) : b;
   return `${b.length} B: ${hex(s)}${b.length > max ? " …" : ""}  |${ascii(s)}|`;
}

// multi-line hexdump, 16 bytes per line
function hexdump(x, max = 4096) {
   const b = toBytes(x);
   const lines = [];
   for (let off = 0; off < Math.min(b.length, max); off += 16) {
      const s = b.subarray(off, off + 16);
      lines.push(off.toString(16).padStart(8, "0") + "  " + hex(s).padEnd(48) + " |" + ascii(s) + "|");
   }
   if (b.length > max) lines.push(`… ${b.length - max} more bytes`);
   return lines.join("\n") || "(empty)";
}

function parseHex(s) {
   const clean = s.replace(/0x/gi, "").replace(/[^0-9a-f]/gi, "");
   if (clean.length % 2) throw new Error("Hex input has an odd number of digits");
   const out = new Uint8Array(clean.length / 2);
   for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
   return out;
}

// text with C-style escapes: \n \r \t \0 \\ \xNN
function unescapeText(s) {
   return s.replace(/\\(x[0-9a-fA-F]{2}|[nrt0\\])/g, (m, e) => {
      if (e[0] === "x") return String.fromCharCode(parseInt(e.slice(1), 16));
      return { n: "\n", r: "\r", t: "\t", 0: "\0", "\\": "\\" }[e];
   });
}

// "text" mode keeps \xNN as raw bytes (not UTF-8 encoded) so binary can be typed in
function parseData(s, mode) {
   if (mode === "hex") return parseHex(s);
   const t = unescapeText(s);
   if (/[\x80-\xff]/.test(t) && !/[^\x00-\xff]/.test(t)) return Uint8Array.from(t, (c) => c.charCodeAt(0));
   return enc.encode(t);
}

// Number("0x10") and Number("16") both work; empty -> undefined
function num(s) {
   s = String(s ?? "").trim();
   if (s === "") return undefined;
   const n = Number(s);
   if (Number.isNaN(n)) throw new Error(`"${s}" is not a number`);
   return n;
}
const h4 = (n) => "0x" + (n >>> 0).toString(16).padStart(4, "0");
const h2 = (n) => "0x" + (n >>> 0).toString(16).padStart(2, "0");

// Every plausible reading of a small value (BLE characteristics, HID reports…)
function interpret(x) {
   const b = toBytes(x);
   const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
   const parts = [];
   if (b.length >= 1) parts.push(`u8=${dv.getUint8(0)}`, `i8=${dv.getInt8(0)}`);
   if (b.length >= 2) parts.push(`u16le=${dv.getUint16(0, true)}`, `i16le=${dv.getInt16(0, true)}`);
   if (b.length >= 4) parts.push(`u32le=${dv.getUint32(0, true)}`, `f32le=${+dv.getFloat32(0, true).toPrecision(7)}`);
   let text = "";
   try { text = new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { /* not text */ }
   const lines = [`hex: ${hex(b) || "(empty)"}`];
   if (text && /^[\P{C}\n\r\t]*$/u.test(text)) lines.push(`utf8: "${text}"`);
   if (parts.length) lines.push(parts.join("  "));
   return lines.join("\n");
}

const errText = (e) => (e && e.name ? `${e.name}: ${e.message}` : String(e));
const json = (o) => JSON.stringify(o, (k, v) => (typeof v === "bigint" ? v.toString() : v), 2);

// copy getter-backed objects (MediaTrackSettings, GeolocationCoordinates…) into plain objects
function plain(o, depth = 2) {
   if (o == null || typeof o !== "object" || depth < 0) return o;
   if (Array.isArray(o)) return o.map((x) => plain(x, depth - 1));
   if (o.toJSON) { try { return o.toJSON(); } catch { /* fall through */ } }
   const out = {};
   for (const k in o) {
      const v = o[k];
      if (typeof v !== "function") out[k] = plain(v, depth - 1);
   }
   return out;
}

/* ---------- logs ---------- */

class Log {
   constructor(el) {
      this.el = el;
      el.classList.add("log");
      const bar = document.createElement("div");
      bar.className = "logbar";
      bar.innerHTML = `<label><input type="checkbox" checked> autoscroll</label>
         <button class="small secondary" data-a="copy">Copy</button>
         <button class="small secondary" data-a="clear">Clear</button>`;
      el.after(bar);
      this.auto = bar.querySelector("input");
      bar.querySelector('[data-a="clear"]').onclick = () => this.clear();
      bar.querySelector('[data-a="copy"]').onclick = () =>
         navigator.clipboard.writeText(this.el.innerText).catch((e) => this.err(e));
   }
   write(msg, cls = "info") {
      const t = new Date();
      const line = document.createElement("div");
      line.className = "ln " + cls;
      line.textContent = `[${t.toLocaleTimeString()}.${String(t.getMilliseconds()).padStart(3, "0")}] ${msg}`;
      this.el.append(line);
      while (this.el.childElementCount > 1500) this.el.firstChild.remove();
      if (this.auto.checked) this.el.scrollTop = this.el.scrollHeight;
   }
   info(m) { this.write(m, "info"); }
   ok(m) { this.write(m, "ok"); }
   warn(m) { this.write(m, "warn"); }
   data(m) { this.write(m, "data"); }
   err(e) { this.write(typeof e === "string" ? e : errText(e), "err"); if (typeof e !== "string") console.error(e); }
   clear() { this.el.textContent = ""; }
}

const logs = {};
function getLog(key) {
   if (!logs[key]) {
      const el = document.querySelector(`[data-log="${key}"]`);
      logs[key] = el ? new Log(el) : { info: console.log, ok: console.log, warn: console.warn, data: console.log, err: console.error, clear() {} };
   }
   return logs[key];
}

// click handler that reports errors to the section log instead of the console
function on(id, log, fn, evt = "click") {
   const el = typeof id === "string" ? $(id) : id;
   if (!el) { console.warn("missing element", id); return; }
   el.addEventListener(evt, async (e) => {
      try { await fn(e); } catch (err) { log.err(err); }
   });
}

function need(cond, what) {
   if (!cond) throw new Error(`${what} is not available in this browser / context`);
}

function fillSelect(sel, items, keep = true) {
   const old = sel.value;
   sel.textContent = "";
   for (const [value, label] of items) {
      const o = document.createElement("option");
      o.value = value;
      o.textContent = label;
      sel.append(o);
   }
   if (keep && [...sel.options].some((o) => o.value === old)) sel.value = old;
}

function kv(el, obj) {
   el.classList.add("kv");
   el.textContent = "";
   for (const [k, v] of Object.entries(obj)) {
      const a = document.createElement("div");
      const b = document.createElement("div");
      a.textContent = k;
      b.textContent = v === undefined ? "—" : typeof v === "object" ? json(v) : String(v);
      el.append(a, b);
   }
}

function download(blob, name) {
   const a = document.createElement("a");
   a.href = URL.createObjectURL(blob);
   a.download = name;
   a.click();
   setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/* ---------- sparkline ---------- */

class Spark {
   constructor(canvas, n = 3, len = 200) {
      this.c = canvas;
      this.n = n;
      this.len = len;
      this.data = [];
      this.colors = ["#ef5350", "#66bb6a", "#42a5f5", "#ffca28"];
   }
   push(values) {
      this.data.push(values);
      if (this.data.length > this.len) this.data.shift();
      if (!this.pending) { this.pending = true; requestAnimationFrame(() => { this.pending = false; this.draw(); }); }
   }
   draw() {
      const c = this.c, dpr = devicePixelRatio || 1;
      const w = (c.width = c.clientWidth * dpr), h = (c.height = c.clientHeight * dpr);
      const g = c.getContext("2d");
      g.clearRect(0, 0, w, h);
      let min = Infinity, max = -Infinity;
      for (const v of this.data) for (const x of v) if (Number.isFinite(x)) { min = Math.min(min, x); max = Math.max(max, x); }
      if (!Number.isFinite(min)) return;
      if (max - min < 1e-6) { max += 1; min -= 1; }
      g.lineWidth = 1.5 * dpr;
      for (let s = 0; s < this.n; s++) {
         g.strokeStyle = this.colors[s % 4];
         g.beginPath();
         this.data.forEach((v, i) => {
            const x = (i / (this.len - 1)) * w, y = h - ((v[s] - min) / (max - min)) * (h - 4) - 2;
            i ? g.lineTo(x, y) : g.moveTo(x, y);
         });
         g.stroke();
      }
      g.fillStyle = "#888";
      g.font = `${10 * dpr}px monospace`;
      g.fillText(max.toFixed(2), 3, 11 * dpr);
      g.fillText(min.toFixed(2), 3, h - 3);
   }
}

/* ---------- support matrix ---------- */

const FEATURES = [
   // [key, label, test, section]
   ["bluetooth", "Web Bluetooth", () => "bluetooth" in navigator, "bluetooth"],
   ["serial", "Web Serial", () => "serial" in navigator, "serial"],
   ["usb", "WebUSB", () => "usb" in navigator, "usb"],
   ["hid", "WebHID", () => "hid" in navigator, "hid"],
   ["nfc", "Web NFC", () => "NDEFReader" in window, "nfc"],
   ["midi", "Web MIDI", () => "requestMIDIAccess" in navigator, "midi"],
   ["fsa", "File System Access", () => "showOpenFilePicker" in window, "fsa"],
   ["opfs", "Origin Private File System", () => !!navigator.storage?.getDirectory, "opfs"],
   ["media", "Media Capture (camera/mic)", () => !!navigator.mediaDevices?.getUserMedia, "media"],
   ["display", "Screen Capture", () => !!navigator.mediaDevices?.getDisplayMedia, "media"],
   ["sensors", "Generic Sensors", () => "Accelerometer" in window || "Gyroscope" in window || "AmbientLightSensor" in window, "sensors"],
   ["motion", "DeviceMotion / Orientation events", () => "DeviceMotionEvent" in window, "sensors"],
   ["gamepad", "Gamepad", () => "getGamepads" in navigator, "gamepad"],
   ["clipboard", "Async Clipboard", () => !!navigator.clipboard?.readText, "clipboard"],
   ["webaudio", "Web Audio", () => "AudioContext" in window || "webkitAudioContext" in window, "audio"],
   ["worklet", "AudioWorklet", () => "AudioWorkletNode" in window, "audio"],
   ["geo", "Geolocation", () => "geolocation" in navigator, "misc"],
   ["vibrate", "Vibration", () => "vibrate" in navigator, "misc"],
   ["wakelock", "Screen Wake Lock", () => "wakeLock" in navigator, "misc"],
   ["battery", "Battery Status", () => "getBattery" in navigator, "misc"],
   ["netinfo", "Network Information", () => "connection" in navigator, "misc"],
   ["notif", "Notifications", () => "Notification" in window, "misc"],
   ["idle", "Idle Detection", () => "IdleDetector" in window, "misc"],
   ["screens", "Window Management", () => "getScreenDetails" in window, "misc"],
   ["fonts", "Local Font Access", () => "queryLocalFonts" in window, "misc"],
   ["eyedropper", "EyeDropper", () => "EyeDropper" in window, "misc"],
   ["share", "Web Share", () => "share" in navigator, "misc"],
   ["contacts", "Contact Picker", () => "contacts" in navigator, "misc"],
   ["keyboard", "Keyboard Map / Lock", () => "keyboard" in navigator, "misc"],
   ["pressure", "Compute Pressure", () => "PressureObserver" in window, "misc"],
   ["webgpu", "WebGPU", () => "gpu" in navigator, "misc"],
   ["webxr", "WebXR", () => "xr" in navigator, "misc"],
   ["speech", "Speech Synthesis", () => "speechSynthesis" in window, "misc"],
   ["barcode", "Barcode Detection", () => "BarcodeDetector" in window, "misc"],
   ["orientation", "Screen Orientation", () => !!screen.orientation, "misc"],
   ["pointer", "Pointer Events (pen, touch)", () => "PointerEvent" in window, "input"],
   ["pointerlock", "Pointer Lock (raw mouse)", () => "requestPointerLock" in Element.prototype, "input"],
   ["webcodecs", "WebCodecs (hardware codecs)", () => "VideoEncoder" in window, "codecs"],
   ["mediacap", "Media Capabilities", () => "mediaCapabilities" in navigator, "codecs"],
   ["webauthn", "WebAuthn (security keys, biometrics)", () => "PublicKeyCredential" in window, "webauthn"],
   ["speechrec", "Speech Recognition", () => "SpeechRecognition" in window || "webkitSpeechRecognition" in window, "misc"],
   ["mediasession", "Media Session (media keys)", () => "mediaSession" in navigator, "misc"],
   ["pip", "Picture-in-Picture", () => !!document.pictureInPictureEnabled || "documentPictureInPicture" in window, "misc"],
   ["presentation", "Presentation API", () => "PresentationRequest" in window, "misc"],
   ["displaymq", "Display media queries", () => "matchMedia" in window, "misc"],
   ["posture", "Device Posture", () => "devicePosture" in navigator, "misc"],
   ["vkeyboard", "Virtual Keyboard", () => "virtualKeyboard" in navigator, "misc"],
   ["badge", "Badging", () => "setAppBadge" in navigator, "misc"],
   ["facedetect", "Face / Text detection", () => "FaceDetector" in window || "TextDetector" in window, "misc"],
   ["handwriting", "Handwriting Recognition", () => "queryHandwritingRecognizer" in navigator, "misc"],
   ["sockets", "Direct Sockets (IWA only)", () => "TCPSocket" in window, "misc"],
];

function supportState(key) {
   const f = FEATURES.find((f) => f[0] === key);
   try { return f && f[2]() ? "yes" : "no"; } catch { return "no"; }
}

function renderSupport() {
   const tbody = $("support-body");
   let yes = 0;
   for (const [key, label, , section] of FEATURES) {
      const s = supportState(key);
      if (s === "yes") yes++;
      const tr = document.createElement("tr");
      tr.innerHTML = `<td><span class="dot ${s}"></span></td><td><a href="#${section}"></a></td><td>${s === "yes" ? "available" : "missing"}</td>`;
      tr.querySelector("a").textContent = label;
      tbody.append(tr);
   }
   $("support-summary").textContent = `${yes} of ${FEATURES.length} APIs exposed by this browser.`;

   // badges in section headers and dots in the side nav
   for (const el of document.querySelectorAll("[data-support]")) {
      const keys = el.dataset.support.split(",");
      const states = keys.map(supportState);
      const s = states.every((x) => x === "yes") ? "yes" : states.some((x) => x === "yes") ? "partial" : "no";
      el.classList.add(s);
      if (el.classList.contains("badge")) el.textContent = { yes: "supported", partial: "partly supported", no: "not supported" }[s];
   }
}

/* ---------- environment ---------- */

async function renderEnv() {
   const policy = document.permissionsPolicy || document.featurePolicy;
   const info = {
      "Secure context": isSecureContext,
      "Cross-origin isolated": window.crossOriginIsolated,
      "Top-level window": window.top === window,
      "User agent": navigator.userAgent,
      "Platform": navigator.userAgentData?.platform ?? navigator.platform,
      "Logical CPU cores": navigator.hardwareConcurrency,
      "Device memory (GB, rounded)": navigator.deviceMemory,
      "Max touch points": navigator.maxTouchPoints,
      "Screen": `${screen.width}×${screen.height} @${devicePixelRatio}x, ${screen.colorDepth}-bit, ${screen.orientation?.type ?? ""}`,
      "Language(s)": navigator.languages?.join(", "),
      "Online": navigator.onLine,
   };
   if (navigator.userAgentData?.getHighEntropyValues) {
      try {
         const h = await navigator.userAgentData.getHighEntropyValues(["architecture", "bitness", "model", "platformVersion", "fullVersionList"]);
         info["Architecture"] = `${h.architecture ?? ""} ${h.bitness ?? ""}-bit`;
         info["Platform version"] = h.platformVersion;
         if (h.model) info["Model"] = h.model;
         info["Browser"] = h.fullVersionList?.map((b) => `${b.brand} ${b.version}`).join(", ");
      } catch { /* not allowed */ }
   }
   if (policy?.allowedFeatures) info["Permissions-Policy allows"] = policy.allowedFeatures().sort().join(", ");
   kv($("env-info"), info);
   if (!isSecureContext) $("env-warn").hidden = false;
}

const PERMISSIONS = [
   "camera", "microphone", "display-capture", "speaker-selection", "geolocation", "notifications", "push",
   "clipboard-read", "clipboard-write", "midi", "midi (sysex)", "accelerometer", "gyroscope", "magnetometer",
   "ambient-light-sensor", "persistent-storage", "screen-wake-lock", "local-fonts", "window-management",
   "idle-detection", "nfc", "storage-access", "background-sync", "periodic-background-sync", "keyboard-lock",
   "pointer-lock", "captured-surface-control", "system-wake-lock",
];

async function renderPermissions() {
   const tbody = $("perm-body");
   tbody.textContent = "";
   if (!navigator.permissions?.query) {
      tbody.innerHTML = `<tr><td colspan="2">navigator.permissions is not available</td></tr>`;
      return;
   }
   for (const name of PERMISSIONS) {
      const tr = document.createElement("tr");
      const a = document.createElement("td");
      const b = document.createElement("td");
      a.textContent = name;
      tr.append(a, b);
      tbody.append(tr);
      let desc = { name };
      if (name === "midi (sysex)") desc = { name: "midi", sysex: true };
      if (name === "push") desc = { name, userVisibleOnly: true };
      try {
         const st = await navigator.permissions.query(desc);
         const show = () => {
            b.innerHTML = `<span class="badge ${st.state === "granted" ? "yes" : st.state === "denied" ? "no" : ""}"></span>`;
            b.firstChild.textContent = st.state;
         };
         show();
         st.onchange = show;
      } catch (e) {
         b.innerHTML = `<span class="note"></span>`;
         b.firstChild.textContent = "unknown to this browser (" + (e.name || "error") + ")";
      }
   }
}

document.addEventListener("DOMContentLoaded", () => {
   for (const el of document.querySelectorAll("[data-log]")) getLog(el.dataset.log);
   renderSupport();
   renderEnv();
   renderPermissions();
   $("perm-refresh").onclick = renderPermissions;
});
