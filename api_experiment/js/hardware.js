// Web Bluetooth, Web Serial, WebUSB, WebHID, Web NFC and Web MIDI
"use strict";

/* =====================================================================
   Web Bluetooth
   ===================================================================== */
(() => {
   const log = getLog("bt");
   const NAMES = {
      0x1800: "Generic Access", 0x1801: "Generic Attribute", 0x180a: "Device Information", 0x180f: "Battery",
      0x180d: "Heart Rate", 0x1809: "Health Thermometer", 0x1812: "HID", 0x181a: "Environmental Sensing",
      0x1816: "Cycling Speed and Cadence", 0x1818: "Cycling Power", 0x1814: "Running Speed and Cadence",
      0x1810: "Blood Pressure", 0x181c: "User Data", 0x1826: "Fitness Machine", 0xffe0: "HM-10 serial",
      0x2a00: "Device Name", 0x2a01: "Appearance", 0x2a04: "Peripheral Preferred Connection Parameters",
      0x2a19: "Battery Level", 0x2a24: "Model Number", 0x2a25: "Serial Number", 0x2a26: "Firmware Revision",
      0x2a27: "Hardware Revision", 0x2a28: "Software Revision", 0x2a29: "Manufacturer Name", 0x2a23: "System ID",
      0x2a50: "PnP ID", 0x2a37: "Heart Rate Measurement", 0x2a38: "Body Sensor Location", 0x2a1c: "Temperature Measurement",
      0x2a6e: "Temperature", 0x2a6f: "Humidity", 0x2a6d: "Pressure", 0x2a5b: "CSC Measurement", 0xffe1: "HM-10 data",
      0x2902: "Client Characteristic Configuration", 0x2901: "User Description", 0x2904: "Presentation Format",
   };
   const LONG = {
      "6e400001-b5a3-f393-e0a9-e50e24dcca9e": "Nordic UART Service",
      "6e400002-b5a3-f393-e0a9-e50e24dcca9e": "Nordic UART RX (write)",
      "6e400003-b5a3-f393-e0a9-e50e24dcca9e": "Nordic UART TX (notify)",
   };
   function uuidName(uuid) {
      if (LONG[uuid]) return LONG[uuid];
      const m = /^0000([0-9a-f]{4})-0000-1000-8000-00805f9b34fb$/.exec(uuid);
      return m ? NAMES[parseInt(m[1], 16)] || `0x${m[1]}` : "custom";
   }
   // "heart_rate", "0x180d", "180d" or a full UUID
   function parseUuids(s) {
      return s.split(/[\s,]+/).filter(Boolean).map((u) => {
         if (/^0x[0-9a-f]{1,8}$/i.test(u)) return parseInt(u, 16);
         if (/^[0-9a-f]{4}$/i.test(u)) return parseInt(u, 16);
         return u.toLowerCase();
      });
   }

   let device = null, scan = null, known = [];
   let manual = false;          // the current disconnect was asked for
   let reconnecting = false;
   let connectedAt = 0, drops = 0, keepTimer = null, keepFails = 0;
   const notifyWanted = new Set(); // "service|characteristic" to restore after a reconnect
   let chars = new Map();          // same key -> { c, row }
   const status = (t) => ($("bt-status").textContent = t);
   const label = () => device ? device.name || "(unnamed)" : "no device";

   const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} timed out after ${ms} ms`)), ms))]);

   // Overlapping GATT operations make several stacks (Windows, some Android
   // phones) fail with NetworkError or drop the link: run them one by one.
   let queue = Promise.resolve();
   function gattOp(what, fn, ms = 10000) {
      const p = queue.then(() => {
         if (!device?.gatt.connected) throw new Error(`${what}: not connected`);
         return withTimeout(fn(), ms, what);
      });
      queue = p.catch(() => {});
      return p;
   }

   function setDevice(d) {
      if (device && device !== d && device.gatt.connected) { manual = true; device.gatt.disconnect(); }
      device = d;
      chars = new Map();
      notifyWanted.clear();
      $("bt-tree").textContent = "";
      status(`${label()} · id ${d.id}`);
      log.ok(`Selected device "${label()}" id=${d.id}`);
      if (d._hooked) return;
      d._hooked = true;
      d.addEventListener("gattserverdisconnected", () => { if (d === device) onDisconnected(); });
      d.addEventListener("advertisementreceived", (e) => logAdvert(e));
   }

   function onDisconnected() {
      stopKeepAlive();
      const secs = connectedAt ? ((Date.now() - connectedAt) / 1000).toFixed(1) : "?";
      connectedAt = 0;
      if (manual) { log.info(`Disconnected (requested) after ${secs} s`); status(`${label()} · disconnected`); return; }
      drops++;
      log.warn(`Unexpected disconnect #${drops} after ${secs} s connected (usually the peripheral or the OS stack dropped the link)`);
      status(`${label()} · link lost`);
      if (checked("bt-auto")) reconnect();
   }

   async function reconnect() {
      if (reconnecting) return;
      reconnecting = true;
      try {
         for (let i = 0; i < 8; i++) {
            const wait = Math.min(1000 * 2 ** i, 15000);
            status(`${label()} · reconnecting in ${wait / 1000} s (try ${i + 1}/8)`);
            await sleep(wait);
            if (manual || !device || device.gatt.connected) return;
            try {
               await connect(true);
               log.ok(`Reconnected after ${i + 1} attempt(s)`);
               return;
            } catch (e) { log.warn(`reconnect ${i + 1} failed: ${errText(e)}`); }
         }
         log.err("Gave up reconnecting, click Connect to try again");
         status(`${label()} · disconnected`);
      } finally { reconnecting = false; }
   }

   async function connect(auto = false) {
      needDevice();
      manual = false;
      for (let attempt = 1; ; attempt++) {
         try {
            if (!auto) log.info(`Connecting (attempt ${attempt})…`);
            const t = performance.now();
            await withTimeout(device.gatt.connect(), 15000, "gatt.connect()");
            log.ok(`Connected in ${(performance.now() - t).toFixed(0)} ms`);
            break;
         } catch (e) {
            if (attempt >= 3 || manual) throw e;
            log.warn(`connect attempt ${attempt} failed: ${errText(e)}`);
            await sleep(500 * attempt);
         }
      }
      connectedAt = Date.now();
      status(`${label()} · connected`);
      // some stacks report "connected" before service discovery is possible
      const settle = num(val("bt-settle")) || 0;
      if (settle) await sleep(settle);
      await discover();
      await restoreNotifications();
      startKeepAlive();
   }

   function logAdvert(e) {
      const parts = [`adv ${e.device.name || e.name || e.device.id}`, `rssi=${e.rssi}`];
      if (e.txPower != null) parts.push(`tx=${e.txPower}`);
      if (e.appearance) parts.push(`appearance=${e.appearance}`);
      if (e.uuids?.length) parts.push(`uuids=[${e.uuids.join(", ")}]`);
      e.manufacturerData?.forEach((v, k) => parts.push(`mfr ${h4(k)}: ${hex(v)}`));
      e.serviceData?.forEach((v, k) => parts.push(`svc ${k}: ${hex(v)}`));
      log.data(parts.join("  "));
   }

   on("bt-avail", log, async () => {
      need(navigator.bluetooth, "Web Bluetooth");
      log.info(`getAvailability() → ${await navigator.bluetooth.getAvailability()} (false = no adapter or it is off)`);
   });

   on("bt-request", log, async () => {
      need(navigator.bluetooth, "Web Bluetooth");
      const opts = { optionalServices: parseUuids(val("bt-optional")) };
      const mfr = val("bt-mfr").split(/[\s,]+/).filter(Boolean).map(Number);
      if (mfr.length) opts.optionalManufacturerData = mfr;
      if (checked("bt-all")) opts.acceptAllDevices = true;
      else {
         const filters = [];
         const services = parseUuids(val("bt-services"));
         if (val("bt-prefix")) filters.push({ namePrefix: val("bt-prefix") });
         if (services.length) filters.push({ services });
         if (!filters.length) throw new Error("Give a name prefix or a filter service, or tick 'accept all devices'");
         opts.filters = filters;
      }
      log.info("requestDevice(" + json(opts).replace(/\s+/g, " ") + ")");
      setDevice(await navigator.bluetooth.requestDevice(opts));
   });

   on("bt-getdevices", log, async () => {
      need(navigator.bluetooth?.getDevices, "bluetooth.getDevices() (flag: Web Bluetooth new permissions backend)");
      known = await navigator.bluetooth.getDevices();
      fillSelect($("bt-known"), [["", `(${known.length} previously allowed)`], ...known.map((d, i) => [i, `${d.name || "(unnamed)"} · ${d.id}`])]);
      log.info(`getDevices() → ${known.length} device(s)`);
   });
   on("bt-use-known", log, () => {
      const d = known[$("bt-known").value];
      if (!d) throw new Error("Pick a device in the list (run getDevices() first)");
      setDevice(d);
   });

   const needDevice = () => { if (!device) throw new Error("Request a device first"); };

   on("bt-connect", log, () => connect());
   on("bt-discover", log, () => discover());
   on("bt-disconnect", log, () => { needDevice(); manual = true; device.gatt.disconnect(); if (!connectedAt) status(`${label()} · disconnected`); });
   on("bt-forget", log, async () => {
      needDevice();
      need(device.forget, "BluetoothDevice.forget()");
      manual = true;
      await device.forget();
      log.ok("Device forgotten (permission revoked)");
      device = null;
      status("no device");
      $("bt-tree").textContent = "";
   });
   on("bt-watch", log, async () => {
      needDevice();
      need(device.watchAdvertisements, "watchAdvertisements() (experimental flag)");
      await device.watchAdvertisements();
      log.ok("Watching advertisements (RSSI, manufacturer and service data)");
   });

   on("bt-scan", log, async () => {
      need(navigator.bluetooth?.requestLEScan, "requestLEScan() (experimental flag)");
      scan = await navigator.bluetooth.requestLEScan({ acceptAllAdvertisements: true, keepRepeatedDevices: checked("bt-scan-repeat") });
      if (!navigator.bluetooth._hooked) {
         navigator.bluetooth._hooked = true;
         navigator.bluetooth.addEventListener("advertisementreceived", logAdvert);
      }
      log.ok("LE scan running");
   });
   on("bt-scan-stop", log, () => { scan?.stop(); scan = null; log.info("LE scan stopped"); });

   /* keep-alive: some peripherals drop an idle link after a few seconds */
   function startKeepAlive() {
      stopKeepAlive();
      if (!checked("bt-keepalive")) return;
      keepFails = 0;
      keepTimer = setInterval(async () => {
         if (!device?.gatt.connected) return;
         const readable = [...chars.values()].map((x) => x.c).filter((c) => c.properties.read);
         const target = readable.find((c) => c.uuid.startsWith("00002a19")) || readable[0];
         try {
            if (target) await gattOp("keep-alive read", () => target.readValue());
            else await gattOp("keep-alive", () => device.gatt.getPrimaryServices());
            keepFails = 0;
         } catch (e) { log.warn(`keep-alive failed (${++keepFails}): ${errText(e)}`); }
      }, Math.max(1, num(val("bt-keepint")) || 10) * 1000);
      log.info(`Keep-alive every ${Math.max(1, num(val("bt-keepint")) || 10)} s`);
   }
   function stopKeepAlive() { clearInterval(keepTimer); keepTimer = null; }
   on("bt-keepalive", log, () => (device?.gatt.connected ? (checked("bt-keepalive") ? startKeepAlive() : stopKeepAlive()) : null), "change");

   async function discover() {
      needDevice();
      if (!device.gatt.connected) throw new Error("Not connected");
      const tree = $("bt-tree");
      tree.textContent = "Discovering…";
      let services;
      try { services = await gattOp("getPrimaryServices()", () => device.gatt.getPrimaryServices(), 15000); }
      catch (e) {
         // the first discovery right after connecting sometimes fails on Windows
         log.warn(`discovery failed (${errText(e)}), retrying once`);
         await sleep(500);
         services = await gattOp("getPrimaryServices()", () => device.gatt.getPrimaryServices(), 15000);
      }
      tree.textContent = "";
      chars = new Map();
      log.info(`${services.length} primary service(s) reachable`);
      for (const s of services) {
         const box = document.createElement("div");
         box.className = "gatt-service";
         box.innerHTML = `<div class="hd"></div>`;
         box.firstChild.textContent = `${uuidName(s.uuid)}  ${s.uuid}`;
         tree.append(box);
         let list = [];
         try { list = await gattOp(`getCharacteristics(${uuidName(s.uuid)})`, () => s.getCharacteristics()); }
         catch (e) { log.warn(`${uuidName(s.uuid)}: ${errText(e)}`); }
         for (const c of list) {
            const row = charRow(c);
            chars.set(`${s.uuid}|${c.uuid}`, { c, row });
            box.append(row);
         }
      }
   }

   async function restoreNotifications() {
      for (const key of notifyWanted) {
         const x = chars.get(key);
         if (!x) { log.warn(`cannot restore notifications for ${key}: characteristic gone`); continue; }
         try { await x.row._notify(true); } catch (e) { log.warn(`restore notifications ${uuidName(x.c.uuid)}: ${errText(e)}`); }
      }
   }

   function charRow(c) {
      const p = c.properties;
      const key = `${c.service.uuid}|${c.uuid}`;
      const props = ["broadcast", "read", "writeWithoutResponse", "write", "notify", "indicate", "authenticatedSignedWrites", "reliableWrite", "writableAuxiliaries"].filter((k) => p[k]);
      const row = document.createElement("div");
      row.className = "gatt-char";
      row.innerHTML = `<div><b></b> <span class="mono note"></span></div><div class="props"></div>
         <div class="row">
            <button class="small" data-a="read">Read</button>
            <input class="grow hexin" placeholder="value to write">
            <select><option value="hex">hex</option><option value="text">text</option></select>
            <button class="small" data-a="write">Write</button>
            <button class="small secondary" data-a="wnr">Write w/o response</button>
            <button class="small secondary" data-a="notify">Start notifications</button>
            <button class="small secondary" data-a="desc">Descriptors</button>
         </div><div class="val"></div>`;
      row.querySelector("b").textContent = uuidName(c.uuid);
      row.querySelector(".mono").textContent = c.uuid;
      row.querySelector(".props").textContent = props.join(" · ");
      const valEl = row.querySelector(".val");
      const input = row.querySelector("input");
      const mode = row.querySelector("select");
      const b = (a) => row.querySelector(`[data-a="${a}"]`);
      if (!p.read) b("read").disabled = true;
      if (!p.write) b("write").disabled = true;
      if (!p.writeWithoutResponse) b("wnr").disabled = true;
      if (!p.notify && !p.indicate) b("notify").disabled = true;
      if (!p.write && !p.writeWithoutResponse) { input.disabled = true; mode.disabled = true; }
      const name = uuidName(c.uuid);
      let count = 0;
      const show = (v, extra = "") => { valEl.textContent = interpret(v) + extra; };

      on(b("read"), log, async () => {
         const v = await gattOp(`read ${name}`, () => c.readValue());
         show(v);
         log.data(`read ${name}: ${dump(v)}`);
      });
      const write = async (withResp) => {
         const data = parseData(input.value, mode.value);
         // large writes are split to the usual 20-byte ATT payload when no response is expected
         if (withResp) await gattOp(`write ${name}`, () => c.writeValueWithResponse(data));
         else for (let i = 0; i < data.length || i === 0; i += 20) {
            const part = data.subarray(i, i + 20);
            await gattOp(`write ${name}`, () => c.writeValueWithoutResponse(part));
            if (data.length <= 20) break;
         }
         log.ok(`wrote ${name}${withResp ? "" : " (no response)"}: ${dump(data)}`);
      };
      on(b("write"), log, () => write(true));
      on(b("wnr"), log, () => write(false));
      let notifying = false;
      const onChange = (e) => {
         count++;
         show(e.target.value, `\n(${count} notifications)`);
         if (checked("bt-lognotify")) log.data(`notify ${name}: ${dump(e.target.value)}`);
      };
      row._notify = async (onOff) => {
         if (onOff) {
            await gattOp(`startNotifications ${name}`, () => c.startNotifications());
            c.addEventListener("characteristicvaluechanged", onChange);
            notifyWanted.add(key);
            b("notify").textContent = "Stop notifications";
            log.ok(`notifications on for ${name}`);
         } else {
            c.removeEventListener("characteristicvaluechanged", onChange);
            notifyWanted.delete(key);
            b("notify").textContent = "Start notifications";
            await gattOp(`stopNotifications ${name}`, () => c.stopNotifications());
            log.info(`notifications off for ${name}`);
         }
         notifying = onOff;
      };
      on(b("notify"), log, () => row._notify(!notifying));
      on(b("desc"), log, async () => {
         const ds = await gattOp(`getDescriptors ${name}`, () => c.getDescriptors());
         if (!ds.length) log.info(`${name}: no descriptors`);
         for (const d of ds) {
            try { log.data(`descriptor ${uuidName(d.uuid)} (${d.uuid}): ${dump(await gattOp("read descriptor", () => d.readValue()))}`); }
            catch (e) { log.warn(`descriptor ${d.uuid}: ${errText(e)}`); }
         }
      });
      return row;
   }
})();

/* =====================================================================
   Web Serial
   ===================================================================== */
(() => {
   const log = getLog("ser");
   const term = $("ser-term");
   let port = null, reader = null, readLoop = null, keepReading = false;
   let known = [];
   let rx = 0, tx = 0;
   const received = [];
   let textDecoder = new TextDecoder();
   let lastWasNewline = true;
   const status = (t) => ($("ser-status").textContent = t);
   const stats = () => ($("ser-stats").textContent = `RX ${rx} B · TX ${tx} B`);

   function describe(p) {
      const i = p.getInfo();
      if (i.usbVendorId != null) return `USB ${h4(i.usbVendorId)}:${h4(i.usbProductId)}`;
      if (i.bluetoothServiceClassId) return `Bluetooth ${i.bluetoothServiceClassId}`;
      return "port (no USB info)";
   }

   function hookEvents() {
      if (!navigator.serial || navigator.serial._hooked) return;
      navigator.serial._hooked = true;
      navigator.serial.addEventListener("connect", (e) => log.ok(`connect event: ${describe(e.target)}`));
      navigator.serial.addEventListener("disconnect", (e) => {
         log.warn(`disconnect event: ${describe(e.target)}`);
         if (e.target === port) status("device unplugged");
      });
   }
   hookEvents();

   function setPort(p) {
      port = p;
      log.ok(`Selected ${describe(p)}`);
      status(`${describe(p)} · closed`);
   }

   on("ser-request", log, async () => {
      need(navigator.serial, "Web Serial");
      const filter = {};
      if (val("ser-vid")) filter.usbVendorId = num(val("ser-vid"));
      if (val("ser-pid")) filter.usbProductId = num(val("ser-pid"));
      const opts = {};
      if (Object.keys(filter).length) opts.filters = [filter];
      const bt = val("ser-bt").split(/[\s,]+/).filter(Boolean);
      if (bt.length) opts.allowedBluetoothServiceClassIds = bt;
      setPort(await navigator.serial.requestPort(opts));
   });

   on("ser-getports", log, async () => {
      need(navigator.serial, "Web Serial");
      known = await navigator.serial.getPorts();
      fillSelect($("ser-known"), [["", `(${known.length} previously allowed)`], ...known.map((p, i) => [i, describe(p)])]);
      log.info(`getPorts() → ${known.length} port(s)`);
   });
   on("ser-use-known", log, () => {
      const p = known[$("ser-known").value];
      if (!p) throw new Error("Pick a port in the list (run getPorts() first)");
      setPort(p);
   });
   const needPort = () => { if (!port) throw new Error("Request a port first"); };
   on("ser-info", log, () => { needPort(); log.data("getInfo() → " + json(port.getInfo())); });
   on("ser-forget", log, async () => {
      needPort();
      need(port.forget, "SerialPort.forget()");
      if (port.readable) await close();
      await port.forget();
      log.ok("Port forgotten");
      port = null;
      status("no port");
   });

   on("ser-open", log, async () => {
      needPort();
      const opts = {
         baudRate: num(val("ser-baud")),
         dataBits: num(val("ser-data")),
         stopBits: num(val("ser-stop")),
         parity: val("ser-parity"),
         flowControl: val("ser-flow"),
         bufferSize: num(val("ser-buffer")),
      };
      await port.open(opts);
      log.ok("Opened " + json(opts).replace(/\s+/g, " "));
      status(`${describe(port)} · open @ ${opts.baudRate}`);
      textDecoder = new TextDecoder();
      keepReading = true;
      readLoop = readForever();
   });

   async function readForever() {
      while (port?.readable && keepReading) {
         reader = port.readable.getReader();
         try {
            for (;;) {
               const { value, done } = await reader.read();
               if (done) break;
               if (value?.length) show(value);
            }
         } catch (e) {
            // BreakError, FramingError, ParityError, BufferOverrunError are recoverable
            log.warn(`read error: ${errText(e)}`);
         } finally {
            reader.releaseLock();
            reader = null;
         }
      }
   }

   function show(bytes) {
      rx += bytes.length;
      received.push(bytes.slice());
      stats();
      const view = val("ser-view");
      let out = "";
      const ts = checked("ser-ts") ? `[${new Date().toLocaleTimeString()}] ` : "";
      if (view === "text") {
         const t = textDecoder.decode(bytes, { stream: true });
         if (ts) {
            for (const ch of t) {
               if (lastWasNewline) out += ts;
               out += ch;
               lastWasNewline = ch === "\n";
            }
         } else out = t;
      } else if (view === "hex") out = ts + hex(bytes) + "\n";
      else out = ts + hex(bytes).padEnd(48) + " |" + ascii(bytes) + "|\n";
      term.append(out);
      if (term.textContent.length > 200000) term.textContent = term.textContent.slice(-150000);
      term.scrollTop = term.scrollHeight;
   }

   async function close() {
      keepReading = false;
      if (reader) await reader.cancel().catch(() => {});
      await readLoop;
      await port.close();
      log.info("Port closed");
      status(`${describe(port)} · closed`);
   }
   on("ser-close", log, async () => { needPort(); await close(); });

   async function write(bytes) {
      needPort();
      if (!port.writable) throw new Error("Port is not open");
      const w = port.writable.getWriter();
      try { await w.write(bytes); } finally { w.releaseLock(); }
      tx += bytes.length;
      stats();
   }
   const send = async () => {
      const mode = val("ser-mode");
      let bytes = parseData($("ser-input").value, mode);
      if (mode === "text") {
         const eol = enc.encode(unescapeText($("ser-eol").value));
         const b = new Uint8Array(bytes.length + eol.length);
         b.set(bytes);
         b.set(eol, bytes.length);
         bytes = b;
      }
      await write(bytes);
      log.data(`TX ${dump(bytes, 64)}`);
   };
   on("ser-send", log, send);
   on("ser-input", log, (e) => { if (e.key === "Enter") return send(); }, "keydown");
   on("ser-file", log, async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const data = new Uint8Array(await f.arrayBuffer());
      const t = performance.now();
      for (let i = 0; i < data.length; i += 4096) await write(data.subarray(i, i + 4096));
      log.ok(`Sent file ${f.name} (${data.length} B) in ${(performance.now() - t).toFixed(0)} ms`);
      e.target.value = "";
   }, "change");

   const signals = async () => {
      needPort();
      await port.setSignals({ dataTerminalReady: checked("ser-dtr"), requestToSend: checked("ser-rts"), break: checked("ser-brk") });
      log.info(`setSignals DTR=${checked("ser-dtr")} RTS=${checked("ser-rts")} break=${checked("ser-brk")}`);
   };
   for (const id of ["ser-dtr", "ser-rts", "ser-brk"]) on(id, log, signals, "change");
   on("ser-getsig", log, async () => {
      needPort();
      const s = await port.getSignals();
      $("ser-signals").textContent = `CTS=${+s.clearToSend} DSR=${+s.dataSetReady} DCD=${+s.dataCarrierDetect} RI=${+s.ringIndicator}`;
      log.data("getSignals() → " + json(s).replace(/\s+/g, " "));
   });
   on("ser-reset", log, async () => {
      needPort();
      // the classic esptool / avrdude auto-reset sequence
      await port.setSignals({ dataTerminalReady: false, requestToSend: true });
      await sleep(100);
      await port.setSignals({ dataTerminalReady: true, requestToSend: false });
      await sleep(50);
      await port.setSignals({ dataTerminalReady: false, requestToSend: false });
      log.ok("Reset pulse sent");
   });
   $("ser-clear").onclick = () => { term.textContent = ""; lastWasNewline = true; };
   $("ser-save").onclick = () => download(new Blob(received), "serial-capture.bin");
})();

/* =====================================================================
   WebUSB
   ===================================================================== */
(() => {
   const log = getLog("usb");
   const CLASSES = {
      0x00: "per-interface", 0x01: "Audio (protected)", 0x02: "CDC control", 0x03: "HID (protected)", 0x05: "Physical",
      0x06: "Image", 0x07: "Printer", 0x08: "Mass storage (protected)", 0x09: "Hub", 0x0a: "CDC data",
      0x0b: "Smart card (protected)", 0x0d: "Content security", 0x0e: "Video (protected)", 0x0f: "Healthcare",
      0x10: "Audio/Video (protected)", 0xdc: "Diagnostic", 0xe0: "Wireless controller (protected)", 0xef: "Miscellaneous",
      0xfe: "Application specific", 0xff: "Vendor specific",
   };
   let device = null, known = [], polling = false;
   const status = (t) => ($("usb-status").textContent = t);
   const name = (d) => `${d.productName || "(no name)"} · ${h4(d.vendorId)}:${h4(d.productId)}`;

   if (navigator.usb) {
      navigator.usb.addEventListener("connect", (e) => log.ok(`connect event: ${name(e.device)}`));
      navigator.usb.addEventListener("disconnect", (e) => {
         log.warn(`disconnect event: ${name(e.device)}`);
         if (e.device === device) status("unplugged");
      });
   }

   function info() {
      if (!device) return;
      const d = device;
      const L = [];
      L.push(`${d.manufacturerName || "?"} — ${d.productName || "?"}  (serial ${d.serialNumber || "?"})`);
      L.push(`VID:PID ${h4(d.vendorId)}:${h4(d.productId)}  USB ${d.usbVersionMajor}.${d.usbVersionMinor}${d.usbVersionSubminor}  device version ${d.deviceVersionMajor}.${d.deviceVersionMinor}.${d.deviceVersionSubminor}`);
      L.push(`class ${h2(d.deviceClass)} ${CLASSES[d.deviceClass] || ""} / subclass ${h2(d.deviceSubclass)} / protocol ${h2(d.deviceProtocol)}`);
      L.push(`opened: ${d.opened}  active configuration: ${d.configuration?.configurationValue ?? "none"}`);
      for (const c of d.configurations) {
         L.push(`\nConfiguration ${c.configurationValue} "${c.configurationName || ""}"`);
         for (const i of c.interfaces) {
            L.push(`  Interface ${i.interfaceNumber}${i.claimed ? " [claimed]" : ""}`);
            for (const a of i.alternates) {
               L.push(`    alt ${a.alternateSetting}: class ${h2(a.interfaceClass)} ${CLASSES[a.interfaceClass] || ""} sub ${h2(a.interfaceSubclass)} proto ${h2(a.interfaceProtocol)} "${a.interfaceName || ""}"${i.alternate?.alternateSetting === a.alternateSetting ? " (active)" : ""}`);
               for (const e of a.endpoints) L.push(`      EP ${e.endpointNumber} ${e.direction.toUpperCase().padEnd(3)} ${e.type.padEnd(11)} max packet ${e.packetSize}`);
            }
         }
      }
      $("usb-info").textContent = L.join("\n");
   }

   function setDevice(d) {
      device = d;
      status(`${name(d)} · ${d.opened ? "open" : "closed"}`);
      log.ok(`Selected ${name(d)}`);
      info();
   }
   const needDev = () => { if (!device) throw new Error("Request a device first"); };
   const needOpen = () => { needDev(); if (!device.opened) throw new Error("Open the device first"); };

   on("usb-request", log, async () => {
      need(navigator.usb, "WebUSB");
      const f = {};
      if (val("usb-vid")) f.vendorId = num(val("usb-vid"));
      if (val("usb-pid")) f.productId = num(val("usb-pid"));
      if (val("usb-class")) f.classCode = num(val("usb-class"));
      setDevice(await navigator.usb.requestDevice({ filters: Object.keys(f).length ? [f] : [] }));
   });
   on("usb-getdevices", log, async () => {
      need(navigator.usb, "WebUSB");
      known = await navigator.usb.getDevices();
      fillSelect($("usb-known"), [["", `(${known.length} previously allowed)`], ...known.map((d, i) => [i, name(d)])]);
      log.info(`getDevices() → ${known.length} device(s)`);
   });
   on("usb-use-known", log, () => {
      const d = known[$("usb-known").value];
      if (!d) throw new Error("Pick a device in the list (run getDevices() first)");
      setDevice(d);
   });
   on("usb-open", log, async () => {
      needDev();
      await device.open();
      if (!device.configuration && device.configurations.length) {
         await device.selectConfiguration(device.configurations[0].configurationValue);
         log.info(`Selected configuration ${device.configuration.configurationValue}`);
      }
      log.ok("Device opened");
      status(`${name(device)} · open`);
      info();
   });
   on("usb-close", log, async () => { needDev(); polling = false; await device.close(); log.info("Device closed"); status(`${name(device)} · closed`); info(); });
   on("usb-reset", log, async () => { needOpen(); await device.reset(); log.ok("Device reset"); info(); });
   on("usb-forget", log, async () => {
      needDev();
      need(device.forget, "USBDevice.forget()");
      await device.forget();
      log.ok("Device forgotten");
      device = null;
      status("no device");
      $("usb-info").textContent = "(no device selected)";
   });
   on("usb-selconfig", log, async () => { needOpen(); await device.selectConfiguration(num(val("usb-config"))); log.ok("Configuration selected"); info(); });
   on("usb-claim", log, async () => { needOpen(); await device.claimInterface(num(val("usb-iface"))); log.ok(`Interface ${val("usb-iface")} claimed`); info(); });
   on("usb-release", log, async () => { needOpen(); await device.releaseInterface(num(val("usb-iface"))); log.info(`Interface ${val("usb-iface")} released`); info(); });
   on("usb-selalt", log, async () => { needOpen(); await device.selectAlternateInterface(num(val("usb-iface")), num(val("usb-alt"))); log.ok("Alternate setting selected"); info(); });

   const setup = (requestType, recipient, request, value, index) => ({ requestType, recipient, request, value, index });

   async function controlIn(s, len) {
      const r = await device.controlTransferIn(s, len);
      if (r.status !== "ok") throw new Error(`control transfer status: ${r.status}`);
      return r.data;
   }

   on("usb-desc", log, async () => {
      needOpen();
      const d = await controlIn(setup("standard", "device", 6, 0x0100, 0), 18);
      const g = (o) => d.getUint8(o), w = (o) => d.getUint16(o, true);
      log.data(`DEVICE descriptor: ${dump(d)}`);
      log.data(`bcdUSB=${h4(w(2))} class=${h2(g(4))} sub=${h2(g(5))} proto=${h2(g(6))} maxPacket0=${g(7)} VID=${h4(w(8))} PID=${h4(w(10))} bcdDevice=${h4(w(12))} iManufacturer=${g(14)} iProduct=${g(15)} iSerial=${g(16)} configurations=${g(17)}`);
      const c = await controlIn(setup("standard", "device", 6, 0x0200, 0), 9);
      const total = c.getUint16(2, true);
      const full = await controlIn(setup("standard", "device", 6, 0x0200, 0), total);
      log.data(`CONFIGURATION descriptor (${total} B total, includes interfaces/endpoints):\n${hexdump(full)}`);
   });
   on("usb-strings", log, async () => {
      needOpen();
      const langs = await controlIn(setup("standard", "device", 6, 0x0300, 0), 255);
      const lang = langs.byteLength >= 4 ? langs.getUint16(2, true) : 0x0409;
      log.info(`language IDs: ${dump(langs)} → using ${h4(lang)}`);
      for (let i = 1; i <= 10; i++) {
         try {
            const s = await controlIn(setup("standard", "device", 6, 0x0300 | i, lang), 255);
            if (s.byteLength < 2) continue;
            const text = new TextDecoder("utf-16le").decode(new Uint8Array(s.buffer, s.byteOffset + 2, s.byteLength - 2));
            log.data(`string ${i}: "${text}"`);
         } catch { /* index not present */ }
      }
   });

   on("usb-ct-go", log, async () => {
      needOpen();
      const s = setup(val("usb-ct-type"), val("usb-ct-recip"), num(val("usb-ct-req")), num(val("usb-ct-value")), num(val("usb-ct-index")));
      if (val("usb-ct-dir") === "in") {
         const r = await device.controlTransferIn(s, num(val("usb-ct-len")));
         log.data(`controlTransferIn ${json(s).replace(/\s+/g, " ")} → ${r.status} ${dump(r.data)}`);
      } else {
         const data = parseHex(val("usb-ct-data"));
         const r = await device.controlTransferOut(s, data);
         log.data(`controlTransferOut ${json(s).replace(/\s+/g, " ")} ${dump(data)} → ${r.status}, ${r.bytesWritten} B written`);
      }
   });

   on("usb-tr-go", log, async () => {
      needOpen();
      const ep = num(val("usb-tr-ep"));
      if (val("usb-tr-dir") === "in") {
         const r = await device.transferIn(ep, num(val("usb-tr-len")));
         log.data(`transferIn EP${ep} → ${r.status} ${dump(r.data)}`);
      } else {
         const data = parseData($("usb-tr-data").value, val("usb-tr-mode"));
         const r = await device.transferOut(ep, data);
         log.data(`transferOut EP${ep} ${dump(data)} → ${r.status}, ${r.bytesWritten} B written`);
      }
   });
   on("usb-poll", log, async () => {
      needOpen();
      if (polling) { polling = false; return; }
      polling = true;
      $("usb-poll").textContent = "Stop polling IN";
      const ep = num(val("usb-tr-ep")), len = num(val("usb-tr-len"));
      log.info(`Polling EP${ep} IN…`);
      try {
         while (polling && device?.opened) {
            const r = await device.transferIn(ep, len);
            if (r.data?.byteLength) log.data(`EP${ep} IN ${r.status}: ${dump(r.data)}`);
         }
      } finally {
         polling = false;
         $("usb-poll").textContent = "Start polling IN";
         log.info("Polling stopped");
      }
   });
   on("usb-clearhalt", log, async () => {
      needOpen();
      await device.clearHalt(val("usb-tr-dir"), num(val("usb-tr-ep")));
      log.ok("Halt cleared");
   });
})();

/* =====================================================================
   WebHID
   ===================================================================== */
(() => {
   const log = getLog("hid");
   const PAGES = { 0x01: "Generic Desktop", 0x02: "Simulation", 0x05: "Game", 0x06: "Generic Device", 0x07: "Keyboard", 0x08: "LED", 0x09: "Button", 0x0b: "Telephony", 0x0c: "Consumer", 0x0d: "Digitizer", 0x0e: "Haptics", 0x0f: "Physical Input (force feedback)", 0x14: "Auxiliary Display", 0x20: "Sensors", 0x40: "Medical", 0x59: "Lighting", 0x84: "Power", 0x85: "Battery", 0x8c: "Barcode Scanner", 0x8d: "Scale", 0xf1d0: "FIDO" };
   const page = (p) => PAGES[p] || (p >= 0xff00 ? "Vendor" : "?");
   let device = null, known = [], count = 0, last = "";
   const status = (t) => ($("hid-status").textContent = t);
   const name = (d) => `${d.productName || "(no name)"} · ${h4(d.vendorId)}:${h4(d.productId)}`;

   if (navigator.hid) {
      navigator.hid.addEventListener("connect", (e) => log.ok(`connect event: ${name(e.device)}`));
      navigator.hid.addEventListener("disconnect", (e) => { log.warn(`disconnect event: ${name(e.device)}`); if (e.device === device) status("unplugged"); });
   }
   setInterval(() => { $("hid-rate").textContent = `${count} reports/s`; count = 0; }, 1000);

   function describeCollections(cols, indent = "") {
      const L = [];
      for (const c of cols) {
         L.push(`${indent}Collection usage page ${h4(c.usagePage)} (${page(c.usagePage)}) usage ${h4(c.usage)} type ${c.type}`);
         for (const [kind, reps] of [["input", c.inputReports], ["output", c.outputReports], ["feature", c.featureReports]]) {
            for (const r of reps || []) {
               let bits = 0;
               for (const it of r.items || []) bits += it.reportSize * it.reportCount;
               L.push(`${indent}  ${kind} report id ${r.reportId} (${Math.ceil(bits / 8)} B)`);
               for (const it of r.items || []) {
                  const usages = it.isRange ? `usages ${h4(it.usageMinimum)}–${h4(it.usageMaximum)}` : `usages [${(it.usages || []).map((u) => h4(u & 0xffff)).join(" ")}]`;
                  const flags = [it.isConstant ? "const" : "data", it.isArray ? "array" : "var", it.isAbsolute ? "abs" : "rel"].join(",");
                  L.push(`${indent}    ${it.reportCount}×${it.reportSize} bit  ${flags}  logical ${it.logicalMinimum}..${it.logicalMaximum}  ${usages}`);
               }
            }
         }
         if (c.children?.length) L.push(describeCollections(c.children, indent + "  "));
      }
      return L.join("\n");
   }

   function onInput(e) {
      count++;
      const line = `id ${e.reportId}: ${hex(e.data)}`;
      if (checked("hid-changed") && line === last) return;
      last = line;
      $("hid-last").textContent = `last input report: ${line}\n${interpret(e.data)}`;
      if (checked("hid-log-in")) log.data(`input ${line}`);
   }

   function setDevice(d) {
      if (device && device !== d) device.removeEventListener("inputreport", onInput);
      device = d;
      d.addEventListener("inputreport", onInput);
      status(`${name(d)} · ${d.opened ? "open" : "closed"}`);
      $("hid-info").textContent = `${name(d)}\n\n` + describeCollections(d.collections);
      log.ok(`Selected ${name(d)}`);
   }
   const needDev = () => { if (!device) throw new Error("Request a device first"); };
   const needOpen = () => { needDev(); if (!device.opened) throw new Error("Open the device first"); };

   on("hid-request", log, async () => {
      need(navigator.hid, "WebHID");
      const f = {};
      if (val("hid-vid")) f.vendorId = num(val("hid-vid"));
      if (val("hid-pid")) f.productId = num(val("hid-pid"));
      if (val("hid-up")) f.usagePage = num(val("hid-up"));
      if (val("hid-usage")) f.usage = num(val("hid-usage"));
      const ds = await navigator.hid.requestDevice({ filters: Object.keys(f).length ? [f] : [] });
      if (!ds.length) { log.warn("No device chosen"); return; }
      if (ds.length > 1) log.info(`${ds.length} HID interfaces granted, using the first one (others in getDevices())`);
      setDevice(ds[0]);
   });
   on("hid-getdevices", log, async () => {
      need(navigator.hid, "WebHID");
      known = await navigator.hid.getDevices();
      fillSelect($("hid-known"), [["", `(${known.length} previously allowed)`], ...known.map((d, i) => [i, `${name(d)} · ${d.collections.map((c) => h4(c.usagePage)).join(",")}`])]);
      log.info(`getDevices() → ${known.length} interface(s)`);
   });
   on("hid-use-known", log, () => {
      const d = known[$("hid-known").value];
      if (!d) throw new Error("Pick a device in the list (run getDevices() first)");
      setDevice(d);
   });
   on("hid-open", log, async () => { needDev(); await device.open(); log.ok("Opened, input reports will be logged"); status(`${name(device)} · open`); });
   on("hid-close", log, async () => { needDev(); await device.close(); log.info("Closed"); status(`${name(device)} · closed`); });
   on("hid-forget", log, async () => {
      needDev();
      need(device.forget, "HIDDevice.forget()");
      await device.forget();
      log.ok("Device forgotten");
      device = null;
      status("no device");
   });
   on("hid-send", log, async () => {
      needOpen();
      const data = parseHex(val("hid-data"));
      await device.sendReport(num(val("hid-rid")), data);
      log.ok(`sendReport id ${val("hid-rid")}: ${dump(data)}`);
   });
   on("hid-sendfeat", log, async () => {
      needOpen();
      const data = parseHex(val("hid-data"));
      await device.sendFeatureReport(num(val("hid-rid")), data);
      log.ok(`sendFeatureReport id ${val("hid-rid")}: ${dump(data)}`);
   });
   on("hid-recvfeat", log, async () => {
      needOpen();
      const d = await device.receiveFeatureReport(num(val("hid-rid")));
      log.data(`receiveFeatureReport id ${val("hid-rid")}: ${dump(d)}`);
   });
})();

/* =====================================================================
   Web NFC
   ===================================================================== */
(() => {
   const log = getLog("nfc");
   let ctrl = null;
   const status = (t) => ($("nfc-status").textContent = t);

   function decodeRecord(r, indent = "") {
      const L = [`${indent}record type=${r.recordType} media=${r.mediaType ?? "-"} id=${r.id ?? "-"} enc=${r.encoding ?? "-"} lang=${r.lang ?? "-"}`];
      const bytes = r.data ? toBytes(r.data) : new Uint8Array(0);
      try {
         if (r.recordType === "text") L.push(`${indent}  text: "${new TextDecoder(r.encoding || "utf-8").decode(bytes)}"`);
         else if (r.recordType === "url" || r.recordType === "absolute-url") L.push(`${indent}  url: ${new TextDecoder().decode(bytes)}`);
         else if (r.recordType === "mime" && /json/.test(r.mediaType)) L.push(`${indent}  json: ${new TextDecoder().decode(bytes)}`);
         else if (r.recordType === "mime" && /^text\//.test(r.mediaType)) L.push(`${indent}  text: "${new TextDecoder().decode(bytes)}"`);
         else if (r.recordType === "smart-poster" || r.recordType.includes(":")) {
            const sub = r.toRecords?.();
            if (sub) for (const s of sub) L.push(decodeRecord(s, indent + "  "));
         }
      } catch (e) { L.push(`${indent}  (decode failed: ${errText(e)})`); }
      if (bytes.length) L.push(`${indent}  ${dump(bytes, 128)}`);
      return L.join("\n");
   }

   on("nfc-scan", log, async () => {
      need(window.NDEFReader, "Web NFC");
      ctrl?.abort();
      ctrl = new AbortController();
      const reader = new NDEFReader();
      reader.onreading = (e) => {
         log.ok(`Tag ${e.serialNumber || "(no serial)"} with ${e.message.records.length} record(s)`);
         for (const r of e.message.records) log.data(decodeRecord(r));
      };
      reader.onreadingerror = () => log.warn("Tag detected but could not be read (not NDEF?)");
      await reader.scan({ signal: ctrl.signal });
      status("scanning — hold a tag near the device");
      log.info("Scan started");
   });
   on("nfc-stop", log, () => { ctrl?.abort(); ctrl = null; status("idle"); log.info("Scan stopped"); });

   function buildRecord() {
      const v = $("nfc-value").value;
      switch (val("nfc-type")) {
         case "text": return { recordType: "text", data: v, lang: val("nfc-lang") || "en" };
         case "url": return { recordType: "url", data: v };
         case "json": return { recordType: "mime", mediaType: "application/json", data: enc.encode(JSON.stringify(v.startsWith("{") ? JSON.parse(v) : { value: v })) };
         case "mime": return { recordType: "mime", mediaType: val("nfc-mime"), data: enc.encode(v) };
         case "smart-poster": return { recordType: "smart-poster", data: { records: [{ recordType: "url", data: v }, { recordType: "text", data: "Web NFC test" }] } };
         case "empty": return { recordType: "empty" };
         case "unknown": return { recordType: "unknown", data: parseHex(v) };
      }
   }
   on("nfc-write", log, async () => {
      need(window.NDEFReader, "Web NFC");
      const rec = buildRecord();
      status("tap a tag to write…");
      log.info("Waiting for a tag to write " + json(rec).replace(/\s+/g, " ").slice(0, 200));
      await new NDEFReader().write({ records: [rec] }, { overwrite: checked("nfc-overwrite") });
      log.ok("Tag written");
      status(ctrl ? "scanning" : "idle");
   });
   on("nfc-ro", log, async () => {
      need(window.NDEFReader?.prototype.makeReadOnly, "NDEFReader.makeReadOnly()");
      if (!confirm("Make the next tag you tap PERMANENTLY read-only? This cannot be undone.")) return;
      status("tap a tag to lock…");
      await new NDEFReader().makeReadOnly();
      log.ok("Tag is now read-only");
      status("idle");
   });
})();

/* =====================================================================
   Web MIDI
   ===================================================================== */
(() => {
   const log = getLog("midi");
   const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
   const noteName = (n) => NOTES[n % 12] + (Math.floor(n / 12) - 1);
   let access = null;
   const keyEls = {};
   const FIRST = 48, LAST = 72; // C3..C5

   fillSelect($("midi-ch"), Array.from({ length: 16 }, (_, i) => [i, i + 1]));

   // on-screen keyboard
   const keys = $("midi-keys");
   for (let n = FIRST; n <= LAST; n++) {
      if (NOTES[n % 12].includes("#")) continue;
      const w = document.createElement("div");
      w.className = "key-w";
      w.dataset.note = n;
      w.innerHTML = `<span class="lbl">${noteName(n)}</span>`;
      keyEls[n] = w;
      if (n < LAST && NOTES[(n + 1) % 12].includes("#")) {
         const b = document.createElement("div");
         b.className = "key-b";
         b.dataset.note = n + 1;
         w.append(b);
         keyEls[n + 1] = b;
      }
      keys.append(w);
   }
   const light = (n, onOff) => keyEls[n]?.classList.toggle("on", onOff);

   function out() {
      if (!access) throw new Error("Call requestMIDIAccess() first");
      const o = access.outputs.get($("midi-out").value);
      if (!o) throw new Error("Choose an output port");
      return o;
   }
   const ch = () => Number($("midi-ch").value);
   const send = (bytes) => { out().send(bytes); log.data(`→ ${hex(bytes)}  ${decode(bytes)}`); };

   function decode(d) {
      const s = d[0], t = s >> 4, c = (s & 15) + 1;
      switch (t) {
         case 0x8: return `ch${c} note off ${noteName(d[1])} vel ${d[2]}`;
         case 0x9: return d[2] ? `ch${c} note on ${noteName(d[1])} (${d[1]}) vel ${d[2]}` : `ch${c} note off ${noteName(d[1])} (vel 0)`;
         case 0xa: return `ch${c} poly aftertouch ${noteName(d[1])} ${d[2]}`;
         case 0xb: return `ch${c} control change #${d[1]} = ${d[2]}`;
         case 0xc: return `ch${c} program change ${d[1]}`;
         case 0xd: return `ch${c} channel aftertouch ${d[1]}`;
         case 0xe: return `ch${c} pitch bend ${((d[2] << 7) | d[1]) - 8192}`;
      }
      return { 0xf0: `SysEx (${d.length} B)`, 0xf1: "MTC quarter frame", 0xf2: "song position", 0xf3: "song select", 0xf6: "tune request", 0xf8: "clock", 0xfa: "start", 0xfb: "continue", 0xfc: "stop", 0xfe: "active sensing", 0xff: "reset" }[s] || "?";
   }

   function onMessage(e) {
      const d = e.data;
      if (checked("midi-hide-rt") && (d[0] === 0xf8 || d[0] === 0xfe)) return;
      const t = d[0] >> 4;
      if (t === 0x9 || t === 0x8) light(d[1], t === 0x9 && d[2] > 0);
      log.data(`← ${e.target.name}: ${hex(d)}  ${decode(d)}`);
   }

   function render() {
      const tb = $("midi-ports");
      tb.textContent = "";
      const outs = [];
      for (const [dir, map] of [["in", access.inputs], ["out", access.outputs]]) {
         for (const p of map.values()) {
            const tr = document.createElement("tr");
            for (const v of [dir, p.name, p.manufacturer, p.state, p.connection, p.id]) {
               const td = document.createElement("td");
               td.textContent = v ?? "";
               tr.append(td);
            }
            tb.append(tr);
            if (dir === "in") p.onmidimessage = onMessage; // also opens the port
            else outs.push([p.id, p.name]);
         }
      }
      fillSelect($("midi-out"), outs.length ? outs : [["", "(no output)"]]);
   }

   on("midi-request", log, async () => {
      need(navigator.requestMIDIAccess, "Web MIDI");
      access = await navigator.requestMIDIAccess({ sysex: checked("midi-sysex"), software: checked("midi-software") });
      log.ok(`MIDI access granted, sysex=${access.sysexEnabled}, ${access.inputs.size} input(s), ${access.outputs.size} output(s)`);
      access.onstatechange = (e) => { log.info(`statechange: ${e.port.type} "${e.port.name}" ${e.port.state}/${e.port.connection}`); render(); };
      render();
   });

   const noteOn = (n, v = num(val("midi-vel"))) => { send([0x90 | ch(), n, v]); light(n, true); };
   const noteOff = (n) => { send([0x80 | ch(), n, 0]); light(n, false); };
   on("midi-noteon", log, () => noteOn(num(val("midi-note"))));
   on("midi-noteoff", log, () => noteOff(num(val("midi-note"))));
   on("midi-panic", log, () => {
      for (let c = 0; c < 16; c++) { out().send([0xb0 | c, 123, 0]); out().send([0xb0 | c, 120, 0]); }
      Object.values(keyEls).forEach((k) => k.classList.remove("on"));
      log.ok("All notes off / all sound off on 16 channels");
   });
   on("midi-ccval", log, () => send([0xb0 | ch(), num(val("midi-cc")), num(val("midi-ccval"))]), "input");
   on("midi-progsend", log, () => send([0xc0 | ch(), num(val("midi-prog"))]));
   on("midi-bend", log, () => { const v = num(val("midi-bend")) + 8192; send([0xe0 | ch(), v & 127, v >> 7]); }, "input");
   $("midi-bend").addEventListener("change", (e) => { e.target.value = 0; try { send([0xe0 | ch(), 0, 64]); } catch { /* no output */ } });
   on("midi-rawsend", log, () => send(parseHex(val("midi-raw"))));

   // pointer and computer keyboard playing
   let held = null;
   const play = (n) => { try { noteOn(n); } catch (e) { light(n, true); log.err(e); } };
   const stop = (n) => { try { noteOff(n); } catch { light(n, false); } };
   keys.addEventListener("pointerdown", (e) => {
      const n = Number(e.target.closest("[data-note]")?.dataset.note);
      if (!n) return;
      held = n;
      play(n);
   });
   addEventListener("pointerup", () => { if (held) { stop(held); held = null; } });
   const KB = "awsedftgyhujk";
   const down = new Set();
   addEventListener("keydown", (e) => {
      if (e.repeat || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
      const i = KB.indexOf(e.key.toLowerCase());
      if (i < 0 || !access) return;
      const n = 60 + i;
      down.add(n);
      play(n);
   });
   addEventListener("keyup", (e) => {
      const n = 60 + KB.indexOf(e.key.toLowerCase());
      if (down.delete(n)) stop(n);
   });
})();
