// Keyboard / mouse / touch / pen input, hardware codecs, WebAuthn and extra system APIs
"use strict";

/* =====================================================================
   Keyboard, mouse, touch & pen
   ===================================================================== */
(() => {
   const log = getLog("in");

   /* ---- drawing pad: pressure, tilt, twist, contact size, coalesced events ---- */
   const pad = $("in-pad");
   const g = pad.getContext("2d");
   const fit = () => {
      const r = pad.getBoundingClientRect();
      pad.width = r.width * devicePixelRatio;
      pad.height = r.height * devicePixelRatio;
      g.fillStyle = "#0c0d0e";
      g.fillRect(0, 0, pad.width, pad.height);
   };
   fit();
   addEventListener("resize", fit);
   $("in-clear").onclick = fit;

   const active = new Map(); // pointerId -> last point
   const COLORS = { mouse: "#42a5f5", pen: "#EE6F73", touch: "#66bb6a" };
   let evCount = 0, coalCount = 0;
   setInterval(() => {
      $("in-rate").textContent = `${evCount} pointermove/s · ${coalCount} coalesced samples/s · ${active.size} active pointer(s)`;
      evCount = coalCount = 0;
   }, 1000);

   function showPointer(e) {
      kv($("in-pointer"), {
         type: `${e.type} · ${e.pointerType} · id ${e.pointerId}${e.isPrimary ? " (primary)" : ""}`,
         position: `${e.offsetX.toFixed(1)}, ${e.offsetY.toFixed(1)} (screen ${e.screenX}, ${e.screenY})`,
         buttons: `${e.buttons} (${[[1, "primary"], [2, "secondary"], [4, "middle"], [8, "back"], [16, "forward"], [32, "eraser"]].filter(([b]) => e.buttons & b).map(([, n]) => n).join(", ") || "none"})`,
         pressure: e.pressure.toFixed(3),
         "tangential pressure": e.tangentialPressure?.toFixed(3),
         tilt: `x ${e.tiltX}° y ${e.tiltY}°`,
         "altitude / azimuth": e.altitudeAngle != null ? `${(e.altitudeAngle * 57.3).toFixed(1)}° / ${(e.azimuthAngle * 57.3).toFixed(1)}°` : undefined,
         twist: `${e.twist}°`,
         "contact size": `${e.width.toFixed(1)} × ${e.height.toFixed(1)} px`,
         "predicted events": e.getPredictedEvents ? e.getPredictedEvents().length : "n/a",
      });
   }
   function stroke(e, p) {
      const last = active.get(e.pointerId);
      const d = devicePixelRatio;
      const x = p.offsetX * d, y = p.offsetY * d;
      const pressure = p.pressure || (p.buttons ? 0.5 : 0);
      g.strokeStyle = e.buttons & 32 ? "#0c0d0e" : COLORS[e.pointerType] || "#fff";
      g.lineCap = "round";
      g.lineWidth = (e.buttons & 32 ? 20 : 1 + pressure * 14 + (e.pointerType === "touch" ? p.width / 4 : 0)) * d;
      g.beginPath();
      g.moveTo(last?.x ?? x, last?.y ?? y);
      g.lineTo(x, y);
      g.stroke();
      active.set(e.pointerId, { x, y });
   }
   pad.addEventListener("pointerdown", (e) => {
      pad.setPointerCapture(e.pointerId);
      active.set(e.pointerId, null);
      showPointer(e);
      log.info(`pointerdown ${e.pointerType} id ${e.pointerId} button ${e.button} pressure ${e.pressure.toFixed(2)}`);
   });
   pad.addEventListener("pointermove", (e) => {
      evCount++;
      showPointer(e);
      if (!active.has(e.pointerId)) return;
      const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      coalCount += list.length;
      for (const p of list.length ? list : [e]) stroke(e, p);
   });
   for (const t of ["pointerup", "pointercancel"]) pad.addEventListener(t, (e) => { active.delete(e.pointerId); showPointer(e); if (t === "pointercancel") log.warn("pointercancel"); });
   pad.addEventListener("contextmenu", (e) => e.preventDefault());

   /* ---- mouse polling rate and raw movement (pointer lock) ---- */
   const rateEl = $("in-mouse");
   let raw = 0, moves = 0, dx = 0, dy = 0, lastT = 0, minDt = Infinity;
   const rawSupported = "onpointerrawupdate" in window;
   addEventListener(rawSupported ? "pointerrawupdate" : "pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      raw++;
      if (lastT) minDt = Math.min(minDt, e.timeStamp - lastT);
      lastT = e.timeStamp;
      if (document.pointerLockElement) { dx += e.movementX; dy += e.movementY; }
   });
   addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") moves++; });
   setInterval(() => {
      rateEl.textContent = `${rawSupported ? "pointerrawupdate" : "pointermove"}: ${raw}/s (≈ mouse polling rate while you move it fast) · pointermove: ${moves}/s · shortest gap ${Number.isFinite(minDt) ? minDt.toFixed(2) + " ms" : "—"}` +
         (document.pointerLockElement ? `\nlocked: raw movement this second x ${dx}, y ${dy}` : "");
      raw = moves = dx = dy = 0;
      minDt = Infinity;
   }, 1000);

   on("in-lock", log, async () => {
      need(pad.requestPointerLock, "Pointer Lock");
      try { await pad.requestPointerLock({ unadjustedMovement: checked("in-unadj") }); }
      catch (e) {
         if (!checked("in-unadj")) throw e;
         log.warn(`unadjustedMovement refused (${errText(e)}), locking with OS acceleration`);
         await pad.requestPointerLock();
      }
   });
   document.addEventListener("pointerlockchange", () => log.info(document.pointerLockElement ? "pointer locked (Esc to release)" : "pointer unlocked"));
   document.addEventListener("pointerlockerror", () => log.err("pointer lock error"));

   /* ---- wheel ---- */
   pad.addEventListener("wheel", (e) => {
      e.preventDefault();
      log.data(`wheel deltaX ${e.deltaX.toFixed(2)} deltaY ${e.deltaY.toFixed(2)} deltaZ ${e.deltaZ} mode ${["pixel", "line", "page"][e.deltaMode]}${e.wheelDeltaY != null ? ` wheelDeltaY ${e.wheelDeltaY}` : ""}${e.ctrlKey ? " (ctrl: pinch-zoom on a touchpad)" : ""}`);
   }, { passive: false });

   /* ---- keyboard: codes, locations, rollover ---- */
   const kb = $("in-keys");
   const held = new Map();
   let maxHeld = 0;
   const LOC = ["standard", "left", "right", "numpad"];
   const render = () => {
      maxHeld = Math.max(maxHeld, held.size);
      $("in-held").textContent = `held now (${held.size}): ${[...held.keys()].join(" + ") || "—"}\nmost keys held at once: ${maxHeld} (rollover test: press many keys together)`;
   };
   kb.addEventListener("keydown", (e) => {
      if (checked("in-prevent")) e.preventDefault();
      held.set(e.code, e.key);
      render();
      log.data(`keydown code ${e.code} key "${e.key}" location ${LOC[e.location]} repeat ${e.repeat} ${["ctrl", "shift", "alt", "meta"].filter((m) => e[m + "Key"]).join("+")} keyCode ${e.keyCode}${e.isComposing ? " composing" : ""}${e.getModifierState?.("CapsLock") ? " CapsLock" : ""}`);
   });
   kb.addEventListener("keyup", (e) => {
      if (checked("in-prevent")) e.preventDefault();
      held.delete(e.code);
      render();
   });
   kb.addEventListener("blur", () => { held.clear(); render(); });
   render();
   $("in-reset").onclick = () => { maxHeld = 0; held.clear(); render(); };
})();

/* =====================================================================
   Hardware codecs: WebCodecs + Media Capabilities
   ===================================================================== */
(() => {
   const log = getLog("cd");
   const VIDEO = [
      ["H.264 baseline", "avc1.42001f"], ["H.264 high", "avc1.640028"], ["H.265 / HEVC", "hvc1.1.6.L93.B0"],
      ["VP8", "vp8"], ["VP9 profile 0", "vp09.00.10.08"], ["VP9 profile 2 (10-bit)", "vp09.02.10.10"], ["AV1 main", "av01.0.08M.08"],
   ];
   const AUDIO = [["Opus", "opus", 48000], ["AAC-LC", "mp4a.40.2", 48000], ["FLAC", "flac", 48000], ["MP3", "mp3", 44100], ["PCM s16", "pcm-s16", 48000]];
   const yes = (b) => (b ? "✔" : "✘");

   on("cd-probe", log, async () => {
      need(window.VideoEncoder && window.VideoDecoder, "WebCodecs");
      const [w, h] = val("cd-res").split("x").map(Number);
      const tb = $("cd-table");
      tb.textContent = "";
      const row = (cells) => { const tr = document.createElement("tr"); for (const c of cells) { const td = document.createElement("td"); td.textContent = c; tr.append(td); } tb.append(tr); };
      for (const [name, codec] of VIDEO) {
         const res = [];
         for (const hw of ["prefer-hardware", "prefer-software"]) {
            const cfg = { codec, width: w, height: h, hardwareAcceleration: hw };
            const d = await VideoDecoder.isConfigSupported({ codec, codedWidth: w, codedHeight: h, hardwareAcceleration: hw }).catch(() => ({ supported: false }));
            const e = await VideoEncoder.isConfigSupported({ ...cfg, bitrate: 8e6, framerate: 30 }).catch(() => ({ supported: false }));
            res.push(yes(d.supported), yes(e.supported));
         }
         row([name, codec, ...res]);
      }
      if (window.AudioEncoder) {
         for (const [name, codec, sampleRate] of AUDIO) {
            const d = await AudioDecoder.isConfigSupported({ codec, sampleRate, numberOfChannels: 2 }).catch(() => ({ supported: false }));
            const e = await AudioEncoder.isConfigSupported({ codec, sampleRate, numberOfChannels: 2, bitrate: 128000 }).catch(() => ({ supported: false }));
            row([name + " (audio)", codec, yes(d.supported), yes(e.supported), "", ""]);
         }
      }
      log.ok(`Probed at ${w}×${h}. "prefer-hardware" supported = a hardware (GPU) codec is available.`);
   });

   on("cd-mc", log, async () => {
      need(navigator.mediaCapabilities, "navigator.mediaCapabilities");
      const [w, h] = val("cd-res").split("x").map(Number);
      const types = [
         ["H.264", 'video/mp4; codecs="avc1.640028"'], ["HEVC", 'video/mp4; codecs="hvc1.1.6.L93.B0"'],
         ["VP9", 'video/webm; codecs="vp09.00.10.08"'], ["AV1", 'video/mp4; codecs="av01.0.08M.08"'],
      ];
      for (const fps of [30, 60]) {
         for (const [name, contentType] of types) {
            const video = { contentType, width: w, height: h, bitrate: 10e6, framerate: fps };
            const d = await navigator.mediaCapabilities.decodingInfo({ type: "media-source", video }).catch((e) => ({ error: e }));
            let line = `${name} ${w}×${h}@${fps} decode: ` + (d.error ? errText(d.error) : `supported ${yes(d.supported)} smooth ${yes(d.smooth)} power-efficient ${yes(d.powerEfficient)}`);
            const e = await navigator.mediaCapabilities.encodingInfo?.({ type: "record", video }).catch(() => null);
            if (e) line += ` · encode: supported ${yes(e.supported)} smooth ${yes(e.smooth)} power-efficient ${yes(e.powerEfficient)}`;
            log.data(line);
         }
      }
      log.info("power-efficient usually means the work is done by a hardware block");
   });

   on("cd-bench", log, async () => {
      need(window.VideoEncoder, "WebCodecs");
      const codec = val("cd-codec");
      const [w, h] = val("cd-res").split("x").map(Number);
      const frames = 180;
      const cfg = { codec, width: w, height: h, bitrate: 8e6, framerate: 30, hardwareAcceleration: val("cd-hw") };
      if (codec.startsWith("avc1")) cfg.avc = { format: "annexb" };
      const sup = await VideoEncoder.isConfigSupported(cfg);
      if (!sup.supported) throw new Error(`${codec} ${w}×${h} with ${val("cd-hw")} is not supported here`);
      const canvas = new OffscreenCanvas(w, h);
      const c = canvas.getContext("2d");
      let bytes = 0, out = 0, keys = 0, error = null;
      const enc = new VideoEncoder({
         output: (chunk) => { out++; bytes += chunk.byteLength; if (chunk.type === "key") keys++; },
         error: (e) => (error = e),
      });
      enc.configure(cfg);
      log.info(`Encoding ${frames} frames ${w}×${h} with ${codec} (${val("cd-hw")})…`);
      const t0 = performance.now();
      for (let i = 0; i < frames; i++) {
         c.fillStyle = `hsl(${(i * 2) % 360} 70% 40%)`;
         c.fillRect(0, 0, w, h);
         c.fillStyle = "#fff";
         c.font = `${h / 8}px sans-serif`;
         c.fillText(`frame ${i}`, w / 10, h / 2 + Math.sin(i / 10) * h / 4);
         const f = new VideoFrame(canvas, { timestamp: (i * 1e6) / 60 });
         enc.encode(f, { keyFrame: i % 60 === 0 });
         f.close();
         while (enc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 0));
      }
      await enc.flush();
      const ms = performance.now() - t0;
      enc.close();
      if (error) throw error;
      log.ok(`${out} chunks (${keys} key frames), ${(bytes / 1048576).toFixed(2)} MB, ${ms.toFixed(0)} ms → ${(frames / (ms / 1000)).toFixed(0)} fps (including canvas drawing)`);
   });
})();

/* =====================================================================
   WebAuthn: security keys, passkeys, biometrics
   ===================================================================== */
(() => {
   const log = getLog("wa");
   const STORE = "api-bench-webauthn";
   const b64u = (buf) => btoa(String.fromCharCode(...toBytes(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
   const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
   const saved = () => { try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch { return []; } };
   const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
   const ALGS = { "-7": "ES256", "-8": "EdDSA", "-257": "RS256", "-35": "ES384", "-36": "ES512", "-37": "PS256" };

   function flags(authData) {
      const f = toBytes(authData)[32];
      return ["UP user present", "", "UV user verified", "BE backup eligible", "BS backed up", "", "AT attested data", "ED extensions"].filter((n, i) => n && f & (1 << i)).join(", ");
   }
   const signCount = (authData) => new DataView(toBytes(authData).buffer, toBytes(authData).byteOffset + 33, 4).getUint32(0);
   function aaguid(authData) {
      const b = toBytes(authData);
      if (b.length < 53 || !(b[32] & 64)) return "—";
      const h = hex(b.subarray(37, 53)).replace(/ /g, "");
      return h === "0".repeat(32) ? "00000000-… (hidden, attestation none)" : `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
   }
   const listSaved = () => {
      const s = saved();
      $("wa-saved").textContent = s.length ? s.map((c) => `${c.created} · ${c.attachment} · ${c.transports.join("/") || "?"} · ${c.id.slice(0, 24)}…`).join("\n") : "(no test credential created on this browser yet)";
   };
   listSaved();

   on("wa-caps", log, async () => {
      need(window.PublicKeyCredential, "WebAuthn");
      const P = PublicKeyCredential;
      log.data(`isUserVerifyingPlatformAuthenticatorAvailable: ${await P.isUserVerifyingPlatformAuthenticatorAvailable()} (Windows Hello, Touch ID, Android biometrics…)`);
      if (P.isConditionalMediationAvailable) log.data(`isConditionalMediationAvailable (passkey autofill): ${await P.isConditionalMediationAvailable()}`);
      if (P.getClientCapabilities) log.data("getClientCapabilities(): " + json(await P.getClientCapabilities()));
   });

   on("wa-create", log, async () => {
      need(navigator.credentials?.create && window.PublicKeyCredential, "WebAuthn");
      const att = val("wa-attach");
      const opts = {
         publicKey: {
            rp: { name: "Browser API test bench", id: location.hostname },
            user: { id: rand(16), name: `test-${new Date().toISOString().slice(0, 19)}`, displayName: "API test bench test credential" },
            challenge: rand(32),
            pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -8 }, { type: "public-key", alg: -257 }],
            authenticatorSelection: { residentKey: val("wa-rk"), userVerification: val("wa-uv"), ...(att ? { authenticatorAttachment: att } : {}) },
            attestation: "none",
            timeout: 120000,
            extensions: { credProps: true },
            hints: att === "cross-platform" ? ["security-key"] : att === "platform" ? ["client-device"] : [],
         },
      };
      log.info("Follow the browser prompt (touch the key, use the fingerprint reader, or scan the QR code with a phone)…");
      const cred = await navigator.credentials.create(opts);
      const r = cred.response;
      const authData = r.getAuthenticatorData?.();
      const transports = r.getTransports?.() || [];
      log.ok(`Credential created: ${cred.authenticatorAttachment ?? "?"} authenticator, transports [${transports.join(", ")}]`);
      log.data(`id ${cred.id}\nalgorithm ${ALGS[r.getPublicKeyAlgorithm?.()] ?? r.getPublicKeyAlgorithm?.()}\nflags ${authData ? flags(authData) : "?"}\nAAGUID (authenticator model) ${authData ? aaguid(authData) : "?"}\nextensions ${json(cred.getClientExtensionResults())}`);
      const s = saved();
      s.push({ id: cred.id, transports, attachment: cred.authenticatorAttachment ?? "?", created: new Date().toLocaleString() });
      localStorage.setItem(STORE, JSON.stringify(s));
      listSaved();
   });

   on("wa-get", log, async () => {
      need(navigator.credentials?.get && window.PublicKeyCredential, "WebAuthn");
      const s = saved();
      const discoverable = checked("wa-discover");
      if (!discoverable && !s.length) throw new Error("Create a test credential first, or tick 'any discoverable credential'");
      const cred = await navigator.credentials.get({
         publicKey: {
            challenge: rand(32),
            rpId: location.hostname,
            userVerification: val("wa-uv"),
            allowCredentials: discoverable ? [] : s.map((c) => ({ type: "public-key", id: unb64u(c.id), transports: c.transports })),
            timeout: 120000,
         },
      });
      const r = cred.response;
      log.ok(`Assertion from ${cred.authenticatorAttachment ?? "?"} authenticator, credential ${cred.id.slice(0, 24)}…`);
      log.data(`flags ${flags(r.authenticatorData)}\nsign counter ${signCount(r.authenticatorData)}\nuser handle ${r.userHandle ? b64u(r.userHandle) : "—"}\nsignature ${r.signature.byteLength} B`);
   });
   on("wa-forget", log, () => {
      localStorage.removeItem(STORE);
      listSaved();
      log.info("Local list cleared. The credentials themselves stay on the authenticator: delete them in the OS passkey settings or the security key manager.");
   });
})();

/* =====================================================================
   More system APIs (cards in the "Other system APIs" grid)
   ===================================================================== */
(() => {
   const card = window.miscCard;
   if (!card) return;
   const q = (c, s) => c.querySelector(s);
   const log = getLog("misc");

   let rec = null;
   card("Speech Recognition (microphone → text)", "speechrec", `<label>lang <input class="num lang" value="${navigator.language}"></label><label><input type="checkbox" class="cont" checked> continuous</label>`, {
      "start": (out, c) => {
         const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
         need(SR, "SpeechRecognition");
         rec?.abort();
         rec = new SR();
         rec.lang = q(c, ".lang").value;
         rec.continuous = q(c, ".cont").checked;
         rec.interimResults = true;
         rec.onresult = (e) => {
            out.textContent = [...e.results].map((r) => `${r.isFinal ? "✔" : "…"} ${r[0].transcript} (${(r[0].confidence * 100).toFixed(0)}%)`).join("\n");
         };
         rec.onerror = (e) => log.err(`speech recognition: ${e.error}`);
         rec.onend = () => (out.textContent += "\n(ended)");
         rec.start();
         out.textContent = "listening…";
      },
      "stop": () => rec?.stop(),
   });

   let audioEl = null;
   card("Media Session (hardware media keys)", "mediasession", "", {
      "start": (out) => {
         need(navigator.mediaSession, "navigator.mediaSession");
         // a playing media element is needed for the OS to route the keys to this tab
         if (!audioEl) {
            const ctx = new AudioContext();
            const dest = ctx.createMediaStreamDestination();
            const o = ctx.createOscillator();
            const gn = ctx.createGain();
            gn.gain.value = 0.0001;
            o.connect(gn).connect(dest);
            o.start();
            audioEl = new Audio();
            audioEl.srcObject = dest.stream;
         }
         audioEl.play();
         navigator.mediaSession.metadata = new MediaMetadata({ title: "API test bench", artist: "press a media key", album: "Media Session test", artwork: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }] });
         navigator.mediaSession.playbackState = "playing";
         const actions = ["play", "pause", "stop", "previoustrack", "nexttrack", "seekbackward", "seekforward", "seekto", "togglemicrophone", "togglecamera", "hangup", "previousslide", "nextslide"];
         const ok = [];
         for (const a of actions) {
            try {
               navigator.mediaSession.setActionHandler(a, (d) => { out.textContent = `action: ${a} ${d.seekTime ?? d.seekOffset ?? ""} at ${new Date().toLocaleTimeString()}`; log.data(`media key / OS control: ${a}`); });
               ok.push(a);
            } catch { /* not supported */ }
         }
         out.textContent = `Press play/pause/next/previous on the keyboard, headset or OS media overlay.\nhandlers: ${ok.join(", ")}`;
      },
      "stop": (out) => { audioEl?.pause(); if (navigator.mediaSession) navigator.mediaSession.playbackState = "none"; out.textContent = "stopped"; },
   });

   card("Picture-in-Picture", "pip", "", {
      "video PiP (camera or test pattern)": async (out) => {
         need(document.pictureInPictureEnabled, "Picture-in-Picture");
         let v = $("md-video");
         if (!v.srcObject) {
            const cv = document.createElement("canvas");
            cv.width = 320; cv.height = 180;
            const g = cv.getContext("2d");
            const tick = () => { g.fillStyle = "#202123"; g.fillRect(0, 0, 320, 180); g.fillStyle = "#26A69A"; g.font = "28px monospace"; g.fillText(new Date().toLocaleTimeString(), 60, 100); requestAnimationFrame(tick); };
            tick();
            v = document.createElement("video");
            v.muted = true;
            v.srcObject = cv.captureStream(30);
            await v.play();
         }
         const win = await v.requestPictureInPicture();
         out.textContent = `PiP window ${win.width}×${win.height}`;
         win.onresize = () => (out.textContent = `PiP window ${win.width}×${win.height}`);
      },
      "Document PiP": async (out) => {
         need(window.documentPictureInPicture, "documentPictureInPicture");
         const w = await documentPictureInPicture.requestWindow({ width: 320, height: 200 });
         w.document.body.style.cssText = "background:#202123;color:#fff;font:16px system-ui;padding:12px";
         w.document.body.innerHTML = `<b>Document Picture-in-Picture</b><p id="t"></p><p>Any HTML can live here.</p>`;
         const iv = setInterval(() => (w.document.getElementById("t").textContent = new Date().toLocaleTimeString()), 500);
         w.addEventListener("pagehide", () => clearInterval(iv));
         out.textContent = "always-on-top window opened";
      },
   });

   let pconn = null;
   card("Presentation API (second screen / cast)", "presentation", "", {
      "start presentation": async (out) => {
         need(window.PresentationRequest, "PresentationRequest");
         const req = new PresentationRequest([location.origin + "/"]);
         req.getAvailability?.().then((a) => { out.textContent = `displays available: ${a.value}`; a.onchange = () => (out.textContent = `displays available: ${a.value}`); }).catch(() => {});
         pconn = await req.start();
         out.textContent = `presenting on ${pconn.id} (${pconn.state})`;
         pconn.onterminate = () => (out.textContent = "terminated");
      },
      "terminate": () => pconn?.terminate(),
   });

   card("Display capabilities (media queries)", "displaymq", "", {
      "read": (out) => {
         const mq = (s) => matchMedia(s).matches;
         const pick = (feat, values) => values.find((v) => mq(`(${feat}: ${v})`)) ?? "?";
         out.textContent = [
            `dynamic range: ${pick("dynamic-range", ["high", "standard"])} · video: ${pick("video-dynamic-range", ["high", "standard"])}`,
            `color gamut: ${pick("color-gamut", ["rec2020", "p3", "srgb"])} · color depth ${screen.colorDepth} bit · pixelDepth ${screen.pixelDepth}`,
            `refresh: ${pick("update", ["fast", "slow", "none"])} · pointer: ${pick("pointer", ["fine", "coarse", "none"])} (any: ${pick("any-pointer", ["fine", "coarse", "none"])}) · hover: ${pick("hover", ["hover", "none"])}`,
            `color scheme: ${pick("prefers-color-scheme", ["dark", "light"])} · contrast: ${pick("prefers-contrast", ["more", "less", "custom", "no-preference"])} · reduced motion: ${mq("(prefers-reduced-motion: reduce)")} · forced colors: ${mq("(forced-colors: active)")} · inverted: ${mq("(inverted-colors: inverted)")}`,
            `display mode: ${pick("display-mode", ["fullscreen", "standalone", "minimal-ui", "picture-in-picture", "window-controls-overlay", "browser"])}`,
            `screen ${screen.width}×${screen.height}, available ${screen.availWidth}×${screen.availHeight}, extended ${screen.isExtended ?? "?"}`,
         ].join("\n");
      },
      "measure refresh rate": async (out) => {
         let n = 0;
         const t0 = performance.now();
         await new Promise((res) => { const f = () => (++n < 120 ? requestAnimationFrame(f) : res()); requestAnimationFrame(f); });
         out.textContent = `≈ ${((n / (performance.now() - t0)) * 1000).toFixed(1)} Hz (requestAnimationFrame rate over 120 frames)`;
      },
   });

   card("Device Posture (foldables)", "posture", "", {
      "read": (out) => {
         need(navigator.devicePosture, "navigator.devicePosture");
         const show = () => (out.textContent = `posture: ${navigator.devicePosture.type}`);
         navigator.devicePosture.onchange = show;
         show();
         if (window.getWindowSegments) out.textContent += `\nsegments: ${json(getWindowSegments())}`;
      },
   });

   card("Virtual Keyboard (on-screen keyboard)", "vkeyboard", `<input class="grow vk" placeholder="tap here on a touch device">`, {
      "overlay + track geometry": (out, c) => {
         need(navigator.virtualKeyboard, "navigator.virtualKeyboard");
         navigator.virtualKeyboard.overlaysContent = true;
         navigator.virtualKeyboard.ongeometrychange = (e) => { const r = e.target.boundingRect; out.textContent = `keyboard rect x ${r.x} y ${r.y} ${r.width}×${r.height}`; };
         q(c, ".vk").focus();
         out.textContent = "overlaysContent = true, focus the field";
      },
      "show()": (out, c) => { need(navigator.virtualKeyboard, "navigator.virtualKeyboard"); q(c, ".vk").setAttribute("virtualkeyboardpolicy", "manual"); q(c, ".vk").focus(); navigator.virtualKeyboard.show(); },
      "hide()": () => navigator.virtualKeyboard?.hide(),
   });

   card("Badging (app icon badge)", "badge", `<input class="num bn" value="7">`, {
      "setAppBadge": async (out, c) => { need(navigator.setAppBadge, "navigator.setAppBadge"); await navigator.setAppBadge(num(q(c, ".bn").value)); out.textContent = "set (visible when the site is installed as an app)"; },
      "clearAppBadge": async (out) => { await navigator.clearAppBadge?.(); out.textContent = "cleared"; },
   });

   card("Face & Text detection", "facedetect", "", {
      "detect on camera frame": async (out) => {
         const v = $("md-video");
         if (!v.videoWidth) throw new Error("Start the camera in the Media section first");
         const lines = [];
         if (window.FaceDetector) {
            const faces = await new FaceDetector({ fastMode: true, maxDetectedFaces: 5 }).detect(v);
            lines.push(`${faces.length} face(s)` + faces.map((f) => `\n  ${f.boundingBox.width.toFixed(0)}×${f.boundingBox.height.toFixed(0)} at ${f.boundingBox.x.toFixed(0)},${f.boundingBox.y.toFixed(0)} landmarks ${f.landmarks?.map((l) => l.type).join(",") ?? ""}`).join(""));
         } else lines.push("FaceDetector not exposed");
         if (window.TextDetector) {
            const texts = await new TextDetector().detect(v);
            lines.push(`text: ${texts.map((t) => t.rawValue).join(" | ") || "none"}`);
         } else lines.push("TextDetector not exposed");
         out.textContent = lines.join("\n");
      },
   });

   card("Handwriting Recognition", "handwriting", "", {
      "query support": async (out) => {
         need(navigator.queryHandwritingRecognizer, "navigator.queryHandwritingRecognizer");
         out.textContent = json(await navigator.queryHandwritingRecognizer({ languages: [navigator.language.split("-")[0]] }));
      },
   });

   card("Direct Sockets / Isolated Web App APIs", "sockets", "", {
      "check": (out) => {
         out.textContent = [
            `TCPSocket: ${"TCPSocket" in window}`, `UDPSocket: ${"UDPSocket" in window}`, `TCPServerSocket: ${"TCPServerSocket" in window}`,
            `Controlled Frame: ${"HTMLControlledFrameElement" in window}`,
            "These raw-socket APIs exist only inside Isolated Web Apps, never on a normal web page.",
         ].join("\n");
      },
   });
})();
