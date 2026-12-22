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
  ['tags','Concentration, ritual, effect', s => [...yes(s.conc,'Concentration'), ...yes(s.ritual,'Ritual'), ...yes(s.heal,'Healing'), ...yes(s.damage.length,'Deals damage'), ...yes(s.higher.length,'Scales with slot')]],
  ['comp','Components', s => [...s.comp, ...yes(/\d\s*gp/i.test(s.material),'Costly material'), ...yes(/consume/i.test(s.material),'Consumed material')]],
  ['damage','Damage type', s => s.damage],
  ['save','Saving throw', s => s.save ? [s.save] : []],
  ['attack','Spell attack', s => s.attack ? [s.attack] : []],
  ['area','Area shape', s => s.area ? [s.area] : []],
  ['range','Range', s => [s.range.split(' (')[0]]],
  ['duration','Duration', s => [s.duration.replace(/^up to /i,'').toLowerCase()]]
];
let view = 'all', spells = [], favs = new Set(), state = {}; // state[key] = {value: 1 include | -1 exclude}
try { favs = new Set(JSON.parse(localStorage.favs || '[]')); } catch {}
try { state = JSON.parse(localStorage.filters || '{}'); } catch {}

const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
const levelName = s => s.level ? `Level ${s.level} ${s.school.toLowerCase()}` : `${s.school} cantrip`;

function matches(s) {
  const q = $('#q').value.trim().toLowerCase();
  if (q && !(s.name + ($('#deep').checked ? ' ' + s.desc.join(' ') : '')).toLowerCase().includes(q)) return false;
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
  try { localStorage.favs = JSON.stringify([...favs]); } catch {}
  render();
}

const MARK = /(\b(?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+sav(?:ing throws?|es?))|(\b\d+d\d+(?:\s*\+\s*\d+)?(?:\s+(?:acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\s+damage)?)|(\b\d[\d,]*[- ](?:foot|feet|miles?)\b(?:[- ](?:radius|cone|cube|line|sphere|cylinder))?)/gi;
const hi = text => text.split(MARK).map((part, i) => part && i % 4 ? el('span', part, ['', 'save', 'dice', 'dist'][i % 4]) : part || '');
const rich = (tag, text, cls) => { const e = el(tag, '', cls); e.append(...hi(text)); return e; };

function row(s) {
  const li = el('li'); li.style.setProperty('--c', COLORS[s.school]);
  const open = el('button', '', 'open'), main = el('span'), meta = el('span', '', 'meta');
  meta.append([s.school, ...yes(s.conc,'Concentration'), ...yes(s.ritual,'Ritual'), s.source].join(', '));
  if (s.save) meta.append(' ', el('b', s.save + ' save', 'save'));
  const small = el('span', s.stub && !s.time ? 'Name and school only' : `${s.time.split(',')[0]}, `, 'meta small'); small.append(el('b', s.range, 'dist'));
  main.append(el('span', s.name, 'name'), meta, small);
  open.append(main, el('span', s.time.split(',')[0], 'col'), el('span', s.range, 'col dist'));
  open.onclick = () => show(s);
  li.append(open); return li;
}

function render() {
  const sort = $('#sort').value, book = view === 'book';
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
  $('#print-book').hidden = !(book && favs.size);
  $('#tab-book').textContent = `My spellbook (${favs.size})`;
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
      const paint = () => { const m = (state[key] || {})[v]; b.className = m > 0 ? 'inc' : m < 0 ? 'exc' : ''; b.ariaLabel = v + (m > 0 ? ', required' : m < 0 ? ', excluded' : ''); };
      b.onclick = () => {
        const g = state[key] ||= {};
        if (!g[v]) g[v] = 1; else if (g[v] > 0) g[v] = -1; else delete g[v];
        try { localStorage.filters = JSON.stringify(state); } catch {}
        paint(); render();
      };
      paint(); return b;
    }));
    d.append(el('summary', title), box); return d;
  }));
}

function show(s) {
  const d = $('#detail'); d.style.setProperty('--c', COLORS[s.school]);
  const add = el('button', '', 'primary'), text = () => add.textContent = favs.has(s.id) ? 'Remove from spellbook' : 'Add to spellbook';
  add.onclick = () => { toggleBook(s); text(); }; text();
  const close = el('button', 'Close'); close.onclick = () => d.close();
  const dl = el('dl');
  [['Casting time', s.time], ['Range', s.range, 'dist'], ['Components', s.comp.join(', ') + (s.material ? ` (${s.material})` : '')],
   ['Duration', (s.conc ? 'Concentration, ' : '') + s.duration], ['Saving throw', s.save, 'save'], ['Damage', s.damage.join(', '), 'dice'],
   ['Classes', s.classes.join(', ')], ['Source', s.source]]
    .forEach(([k, v, cls]) => v && dl.append(el('dt', k), el('dd', v, cls)));
  const card = el('button', 'Print'); card.onclick = () => { d.close(); openPrinter([s]); };
  d.replaceChildren(el('h2', s.name), el('div', levelName(s) + (s.ritual ? ' (ritual)' : ''), 'meta'), add, card, close, dl,
    ...s.desc.map(t => rich('p', t)), ...s.higher.map(t => rich('p', 'At higher levels: ' + t)));
  if (s.stub) {
    const note = el('textarea'); note.rows = 8; note.placeholder = 'Type or paste your notes from your book';
    const shown = el('p'), paint = () => shown.replaceChildren(...hi(note.value));
    try { note.value = localStorage['note:' + s.id] || ''; } catch {}
    note.oninput = () => { try { localStorage['note:' + s.id] = note.value; } catch {} paint(); };
    paint(); d.append(shown, note);
  }
  d.showModal(); d.scrollTop = 0;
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
addEventListener('popstate', () => drawer(false)); // phone back button closes filters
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
function clean(s) {
  if (!s.name || !Number.isInteger(s.level) || !s.school) throw new Error('Each spell needs name, level (number) and school.');
  const source = String(s.source || 'Imported');
  return {id: `my-${source}-${s.name}`, name: String(s.name), level: s.level, school: String(s.school), source,
    time: String(s.time || '1 action'), range: String(s.range || 'Self'), duration: String(s.duration || 'Instantaneous'),
    classes: list(s.classes), comp: list(s.comp), material: String(s.material || ''), conc: !!s.conc, ritual: !!s.ritual, heal: !!s.heal,
    damage: list(s.damage), save: s.save || null, attack: s.attack || null, area: s.area || null, desc: list(s.desc), higher: list(s.higher)};
}
function load() {
  let mine = [];
  try { mine = JSON.parse(localStorage.custom || '[]').map(clean); } catch {}
  const names = new Set(mine.map(s => s.name.toLowerCase()));
  spells = base.filter(s => !(s.stub && names.has(s.name.toLowerCase()))).concat(mine); buildFilters(); render();
}
$('#file').onchange = async e => {
  try {
    const added = JSON.parse(await e.target.files[0].text()).map(clean);
    const all = new Map([...JSON.parse(localStorage.custom || '[]').map(clean), ...added].map(s => [s.id, s]));
    localStorage.custom = JSON.stringify([...all.values()]);
    load(); $('#status').textContent = `Imported ${added.length} spells.`;
  } catch (err) { $('#status').textContent = 'Import failed. ' + err.message; }
  e.target.value = '';
};
$('#unimport').onclick = () => { try { delete localStorage.custom; } catch {} load(); $('#status').textContent = 'Imported spells removed.'; };
fetch('spells.json').then(r => r.json()).then(d => { base = d; load(); })
  .catch(() => $('#count').textContent = 'Spells did not load. Serve this folder over HTTP, then reload.');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
