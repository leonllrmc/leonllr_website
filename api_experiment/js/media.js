// Media Capture and Streams (camera, microphone, screen) and Web Audio
"use strict";

/* =====================================================================
   Media Capture
   ===================================================================== */
(() => {
   const log = getLog("md");
   const md = navigator.mediaDevices;
   let cam = null, screenStream = null, recorder = null, recTimer = null, meterCtx = null, mixCtx = null;

   async function enumerate() {
      need(md?.enumerateDevices, "mediaDevices.enumerateDevices()");
      const list = await md.enumerateDevices();
      const tb = $("md-devices");
      tb.textContent = "";
      for (const d of list) {
         const tr = document.createElement("tr");
         for (const v of [d.kind, d.label || "(label hidden until a permission is granted)", d.deviceId ? d.deviceId.slice(0, 16) + "…" : "", d.groupId ? d.groupId.slice(0, 12) + "…" : ""]) {
            const td = document.createElement("td");
            td.textContent = v;
            tr.append(td);
         }
         tb.append(tr);
      }
      const opts = (kind) => [["", "(default)"], ...list.filter((d) => d.kind === kind && d.deviceId).map((d, i) => [d.deviceId, d.label || `${kind} ${i + 1}`])];
      fillSelect($("md-cam"), opts("videoinput"));
      fillSelect($("md-mic"), opts("audioinput"));
      fillSelect($("au-sink"), opts("audiooutput").map(([v, l]) => [v, v ? l : "(default output)"]));
      return list;
   }
   window.mdEnumerate = enumerate;

   on("md-enum", log, async () => {
      const l = await enumerate();
      const c = (k) => l.filter((d) => d.kind === k).length;
      log.info(`${c("videoinput")} camera(s), ${c("audioinput")} microphone(s), ${c("audiooutput")} audio output(s)`);
   });
   md?.addEventListener?.("devicechange", () => { log.warn("devicechange event: a device was plugged or unplugged"); enumerate().catch(() => {}); });
   on("md-supported", log, () => { need(md?.getSupportedConstraints, "getSupportedConstraints()"); log.data(Object.keys(md.getSupportedConstraints()).filter((k) => md.getSupportedConstraints()[k]).join(", ")); });
   on("md-selectout", log, async () => {
      need(md?.selectAudioOutput, "selectAudioOutput() (Firefox)");
      const d = await md.selectAudioOutput();
      log.ok(`Selected output "${d.label}" ${d.deviceId}`);
   });

   function constraints() {
      let video = false, audio = false;
      if (checked("md-v")) {
         video = {};
         if (val("md-cam")) video.deviceId = { exact: val("md-cam") };
         if (val("md-w")) video.width = { ideal: num(val("md-w")) };
         if (val("md-h")) video.height = { ideal: num(val("md-h")) };
         if (val("md-fps")) video.frameRate = { ideal: num(val("md-fps")) };
         if (val("md-facing")) video.facingMode = val("md-facing");
         if (checked("md-ptz")) Object.assign(video, { pan: true, tilt: true, zoom: true });
         if (!Object.keys(video).length) video = true;
      }
      if (checked("md-a")) {
         audio = { echoCancellation: checked("md-ec"), noiseSuppression: checked("md-ns"), autoGainControl: checked("md-agc") };
         if (val("md-mic")) audio.deviceId = { exact: val("md-mic") };
         if (val("md-chan")) audio.channelCount = { ideal: num(val("md-chan")) };
      }
      return { video, audio };
   }

   function startMeter(stream) {
      if (!stream.getAudioTracks().length) return;
      meterCtx?.close();
      meterCtx = new AudioContext();
      const a = meterCtx.createAnalyser();
      a.fftSize = 1024;
      meterCtx.createMediaStreamSource(stream).connect(a);
      const buf = new Float32Array(a.fftSize);
      const tick = () => {
         if (!meterCtx || meterCtx.state === "closed") return;
         a.getFloatTimeDomainData(buf);
         let peak = 0;
         for (const v of buf) peak = Math.max(peak, Math.abs(v));
         $("md-meter").style.width = Math.min(100, peak * 100) + "%";
         requestAnimationFrame(tick);
      };
      tick();
   }

   on("md-start", log, async () => {
      need(md?.getUserMedia, "getUserMedia()");
      const c = constraints();
      if (!c.video && !c.audio) throw new Error("Tick video and/or audio");
      cam?.getTracks().forEach((t) => t.stop());
      log.info("getUserMedia(" + json(c).replace(/\s+/g, " ") + ")");
      cam = await md.getUserMedia(c);
      $("md-video").srcObject = cam;
      log.ok(`Got ${cam.getTracks().map((t) => `${t.kind} "${t.label}"`).join(", ")}`);
      startMeter(cam);
      renderTracks();
      enumerate().catch(() => {});
   });
   on("md-stop", log, () => {
      cam?.getTracks().forEach((t) => t.stop());
      cam = null;
      $("md-video").srcObject = null;
      meterCtx?.close();
      meterCtx = null;
      $("md-meter").style.width = "0";
      renderTracks();
      log.info("Camera / microphone stopped");
   });

   on("md-screen", log, async () => {
      need(md?.getDisplayMedia, "getDisplayMedia()");
      const video = { cursor: checked("md-cursor") ? "always" : "never" };
      if (val("md-surface")) video.displaySurface = val("md-surface");
      const opts = { video, audio: checked("md-sa"), selfBrowserSurface: "include", systemAudio: "include", surfaceSwitching: "include", monitorTypeSurfaces: "include" };
      if (checked("md-cur")) opts.preferCurrentTab = true;
      screenStream?.getTracks().forEach((t) => t.stop());
      screenStream = await md.getDisplayMedia(opts);
      $("md-svideo").srcObject = screenStream;
      const vt = screenStream.getVideoTracks()[0];
      log.ok(`Capturing ${vt?.getSettings().displaySurface ?? "screen"} "${vt?.label}"${screenStream.getAudioTracks().length ? " with audio" : " (no audio)"}`);
      renderTracks();
   });
   on("md-screen-stop", log, () => {
      screenStream?.getTracks().forEach((t) => t.stop());
      screenStream = null;
      $("md-svideo").srcObject = null;
      renderTracks();
   });

   const SKIP = new Set(["deviceId", "groupId"]);
   function trackCard(t, source) {
      const card = document.createElement("div");
      card.className = "card";
      card.innerHTML = `<h4></h4><div class="row">
            <label><input type="checkbox" data-a="enabled"> enabled</label>
            <label>contentHint <select data-a="hint"><option value="">(none)</option><option>motion</option><option>detail</option><option>text</option><option>speech</option><option>music</option></select></label>
            <button class="small danger" data-a="stop">stop()</button>
         </div><div class="ctl"></div>
         <details><summary>getSettings()</summary><pre class="out" data-a="settings"></pre></details>
         <details><summary>getCapabilities()</summary><pre class="out" data-a="caps"></pre></details>
         <details><summary>getConstraints()</summary><pre class="out" data-a="cons"></pre></details>`;
      const q = (a) => card.querySelector(`[data-a="${a}"]`);
      card.querySelector("h4").textContent = `${source} ${t.kind}: ${t.label} [${t.readyState}${t.muted ? ", muted" : ""}]`;
      const refresh = () => {
         q("settings").textContent = json(t.getSettings());
         q("caps").textContent = t.getCapabilities ? json(t.getCapabilities()) : "getCapabilities() not supported";
         q("cons").textContent = json(t.getConstraints());
      };
      refresh();
      q("enabled").checked = t.enabled;
      q("enabled").onchange = (e) => { t.enabled = e.target.checked; log.info(`${t.kind} enabled=${t.enabled}`); };
      q("hint").value = t.contentHint;
      q("hint").onchange = (e) => { t.contentHint = e.target.value; };
      q("stop").onclick = () => { t.stop(); log.info(`stopped ${t.kind} "${t.label}"`); renderTracks(); };

      // one control per adjustable capability (zoom, focus, exposure, torch…)
      const caps = t.getCapabilities ? t.getCapabilities() : {};
      const settings = t.getSettings();
      const ctl = card.querySelector(".ctl");
      const apply = async (k, v) => {
         try {
            await t.applyConstraints({ advanced: [{ [k]: v }] });
            log.ok(`applyConstraints ${k}=${v} → now ${json(t.getSettings()[k])}`);
         } catch (e) { log.err(e); }
         refresh();
      };
      for (const [k, c] of Object.entries(caps)) {
         if (SKIP.has(k)) continue;
         const row = document.createElement("div");
         row.className = "row";
         const label = document.createElement("label");
         label.textContent = k + " ";
         row.append(label);
         if (c && typeof c === "object" && !Array.isArray(c) && "max" in c) {
            const r = document.createElement("input");
            r.type = "range";
            r.min = c.min; r.max = c.max; r.step = c.step || (c.max - c.min > 20 ? 1 : (c.max - c.min) / 100);
            r.value = settings[k] ?? c.min;
            const out = document.createElement("span");
            out.className = "mono note";
            out.textContent = r.value;
            r.oninput = () => (out.textContent = r.value);
            r.onchange = () => apply(k, Number(r.value));
            label.append(r, out);
         } else if (Array.isArray(c) && c.every((x) => typeof x === "boolean")) {
            if (c.length < 2) continue;
            const cb = document.createElement("input");
            cb.type = "checkbox";
            cb.checked = !!settings[k];
            cb.onchange = () => apply(k, cb.checked);
            label.prepend(cb);
         } else if (Array.isArray(c) && c.length > 1 && c.every((x) => typeof x === "string")) {
            const s = document.createElement("select");
            fillSelect(s, c.map((x) => [x, x]), false);
            s.value = settings[k] ?? c[0];
            s.onchange = () => apply(k, s.value);
            label.append(s);
         } else continue;
         ctl.append(row);
      }
      for (const ev of ["ended", "mute", "unmute"]) t.addEventListener(ev, () => { log.warn(`${t.kind} "${t.label}": ${ev}`); if (ev === "ended") renderTracks(); });
      return card;
   }

   function renderTracks() {
      const box = $("md-tracks");
      box.textContent = "";
      const tracks = [...(cam?.getTracks().map((t) => [t, "camera/mic"]) ?? []), ...(screenStream?.getTracks().map((t) => [t, "screen"]) ?? [])].filter(([t]) => t.readyState === "live");
      if (!tracks.length) box.innerHTML = `<p class="note">No live track.</p>`;
      for (const [t, s] of tracks) box.append(trackCard(t, s));
   }

   const shot = (blob, how) => {
      const img = $("md-shot");
      img.src = URL.createObjectURL(blob);
      img.hidden = false;
      img.title = "click to download";
      img.onclick = () => download(blob, `photo-${Date.now()}.${blob.type.split("/")[1] || "png"}`);
      log.ok(`${how}: ${blob.type}, ${(blob.size / 1024).toFixed(0)} KB (click the image to download)`);
   };
   on("md-snap", log, async () => {
      const v = $("md-video");
      if (!v.videoWidth) throw new Error("Start the camera first");
      const c = document.createElement("canvas");
      c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext("2d").drawImage(v, 0, 0);
      shot(await new Promise((r) => c.toBlob(r, "image/png")), `canvas snapshot ${c.width}×${c.height}`);
   });
   on("md-photo", log, async () => {
      need(window.ImageCapture, "ImageCapture");
      const t = cam?.getVideoTracks()[0];
      if (!t) throw new Error("Start the camera first");
      const ic = new ImageCapture(t);
      try { log.data("getPhotoCapabilities() → " + json(plain(await ic.getPhotoCapabilities()))); } catch (e) { log.warn(errText(e)); }
      shot(await ic.takePhoto(), "ImageCapture.takePhoto()");
   });

   // recording
   const MIMES = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm;codecs=av1,opus", "video/webm;codecs=h264,opus", "video/webm", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4;codecs=hvc1", "video/mp4", "video/x-matroska;codecs=avc1", "audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/wav"];
   if (window.MediaRecorder) fillSelect($("md-mime"), [["", "(browser default)"], ...MIMES.filter((m) => MediaRecorder.isTypeSupported(m)).map((m) => [m, m])]);

   function recordStream() {
      const src = val("md-recsrc");
      if (src === "cam") { if (!cam) throw new Error("Start the camera / mic first"); return cam; }
      if (!screenStream) throw new Error("Start a screen capture first");
      if (src === "screen") return screenStream;
      // screen video + (screen audio and mic) mixed into one track
      mixCtx?.close();
      mixCtx = new AudioContext();
      const dest = mixCtx.createMediaStreamDestination();
      for (const s of [screenStream, cam]) if (s?.getAudioTracks().length) mixCtx.createMediaStreamSource(s).connect(dest);
      return new MediaStream([...screenStream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
   }
   on("md-rec", log, async () => {
      need(window.MediaRecorder, "MediaRecorder");
      const stream = recordStream();
      const opts = {};
      if (val("md-mime")) opts.mimeType = val("md-mime");
      if (val("md-bitrate")) opts.bitsPerSecond = num(val("md-bitrate")) * 1000;
      const chunks = [];
      let bytes = 0;
      const t0 = Date.now();
      recorder = new MediaRecorder(stream, opts);
      recorder.ondataavailable = (e) => { if (e.data.size) { chunks.push(e.data); bytes += e.data.size; } };
      recorder.onerror = (e) => log.err(e.error || "recorder error");
      recorder.onstop = () => {
         clearInterval(recTimer);
         const blob = new Blob(chunks, { type: recorder.mimeType });
         const v = $("md-playback");
         v.src = URL.createObjectURL(blob);
         v.hidden = false;
         const ext = recorder.mimeType.includes("mp4") ? "mp4" : recorder.mimeType.includes("ogg") ? "ogg" : "webm";
         log.ok(`Recorded ${((Date.now() - t0) / 1000).toFixed(1)} s, ${(blob.size / 1048576).toFixed(2)} MB, ${recorder.mimeType}`);
         download(blob, `recording-${Date.now()}.${ext}`);
      };
      recorder.start(1000);
      recTimer = setInterval(() => ($("md-recstat").textContent = `● ${((Date.now() - t0) / 1000).toFixed(0)} s · ${(bytes / 1048576).toFixed(2)} MB`), 500);
      log.info(`Recording with ${recorder.mimeType || "default format"}`);
   });
   on("md-recstop", log, () => {
      if (!recorder || recorder.state === "inactive") throw new Error("Not recording");
      recorder.stop();
      $("md-recstat").textContent = "";
   });
})();

/* =====================================================================
   Web Audio
   ===================================================================== */
const AUDIO_WORKLETS = `
class Tone extends AudioWorkletProcessor {
   static get parameterDescriptors() { return [{ name: "frequency", defaultValue: 440, minValue: 1, maxValue: 24000 }]; }
   constructor() { super(); this.phase = 0; }
   process(inputs, outputs, params) {
      const out = outputs[0], f = params.frequency;
      for (let i = 0; i < out[0].length; i++) {
         const s = Math.sin(this.phase) * 0.8 + 0.2 * Math.sin(this.phase * 3);
         this.phase += 2 * Math.PI * (f.length > 1 ? f[i] : f[0]) / sampleRate;
         for (const ch of out) ch[i] = s;
      }
      return true;
   }
}
class Detector extends AudioWorkletProcessor {
   constructor() {
      super();
      this.armed = false;
      this.port.onmessage = (e) => { this.armed = true; this.th = e.data.th; this.after = e.data.after; };
   }
   process(inputs) {
      const ch = inputs[0] && inputs[0][0];
      if (this.armed && ch) {
         for (let i = 0; i < ch.length; i++) {
            if (currentFrame + i >= this.after && Math.abs(ch[i]) > this.th) {
               this.armed = false;
               this.port.postMessage(currentFrame + i);
               break;
            }
         }
      }
      return true;
   }
}
registerProcessor("bench-tone", Tone);
registerProcessor("bench-detector", Detector);`;

(() => {
   const log = getLog("au");
   const AC = window.AudioContext || window.webkitAudioContext;
   let ctx = null, gain, pan, ana, src = null, mic = null, micStream = null, monitor = null, workletReady = null;
   const CH_NAMES = ["front left", "front right", "center", "LFE / subwoofer", "surround left", "surround right", "back left", "back right"];

   // logarithmic frequency slider 20 Hz – 20 kHz
   const freqEl = $("au-freq");
   freqEl.min = 0; freqEl.max = 1000; freqEl.step = 1;
   const toHz = (v) => 20 * Math.pow(1000, v / 1000);
   freqEl.value = (1000 * Math.log(440 / 20)) / Math.log(1000);
   const hz = () => toHz(Number(freqEl.value));

   function create() {
      need(AC, "AudioContext");
      if (ctx && ctx.state !== "closed") return ctx;
      const opts = { latencyHint: val("au-latency") };
      if (val("au-rate")) opts.sampleRate = num(val("au-rate"));
      ctx = new AC(opts);
      gain = ctx.createGain();
      gain.gain.value = Number($("au-gain").value);
      pan = ctx.createStereoPanner();
      pan.pan.value = Number($("au-pan").value);
      ana = ctx.createAnalyser();
      ana.fftSize = 4096;
      gain.connect(pan).connect(ctx.destination);
      pan.connect(ana);
      ctx.onstatechange = () => log.info(`state → ${ctx.state}`);
      workletReady = null;
      log.ok(`AudioContext created: ${ctx.sampleRate} Hz, latency hint ${opts.latencyHint}`);
      draw();
      return ctx;
   }
   const ready = async () => { create(); if (ctx.state === "suspended") await ctx.resume(); return ctx; };

   setInterval(() => {
      if (!ctx) return;
      kv($("au-info"), {
         state: ctx.state,
         "sample rate": `${ctx.sampleRate} Hz`,
         "base latency": ctx.baseLatency != null ? `${(ctx.baseLatency * 1000).toFixed(2)} ms` : "n/a",
         "output latency": ctx.outputLatency != null ? `${(ctx.outputLatency * 1000).toFixed(2)} ms` : "n/a",
         "current time": `${ctx.currentTime.toFixed(2)} s`,
         "output channels (max)": ctx.destination.maxChannelCount,
         "sink": ctx.sinkId === undefined ? "setSinkId not supported" : ctx.sinkId || "default",
         "render quantum": ctx.renderQuantumSize ?? 128,
      });
   }, 250);

   on("au-create", log, () => { if (ctx && ctx.state !== "closed") ctx.close(); ctx = null; return ready(); });
   on("au-resume", log, async () => { create(); await ctx.resume(); });
   on("au-suspend", log, async () => { if (ctx) await ctx.suspend(); });
   on("au-close", log, async () => { stop(); if (ctx) await ctx.close(); });

   on("au-sinks", log, async () => {
      await window.mdEnumerate();
      log.info(`${$("au-sink").options.length - 1} output device(s) listed (labels need a microphone permission in Chrome)`);
   });
   on("au-setsink", log, async () => {
      await ready();
      need(ctx.setSinkId, "AudioContext.setSinkId()");
      await ctx.setSinkId(val("au-sink"));
      log.ok(`Output switched to ${$("au-sink").selectedOptions[0].textContent}`);
   });

   function noiseBuffer(pink) {
      const len = ctx.sampleRate * 2;
      const b = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = b.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
         const w = Math.random() * 2 - 1;
         if (!pink) { d[i] = w; continue; }
         // Paul Kellet's pink noise filter
         b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
         b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
         d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
         b6 = w * 0.115926;
      }
      return b;
   }

   function stop() {
      try { src?.stop?.(); } catch { /* not started */ }
      src?.disconnect();
      src = null;
   }

   on("au-play", log, async () => {
      await ready();
      stop();
      const w = val("au-wave");
      if (w === "noise" || w === "pink") {
         src = ctx.createBufferSource();
         src.buffer = noiseBuffer(w === "pink");
         src.loop = true;
      } else {
         src = ctx.createOscillator();
         src.type = w === "sweep" ? "sine" : w;
         if (w === "sweep") {
            src.frequency.setValueAtTime(20, ctx.currentTime);
            src.frequency.exponentialRampToValueAtTime(20000, ctx.currentTime + 15);
            src.onended = () => log.info("sweep done");
            src.stop(ctx.currentTime + 15);
            log.info("Sweeping 20 Hz → 20 kHz over 15 s");
         } else src.frequency.value = hz();
      }
      src.connect(gain);
      src.start();
      log.ok(`Playing ${w}${src.frequency && w !== "sweep" ? ` at ${hz().toFixed(0)} Hz` : ""}`);
   });
   on("au-stop", log, stop);

   const updFreq = () => {
      $("au-freq-v").textContent = `${hz().toFixed(hz() < 100 ? 1 : 0)} Hz`;
      if (src?.frequency && ctx) src.frequency.setTargetAtTime(hz(), ctx.currentTime, 0.01);
      if (src?.parameters) src.parameters.get("frequency").setTargetAtTime(hz(), ctx.currentTime, 0.01);
   };
   freqEl.addEventListener("input", updFreq);
   updFreq();
   $("au-gain").addEventListener("input", (e) => {
      $("au-gain-v").textContent = `${Math.round(e.target.value * 100)}%`;
      if (gain) gain.gain.setTargetAtTime(Number(e.target.value), ctx.currentTime, 0.01);
   });
   $("au-pan").addEventListener("input", (e) => { if (pan) pan.pan.setTargetAtTime(Number(e.target.value), ctx.currentTime, 0.01); });

   on("au-channels", log, async () => {
      await ready();
      const n = ctx.destination.maxChannelCount;
      ctx.destination.channelCount = n;
      ctx.destination.channelCountMode = "explicit";
      ctx.destination.channelInterpretation = "discrete";
      const merger = ctx.createChannelMerger(n);
      merger.connect(ctx.destination);
      const t0 = ctx.currentTime + 0.1;
      for (let i = 0; i < n; i++) {
         const o = ctx.createOscillator();
         const g = ctx.createGain();
         o.frequency.value = 440 * Math.pow(2, i / 4);
         g.gain.setValueAtTime(0, t0 + i * 0.8);
         g.gain.linearRampToValueAtTime(Number($("au-gain").value) || 0.15, t0 + i * 0.8 + 0.02);
         g.gain.setValueAtTime(Number($("au-gain").value) || 0.15, t0 + i * 0.8 + 0.5);
         g.gain.linearRampToValueAtTime(0, t0 + i * 0.8 + 0.55);
         o.connect(g).connect(merger, 0, i);
         o.start(t0 + i * 0.8);
         o.stop(t0 + i * 0.8 + 0.6);
         setTimeout(() => log.info(`channel ${i + 1}/${n}${n <= 8 ? ` (${n === 1 ? "mono" : CH_NAMES[i]})` : ""}`), (i * 0.8 + 0.1) * 1000);
      }
      setTimeout(() => { merger.disconnect(); ctx.destination.channelCount = Math.min(2, n); ctx.destination.channelInterpretation = "speakers"; }, (n * 0.8 + 0.5) * 1000);
   });

   async function loadWorklets() {
      need(ctx.audioWorklet, "AudioWorklet");
      if (!workletReady) {
         const url = URL.createObjectURL(new Blob([AUDIO_WORKLETS], { type: "text/javascript" }));
         workletReady = ctx.audioWorklet.addModule(url);
      }
      await workletReady;
   }
   on("au-worklet", log, async () => {
      await ready();
      await loadWorklets();
      stop();
      src = new AudioWorkletNode(ctx, "bench-tone", { outputChannelCount: [2] });
      src.parameters.get("frequency").value = hz();
      src.connect(gain);
      log.ok(`AudioWorklet tone running on the audio thread at ${hz().toFixed(0)} Hz (frequency slider is live)`);
   });

   // round-trip latency: play a click, wait for the microphone to hear it
   on("au-latencytest", log, async () => {
      await ready();
      await loadWorklets();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const input = ctx.createMediaStreamSource(stream);
      const det = new AudioWorkletNode(ctx, "bench-detector");
      const sink = ctx.createGain();
      sink.gain.value = 0;
      input.connect(det).connect(sink).connect(ctx.destination);
      const click = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.004), ctx.sampleRate);
      click.getChannelData(0).forEach((_, i, a) => (a[i] = i % 8 < 4 ? 0.9 : -0.9));
      const results = [];
      log.info("Playing 5 clicks, keep the microphone near the speaker and the volume up…");
      await sleep(400);
      for (let k = 0; k < 5; k++) {
         const at = ctx.currentTime + 0.25;
         const heard = new Promise((res) => { det.port.onmessage = (e) => res(e.data); setTimeout(() => res(null), 1500); });
         det.port.postMessage({ th: 0.25, after: Math.round(at * ctx.sampleRate) });
         const s = ctx.createBufferSource();
         s.buffer = click;
         s.connect(ctx.destination);
         s.start(at);
         const frame = await heard;
         if (frame == null) log.warn(`click ${k + 1}: not heard`);
         else {
            const ms = (frame / ctx.sampleRate - at) * 1000;
            results.push(ms);
            log.data(`click ${k + 1}: ${ms.toFixed(1)} ms`);
         }
         await sleep(300);
      }
      stream.getTracks().forEach((t) => t.stop());
      input.disconnect();
      det.disconnect();
      if (results.length) {
         results.sort((a, b) => a - b);
         log.ok(`Round-trip latency (output + input) median ${results[results.length >> 1].toFixed(1)} ms, min ${results[0].toFixed(1)} ms`);
      } else log.err("No click detected: raise the volume or move the mic closer");
   });

   on("au-mic", log, async () => {
      await ready();
      micStream?.getTracks().forEach((t) => t.stop());
      micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      mic = ctx.createMediaStreamSource(micStream);
      mic.connect(ana);
      monitor = ctx.createGain();
      monitor.gain.value = checked("au-monitor") ? 1 : 0;
      mic.connect(monitor).connect(ctx.destination);
      const s = micStream.getAudioTracks()[0].getSettings();
      log.ok(`Microphone "${micStream.getAudioTracks()[0].label}" connected (${s.sampleRate ?? "?"} Hz, ${s.channelCount ?? "?"} ch, processing off)`);
   });
   on("au-micoff", log, () => {
      micStream?.getTracks().forEach((t) => t.stop());
      mic?.disconnect();
      monitor?.disconnect();
      mic = micStream = monitor = null;
      log.info("Microphone disconnected");
   });
   $("au-monitor").addEventListener("change", (e) => { if (monitor) monitor.gain.value = e.target.checked ? 1 : 0; });

   function draw() {
      const c = $("au-canvas"), g = c.getContext("2d");
      const time = new Float32Array(ana.fftSize), freq = new Float32Array(ana.frequencyBinCount);
      const myCtx = ctx;
      const frame = () => {
         if (ctx !== myCtx || ctx.state === "closed") return;
         const w = (c.width = c.clientWidth * devicePixelRatio), h = (c.height = c.clientHeight * devicePixelRatio);
         g.fillStyle = "#0c0d0e";
         g.fillRect(0, 0, w, h);
         g.lineWidth = 1.5 * devicePixelRatio;
         g.strokeStyle = "#26A69A";
         g.beginPath();
         ana.getFloatTimeDomainData(time);
         let peak = 0;
         for (const v of time) peak = Math.max(peak, Math.abs(v));
         if (val("au-view") === "wave") {
            // start at a rising zero crossing so periodic signals stand still
            let start = 0;
            for (let i = 1; i < time.length / 2; i++) if (time[i - 1] < 0 && time[i] >= 0) { start = i; break; }
            const n = time.length / 2;
            for (let i = 0; i < n; i++) {
               const x = (i / n) * w, y = h / 2 - time[start + i] * (h / 2) * 0.95;
               i ? g.lineTo(x, y) : g.moveTo(x, y);
            }
         } else {
            ana.getFloatFrequencyData(freq);
            const ny = ctx.sampleRate / 2;
            for (let i = 1; i < freq.length; i++) {
               const f = (i / freq.length) * ny;
               const x = (Math.log(f / 20) / Math.log(ny / 20)) * w;
               const y = h - ((freq[i] + 120) / 120) * h;
               i > 1 ? g.lineTo(x, y) : g.moveTo(x, y);
            }
            g.fillStyle = "#777";
            g.font = `${10 * devicePixelRatio}px monospace`;
            for (const f of [50, 100, 500, 1000, 5000, 10000]) g.fillText(f >= 1000 ? f / 1000 + "k" : f, (Math.log(f / 20) / Math.log(ny / 20)) * w, h - 4);
         }
         g.stroke();
         $("au-peak").textContent = `peak ${peak > 0 ? (20 * Math.log10(peak)).toFixed(1) : "-∞"} dBFS`;
         requestAnimationFrame(frame);
      };
      frame();
   }
})();
