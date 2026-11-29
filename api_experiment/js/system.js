// Generic sensors, Gamepad, Async Clipboard and other system APIs
"use strict";

/* =====================================================================
   Sensors
   ===================================================================== */
(() => {
   const log = getLog("sn");
   const SENSORS = [
      ["Accelerometer", "m/s² incl. gravity", (s) => [s.x, s.y, s.z], ["accelerometer"]],
      ["LinearAccelerationSensor", "m/s² without gravity", (s) => [s.x, s.y, s.z], ["accelerometer"]],
      ["GravitySensor", "m/s²", (s) => [s.x, s.y, s.z], ["accelerometer"]],
      ["Gyroscope", "rad/s", (s) => [s.x, s.y, s.z], ["gyroscope"]],
      ["Magnetometer", "µT", (s) => [s.x, s.y, s.z], ["magnetometer"]],
      ["AbsoluteOrientationSensor", "quaternion", (s) => s.quaternion || [], ["accelerometer", "gyroscope", "magnetometer"]],
      ["RelativeOrientationSensor", "quaternion", (s) => s.quaternion || [], ["accelerometer", "gyroscope"]],
      ["AmbientLightSensor", "lux", (s) => [s.illuminance], ["ambient-light-sensor"]],
   ];
   const running = {};
   const grid = $("sn-grid");

   for (const [name, unit, read, perms] of SENSORS) {
      const card = document.createElement("div");
      card.className = "card";
      const ok = name in window;
      card.innerHTML = `<h4><span class="dot ${ok ? "yes" : "no"}"></span>${name}</h4>
         <div class="note">${unit}${ok ? "" : " · not exposed by this browser"}</div>
         <div class="row"><button class="small">Start</button><button class="small secondary">Stop</button></div>
         <pre class="out">—</pre><canvas class="spark"></canvas>`;
      const [startB, stopB] = card.querySelectorAll("button");
      const out = card.querySelector("pre");
      const spark = new Spark(card.querySelector("canvas"), name.includes("Orientation") ? 4 : name === "AmbientLightSensor" ? 1 : 3);
      startB.disabled = !ok;
      const start = async () => {
         need(window[name], name);
         running[name]?.stop();
         if (navigator.permissions) {
            for (const p of perms) {
               try {
                  const st = await navigator.permissions.query({ name: p });
                  if (st.state === "denied") log.warn(`${name}: permission "${p}" is denied`);
               } catch { /* permission name unknown here */ }
            }
         }
         const opts = { frequency: num(val("sn-freq")) };
         if (name !== "AmbientLightSensor") opts.referenceFrame = val("sn-frame");
         const s = new window[name](opts);
         let n = 0, t0 = performance.now();
         s.onreading = () => {
            const v = read(s);
            n++;
            const rate = (n / ((performance.now() - t0) / 1000)).toFixed(1);
            out.textContent = v.map((x, i) => `${"xyzw"[i] ?? i}: ${x?.toFixed?.(4) ?? x}`).join("  ") + `\n${rate} readings/s`;
            spark.push(v);
            if (name.includes("Orientation") && s.populateMatrix) {
               // also show Euler angles for readability
               const [x, y, z, w] = v;
               const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y));
               const pitch = Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x))));
               const yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
               out.textContent += `\nroll ${(roll * 57.3).toFixed(1)}° pitch ${(pitch * 57.3).toFixed(1)}° yaw ${(yaw * 57.3).toFixed(1)}°`;
            }
         };
         s.onerror = (e) => log.err(`${name}: ${errText(e.error)}`);
         s.onactivate = () => log.ok(`${name} active`);
         s.start();
         running[name] = s;
      };
      on(startB, log, start);
      on(stopB, log, () => { running[name]?.stop(); delete running[name]; log.info(`${name} stopped`); });
      card._start = start;
      grid.append(card);
   }
   on("sn-startall", log, async () => {
      for (const c of grid.children) if (!c.querySelector("button").disabled) await c._start().catch((e) => log.err(e));
   });
   on("sn-stopall", log, () => { for (const k in running) { running[k].stop(); delete running[k]; } log.info("All sensors stopped"); });

   const mSpark = new Spark($("sn-motion-spark"), 3), oSpark = new Spark($("sn-orient-spark"), 3);
   const f = (x) => (x == null ? "—" : x.toFixed(3));
   function onMotion(e) {
      const a = e.acceleration || {}, g = e.accelerationIncludingGravity || {}, r = e.rotationRate || {};
      $("sn-motion").textContent = `acceleration       x ${f(a.x)} y ${f(a.y)} z ${f(a.z)}\nincluding gravity  x ${f(g.x)} y ${f(g.y)} z ${f(g.z)}\nrotation rate °/s  α ${f(r.alpha)} β ${f(r.beta)} γ ${f(r.gamma)}\ninterval ${e.interval} ms`;
      mSpark.push([g.x, g.y, g.z]);
   }
   function onOrient(e) {
      $("sn-orient").textContent = `alpha (compass) ${f(e.alpha)}\nbeta (front/back) ${f(e.beta)}\ngamma (left/right) ${f(e.gamma)}\nabsolute ${e.absolute}${e.webkitCompassHeading != null ? `\ncompass heading ${f(e.webkitCompassHeading)}` : ""}`;
      oSpark.push([e.alpha, e.beta, e.gamma]);
   }
   on("sn-legacy", log, async () => {
      need(window.DeviceMotionEvent, "DeviceMotionEvent");
      // iOS 13+ asks for permission from a click
      if (typeof DeviceMotionEvent.requestPermission === "function") log.info(`DeviceMotionEvent.requestPermission() → ${await DeviceMotionEvent.requestPermission()}`);
      if (typeof DeviceOrientationEvent?.requestPermission === "function") log.info(`DeviceOrientationEvent.requestPermission() → ${await DeviceOrientationEvent.requestPermission()}`);
      addEventListener("devicemotion", onMotion);
      addEventListener("deviceorientation", onOrient);
      if ("ondeviceorientationabsolute" in window) addEventListener("deviceorientationabsolute", (e) => { if (!$("sn-orient").textContent.includes("absolute true")) onOrient(e); });
      log.ok("Listening (no events = no sensor on this device)");
   });
   on("sn-legacy-stop", log, () => {
      removeEventListener("devicemotion", onMotion);
      removeEventListener("deviceorientation", onOrient);
      log.info("Stopped");
   });
})();

/* =====================================================================
   Gamepad
   ===================================================================== */
(() => {
   const log = getLog("gp");
   const STD = ["A / ✕", "B / ○", "X / □", "Y / △", "LB", "RB", "LT", "RT", "Back", "Start", "L3", "R3", "↑", "↓", "←", "→", "Home", "Touch"];
   const views = {};
   let loop = false;

   function build(gp) {
      const card = document.createElement("div");
      card.className = "card";
      card.style.marginBottom = "10px";
      card.innerHTML = `<h4></h4><div class="note mono info"></div>
         <div class="row">
            <button class="small" data-a="dual">Rumble (dual-rumble)</button>
            <button class="small secondary" data-a="trigger">Trigger rumble</button>
            <button class="small secondary" data-a="reset">Stop rumble</button>
         </div>
         <div class="pad-buttons"></div><div class="pad-axes"></div>`;
      card.querySelector("h4").textContent = `#${gp.index}: ${gp.id}`;
      const btns = card.querySelector(".pad-buttons");
      const axes = card.querySelector(".pad-axes");
      const bEls = gp.buttons.map((_, i) => {
         const b = document.createElement("div");
         b.className = "pad-btn";
         b.title = `button ${i}`;
         b.innerHTML = `<div class="fill"></div><span></span>`;
         b.querySelector("span").textContent = gp.mapping === "standard" && STD[i] ? STD[i] : i;
         btns.append(b);
         return b;
      });
      // pairs of axes as sticks, plus a bar per axis with the raw value
      const sticks = [];
      for (let i = 0; i + 1 < gp.axes.length; i += 2) {
         const s = document.createElement("div");
         s.className = "stick";
         s.title = `axes ${i} & ${i + 1}`;
         s.innerHTML = `<div class="knob"></div>`;
         axes.append(s);
         sticks.push(s.firstChild);
      }
      const bars = gp.axes.map((_, i) => {
         const wrap = document.createElement("div");
         wrap.innerHTML = `<div class="note mono"></div><div class="axis-bar"><div class="fill"></div></div>`;
         axes.append(wrap);
         return wrap;
      });
      const q = (a) => card.querySelector(`[data-a="${a}"]`);
      const act = () => navigator.getGamepads()[gp.index]?.vibrationActuator;
      const fx = (type) => async () => {
         const a = act();
         if (!a) {
            const h = navigator.getGamepads()[gp.index]?.hapticActuators?.[0];
            if (h?.pulse) { await h.pulse(Number($("gp-strong").value), num(val("gp-dur"))); log.ok("hapticActuators[0].pulse()"); return; }
            throw new Error("This gamepad exposes no vibration actuator");
         }
         if (a.effects && !a.effects.includes(type)) log.warn(`effects supported: ${a.effects.join(", ")}`);
         const r = await a.playEffect(type, {
            duration: num(val("gp-dur")),
            strongMagnitude: Number($("gp-strong").value),
            weakMagnitude: Number($("gp-weak").value),
            leftTrigger: Number($("gp-lt").value),
            rightTrigger: Number($("gp-rt").value),
         });
         log.info(`playEffect("${type}") → ${r}`);
      };
      on(q("dual"), log, fx("dual-rumble"));
      on(q("trigger"), log, fx("trigger-rumble"));
      on(q("reset"), log, async () => { const a = act(); if (a?.reset) log.info(`reset() → ${await a.reset()}`); });
      if ($("gp-list").querySelector("p")) $("gp-list").textContent = "";
      $("gp-list").append(card);
      return { card, bEls, sticks, bars, info: card.querySelector(".info") };
   }

   function frame() {
      const pads = navigator.getGamepads ? [...navigator.getGamepads()] : [];
      let any = false;
      for (const gp of pads) {
         if (!gp) continue;
         any = true;
         const v = (views[gp.index] ||= build(gp));
         v.info.textContent = `mapping: ${gp.mapping || "(none)"} · ${gp.buttons.length} buttons · ${gp.axes.length} axes · timestamp ${gp.timestamp.toFixed(0)} · vibration ${gp.vibrationActuator ? (gp.vibrationActuator.effects?.join(", ") || "yes") : "no"}`;
         gp.buttons.forEach((b, i) => {
            const el = v.bEls[i];
            if (!el) return;
            el.firstChild.style.height = b.value * 100 + "%";
            el.classList.toggle("pressed", b.pressed);
            el.title = `button ${i}: ${b.value.toFixed(3)}${b.touched ? " touched" : ""}`;
         });
         v.sticks.forEach((k, j) => {
            k.style.left = 38 + (gp.axes[j * 2] || 0) * 38 + "px";
            k.style.top = 38 + (gp.axes[j * 2 + 1] || 0) * 38 + "px";
         });
         gp.axes.forEach((a, i) => {
            const bar = v.bars[i];
            if (!bar) return;
            bar.firstChild.textContent = `axis ${i}: ${a.toFixed(3)}`;
            const fill = bar.querySelector(".fill");
            fill.style.left = (a < 0 ? 50 + a * 50 : 50) + "%";
            fill.style.width = Math.abs(a) * 50 + "%";
         });
      }
      if (any) requestAnimationFrame(frame);
      else loop = false;
   }
   const startLoop = () => { if (!loop) { loop = true; requestAnimationFrame(frame); } };

   addEventListener("gamepadconnected", (e) => { log.ok(`connected #${e.gamepad.index}: ${e.gamepad.id} (mapping ${e.gamepad.mapping || "none"})`); startLoop(); });
   addEventListener("gamepaddisconnected", (e) => {
      log.warn(`disconnected #${e.gamepad.index}: ${e.gamepad.id}`);
      views[e.gamepad.index]?.card.remove();
      delete views[e.gamepad.index];
   });
   // pads that were connected before the page loaded show up after a button press
   if (navigator.getGamepads) setInterval(() => { if (!loop && [...navigator.getGamepads()].some(Boolean)) startLoop(); }, 1000);
})();

/* =====================================================================
   Async Clipboard
   ===================================================================== */
(() => {
   const log = getLog("cb");
   const cb = navigator.clipboard;
   const items = $("cb-items");

   async function showBlob(type, blob, where) {
      const card = document.createElement("div");
      card.className = "card";
      card.style.marginTop = "8px";
      const h = document.createElement("h4");
      h.textContent = `${where}: ${type} (${blob.size} B)`;
      card.append(h);
      if (type.startsWith("image/")) {
         const img = document.createElement("img");
         img.className = "preview";
         img.src = URL.createObjectURL(blob);
         card.append(img);
      } else {
         const pre = document.createElement("pre");
         pre.className = "out";
         const bytes = new Uint8Array(await blob.arrayBuffer());
         pre.textContent = looksText(bytes, type) ? new TextDecoder().decode(bytes).slice(0, 20000) : hexdump(bytes, 2048);
         card.append(pre);
      }
      items.append(card);
   }

   on("cb-writetext", log, async () => {
      need(cb?.writeText, "clipboard.writeText()");
      await cb.writeText($("cb-text").value);
      log.ok(`writeText: ${$("cb-text").value.length} characters`);
   });
   on("cb-readtext", log, async () => {
      need(cb?.readText, "clipboard.readText()");
      const t = await cb.readText();
      $("cb-text").value = t;
      log.ok(`readText: ${t.length} characters`);
   });
   on("cb-read", log, async () => {
      need(cb?.read, "clipboard.read()");
      const list = await cb.read({ unsanitized: ["text/html"] }).catch(() => cb.read());
      items.textContent = "";
      log.ok(`read(): ${list.length} item(s), types: ${list.map((i) => i.types.join(", ")).join(" | ")}`);
      for (const [n, it] of list.entries()) {
         if (it.presentationStyle) log.info(`item ${n} presentationStyle: ${it.presentationStyle}`);
         for (const t of it.types) await showBlob(t, await it.getType(t), `item ${n}`);
      }
   });
   on("cb-writehtml", log, async () => {
      need(window.ClipboardItem && cb?.write, "ClipboardItem / clipboard.write()");
      const text = $("cb-text").value;
      const html = `<p style="color:#26A69A"><b>Rich text</b> from the <i>API test bench</i>:</p><blockquote>${text.replace(/[<&]/g, (c) => ({ "<": "&lt;", "&": "&amp;" }[c]))}</blockquote>`;
      await cb.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]);
      log.ok("Wrote text/html + text/plain, paste into a word processor or an email to see the formatting");
   });
   on("cb-writeimg", log, async () => {
      need(window.ClipboardItem && cb?.write, "ClipboardItem / clipboard.write()");
      const c = document.createElement("canvas");
      c.width = 400; c.height = 200;
      const g = c.getContext("2d");
      const grad = g.createLinearGradient(0, 0, 400, 200);
      grad.addColorStop(0, "#26A69A");
      grad.addColorStop(1, "#EE6F73");
      g.fillStyle = grad;
      g.fillRect(0, 0, 400, 200);
      g.fillStyle = "#fff";
      g.font = "bold 26px sans-serif";
      g.fillText("Clipboard image test", 70, 95);
      g.font = "16px monospace";
      g.fillText(new Date().toLocaleString(), 70, 130);
      // passing a promise keeps the user activation for Safari
      const blob = new Promise((r) => c.toBlob(r, "image/png"));
      await cb.write([new ClipboardItem({ "image/png": blob })]);
      log.ok("Wrote a 400×200 PNG, paste it into an image editor or a chat");
   });
   on("cb-writecustom", log, async () => {
      need(window.ClipboardItem && cb?.write, "ClipboardItem / clipboard.write()");
      const data = JSON.stringify({ app: "api-test-bench", at: Date.now(), text: $("cb-text").value });
      await cb.write([new ClipboardItem({ "web application/x-bench+json": new Blob([data], { type: "web application/x-bench+json" }), "text/plain": new Blob([data], { type: "text/plain" }) })]);
      log.ok('Wrote a custom "web application/x-bench+json" format (+ text/plain). Read it back with read().');
   });
   on("cb-supports", log, () => {
      need(window.ClipboardItem?.supports, "ClipboardItem.supports()");
      const types = ["text/plain", "text/html", "image/png", "image/jpeg", "image/svg+xml", "image/webp", "text/uri-list", "application/json", "web text/custom"];
      log.data(types.map((t) => `${t}: ${ClipboardItem.supports(t)}`).join("\n"));
   });

   const paste = $("cb-paste");
   paste.addEventListener("paste", async (e) => {
      e.preventDefault();
      const dt = e.clipboardData;
      items.textContent = "";
      log.ok(`paste event: types [${[...dt.types].join(", ")}], ${dt.files.length} file(s)`);
      for (const t of dt.types) if (t !== "Files") await showBlob(t, new Blob([dt.getData(t)], { type: t }), "paste");
      for (const f of dt.files) await showBlob(f.type || "file", f, `pasted file "${f.name}"`);
   });
   for (const ev of ["copy", "cut"]) document.addEventListener(ev, () => log.info(`${ev} event on the page`));
   cb?.addEventListener?.("clipboardchange", (e) => log.info(`clipboardchange event: [${e.types?.join(", ") ?? "?"}]`));
})();

/* =====================================================================
   Other system APIs
   ===================================================================== */
(() => {
   const log = getLog("misc");
   const grid = $("misc-grid");

   // card(title, featureKey, controlsHTML, {buttonLabel: handler(out, card)})
   function card(title, key, controls, actions) {
      const c = document.createElement("div");
      c.className = "card";
      const s = supportState(key);
      c.innerHTML = `<h4><span class="dot ${s}"></span></h4><div class="row ctl">${controls}</div><div class="row btns"></div><pre class="out">—</pre>`;
      c.querySelector("h4").append(title);
      const out = c.querySelector("pre");
      for (const [label, fn] of Object.entries(actions)) {
         const b = document.createElement("button");
         b.className = "small";
         b.textContent = label;
         on(b, log, async () => {
            try { await fn(out, c); }
            catch (e) { out.textContent = errText(e); throw e; }
         });
         c.querySelector(".btns").append(b);
      }
      grid.append(c);
      return c;
   }
   const q = (c, sel) => c.querySelector(sel);
   window.miscCard = card;

   let watchId = null;
   const geoText = (p) => {
      const c = p.coords;
      return `lat ${c.latitude.toFixed(6)}, lon ${c.longitude.toFixed(6)} ± ${c.accuracy.toFixed(0)} m\naltitude ${c.altitude?.toFixed(1) ?? "—"} m ± ${c.altitudeAccuracy?.toFixed(0) ?? "—"}\nheading ${c.heading?.toFixed(0) ?? "—"}° speed ${c.speed?.toFixed(2) ?? "—"} m/s\nat ${new Date(p.timestamp).toLocaleTimeString()}`;
   };
   card("Geolocation", "geo", `<label><input type="checkbox" class="hi" checked> high accuracy</label>`, {
      "getCurrentPosition": (out, c) => new Promise((res, rej) => {
         need(navigator.geolocation, "Geolocation");
         out.textContent = "locating…";
         navigator.geolocation.getCurrentPosition((p) => { out.textContent = geoText(p); res(); }, (e) => rej(new Error(`${e.message} (code ${e.code})`)), { enableHighAccuracy: q(c, ".hi").checked, timeout: 20000, maximumAge: 0 });
      }),
      "watchPosition": (out, c) => {
         need(navigator.geolocation, "Geolocation");
         if (watchId != null) navigator.geolocation.clearWatch(watchId);
         watchId = navigator.geolocation.watchPosition((p) => (out.textContent = geoText(p)), (e) => (out.textContent = e.message), { enableHighAccuracy: q(c, ".hi").checked });
         out.textContent = "watching…";
      },
      "clearWatch": (out) => { if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null; out.textContent = "stopped"; },
   });

   card("Vibration", "vibrate", `<input class="grow pat" value="200,100,200,100,600">`, {
      "vibrate(pattern)": (out, c) => { need(navigator.vibrate, "navigator.vibrate"); out.textContent = `vibrate → ${navigator.vibrate(q(c, ".pat").value.split(/[\s,]+/).map(Number))}`; },
      "SOS": (out) => { need(navigator.vibrate, "navigator.vibrate"); out.textContent = `vibrate → ${navigator.vibrate([100, 100, 100, 100, 100, 300, 300, 100, 300, 100, 300, 300, 100, 100, 100, 100, 100])}`; },
      "stop": (out) => { navigator.vibrate?.(0); out.textContent = "stopped"; },
   });

   let lock = null;
   card("Screen Wake Lock", "wakelock", "", {
      "request('screen')": async (out) => {
         need(navigator.wakeLock, "navigator.wakeLock");
         lock = await navigator.wakeLock.request("screen");
         out.textContent = `active, released=${lock.released}. The screen stays on while this tab is visible.`;
         lock.onrelease = () => (out.textContent = "released (tab hidden or release() called)");
      },
      "release()": async () => { await lock?.release(); lock = null; },
   });

   card("Battery Status", "battery", "", {
      "getBattery()": async (out) => {
         need(navigator.getBattery, "navigator.getBattery");
         const b = await navigator.getBattery();
         const show = () => (out.textContent = `level ${(b.level * 100).toFixed(0)}% · ${b.charging ? "charging" : "discharging"}\ncharging time ${b.chargingTime === Infinity ? "∞" : b.chargingTime + " s"}\ndischarging time ${b.dischargingTime === Infinity ? "∞" : (b.dischargingTime / 3600).toFixed(1) + " h"}\n(updates live)`);
         for (const ev of ["levelchange", "chargingchange", "chargingtimechange", "dischargingtimechange"]) b.addEventListener(ev, show);
         show();
      },
   });

   card("Network Information", "netinfo", "", {
      "navigator.connection": (out) => {
         const c = navigator.connection;
         need(c, "navigator.connection");
         const show = () => (out.textContent = `effectiveType ${c.effectiveType} · type ${c.type ?? "?"}\ndownlink ${c.downlink} Mb/s (max ${c.downlinkMax ?? "?"}) · rtt ${c.rtt} ms\nsaveData ${c.saveData} · online ${navigator.onLine}`);
         c.onchange = show;
         show();
      },
   });

   card("Notifications", "notif", `<input class="grow ntext" value="Hello from the API test bench">`, {
      "requestPermission()": async (out) => { need(window.Notification, "Notification"); out.textContent = `permission: ${await Notification.requestPermission()}`; },
      "new Notification()": async (out, c) => {
         need(window.Notification, "Notification");
         if (Notification.permission !== "granted") throw new Error(`permission is "${Notification.permission}"`);
         const opts = { body: q(c, ".ntext").value, icon: "/icon-192.png", tag: "bench", requireInteraction: false };
         try {
            const n = new Notification("API test bench", opts);
            n.onclick = () => { focus(); n.close(); };
            out.textContent = "shown";
         } catch {
            // Android Chrome only allows notifications through a service worker
            const reg = await navigator.serviceWorker?.getRegistration();
            if (!reg) throw new Error("This browser only shows notifications from a service worker, and this page has none");
            await reg.showNotification("API test bench", opts);
            out.textContent = "shown via service worker";
         }
      },
   });

   let idleCtrl = null;
   card("Idle Detection", "idle", `<label>threshold s <input class="num thr" value="60"></label>`, {
      "start": async (out, c) => {
         need(window.IdleDetector, "IdleDetector");
         out.textContent = `permission: ${await IdleDetector.requestPermission()}`;
         idleCtrl?.abort();
         idleCtrl = new AbortController();
         const d = new IdleDetector();
         d.onchange = () => { out.textContent = `user: ${d.userState} · screen: ${d.screenState} (${new Date().toLocaleTimeString()})`; log.info(`idle: user ${d.userState}, screen ${d.screenState}`); };
         await d.start({ threshold: Math.max(60, num(q(c, ".thr").value)) * 1000, signal: idleCtrl.signal });
         out.textContent += "\nwatching (minimum threshold is 60 s)";
      },
      "stop": (out) => { idleCtrl?.abort(); out.textContent = "stopped"; },
   });

   card("Window Management (screens)", "screens", "", {
      "getScreenDetails()": async (out) => {
         need(window.getScreenDetails, "getScreenDetails()");
         const d = await getScreenDetails();
         const show = () => (out.textContent = d.screens.map((s, i) => `${i}: "${s.label}" ${s.width}×${s.height} at (${s.left},${s.top}) ×${s.devicePixelRatio}${s.isPrimary ? " primary" : ""}${s.isInternal ? " internal" : ""}${s === d.currentScreen ? " ← this window" : ""}`).join("\n"));
         d.onscreenschange = show;
         d.oncurrentscreenchange = show;
         show();
      },
      "fullscreen on other screen": async () => {
         need(window.getScreenDetails, "getScreenDetails()");
         const d = await getScreenDetails();
         const other = d.screens.find((s) => s !== d.currentScreen) || d.currentScreen;
         await document.documentElement.requestFullscreen({ screen: other });
      },
   });

   card("Local Font Access", "fonts", "", {
      "queryLocalFonts()": async (out) => {
         need(window.queryLocalFonts, "queryLocalFonts()");
         const fonts = await queryLocalFonts();
         const fam = [...new Set(fonts.map((f) => f.family))];
         out.textContent = `${fonts.length} faces in ${fam.length} families:\n${fam.join(", ")}`;
      },
   });

   card("EyeDropper", "eyedropper", "", {
      "open()": async (out, c) => {
         need(window.EyeDropper, "EyeDropper");
         const r = await new EyeDropper().open();
         out.textContent = `picked ${r.sRGBHex}`;
         out.style.borderLeft = `24px solid ${r.sRGBHex}`;
      },
   });

   card("Web Share", "share", "", {
      "share text + url": async (out) => {
         need(navigator.share, "navigator.share");
         const data = { title: "Browser API test bench", text: "Test the system APIs of your browser", url: location.href };
         out.textContent = `canShare: ${navigator.canShare?.(data)}`;
         await navigator.share(data);
         out.textContent += "\nshared";
      },
      "share a file": async (out) => {
         need(navigator.share, "navigator.share");
         const file = new File([`Shared by the API test bench at ${new Date().toISOString()}\n`], "bench.txt", { type: "text/plain" });
         if (!navigator.canShare?.({ files: [file] })) throw new Error("File sharing is not supported here");
         await navigator.share({ files: [file], title: "bench.txt" });
         out.textContent = "file shared";
      },
   });

   card("Contact Picker", "contacts", "", {
      "select()": async (out) => {
         need(navigator.contacts, "navigator.contacts");
         const props = await navigator.contacts.getProperties();
         const r = await navigator.contacts.select(props, { multiple: true });
         out.textContent = `properties: ${props.join(", ")}\n` + json(r);
      },
   });

   card("Keyboard Map & Lock", "keyboard", "", {
      "getLayoutMap()": async (out) => {
         need(navigator.keyboard?.getLayoutMap, "keyboard.getLayoutMap()");
         const m = await navigator.keyboard.getLayoutMap();
         out.textContent = `${m.size} keys. ` + ["KeyQ", "KeyW", "KeyY", "KeyZ", "KeyA", "KeyM", "Semicolon", "BracketLeft", "Digit2", "Backquote", "IntlBackslash"].map((k) => `${k}→${m.get(k) ?? "?"}`).join("  ");
      },
      "lock() in fullscreen": async (out) => {
         need(navigator.keyboard?.lock, "keyboard.lock()");
         await document.documentElement.requestFullscreen();
         await navigator.keyboard.lock();
         out.textContent = "Keyboard locked: Esc, Alt+Tab, Ctrl+W… reach the page. Hold Esc to leave.";
         const k = (e) => { out.textContent = `key: ${e.code} (${e.key})`; e.preventDefault(); };
         addEventListener("keydown", k);
         document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) { navigator.keyboard.unlock(); removeEventListener("keydown", k); } }, { once: true });
      },
   });

   let pressure = null;
   card("Compute Pressure", "pressure", "", {
      "observe('cpu')": async (out) => {
         need(window.PressureObserver, "PressureObserver");
         out.textContent = `known sources: ${PressureObserver.knownSources?.join(", ")}`;
         pressure?.disconnect();
         pressure = new PressureObserver((recs) => { const r = recs.at(-1); out.textContent = `${r.source}: ${r.state} (${new Date(r.time + performance.timeOrigin).toLocaleTimeString()})${r.ownContributionEstimate != null ? ` own ${r.ownContributionEstimate}` : ""}`; });
         await pressure.observe("cpu", { sampleInterval: 1000 });
      },
      "disconnect": (out) => { pressure?.disconnect(); out.textContent = "stopped"; },
   });

   card("WebGPU adapter", "webgpu", "", {
      "requestAdapter()": async (out) => {
         need(navigator.gpu, "navigator.gpu");
         const lines = [];
         for (const pref of ["high-performance", "low-power"]) {
            const a = await navigator.gpu.requestAdapter({ powerPreference: pref });
            if (!a) { lines.push(`${pref}: no adapter`); continue; }
            const i = a.info || (await a.requestAdapterInfo?.()) || {};
            lines.push(`${pref}: ${i.vendor} ${i.architecture} ${i.device} ${i.description}${a.isFallbackAdapter ? " (fallback)" : ""}`);
            lines.push(`  features: ${[...a.features].join(", ")}`);
            lines.push(`  maxBufferSize ${(a.limits.maxBufferSize / 1048576).toFixed(0)} MB, maxTextureDimension2D ${a.limits.maxTextureDimension2D}, maxComputeWorkgroupSizeX ${a.limits.maxComputeWorkgroupSizeX}`);
         }
         out.textContent = lines.join("\n") + `\npreferred canvas format: ${navigator.gpu.getPreferredCanvasFormat()}`;
      },
      "WebGL renderer": (out) => {
         const gl = document.createElement("canvas").getContext("webgl2") || document.createElement("canvas").getContext("webgl");
         if (!gl) throw new Error("No WebGL");
         const ext = gl.getExtension("WEBGL_debug_renderer_info");
         out.textContent = `${gl.getParameter(gl.VERSION)}\nvendor ${ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)}\nrenderer ${ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)}\nmax texture ${gl.getParameter(gl.MAX_TEXTURE_SIZE)}`;
      },
   });

   card("WebXR", "webxr", "", {
      "isSessionSupported()": async (out) => {
         need(navigator.xr, "navigator.xr");
         const r = [];
         for (const m of ["inline", "immersive-vr", "immersive-ar"]) r.push(`${m}: ${await navigator.xr.isSessionSupported(m).catch((e) => e.name)}`);
         out.textContent = r.join("\n");
      },
   });

   card("Speech Synthesis", "speech", `<input class="grow say" value="Hello, this is your browser speaking.">`, {
      "speak": (out, c) => {
         need(window.speechSynthesis, "speechSynthesis");
         const u = new SpeechSynthesisUtterance(q(c, ".say").value);
         const sel = q(c, "select");
         if (sel?.value) u.voice = speechSynthesis.getVoices().find((v) => v.voiceURI === sel.value);
         u.onend = () => (out.textContent += "\ndone");
         speechSynthesis.speak(u);
         out.textContent = `speaking with ${u.voice?.name ?? "default voice"}`;
      },
      "list voices": (out, c) => {
         need(window.speechSynthesis, "speechSynthesis");
         const vs = speechSynthesis.getVoices();
         let sel = q(c, "select");
         if (!sel) { sel = document.createElement("select"); q(c, ".ctl").append(sel); }
         fillSelect(sel, [["", "(default voice)"], ...vs.map((v) => [v.voiceURI, `${v.name} (${v.lang})${v.localService ? "" : " ☁"}`])]);
         out.textContent = `${vs.length} voices (☁ = online)`;
      },
   });

   card("Barcode Detection", "barcode", "", {
      "detect from camera": async (out) => {
         need(window.BarcodeDetector, "BarcodeDetector");
         const formats = await BarcodeDetector.getSupportedFormats();
         const v = $("md-video");
         if (!v.videoWidth) throw new Error("Start the camera in the Media section first, then point it at a QR code / barcode");
         const codes = await new BarcodeDetector({ formats }).detect(v);
         out.textContent = `formats: ${formats.join(", ")}\n` + (codes.length ? codes.map((c) => `${c.format}: ${c.rawValue}`).join("\n") : "nothing found in the current frame");
      },
   });

   card("Screen Orientation & Fullscreen", "orientation", "", {
      "info": (out) => { const o = screen.orientation; out.textContent = `${o?.type} ${o?.angle}° · fullscreen ${!!document.fullscreenElement}`; },
      "lock landscape": async (out) => {
         await document.documentElement.requestFullscreen();
         await screen.orientation.lock("landscape");
         out.textContent = "locked (exit fullscreen to unlock)";
      },
   });
})();
