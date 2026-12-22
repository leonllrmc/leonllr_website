// Compact spell sheets for 58 mm (384 dot) ESC/POS printers, printed in text mode.
const FONTS = { // ESC M n, columns, line height in dots
  small: {n: 2, cols: 42, lh: 19}, medium: {n: 1, cols: 42, lh: 26}, large: {n: 0, cols: 32, lh: 27}
};
const ascii = t => String(t).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[‐‑‒–—−]/g, '-')
  .replace(/×/g, 'x').replace(/•/g, '*').normalize('NFKD').replace(/[^\n\x20-\x7e]/g, '');
const prose = t => ascii(t).replace(/\*\*|__|^#+\s*/gm, '').replace(/^\s*\|?[\s:|-]+\|?\s*$\n?/gm, '')
  .replace(/^\s*\||\|\s*$/gm, '').replace(/ *\| */g, ' | ').replace(/\n{2,}/g, '\n');
const short = t => String(t).replace(/(\d+)?\s*bonus action/i, 'bonus').replace(/1 action/i, 'action')
  .replace(/\b(feet|foot)\b/g, 'ft').replace(/minutes?/g, 'min').replace(/hours?/g, 'h')
  .replace(/Instantaneous/i, 'instant').replace(/^up to /i, '');

function wrap(text, cols) {
  return text.split('\n').flatMap(par => {
    const out = []; let line = '';
    for (let w of par.split(/\s+/).filter(Boolean)) {
      if (line && line.length + 1 + w.length > cols) { out.push(line); line = ''; }
      while (w.length > cols) { out.push(w.slice(0, cols)); w = w.slice(cols); }
      line += (line ? ' ' : '') + w;
    }
    if (line) out.push(line);
    return out;
  });
}

// returns [{t: text, b: bold, inv: white on black}]
function sheet(list, detail, cols) {
  const out = [], add = (t, o) => wrap(t, cols).forEach(l => out.push({t: l, ...o}));
  let level = null;
  for (const s of [...list].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))) {
    if (list.length > 1 && s.level !== level) {
      level = s.level;
      const title = s.level ? `LEVEL ${s.level}   slots [ ][ ][ ][ ]` : 'CANTRIPS';
      out.push({t: (' ' + title).padEnd(cols), inv: true, b: true});
    }
    add(ascii(s.name).toUpperCase() + (s.conc ? ' (C)' : '') + (s.ritual ? ' (R)' : ''), {b: true});
    add(ascii([short(s.time.split(',')[0]), short(s.range), short(s.duration), s.comp.join('')].filter(Boolean).join(' | ')));
    const hit = [s.save && s.save + ' save', s.attack && s.attack + ' atk', s.damage.join('/'), s.area].filter(Boolean).join(', ');
    if (hit) add(ascii(hit));
    if (/\d\s*gp|consume/i.test(s.material)) add('M: ' + ascii(s.material));
    let note = '';
    if (s.stub) try { note = localStorage['note:' + s.id] || ''; } catch {}
    let body = prose(note || s.desc.join('\n'));
    if (detail === 'brief' && body) {
      // first sentences, up to about four printed lines
      let cut = '';
      for (const p of body.replace(/\n/g, ' ').split(/(?<=[.!?])\s+/)) {
        if (cut && cut.length + p.length > cols * 4) break;
        cut += (cut ? ' ' : '') + p;
      }
      body = cut.length > cols * 5 ? cut.slice(0, cols * 5 - 3) + '...' : cut;
    }
    if (detail !== 'card') {
      if (body) add(body);
      if (detail === 'full' && s.higher.length) add('Higher: ' + prose(s.higher.join(' ')));
    }
    out.push({t: '-'.repeat(cols)});
  }
  return out;
}

function escpos(lines, font, heat) {
  const enc = new TextEncoder(), f = FONTS[font];
  const head = [0x1b, 0x40, 0x1c, 0x2e, 0x1b, 0x74, 0, 0x1b, 0x4d, f.n, 0x1b, 0x33, f.lh]; // reset, no Chinese mode, font, spacing
  if (heat) head.push(0x1b, 0x37, 8, 0xc0, 0x30);
  return [new Uint8Array(head),
    ...lines.map(l => new Uint8Array([0x1b, 0x45, +!!l.b, 0x1d, 0x42, +!!l.inv, ...enc.encode(l.t), 0x0a])),
    new Uint8Array([0x1b, 0x40, 0x1b, 0x64, 4])];
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function viaSerial(chunks, baud, progress) {
  const port = await navigator.serial.requestPort();
  await port.open({baudRate: baud});
  const w = port.writable.getWriter();
  try {
    for (const [i, c] of chunks.entries()) {
      await w.write(c);
      await sleep(c.length * 10000 / baud + 60); // no flow control wired: pace each line
      progress(i + 1, chunks.length);
    }
  } finally { w.releaseLock(); await port.close(); }
}

async function viaUsb(chunks, progress) {
  const dev = await navigator.usb.requestDevice({filters: [{classCode: 7}]});
  await dev.open();
  try {
    if (!dev.configuration) await dev.selectConfiguration(1);
    const itf = dev.configuration.interfaces.find(i => i.alternate.interfaceClass === 7);
    await dev.claimInterface(itf.interfaceNumber);
    const ep = itf.alternate.endpoints.find(e => e.direction === 'out').endpointNumber;
    for (const [i, c] of chunks.entries()) {
      const r = await dev.transferOut(ep, c);
      if (r.status !== 'ok') throw new Error('USB transfer ' + r.status);
      await sleep(30);
      progress(i + 1, chunks.length);
    }
  } finally { await dev.close(); }
}

let printing = [];
const opt = id => $('#p-' + id).value;
function preview() {
  const lines = sheet(printing, opt('detail'), FONTS[opt('font')].cols);
  for (const id of ['#p-preview', '#ticket']) $(id).replaceChildren(...lines.map(l => el('div', l.t || ' ', (l.b ? 'b ' : '') + (l.inv ? 'inv' : ''))));
  const f = FONTS[opt('font')];
  $('#ticket').style.fontSize = (48 / f.cols / 0.6) + 'mm';
  $('#p-info').textContent = `${printing.length} spell${printing.length > 1 ? 's' : ''}, about ${Math.ceil((lines.length + 4) * f.lh * 0.125 / 10)} cm of paper`;
  return lines;
}
function openPrinter(list) {
  printing = list; $('#p-status').textContent = list.length ? '' : 'Add spells to your spellbook first.';
  preview(); $('#printer').showModal();
}
async function send(how) {
  const status = t => $('#p-status').textContent = t;
  if (!printing.length) return status('Add spells to your spellbook first.');
  const lines = preview();
  if (how === 'system') { $('#printer').close(); return print(); }
  const chunks = escpos(lines, opt('font'), opt('heat') === 'dark');
  if (how === 'file') {
    const a = el('a'); a.href = URL.createObjectURL(new Blob(chunks)); a.download = 'spells.bin'; a.click();
    return setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const buttons = [...$('#printer').querySelectorAll('.send button')];
  buttons.forEach(b => b.disabled = true);
  const progress = (i, n) => status(`Printing ${Math.round(100 * i / n)}%`);
  try {
    how === 'serial' ? await viaSerial(chunks, +opt('baud'), progress) : await viaUsb(chunks, progress);
    status('Sent to printer.');
  } catch (e) { status('Printing failed. ' + e.message + (/open serial port/i.test(e.message)
    ? ' Close other programs using the port. On Linux, check that your user may access it (dialout or uucp group).' : '')); }
  buttons.forEach(b => b.disabled = b.id === 'p-serial' && !navigator.serial);
}
for (const id of ['detail','font','baud','heat']) {
  const s = $('#p-' + id);
  try { s.value = localStorage['print-' + id] || s.value; } catch {}
  s.onchange = () => { try { localStorage['print-' + id] = s.value; } catch {} preview(); };
}
$('#p-serial').onclick = () => send('serial');
$('#p-usb').onclick = () => send('usb');
$('#p-system').onclick = () => send('system');
$('#p-file').onclick = () => send('file');
$('#p-close').onclick = () => $('#printer').close();
if (!navigator.serial) {
  $('#p-serial').disabled = true;
  $('#p-noserial').textContent = isSecureContext
    ? 'Web Serial is not available in this browser. Use Chrome or Edge (on Android, Chrome 148 or later).'
    : 'Web Serial needs HTTPS or http://localhost.';
}
if (!navigator.usb) $('#p-usb').hidden = true;
$('#print-book').onclick = () => openPrinter(spells.filter(s => favs.has(s.id)));
