// js/family.js — family.html's script (v9.01). The link is family.html#<id>.<server>:
// it reads that wishlist from the owner's server, keeps the last copy for places
// with no signal, and lets family mark a figure as bought ("Got it").
import { esc, wantCard, wantGroups, wantTag, zoomPictures, pictureFallback } from './wantcards.js';

const IMG = 'https://raw.githubusercontent.com/shkankin/motu-images/main/images/';
const $ = id => document.getElementById(id);
const get = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: works, just not offline */ } };
const LINK = /^#?([A-Za-z0-9_-]{20,40})\.([a-z0-9-]+\.[a-z0-9-]+)$/i;

// Opened without the link's end (some home screens drop it): the last list seen here.
const link = LINK.exec(location.hash) || LINK.exec(get('motu-fam-last') || '');
const api = link && `https://${link[2]}.workers.dev/family/${link[1]}`;
const SAVED = link && 'motu-fam-' + link[1], MINE = SAVED + '-mine';
let data = null, query = '', fresh = false, busy = null;
// Marks made here: shown at once, sent when there is signal, and trusted over the
// server for two minutes (it can take a minute to repeat a change back).
let mine = (link && get(MINE)) || {};

const got = () => {
  const s = new Set(data?.got || []);
  for (const [id, m] of Object.entries(mine)) if (!m.sent || Date.now() - m.at < 120000) { if (m.on) s.add(id); else s.delete(id); }
  return s;
};
const ask = (url, opt = {}) => fetch(url, { cache: 'no-store', ...opt, signal: AbortSignal.timeout?.(12000) });
const when = t => { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' }); };
const message = (h, p) => { $('list').innerHTML = `<div class="state"><h2>${esc(h)}</h2><p>${esc(p)}</p></div>`; $('sub').textContent = ''; $('tools').hidden = $('tip').hidden = true; };

function draw() {
  if (!data) return;
  const bought = got(), items = data.items.map(it => ({ ...it, img: /^[A-Za-z0-9._-]+(\?v=[0-9a-z]+)?$/.test(it.i || '') ? IMG + it.i : '' }));
  const need = items.filter(it => !bought.has(it.id));
  $('sub').textContent = `${need.length} figure${need.length === 1 ? '' : 's'} still wanted`;
  $('tools').hidden = !items.length;
  const pending = Object.values(mine).some(m => !m.sent);
  $('note').textContent = !fresh && !busy ? `No connection. This is the list from ${when(data.saved)}.${pending ? ' What you marked is sent when you’re back online.' : ''}` : '';
  const digits = query.replace(/\D/g, ''), words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = it => !words.length || (digits.length >= 4 && String(it.u || '').includes(digits)) || words.every(w => `${it.n} ${wantTag(it)} ${it.ln} ${it.y || ''}`.toLowerCase().includes(w));
  const card = on => it => wantCard(it, { cls: on ? 'owned' : '', below: `<button class="got" data-got="${esc(it.id)}" aria-pressed="${on}">${on ? 'Undo' : 'Got it'}</button>`, side: '' });
  const a = need.filter(hit), b = items.filter(it => bought.has(it.id)).filter(hit);
  $('list').innerHTML = (a.length ? wantGroups(a, card(false)) : '')
    + (b.length ? `<h2 class="shared-group">Already bought <span>${b.length}</span></h2>${b.map(card(true)).join('')}` : '')
    || (words.length ? `<div class="state"><h2>Not on the list</h2><p>Nothing here matches “${esc(query)}”.</p></div>` : '<div class="state"><h2>Nothing wanted right now</h2><p>New figures show up here by themselves.</p></div>');
}

async function load() {
  if (busy) return busy;
  busy = (async () => {
    try {
      const r = await ask(api);
      if (r.status === 404) {
        const e = await r.json().catch(() => ({}));
        if (e.error !== 'gone') throw new Error('server');
        data = null; try { localStorage.removeItem(SAVED); localStorage.removeItem(MINE); } catch { /* nothing kept */ }
        message('This list isn’t shared any more', 'Ask for a new link.');
        return;
      }
      if (!r.ok) throw new Error('server');
      const d = await r.json();
      data = { items: Array.isArray(d.items) ? d.items : [], got: Array.isArray(d.got) ? d.got : [], saved: Date.now() };
      fresh = true; put(SAVED, data);
    } catch { fresh = false; }
  })();
  await busy; busy = null;
  if (data) draw(); else if (!$('list').querySelector('.state h2')) message('Couldn’t load the list', 'Check your connection. It tries again by itself.');
}

async function flush() {
  for (const [id, m] of Object.entries(mine)) {
    if (m.sent) { if (Date.now() - m.at > 120000) delete mine[id]; continue; }
    try {
      const r = await ask(api + '/got', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, on: m.on }) });
      if (!r.ok && r.status !== 400 && r.status !== 404) break;   // 400/404: no longer on the list
      if (mine[id] === m) mine[id] = { ...m, sent: true, at: Date.now() };
    } catch { fresh = false; break; }
  }
  put(MINE, mine);
}
// The card moves to the end of the list, so a mistaken tap can be taken back here.
let barTimer = null;
function mark(id, on) {
  mine[id] = { on, at: Date.now(), sent: false };
  put(MINE, mine); draw(); flush().then(draw);
  clearTimeout(barTimer);
  $('bar').hidden = !on;
  if (!on) return;
  $('barText').textContent = `${data.items.find(it => it.id === id)?.n || 'Figure'} marked as bought`;
  $('barUndo').onclick = () => mark(id, false);
  barTimer = setTimeout(() => { $('bar').hidden = true; }, 8000);
}
const sync = async () => { await flush(); await load(); };

pictureFallback();
if (!link) message('Open this page from its link', 'Use the link you were sent.');
else {
  put('motu-fam-last', '#' + link[1] + '.' + link[2]);
  if (!location.hash) history.replaceState(null, '', '#' + link[1] + '.' + link[2]);
  zoomPictures($('list'));
  data = get(SAVED); busy = null;
  if (data?.items) { fresh = true; draw(); } else data = null;   // the saved copy at once, then the current one
  sync();
  $('q').addEventListener('input', e => { query = e.target.value.trim(); draw(); });
  $('list').addEventListener('click', e => {
    const b = e.target.closest('[data-got]'); if (!b) return;
    mark(b.dataset.got, b.getAttribute('aria-pressed') !== 'true');
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
  window.addEventListener('online', sync);
  window.addEventListener('hashchange', () => location.reload());
  setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 60000);
  // How to keep it: only in a browser tab, until closed.
  const ios = /iPhone|iPad/.test(navigator.userAgent), app = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (!app && !get('motu-fam-tip') && (ios || /Android/.test(navigator.userAgent))) {
    $('tipText').textContent = ios ? 'Tap Share, then “Add to Home Screen”.' : 'Tap ⋮, then “Add to Home screen”.';
    $('tip').hidden = false;
    $('tipX').addEventListener('click', () => { put('motu-fam-tip', 1); $('tip').hidden = true; });
  }
  // The app's service worker keeps this page and its pictures for places with no signal.
  navigator.serviceWorker?.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}
