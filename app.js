'use strict';
{
const BATCH = 20;
const HANDLE = 'BlkoJa';
// Post length in characters. 280 is the limit for free X accounts.
const LENGTH_MAX = 2 * 280;
const LENGTH_DEFAULT = 150;
const $ = id => document.getElementById(id);
const twoColumns = matchMedia('(min-width:1060px)');
const dark = matchMedia('(prefers-color-scheme:dark)');

// URL parameters double as the state, so any filtered view can be shared as a link.
const KEYS = ['q', 'category', 'source', 'scope', 'region', 'year', 'quarter', 'min', 'sort'];
let state = {}, tags, posts, regionById, results = [], shown = 0, columns = [];

// Lower-case and strip diacritics one character at a time, so match positions stay valid in the original text.
const fold = s => s.replace(/[\u00c0-\u024f]/g, c => c.normalize('NFD')[0]).toLowerCase();
const words = () => fold(state.q || '').split(/\s+/).filter(Boolean);

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/* ---------- data ---------- */

function prepare(raw) {
  const known = {
    category: new Set(tags.category.options.map(o => o.id)),
    source: new Set(tags.source.options.map(o => o.id)),
    region: new Set(regionById.keys()),
  };
  return raw.map(p => {
    const id = /^https:\/\/(?:x|twitter)\.com\/\w+\/status\/(\d+)/.exec(p.url || '')?.[1];
    const [year, month] = p.date.split('-');
    const categories = [].concat(p.category || []);
    const regions = p.regions || [];
    for (const [kind, values] of [['category', categories], ['source', [p.source]], ['region', regions]])
      for (const v of values) if (!known[kind].has(v)) console.warn(`Neznámý štítek ${kind}: ${v}`, p);

    const scope = [];
    if (regions.includes(tags.homeRegion)) scope.push('domestic');
    if (regions.some(r => r !== tags.homeRegion)) scope.push('international');
    // A post about Germany also belongs to every group that contains Germany.
    const region = tags.regions
      .filter(r => regions.includes(r.id) || r.members?.some(m => regions.includes(m)))
      .map(r => r.id);
    return {
      ...p, id, regions, haystack: fold(p.text || ''), length: [...(p.text || '')].length,
      facets: { category: categories, source: [p.source], scope, region, year: [year], quarter: [String(Math.ceil(month / 3))] },
    };
  }).sort((a, b) => b.date.localeCompare(a.date));
}

// An empty value means the default, so ordinary links stay short.
const minLength = () => (state.min === '' ? LENGTH_DEFAULT : Number(state.min));

function matching(ignore = []) {
  const w = words();
  const active = ['category', 'source', 'scope', 'region', 'year', 'quarter'].filter(k => state[k] && !ignore.includes(k));
  const min = ignore.includes('min') ? 0 : minLength();
  return posts.filter(p => p.length >= min && active.every(k => p.facets[k].includes(state[k])) && w.every(x => p.haystack.includes(x)));
}

function tally(list, key) {
  const n = {};
  for (const p of list) for (const v of p.facets[key]) n[v] = (n[v] || 0) + 1;
  return n;
}

/* ---------- state ---------- */

function readUrl() {
  const params = new URLSearchParams(location.search);
  state = Object.fromEntries(KEYS.map(k => [k, params.get(k) || '']));
  $('q').value = state.q;
  if (!/^\d{1,3}$/.test(state.min) || +state.min > LENGTH_MAX) state.min = '';
}

function update(change, replace = false) {
  Object.assign(state, change);
  if (state.scope !== 'international') state.region = '';
  if (!state.year) state.quarter = '';
  const params = new URLSearchParams(KEYS.filter(k => state[k]).map(k => [k, state[k]]));
  const url = location.pathname + (params.size ? '?' + params : '');
  try { history[replace ? 'replaceState' : 'pushState'](null, '', url); } catch { /* sandboxed preview */ }
  render();
}

/* ---------- filters ---------- */

function option(key, id, label, count) {
  const on = state[key] === id;
  const b = el('button', { type: 'button', id: `f-${key}-${id}`, disabled: !count && !on }, label);
  b.setAttribute('aria-pressed', on);
  b.onclick = () => update({ [key]: on ? '' : id, ...(key === 'year' && { quarter: '' }) });
  return b;
}

const row = (buttons, cls = '') => el('div', { className: 'opts ' + cls }, ...buttons);
const group = (label, ...rows) => el('fieldset', {}, el('legend', { textContent: label }), ...rows);

function renderFilters() {
  const focused = document.activeElement?.id;
  const simple = key => {
    const n = tally(matching(key === 'scope' ? ['scope', 'region'] : [key]), key);
    return row(tags[key].options.map(o => option(key, o.id, o.label, n[o.id])));
  };

  const scope = group(tags.scope.label, simple('scope'));
  const groups = [group(tags.category.label, simple('category')), group(tags.source.label, simple('source')), scope];

  if (state.scope === 'international') {
    const n = tally(matching(['region']), 'region');
    groups.push(group('Země nebo skupina zemí', row(tags.regions
      .filter(r => r.id !== tags.homeRegion && (n[r.id] || state.region === r.id))
      .map(r => option('region', r.id, r.label, n[r.id])))));
  }

  const inTime = matching(['year', 'quarter']);
  const perYear = tally(inTime, 'year');
  const perQuarter = {};
  for (const p of inTime) { const k = p.facets.year[0] + p.facets.quarter[0]; perQuarter[k] = (perQuarter[k] || 0) + 1; }
  const years = [...new Set(posts.map(p => p.facets.year[0]))].sort().reverse();
  const time = [row(years.reverse().map(y => option('year', y, y, perYear[y])), 'years')];
  if (state.year) time.push(row([...'1234'].map(q => option('quarter', q, 'Q' + q, perQuarter[state.year + q])), 'quarters'));
  groups.push(group('Období', ...time));

  $('facets').replaceChildren(...groups);
  if (focused?.startsWith('f-')) $(focused)?.focus({ preventScroll: true });
}

/* ---------- feed ---------- */

function highlighted(text) {
  const w = words();
  const p = el('p');
  if (!w.length) { p.textContent = text; return p; }
  const pattern = new RegExp(w.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  let end = 0;
  for (const m of fold(text).matchAll(pattern)) {
    p.append(text.slice(end, m.index), el('mark', { textContent: text.slice(m.index, m.index + m[0].length) }));
    end = m.index + m[0].length;
  }
  p.append(text.slice(end));
  return p;
}

const formatDate = d => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'long', year: 'numeric' });
};

const who = () => el('div', { className: 'who' }, el('i', { textContent: 'AM' }), el('div', {}, el('b', { textContent: 'Anton Musil' }), el('span', { textContent: '@BlkoJa' })));

function card(p) {
  const meta = el('div', { className: 'meta' });
  const tag = (label, change) => meta.append(el('button', { type: 'button', textContent: label, onclick: () => { update(change); scrollTo(0, 0); } }));
  for (const key of ['category', 'source'])
    for (const o of tags[key].options) if (p.facets[key].includes(o.id)) tag(o.label, { [key]: o.id });
  for (const id of p.regions) {
    const r = regionById.get(id);
    if (r) tag(r.label, id === tags.homeRegion ? { scope: 'domestic' } : { scope: 'international', region: id });
  }

  const footer = el('footer', {}, el('time', { dateTime: p.date, textContent: formatDate(p.date) }), ' · ');
  if (p.id) footer.append(el('a', { href: `https://x.com/${HANDLE}/status/${p.id}`, rel: 'noopener', textContent: 'Zobrazit na X' }));
  else footer.append('Ukázka, není to skutečný příspěvek');
  const body = el('div', { className: 'embed' }, el('blockquote', { className: 'post' }, who(), highlighted(p.text || ''), footer));
  const article = el('article', {}, body, meta);
  if (p.id) { body.dataset.id = p.id; embeds.observe(body); }
  return article;
}

function appendBatch() {
  for (const p of results.slice(shown, shown += BATCH)) {
    const shortest = columns.reduce((a, b) => (b.offsetHeight < a.offsetHeight ? b : a));
    shortest.append(card(p));
  }
}

function render() {
  renderFilters();
  results = matching();
  if (state.sort === 'oldest') results.reverse();
  shown = 0;
  embeds.disconnect();

  const n = results.length;
  $('min').value = minLength();
  showLength();
  const form = new Intl.PluralRules('cs').select(n);
  $('count').textContent = `${n.toLocaleString('cs-CZ')} ${{ one: 'příspěvek', few: 'příspěvky' }[form] || 'příspěvků'}`;
  const active = KEYS.filter(k => state[k] && k !== 'q' && k !== 'sort').length;
  $('clear').hidden = !active && !state.q;
  $('toggle').textContent = active ? `Filtry (${active})` : 'Filtry';
  $('sort').textContent = state.sort === 'oldest' ? 'Od nejstarších' : 'Od nejnovějších';

  columns = Array.from({ length: twoColumns.matches ? 2 : 1 }, () => el('div', { className: 'col' }));
  $('feed').replaceChildren(...columns);
  if (n) appendBatch();
  else {
    const message = el('p', { className: 'empty', textContent: 'Nic neodpovídá. ' });
    if (matching(['min']).length) message.append(el('button', { type: 'button', textContent: 'Zobrazit i kratší příspěvky', onclick: () => update({ min: '0' }) }));
    else message.append('Zkuste jiné slovo nebo zrušte některý filtr.');
    $('feed').replaceChildren(message);
  }
  // Re-observing makes the observer report again even if the sentinel never left the screen.
  more.disconnect();
  more.observe($('more'));
}

/* ---------- official X embeds, loaded only when a post nears the screen ---------- */

let widgets;
function loadWidgets() {
  return widgets ||= new Promise((resolve, reject) => {
    const s = el('script', { src: 'https://platform.twitter.com/widgets.js', async: true });
    s.onload = () => window.twttr.ready(resolve);
    s.onerror = reject;
    document.head.append(s);
  });
}

// The text card stays in place if X is blocked or the post has been deleted.
async function embed(body) {
  const holder = el('div');
  holder.style.cssText = 'height:0;overflow:hidden';
  try {
    const twttr = await loadWidgets();
    if (!body.isConnected) return;
    body.append(holder);
    const tweet = await twttr.widgets.createTweet(body.dataset.id, holder, { lang: 'cs', dnt: true, theme: dark.matches ? 'dark' : 'light' });
    if (!tweet) return holder.remove();
    body.querySelector('.post').remove();
    holder.style.cssText = '';
  } catch { holder.remove(); }
}

const embeds = new IntersectionObserver(entries => {
  for (const e of entries) if (e.isIntersecting) { embeds.unobserve(e.target); embed(e.target); }
}, { rootMargin: '600px' });

const more = new IntersectionObserver(([e]) => {
  if (!e.isIntersecting || shown >= results.length) return;
  appendBatch();
  more.disconnect();
  more.observe($('more'));
}, { rootMargin: '800px' });

/* ---------- start ---------- */

function showLength() {
  const v = +$('min').value;
  const text = v ? `od ${v} znaků` : 'všechny';
  $('length').textContent = text;
  $('min').setAttribute('aria-valuetext', text);
  $('min').style.setProperty('--at', v / LENGTH_MAX * 100 + '%');
}
let sliding;
$('min').max = LENGTH_MAX;
$('min').oninput = () => {
  showLength();
  clearTimeout(sliding);
  sliding = setTimeout(() => update({ min: +$('min').value === LENGTH_DEFAULT ? '' : $('min').value }, true), 120);
};

let typing;
$('q').oninput = () => { clearTimeout(typing); typing = setTimeout(() => update({ q: $('q').value.trim() }, true), 150); };
$('toggle').onclick = () => $('toggle').setAttribute('aria-expanded', $('filters').classList.toggle('open'));
function showTags(on) {
  $('feed').classList.toggle('tagged', on);
  $('tags').textContent = on ? 'Skrýt štítky' : 'Zobrazit štítky';
  try { localStorage.setItem('tags', on ? '1' : ''); } catch { /* storage blocked */ }
}
let tagged = false;
try { tagged = !!localStorage.getItem('tags'); } catch { /* storage blocked */ }
showTags(tagged);
$('tags').onclick = () => showTags(!$('feed').classList.contains('tagged'));
$('sort').onclick = () => update({ sort: state.sort ? '' : 'oldest' });
$('clear').onclick = () => { clearTimeout(typing); clearTimeout(sliding); $('q').value = ''; update(Object.fromEntries(KEYS.filter(k => k !== 'sort').map(k => [k, '']))); };
addEventListener('popstate', () => { readUrl(); render(); });
twoColumns.addEventListener('change', () => posts && render());

const load = async path => {
  const r = await fetch(path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
};

Promise.all([load('data/tags.json'), load('data/posts.json')]).then(([t, p]) => {
  tags = t;
  regionById = new Map(tags.regions.map(r => [r.id, r]));
  posts = prepare(p);
  readUrl();
  render();
}).catch(err => {
  console.error(err);
  $('feed').replaceChildren(el('p', { className: 'empty', textContent: 'Příspěvky se nepodařilo načíst. Zkuste stránku obnovit.' }));
});
}
