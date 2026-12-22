// Compact spell sheets for 58 mm (384 dot) ESC/POS printers, printed in text mode.
const FONTS = { // ESC M n, columns, line height in dots
  small: {n: 2, cols: 42, lh: 19}, medium: {n: 1, cols: 42, lh: 26}, large: {n: 0, cols: 32, lh: 27}
};
const ascii = t => String(t).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[‐‑‒–—−]/g, '-')
  .replace(/×/g, 'x').replace(/•/g, '*').normalize('NFKD').replace(/[^\n\x20-\x7e]/g, '');
const prose = t => ascii(t).replace(/(\*{1,3}|\b_{1,2})([^\s*_](?:[^*_]*[^\s*_])?)\1/g, '$2').replace(/\*\*|__|^#+\s*/gm, '').replace(/^\s*\|?[\s:|-]+\|?\s*$\n?/gm, '')
  .replace(/^\s*\||\|\s*$/gm, '').replace(/ *\| */g, ' | ').replace(/\n{2,}/g, '\n');
const short = t => String(t).replace(/(\d+)?\s*bonus action/i, 'bonus').replace(/1 action/i, 'action')
  .replace(/\b(feet|foot)\b/g, 'ft').replace(/minutes?/g, 'min').replace(/hours?/g, 'h')
  .replace(/Instantaneous/i, 'instant').replace(/^up to /i, '');

// what the "Distances, dice, saves, durations" option highlights
const KEY = /\b\d[\d,.]*[- ](?:foot|feet|ft|miles?)\b(?:[- ](?:radius|cone|cube|line|sphere|cylinder|emanation)\b)*|\b\d+d\d+(?:\s*\+\s*\d+)?(?:\s+(?:acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\s+damage)?|\b(?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+sav(?:ing throws?|es?)\b|\b(?:STR|DEX|CON|INT|WIS|CHA) save\b|\b\d+[- ](?:rounds?|min|minutes?|h|hours?|days?)\b/gi;

// returns [{t: text, m: one character per letter, 1 = highlighted}]
function wrap(text, cols) {
  return text.split('\n').flatMap(par => {
    const out = [], hot = Array(par.length).fill('0');
    for (const k of par.matchAll(KEY)) hot.fill('1', k.index, k.index + k[0].length);
    let t = '', m = '';
    for (const k of par.matchAll(/\S+/g)) {
      let w = k[0], h = hot.slice(k.index, k.index + w.length).join('');
      if (t && t.length + 1 + w.length > cols) { out.push({t, m}); t = m = ''; }
      while (w.length > cols) { out.push({t: w.slice(0, cols), m: h.slice(0, cols)}); w = w.slice(cols); h = h.slice(cols); }
      if (t) { t += ' '; m += hot[k.index - 1]; }
      t += w; m += h;
    }
    if (t) out.push({t, m});
    return out;
  });
}

// returns [{t: text, m: highlight mask, b: bold, inv: white on black}]
function sheet(list, {detail, order, divider, slots, materials}, cols) {
  const out = [], add = (t, o) => wrap(t, cols).forEach(l => out.push({...l, ...o}));
  const group = {level: s => s.level, school: s => s.school}[order];
  const sorted = [...list].sort((a, b) => (order === 'level' ? a.level - b.level : order === 'school' ? a.school.localeCompare(b.school) : 0) || a.name.localeCompare(b.name));
  let last = null;
  sorted.forEach((s, i) => {
    if (group && list.length > 1 && group(s) !== last) {
      last = group(s);
      const title = order === 'school' ? ascii(s.school).toUpperCase() : s.level ? `LEVEL ${s.level}` + (slots === 'yes' ? '   slots [ ][ ][ ][ ]' : '') : 'CANTRIPS';
      out.push({t: (' ' + title).padEnd(cols), inv: true, b: true});
    }
    add(ascii(s.name).toUpperCase() + (s.conc ? ' (C)' : '') + (s.ritual ? ' (R)' : ''), {b: true, m: ''});
    add(ascii([order !== 'level' && (s.level ? 'L' + s.level : 'cantrip'), short(s.time.split(',')[0]), short(s.range), short(s.duration), s.comp.join('')].filter(Boolean).join(' | ')));
    const hit = [s.save && s.save + ' save', s.attack && s.attack + ' atk', s.damage.join('/'), s.area].filter(Boolean).join(', ');
    if (hit) add(ascii(hit));
    if (s.material && (materials === 'all' || materials === 'costly' && /\d\+?\s*gp|consume/i.test(s.material))) add('M: ' + ascii(s.material));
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
    if (divider === 'line') out.push({t: '-'.repeat(cols)});
    else if (divider === 'blank' && i < sorted.length - 1) out.push({t: ''});
  });
  return out;
}

// cuts a line into [text, highlighted] pieces
function pieces(l) {
  const out = [];
  for (let i = 0; i < l.t.length; i++) {
    const on = l.m?.[i] === '1';
    if (out.length && out.at(-1)[1] === on) out.at(-1)[0] += l.t[i]; else out.push([l.t[i], on]);
  }
  return out;
}

const STYLE = {b: [0x1b, 0x45], u: [0x1b, 0x2d], inv: [0x1d, 0x42]}; // ESC E, ESC -, GS B, each followed by 1 or 0
function escpos(lines, font, heat, mark) {
  const enc = new TextEncoder(), f = FONTS[font], style = STYLE[mark];
  const head = [0x1b, 0x40, 0x1c, 0x2e, 0x1b, 0x74, 0, 0x1b, 0x4d, f.n, 0x1b, 0x33, f.lh]; // reset, no Chinese mode, font, spacing
  if (heat) head.push(0x1b, 0x37, 8, 0xc0, 0x30);
  return [new Uint8Array(head),
    ...lines.map(l => new Uint8Array([0x1b, 0x45, +!!l.b, 0x1d, 0x42, +!!l.inv,
      ...pieces(l).flatMap(([t, on]) => on && style ? [...style, 1, ...enc.encode(t), ...style, 0] : [...enc.encode(t)]), 0x0a])),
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
  const mark = opt('mark'), lines = sheet(printing, Object.fromEntries(['detail','order','divider','slots','materials'].map(k => [k, opt(k)])), FONTS[opt('font')].cols);
  for (const id of ['#p-preview', '#ticket']) $(id).replaceChildren(...lines.map(l => {
    const row = el('div', '', (l.b ? 'b ' : '') + (l.inv ? 'inv' : ''));
    row.append(...(l.t ? pieces(l).map(([t, on]) => on && mark !== 'none' ? el('span', t, mark) : t) : [' ']));
    return row;
  }));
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
  const chunks = escpos(lines, opt('font'), opt('heat') === 'dark', opt('mark'));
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
for (const id of ['detail','font','mark','order','divider','slots','materials','baud','heat']) {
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
