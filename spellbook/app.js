const $ = s => document.querySelector(s);
const COLORS = {Abjuration:'#3d7fd1',Conjuration:'#d9932b',Divination:'#7fa8b8',Enchantment:'#d1589b',Evocation:'#d0453a',Illusion:'#8b62d6',Necromancy:'#4f9a5b',Transmutation:'#b3a12c'};
const yes = (c, label) => c ? [label] : [];
// [key, title, values of a spell for this filter]
const FILTERS = [
  ['source','Source', s => [s.source]],
  ['level','Level', s => [s.level ? 'Level ' + s.level : 'Cantrip']],
  ['cls','Class', s => s.classes],
  ['school','School', s => [s.school]],
  ['time','Casting time', s => [s.time.split(',')[0]]],
  ['tags','Concentration, ritual, effect', s => [...yes(s.conc,'Concentration'), ...yes(s.ritual,'Ritual'), ...yes(s.heal,'Healing'), ...yes((s.damage||[]).length,'Deals damage'), ...yes((s.higher||[]).length,'Scales with slot')]],
  ['comp','Components', s => [...(s.comp||[]), ...yes(/\d\+?\s*gp/i.test(s.material||''),'Costly material'), ...yes(/consume/i.test(s.material||''),'Consumed material')]],
  ['damage','Damage type', s => s.damage||[]],
  ['save','Saving throw', s => s.save ? [s.save] : []],
  ['attack','Spell attack', s => s.attack ? [s.attack] : []],
  ['area','Area shape', s => s.area ? [s.area] : []],
  ['range','Range', s => [s.range.split(' (')[0]]],
  // duration facets bucket to common durations so one-off phrasings don't become chips
  ['duration','Duration', s => {
    const d = s.duration.replace(/^up to /i,'').trim().toLowerCase();
    if (!d) return [];
    const m = d.match(/^(\d+)\s*(minute|hour|day|round)s?/i);
    if (m) return [`${m[1]} ${m[2].toLowerCase()}${+m[1] > 1 ? 's' : ''}`];
    if (/^permanent/.test(d)) return ['Permanent'];
    if (/^until dispelled/.test(d)) return ['Until dispelled'];
    return ['Special'];
  }]
];
let view = 'all', spells = [], favs = new Set(), state = {}; // state[key] = {value: 1 include | -1 exclude}
const INCL = new Set(['level', 'time', 'school', 'range', 'duration']); // these facets are include-only, no exclude state
// one spellbook per character: localStorage.chars = {current, list: [{id, name, favs}]}
const newChar = (name, ids = []) => ({id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, favs: ids});
let chars;
try { chars = JSON.parse(localStorage.chars); } catch {}
const char = () => chars.list.find(c => c.id === chars.current) || chars.list[0];
const saveChars = () => { char().favs = [...favs]; try { localStorage.chars = JSON.stringify(chars); } catch {} };
if (!chars?.list?.length) { // first run: the old single spellbook becomes the first character
  let old = [];
  try { old = JSON.parse(localStorage.favs || '[]'); } catch {}
  const first = newChar('My character', old);
  chars = {current: first.id, list: [first]};
  favs = new Set(old); saveChars(); // localStorage.favs is left as it was, in case of a rollback
}
favs = new Set(char().favs);
try { state = JSON.parse(localStorage.filters || '{}'); } catch {}

const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
const levelName = s => s.level ? `Level ${s.level} ${s.school.toLowerCase()}` : `${s.school} cantrip`;

// search ignores accents, apostrophes, hyphens and word order
const fold = t => t.normalize('NFKD').replace(/[\u0300-\u036f'’‘]/g, '').replace(/[-‐‑–—\s]+/g, ' ').toLowerCase().trim();
let words = [];

function matches(s) {
  if (words.length) {
    const text = $('#deep').checked ? s.full ??= fold([s.name, ...s.desc, ...s.higher].join(' ')) : s.key;
    if (!words.every(w => text.includes(w))) return false;
  }
  return FILTERS.every(([key, , get]) => {
    const have = get(s), picks = Object.entries(state[key] || {});
    if (picks.some(([v, m]) => m < 0 && have.includes(v))) return false;
    const want = picks.filter(p => p[1] > 0).map(p => p[0]);
    if (!want.length) return true;
    // tags and components must all match; other groups match any
    return key === 'tags' || key === 'comp' ? want.every(v => have.includes(v)) : want.some(v => have.includes(v));
  });
}

const rank = n => n ? n + (['st','nd','rd'][n - 1] || 'th') + ' level' : 'Cantrips';

function toggleBook(s) {
  favs.has(s.id) ? favs.delete(s.id) : favs.add(s.id);
  saveChars();
  if (view === 'book') return render();
  rows.get(s.id)?.paint(); bookLabel(); // the full list does not change, so keep focus and scroll
}
const bookLabel = () => $('#tab-book').textContent = `${chars.list.length > 1 ? char().name : 'My spellbook'} (${spells.filter(s => favs.has(s.id)).length})`;

function paintChars() {
  $('#char').replaceChildren(...chars.list.map(c => new Option(c.name, c.id, false, c.id === char().id)));
  $('#char-delete').disabled = chars.list.length < 2;
}
function refreshBook() { // the current character or its spells changed
  favs = new Set(char().favs);
  rows.clear(); paintChars(); render();
}
const useChar = id => { chars.current = id; favs = new Set(char().favs); saveChars(); refreshBook(); };
const askName = (question, old = '') => prompt(question, old)?.trim().slice(0, 30);
$('#char').onchange = e => useChar(e.target.value);
$('#char-new').onclick = () => {
  const name = askName('Name of the new character');
  if (!name) return;
  const c = newChar(name);
  chars.list.push(c); useChar(c.id);
};
$('#char-rename').onclick = () => {
  const name = askName('New name', char().name);
  if (!name) return;
  char().name = name; saveChars(); paintChars(); bookLabel();
};
$('#char-delete').onclick = () => {
  if (chars.list.length < 2 || !confirm(`Delete ${char().name} and their spellbook?`)) return;
  chars.list = chars.list.filter(c => c !== char());
  useChar(chars.list[0].id);
};
addEventListener('storage', e => { // another tab saved: don't overwrite its changes later
  if (e.key !== 'chars' || !e.newValue) return;
  const mine = chars.current;
  chars = JSON.parse(e.newValue);
  if (chars.list.some(c => c.id === mine)) chars.current = mine;
  refreshBook();
});
paintChars();

const MARK = /(\b(?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+sav(?:ing throws?|es?))|(\b\d+d\d+(?:\s*\+\s*\d+)?(?:\s+(?:acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\s+damage)?)|(\b\d[\d,]*[- ](?:foot|feet|miles?)\b(?:[- ](?:radius|cone|cube|line|sphere|cylinder))?)/gi;
const hi = text => text.split(MARK).map((part, i) => part && i % 4 ? el('span', part, ['', 'save', 'dice', 'dist'][i % 4]) : part || '');

// Descriptions use a little markdown: tables, lists, headings, bold and italic.
function inline(text) {
  const out = []; let last = 0;
  for (const m of text.matchAll(/(\*{1,3}|\b_{1,2})([^\s*_](?:[^*_]*[^\s*_])?)\1/g)) {
    const e = el(m[1].length > 1 ? 'b' : 'i'); e.append(...hi(m[2]));
    out.push(...hi(text.slice(last, m.index)), e); last = m.index + m[0].length;
  }
  return [...out, ...hi(text.slice(last))];
}
function blocks(paragraphs) {
  const out = []; let open = null, kind = '';
  const start = (tag, k) => { if (kind !== k) { out.push(open = el(tag)); kind = k; } return open; };
  for (const text of paragraphs) {
    if (kind === 'p') kind = '';
    for (const line of text.split('\n').map(l => l.trim())) {
      if (!line) { if (kind === 'p') kind = ''; continue; }
      if (line[0] === '|') {
        const table = start('table', 'table');
        if (/^[|\s:-]*---?[|\s:-]*$/.test(line) && !/[^|\s:-]/.test(line) && table.rows.length === 1) continue; // |---|---|
        const tr = table.insertRow(), tag = table.rows.length === 1 ? 'th' : 'td';
        tr.append(...line.replace(/^\||\|$/g, '').split('|').map(c => { const e = el(tag); e.append(...inline(c.trim())); return e; }));
      } else if (/^[-*•]\s+/.test(line)) {
        const li = el('li'); li.append(...inline(line.replace(/^[-*•]\s+/, ''))); start('ul', 'ul').append(li);
      } else if (/^#+\s/.test(line)) {
        kind = ''; const h = el('h3'); h.append(...inline(line.replace(/^#+\s+/, ''))); out.push(h);
      } else {
        const fresh = kind !== 'p', p = start('p', 'p'); p.append(...(fresh ? [] : ['\n']), ...inline(line));
      }
    }
  }
  return out;
}

const rows = new Map(); // spell id -> list item, built once
function row(s) {
  let li = rows.get(s.id);
  if (!li) rows.set(s.id, li = makeRow(s));
  li.paint(); return li;
}
function makeRow(s) {
  const li = el('li', '', 'spell'); li.style.setProperty('--c', COLORS[s.school] || 'var(--mute)');
  const open = el('button', '', 'open'), main = el('span'), meta = el('span', '', 'meta');
  meta.append([s.school, ...yes(s.conc,'Concentration'), ...yes(s.ritual,'Ritual'), s.source].join(', '));
  if (s.save) meta.append(' ', el('b', s.save + ' save', 'save'));
  const small = el('span', s.stub && !s.time ? 'Name and school only' : `${s.time.split(',')[0]}, `, 'meta small'); small.append(el('b', s.range, 'dist'));
  main.append(el('span', s.name, 'name'), meta, small);
  open.append(main, el('span', s.time.split(',')[0], 'col'), el('span', s.range, 'col dist'));
  open.onclick = () => show(s);
  const add = el('button', '', 'add');
  li.paint = () => {
    const on = favs.has(s.id);
    add.textContent = on ? '✓' : '+'; add.classList.toggle('on', on);
    add.ariaLabel = add.title = on ? `Remove ${s.name} from spellbook` : `Add ${s.name} to spellbook`;
  };
  add.onclick = () => toggleBook(s);
  li.append(open, add); return li;
}

function render() {
  const sort = $('#sort').value, book = view === 'book';
  words = fold($('#q').value).split(' ').filter(Boolean);
  const pool = book ? spells.filter(s => favs.has(s.id)) : spells;
  const found = pool.filter(matches).sort((a, b) =>
    (book || sort === 'level' ? a.level - b.level : sort === 'school' ? a.school.localeCompare(b.school) : 0) || a.name.localeCompare(b.name));
  $('#count').textContent = found.length ? `${found.length} of ${pool.length} spells`
    : pool.length ? 'No spells match. Clear a filter to see more.' : 'Your spellbook is empty. Tap + next to a spell to add it.';
  const items = [];
  found.forEach((s, i) => {
    if ((book || sort === 'level') && s.level !== found[i - 1]?.level) items.push(el('li', rank(s.level), 'group'));
    items.push(row(s));
  });
  $('#list').replaceChildren(...items);
  $('#chars').hidden = !book;
  $('#print-book').hidden = !(book && pool.length);
  bookLabel();
  const active = Object.values(state).reduce((n, g) => n + Object.keys(g).length, 0);
  count = active; label();
  $('#done').textContent = `Show ${found.length} spells`;
}

function buildFilters() {
  $('#filters').replaceChildren(...FILTERS.map(([key, title, get, fixed], i) => {
    const d = el('details'); d.open = i < 4 || !!Object.keys(state[key] || {}).length;
    const box = el('div', '', 'chips');
    const values = fixed || [...new Set(spells.flatMap(get))].filter(Boolean).sort((a, b) => a === 'Cantrip' ? -1 : b === 'Cantrip' ? 1 : a.localeCompare(b, 'en', {numeric: true}));
    box.append(...values.map(v => {
      const b = el('button', v);
      const paint = () => {
        const m = (state[key] || {})[v], on = !!m;
        b.className = m > 0 ? 'inc' : m < 0 ? 'exc' : '';
        b.ariaLabel = v + (m > 0 ? ', required' : m < 0 ? ', excluded' : '');
      };
      b.onclick = () => {
        const g = state[key] ||= {};
        if (INCL.has(key)) { g[v] ? delete g[v] : g[v] = 1; } // include-only facets: one tap requires, another clears
        else if (!g[v]) g[v] = 1; else if (g[v] > 0) g[v] = -1; else delete g[v];
        try { localStorage.filters = JSON.stringify(state); } catch {}
        paint(); render();
      };
      paint(); return b;
    }));
    d.append(el('summary', title), box); return d;
  }));
}

// The open spell is in the address (#fireball), so it can be linked and the back button closes it.
const home = () => location.pathname + location.search;
function show(s, fromAddress) {
  const d = $('#detail'); d.style.setProperty('--c', COLORS[s.school]);
  if (!fromAddress) history[d.open ? 'replaceState' : 'pushState']({...(d.open && history.state), spell: !d.open || !!history.state?.spell}, '', '#' + encodeURIComponent(s.id));
  const add = el('button', '', 'primary'), text = () => add.textContent = favs.has(s.id) ? 'Remove from spellbook' : 'Add to spellbook';
  add.onclick = () => { toggleBook(s); text(); }; text();
  const close = el('button', 'Close'); close.onclick = () => d.close();
  const dl = el('dl');
  [['Casting time', s.time], ['Range', s.range, 'dist'], ['Components', s.comp.join(', ') + (s.material ? ` (${s.material})` : '')],
   ['Duration', (s.conc ? 'Concentration, ' : '') + s.duration], ['Saving throw', s.save, 'save'], ['Damage', s.damage.join(', '), 'dice'],
   ['Classes', s.classes.join(', ')], ['Source', s.source]]
    .forEach(([k, v, cls]) => v && dl.append(el('dt', k), el('dd', v, cls)));
  const share = el('button', 'Copy link'); share.hidden = s.id.startsWith('my-'); // imported spells only exist on this device
  share.onclick = async () => {
    try { await navigator.clipboard.writeText(location.href); share.textContent = 'Link copied'; } catch { share.textContent = 'Copy failed'; }
  };
  const twins = spells.filter(o => o !== s && !o.stub && fold(o.name) === fold(s.name)), other = el('p', twins.length ? 'Other versions: ' : '', 'twins');
  other.append(...twins.map(o => { const b = el('button', o.source); b.onclick = () => show(o); return b; }));
  const card = el('button', 'Print'); card.onclick = () => { d.close(); openPrinter([s]); };
  d.replaceChildren(el('h2', s.name), el('div', levelName(s) + (s.ritual ? ' (ritual)' : ''), 'meta'), add, card, share, close, dl,
    ...blocks(s.desc), ...blocks(s.higher.map((t, i) => i ? t : '**At higher levels:** ' + t)), ...(twins.length ? [other] : []));
  if (s.stub) {
    const note = el('textarea'); note.rows = 8; note.placeholder = 'Type or paste your notes from your book';
    const shown = el('p'), paint = () => shown.replaceChildren(...hi(note.value));
    try { note.value = localStorage['note:' + s.id] || ''; } catch {}
    note.oninput = () => { try { localStorage['note:' + s.id] = note.value; } catch {} paint(); };
    paint(); d.append(shown, note);
  }
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}
$('#detail').onclose = () => {
  if (history.state?.spell) history.back(); else if (location.hash) history.replaceState(null, '', home());
};
$('#detail').onclick = e => { if (e.target === e.currentTarget) { // tap outside the card
  const r = e.target.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.target.close();
} };
// sharing: the character travels inside the link (#share=…, gzip + base64url), no server involved
const pipe = (data, stream) => new Response(new Blob([data]).stream().pipeThrough(stream));
async function pack(value) {
  const bytes = new Uint8Array(await pipe(JSON.stringify(value), new CompressionStream('gzip')).arrayBuffer());
  return btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function unpack(text) {
  const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  return JSON.parse(await pipe(bytes, new DecompressionStream('gzip')).text());
}
$('#char-share').onclick = async e => {
  const button = e.target, {id, name} = char();
  let url;
  try {
    const custom = JSON.parse(localStorage.custom || '[]').filter(s => favs.has(s.id)); // imported spells the receiver may not have
    url = `${location.origin}${location.pathname}#share=${await pack({id, name, favs: [...favs], custom})}`;
  } catch { return alert('Could not create a share link in this browser.'); }
  try {
    if (navigator.share) return await navigator.share({title: `${name}'s spellbook`, url});
    await navigator.clipboard.writeText(url);
    button.textContent = 'Link copied'; setTimeout(() => button.textContent = 'Share', 2000);
  } catch (err) { if (err.name !== 'AbortError') prompt('Copy this link', url); }
};
async function receive(link) {
  try {
    const data = await unpack(link.match(/share=([\w-]+)/)[1]);
    if (!Array.isArray(data.favs)) throw new Error('no spells');
    const name = String(data.name || 'Shared character').slice(0, 30), id = String(data.id || newChar().id);
    let c = chars.list.find(c => c.id === id);
    if (!confirm(c ? `Add the shared spells to ${c.name}?` : `Add ${name} (${data.favs.length} spells) to your characters?`)) return;
    const mine = JSON.parse(localStorage.custom || '[]'), have = new Set(mine.map(s => s.id));
    const added = rowsOf(data.custom).map(clean).filter(s => !have.has(s.id)); // never overwrite your own version
    if (added.length) localStorage.custom = JSON.stringify([...mine, ...added]);
    if (!c) chars.list.push(c = {...newChar(name, []), id});
    c.favs = [...new Set([...c.favs, ...data.favs.map(String)])];
    chars.current = c.id; favs = new Set(c.favs); saveChars(); paintChars();
    load(); $('#tab-book').onclick();
  } catch { alert('This share link is damaged or incomplete.'); }
}
$('#char-add').onclick = () => { // an installed app cannot always open links itself
  const link = prompt('Paste a share link');
  if (link) receive(link);
};
function openAddress() {
  if (location.hash.startsWith('#share=')) {
    const link = location.hash;
    history.replaceState(null, '', home()); // don't ask again on reload
    return void receive(link);
  }
  let id = ''; try { id = decodeURIComponent(location.hash.slice(1)); } catch {}
  const s = id && spells.find(s => s.id === id);
  if (s) show(s, true); else if ($('#detail').open) $('#detail').close();
}

$('#q').oninput = $('#sort').onchange = $('#deep').onchange = render;
let count = 0;
const isOpen = () => $('#panel').classList.contains('show');
const label = () => $('#toggle').textContent = isOpen() ? '✕ Close' : count ? `Filters (${count})` : 'Filters';
let listY = 0;
history.scrollRestoration = 'manual';
const drawer = open => { // filters replace the list, so the page itself scrolls
  if (open === isOpen()) return;
  if (open) listY = scrollY;
  $('#panel').classList.toggle('show', open); document.body.classList.toggle('locked', open); label();
  scrollTo(0, open ? 0 : listY);
};
const shut = () => history.state?.filters ? history.back() : drawer(false);
$('#toggle').onclick = () => { if (isOpen()) return shut(); history.pushState({filters: true}, ''); drawer(true); };
$('#done').onclick = $('#close').onclick = shut;
addEventListener('popstate', () => { drawer(!!history.state?.filters); openAddress(); }); // phone back button closes filters and spells
addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) shut(); });
for (const v of ['all','book']) $('#tab-' + v).onclick = () => {
  view = v;
  for (const o of ['all','book']) $('#tab-' + o).ariaPressed = o === v;
  render(); scrollTo(0, 0);
};
new ResizeObserver(() => document.documentElement.style.setProperty('--h', $('header').offsetHeight + 'px')).observe($('header'));
$('#reset').onclick = () => { state = {}; try { delete localStorage.filters; } catch {} $('#q').value = ''; buildFilters(); render(); };
let base = [];
const list = v => [].concat(v || []).map(String);
// spells.json was appended over time and later batches omit fields older ones carry
// (damage/save/attack/area/tags). Fill them so filters and cards never see undefined.
function normalize(s) {
  for (const k of ['classes', 'comp', 'damage', 'higher', 'desc', 'tags']) if (!Array.isArray(s[k])) s[k] = [];
  for (const k of ['save', 'attack', 'area', 'material']) if (s[k] == null) s[k] = k === 'material' ? '' : null;
  for (const k of ['time', 'range', 'duration', 'source', 'school']) if (typeof s[k] !== 'string') s[k] = '';
  if (typeof s.name !== 'string' || !s.name) s.name = 'Unknown spell';
  if (!Number.isInteger(s.level)) s.level = 0;
  if (typeof s.conc !== 'boolean') s.conc = false;
  if (typeof s.ritual !== 'boolean') s.ritual = false;
  if (typeof s.heal !== 'boolean') s.heal = false;
  return s;
}
function clean(s) {
  if (!s.name || !Number.isInteger(s.level) || !s.school) throw new Error('Each spell needs name, level (number) and school.');
  const source = String(s.source || 'Imported'), school = String(s.school);
  return {id: `my-${source}-${s.name}`, name: String(s.name), level: s.level, school: school[0].toUpperCase() + school.slice(1).toLowerCase(), source,
    time: String(s.time || '1 action'), range: String(s.range || 'Self'), duration: String(s.duration || 'Instantaneous'),
    classes: list(s.classes), comp: list(s.comp), material: String(s.material || ''), conc: !!s.conc, ritual: !!s.ritual, heal: !!s.heal,
    damage: list(s.damage), save: s.save || null, attack: s.attack || null, area: s.area || null, desc: list(s.desc), higher: list(s.higher)};
}
function load() {
  let mine = [];
  try { mine = JSON.parse(localStorage.custom || '[]').map(clean); } catch {}
  const names = new Set(mine.map(s => s.name.toLowerCase()));
  spells = base.filter(s => !(s.stub && names.has(s.name.toLowerCase()))).concat(mine);
  for (const s of spells) normalize(s);
  for (const s of spells) s.key = fold(s.name);
  rows.clear(); buildFilters(); render();
}
const rowsOf = v => Array.isArray(v) ? v : [];
$('#backup').onclick = () => {
  let custom = [], notes = {};
  try {
    custom = JSON.parse(localStorage.custom || '[]');
    for (const k of Object.keys(localStorage)) if (k.startsWith('note:') && localStorage[k]) notes[k.slice(5)] = localStorage[k];
  } catch {}
  const a = el('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({favs: [...favs], characters: chars.list, custom, notes}, null, 1)], {type: 'application/json'}));
  a.download = 'spellbook-backup.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('#file').onchange = async e => {
  try {
    const data = JSON.parse(await e.target.files[0].text()), backup = Array.isArray(data?.favs);
    if (!backup && !Array.isArray(data)) throw new Error('Expected a list of spells or a spellbook backup.');
    const added = rowsOf(backup ? data.custom : data).map(clean);
    const all = new Map([...JSON.parse(localStorage.custom || '[]').map(clean), ...added].map(s => [s.id, s]));
    localStorage.custom = JSON.stringify([...all.values()]);
    if (backup) {
      // old backups hold a single list, which goes to the current character
      const saved = Array.isArray(data.characters) ? data.characters : [{id: char().id, favs: data.favs}];
      let restored = 0, first;
      for (const b of saved) {
        const name = String(b.name || 'My character').slice(0, 30);
        let c = chars.list.find(c => c.id === b.id) || chars.list.find(c => c.name === name);
        if (!c) chars.list.push(c = {...newChar(name, []), id: String(b.id || newChar().id)});
        const merged = new Set([...c.favs, ...rowsOf(b.favs).map(String)]);
        restored += merged.size - c.favs.length;
        c.favs = [...merged];
        first ??= c;
      }
      if (first && !char().favs.length) chars.current = first.id; // don't stay on an empty book
      favs = new Set(char().favs); saveChars(); paintChars();
      for (const [id, note] of Object.entries(data.notes || {})) localStorage['note:' + id] ||= String(note); // never overwrite a note
      load(); $('#status').textContent = `Backup restored: ${restored} spells added to your spellbooks, ${added.length} imported.`;
    } else { load(); $('#status').textContent = `Imported ${added.length} spells.`; }
  } catch (err) { $('#status').textContent = 'Import failed. ' + err.message; }
  e.target.value = '';
};
$('#unimport').onclick = () => { try { delete localStorage.custom; } catch {} load(); $('#status').textContent = 'Imported spells removed.'; };
// --- load diagnostics -------------------------------------------------
// The app is offline-first with a service worker; several things can go wrong
// (stale SW copy, bad server, corrupt localStorage, mid-write file). Record
// every step so the real failure is visible instead of a single generic message.
window.__diag = [];
const diag = (msg, extra) => {
  const line = extra ? `${msg} — ${extra}` : msg;
  window.__diag.push(line);
  console.warn('[spellbook]', line);
};
addEventListener('error', e => diag('window error', e.message + (e.error?.stack ? ' | ' + e.error.stack.split('\n')[1]?.trim() : '')));
addEventListener('unhandledrejection', e => diag('unhandled rejection', String(e.reason)));

// DecompressionStream('gzip') covers Chrome 80+/Safari 16.4+/Firefox 113+; older
// browsers get fflate (UMD, ~32 KB) instead. The local copy ships with the app,
// is cached by the service worker, and is only fetched on demand.
const FFLATE_URL = 'fflate.js';
let inflateGzip = null;
function inflateWithFFlate(bytes) {
  if (!inflateGzip) {
    const s = document.createElement('script');
    s.src = FFLATE_URL;
    document.head.appendChild(s);
    inflateGzip = new Promise((resolve, reject) => {
      s.onload = () => resolve(typeof self.fflate?.gunzip === 'function');
      s.onerror = () => reject(new Error('could not load fflate for gzip fallback'));
    });
  }
  return inflateGzip.then(ok => {
    if (!ok) throw new Error('fflate loaded but gunzip is missing');
    return new Promise((resolve, reject) => self.fflate.gunzip(bytes, (err, out) => err ? reject(err) : resolve(out)));
  });
}

const loaded = (async () => {
  try {
    diag(`location=${location.href} origin=${location.origin} secure=${window.isSecureContext} online=${navigator.onLine}`);
    const swStatus = navigator.serviceWorker ? await navigator.serviceWorker.ready.then(r => `${r.active?.state ?? 'none'}/${r.active?.scriptURL ?? 'no-controller'}`).catch(e => 'ready-failed: ' + e.message) : 'no-sw-support';
    diag('serviceWorker: ' + swStatus);
    diag(`storage: chars=${localStorage.chars?.length ?? 'none'} custom=${localStorage.custom?.length ?? 'none'} filters=${localStorage.filters?.length ?? 'none'} keys=${Object.keys(localStorage).length}`);
    const t0 = performance.now();
    const r = await fetch('spells.json.gz', {cache: 'no-store'});
    diag(`fetch spells.json.gz: HTTP ${r.status} ${r.statusText}, content-type=${r.headers.get('content-type')}, content-length=${r.headers.get('content-length')}, ${Math.round(performance.now() - t0)} ms`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = await r.arrayBuffer();
    diag(`fetched ${buf.byteLength} bytes`);
    let text;
    if (typeof DecompressionStream !== 'undefined') {
      const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
      text = await new Response(stream).text();
    } else {
      diag('no DecompressionStream, loading fflate fallback');
      text = new TextDecoder().decode(await inflateWithFFlate(new Uint8Array(buf)));
    }
    diag(`inflated: ${text.length} chars`);
    const d = JSON.parse(text); // throws SyntaxError if the response is truncated or HTML
    diag(`parsed: ${Array.isArray(d) ? d.length + ' entries' : 'NOT a list: ' + typeof d}`);
    if (Array.isArray(d) && d.length) diag(`first entry: ${JSON.stringify(d[0]).slice(0, 120)}`);
    base = d; load(); openAddress();
    diag(`load() done: spells=${spells.length} rows rendered`);
  } catch (err) {
    diag(`LOAD FAILED: ${err?.name}: ${err?.message}`, err?.stack?.split('\n').slice(1, 3).map(s => s.trim()).join(' | '));
    $('#count').textContent = 'Spells did not load — see console for details (window.__diag).';
    const box = el('pre', '', '');
    box.style.cssText = 'position:fixed;inset:auto 8px 8px 8px;max-height:40vh;overflow:auto;background:#111;color:#0f0;font:11px monospace;padding:8px;z-index:9999;white-space:pre-wrap';
    box.textContent = window.__diag.join('\n') + '\n\n' + (err?.stack || '');
    box.id = 'diag-box';
    document.body.appendChild(box);
    diag('diagnostic box appended to page');
  }
})();
loaded.catch(() => {});

// Offline use: sw.js keeps a copy of the app on the device
let fresh = false;
function network() {
  $('#net').hidden = !fresh && navigator.onLine;
  $('#net-text').textContent = fresh ? 'A new version is ready.' : 'Offline. Everything still works from your saved copy.';
  $('#reload').hidden = !fresh;
}
addEventListener('offline', network); addEventListener('online', network); network();
$('#reload').onclick = () => location.reload();
if ('serviceWorker' in navigator) {
  const sw = navigator.serviceWorker, say = t => $('#offline').textContent = t;
  const check = () => navigator.onLine && sw.controller?.postMessage('check');
  sw.onmessage = e => { if (e.data === 'updated') { fresh = true; network(); } };
  say('Saving a copy for offline use.');
  const known = !!sw.controller; // on a first visit the copy is brand new, nothing to check
  sw.register('sw.js').then(reg => {
    const worker = reg.installing;
    if (worker) worker.onstatechange = () => { if (worker.state === 'redundant' && !reg.active) say('The offline copy could not be saved. It will be tried again next time.'); };
  }).catch(() => known || say('Offline use is not available in this browser.'));
  sw.ready.then(() => say('Saved on this device, works offline.'));
  loaded.then(() => known && check(), () => {});
  addEventListener('online', check);
} else $('#offline').textContent = 'Offline use needs HTTPS and a browser with service workers.';
if (matchMedia('(display-mode: standalone)').matches) navigator.storage?.persist?.(); // installed: ask the browser not to clear the data
addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); $('#install').hidden = false;
  $('#install').onclick = () => { e.prompt(); $('#install').hidden = true; };
});
addEventListener('appinstalled', () => $('#install').hidden = true);
