// js/desktop.js — desktop.html's script (desktop v1.16, review #60).
// Moved out of the page so desktop.html can carry the same strict CSP as the
// app (script-src 'self', no inline script or handlers): this page reads the
// same origin's storage as the admin tools, so it must not be the weak spot.
// The two inline onerror image fallbacks became one delegated listener below.

// Broken figure images → a placeholder dash (was an inline onerror per <img>).
document.addEventListener('error', e => {
  const t = e.target;
  if (!t || t.tagName !== 'IMG' || !t.dataset || !t.dataset.fallback) return;
  const ph = document.createElement('span');
  ph.className = t.dataset.fallback;
  ph.textContent = '—';
  t.replaceWith(ph);
}, true);

import { hydrate, bigGet, bigPatch, idbAvailable, readFailed, readFresh, seqOf, journalRecover, journalWrite, journalClearOwn, onRemoteWrite } from './idb-store.js';
import * as St from './state.js';
// v8.93 FIX: this page always comes fresh, but while an update waits for "tap to
// restart" state.js is still the older version's. Naming something it doesn't have
// yet in an import stops the whole page, so what's new is asked for this way.
// (v8.99: the page now comes with the app's version, from the same cache.)
const { SUBLINES } = St, figPicURL = St.figPicURL || (f => `${IMG}/${f.slug}.jpg`);

// ── Constants (mirror state.js) ──────────────────────────────────────
const ROOT = 'https://raw.githubusercontent.com/shkankin/motu-images/main';
const FIGS_URL = ROOT + '/figures.json';
const IMG = ROOT + '/images';
const COLL_KEY = 'motu-c2';
const STATUSES = ['owned','wishlist','ordered','for-sale'];
const STATUS_LABEL = {owned:'Owned', wishlist:'Wishlist', ordered:'Ordered', 'for-sale':'For Sale'};
const STATUS_DOT = {owned:'var(--owned)', wishlist:'var(--wishlist)', ordered:'var(--ordered)', 'for-sale':'var(--sale)'};
const LINE_NAME = {
  origins:'Origins', masterverse:'Masterverse', 'kids-core':'Kids Core', chronicles:'Chronicles',
  'cross-brand':'Cross-Brand & Collabs', classics:'Classics', '200x':'200x', original:'Vintage',
  'new-adventures':'New Adventures', mondo:'Mondo', super7:'Super7', 'eternia-minis':'Eternia Minis',
  'mighty-masters':'Mighty Masters', 'motu-giants':'MOTU Giants',
};
const lineName = id => LINE_NAME[id] || (id ? id.replace(/(^|-)(\w)/g,(_,d,c)=>(d?' ':'')+c.toUpperCase()) : '—');
const esc = s => s==null ? '' : String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

// v1.1: a figure's subline is derived, not stored — same mapping render.js
// uses (SUBLINES[f.line] entries carry a groups[] array; the figure's own
// f.group is matched against it). Base SUBLINES declaration order only
// (does not apply the admin sublineOrder override from loadouts.json — see
// header comment). Returns null for flat lines (no SUBLINES entry, e.g.
// mondo) and for any figure whose group doesn't match a known subline.
function sublineOf(f){
  const subs = SUBLINES[f.line];
  if (!subs) return null;
  const idx = subs.findIndex(sl => sl.groups.includes(f.group));
  if (idx === -1) return null;
  return { label: subs[idx].label, idx };
}

// ── State ────────────────────────────────────────────────────────────
let CAT = [];           // catalog (figures.json)
let coll = {};          // collection map { id: {status, copies, ...} }
let view = [];          // current filtered + sorted slice
const filters = { q:'', line:'', status:'' };
let sort = { key:'name', dir:1 };
const $ = id => document.getElementById(id);

// ── Persistence (same store + journal semantics as the app) ──────────
// v1.14 (app v8.22, review #59): this page used to save the WHOLE collection
// it loaded at open, and flushed it plus a journal on every pagehide — even
// from the shared want-list view, where it had never loaded anything, so
// opening a share link and closing the tab wrote {} over the collection.
// Now: nothing is written unless the collection loaded cleanly here (_loaded),
// a failed read makes the page read-only, each change patches only its own
// entry onto what is in storage right now (so the app's changes in another
// tab survive), and the journal is written only after a load AND a change.
// v1.15 (app v8.24, review #2/#47): writes go through bigPatch (read, patch
// and write in one IndexedDB transaction), the journal is this page's own
// key holding only its unsaved entries, and a save from the app in another
// tab updates the table here (BroadcastChannel via idb-store).
let _loaded = false, _readOnly = false, _touched = false;
const _pendingOps = new Map();   // id → entry snapshot (null = delete) not yet confirmed
const _clone = v => v == null ? null : JSON.parse(JSON.stringify(v));
async function loadCollection(){
  // migrate:true on the collection mirrors what the mobile app does at boot.
  await hydrate([COLL_KEY], { migrate:true });
  if (readFailed(COLL_KEY)) { _readOnly = true; return bigGet(COLL_KEY) || {}; }
  let c = bigGet(COLL_KEY) || {};
  // Journals newer than the stored collection (same rule as app.js boot).
  const before = c;
  const rec = journalRecover(c, seqOf(COLL_KEY), true);
  if (rec.changed) {
    c = rec.coll;
    const changes = {};
    for (const id of new Set([...Object.keys(before), ...Object.keys(c)])) {
      if (JSON.stringify(before[id]) !== JSON.stringify(c[id])) changes[id] = c[id] === undefined ? null : c[id];
    }
    bigPatch(COLL_KEY, changes);
  }
  _loaded = true;
  return c;
}
// Shared view: look, never touch. No journal consumption, no writes.
async function peekCollection(){
  await hydrate([COLL_KEY], { migrate:false });
  return journalRecover(bigGet(COLL_KEY) || {}, seqOf(COLL_KEY), false).coll || {};
}
function setReadOnly(){
  _readOnly = true;
  $('store').innerHTML = '<b style="color:var(--sale)">Couldn’t read your saved collection — changes on this page are turned off so nothing is overwritten. Reload to try again.</b>';
}
function saveEntry(id){
  if (!_loaded || _readOnly) return;
  _touched = true;
  const snap = _clone(coll[id]);
  _pendingOps.set(id, snap);
  bigPatch(COLL_KEY, { [id]: snap }).then(stored => {
    if (_pendingOps.get(id) === snap) _pendingOps.delete(id);
    if (!stored) return;
    adopt(stored);
    if (!_pendingOps.size) journalClearOwn();
  });
}
// Take what the app (or another window) saved, except entries still pending here.
function adopt(stored){
  if (!stored || typeof stored !== 'object') return;
  const ids = new Set([...Object.keys(stored), ...Object.keys(coll)]);
  const touched = [];
  for (const id of ids) {
    if (_pendingOps.has(id)) continue;
    if (JSON.stringify(stored[id]) === JSON.stringify(coll[id])) continue;
    if (stored[id] === undefined) delete coll[id]; else coll[id] = _clone(stored[id]);
    touched.push(id);
  }
  if (touched.length && CAT.length) { touched.forEach(updateRow); renderSummary(); }
}
onRemoteWrite(key => {
  if (key !== COLL_KEY || !_loaded || _readOnly) return;
  readFresh(COLL_KEY).then(r => { if (r.ok) adopt(r.val); });
});
// Crash-safety on close, consistent with the app's flushSaveColl/visibilitychange.
window.addEventListener('pagehide', () => {
  if (!_loaded || _readOnly || !_touched || !_pendingOps.size) return;
  journalWrite(Object.fromEntries(_pendingOps));
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && _loaded && !_readOnly) {
    journalClearOwn();
    readFresh(COLL_KEY).then(r => { if (r.ok) adopt(r.val); });
  }
});

// ── Status mutation (faithful to data.js setStatus, minus the toggle —
//    the checkbox/select express explicit intent, so null clears) ──────
// v1.19 (app v8.58): and to applyStatusChange: an order's shop and price go to
// the copy when it arrives, clearing a figure leaves no empty copy with an old
// date behind, and the change is in the history that Stats → Activity reads.
function isBareCopy(id, cp){
  if (!cp || typeof cp !== 'object') return true;
  if (Object.keys(cp).some(k => k !== 'id' && k !== 'acquired' && cp[k] != null && cp[k] !== '' && !(Array.isArray(cp[k]) && !cp[k].length))) return false;
  let links; try { links = JSON.parse(localStorage.getItem('motu-photo-copy') || '{}')[id]; } catch { return false; }
  return !links || !Object.values(links).some(n => Number(n) === Number(cp.id));
}
// v1.21: a number that a sold copy's photos still go by isn't used again.
function freeCopyId(id){
  let used = []; try { used = Object.values(JSON.parse(localStorage.getItem('motu-photo-copy') || '{}')[id] || {}).map(Number); } catch {}
  let n = 1; while (used.includes(n)) n++;
  return n;
}
function logEvent(id, from, to){
  if ((from || null) === (to || null)) return;
  try {
    const arr = JSON.parse(localStorage.getItem('motu-events') || '[]');
    if (!Array.isArray(arr)) return;
    arr.push({ t: Date.now(), id, from: from || null, to: to || null });
    localStorage.setItem('motu-events', JSON.stringify(arr.slice(-2000)));
  } catch {}
}
const todayMMYYYY = () => { const d=new Date(); return String(d.getMonth()+1).padStart(2,'0')+'/'+d.getFullYear(); };
function applyStatus(id, status){            // status ∈ STATUSES or null
  if (!_loaded || _readOnly){ updateRow(id); return; }   // v1.14: read-only — put the control back
  const was = coll[id] ? coll[id].status : undefined;
  const rec = coll[id] ? {...coll[id]} : {};
  if (!Array.isArray(rec.copies)) rec.copies = rec.copies || [];
  if (status == null || !was) rec.copies = rec.copies.filter(cp => !isBareCopy(id, cp));
  if (status == null){
    delete rec.status;
    if (!rec.status && (!rec.copies || rec.copies.length === 0)) { delete coll[id]; }
    else { coll[id] = rec; }
  } else {
    rec.status = status;
    const fresh = was !== 'for-sale' && isBareCopy(id, rec.copies && rec.copies[0]);   // v1.21 (app v8.95): a date left blank on purpose stays blank
    if ((status === 'owned' || status === 'for-sale') && (!rec.copies || rec.copies.length === 0)){
      rec.copies = [{ id: freeCopyId(id) }];
    }
    if (was === 'ordered' && (status === 'owned' || status === 'for-sale')){   // v1.21: For Sale too
      const cp = { ...rec.copies[0] };
      if (rec.orderedFrom && !cp.purchasedFrom) cp.purchasedFrom = rec.orderedFrom;
      if (rec.orderedPaid != null && rec.orderedPaid !== '' && !cp.paid) cp.paid = String(rec.orderedPaid);
      rec.copies = [cp, ...rec.copies.slice(1)];
    }
    if (status === 'owned' && was !== 'owned' && fresh){
      const cps = rec.copies || [];
      if (cps.length && !cps[0].acquired) cps[0] = { ...cps[0], acquired: todayMMYYYY() };
      rec.copies = [...cps];
    }
    coll[id] = rec;
  }
  logEvent(id, was, coll[id] && coll[id].status);
  saveEntry(id);
  updateRow(id);
  renderSummary();
}
const statusOf = id => (coll[id] && coll[id].status) || '';

// ── Rendering ────────────────────────────────────────────────────────
const COLUMNS = [
  { key:'own',     label:'',        sortable:true,  cls:'col-own',    th:'static' },
  { key:'img',     label:'',        sortable:false, cls:'col-img' },
  { key:'name',    label:'Figure',  sortable:true },
  { key:'line',    label:'Line',    sortable:true,  cls:'col-line' },
  { key:'subline', label:'Subline', sortable:true,  cls:'col-subline' },
  { key:'wave',    label:'Wave',    sortable:true,  cls:'col-wave' },
  { key:'year',    label:'Year',    sortable:true,  cls:'col-yr' },
  { key:'faction', label:'Faction', sortable:true,  cls:'col-faction' },
  { key:'status',  label:'Status',  sortable:true,  cls:'col-status' },
];

function renderHead(){
  $('head').innerHTML = COLUMNS.map(c => {
    const active = sort.key === c.key;
    const arr = active ? (sort.dir>0?'▲':'▼') : '';
    if (c.label === '' && c.key === 'own')
      return `<th class="col-own static" title="Owned"><button data-sort="own" aria-label="Sort by owned">✓<span class="arr">${arr}</span></button></th>`;
    if (!c.sortable) return `<th class="${c.cls||''} static"></th>`;
    return `<th class="${c.cls||''}"${active?` aria-sort="${sort.dir>0?'ascending':'descending'}"`:''}>
      <button data-sort="${c.key}">${esc(c.label)}<span class="arr">${arr}</span></button></th>`;
  }).join('');
}

const sortVal = (f, key) => {
  if (key === 'own')    return statusOf(f.id) === 'owned' ? 0 : 1;
  if (key === 'status'){ const s = statusOf(f.id); return s ? STATUSES.indexOf(s) : 99; }
  if (key === 'line')   return lineName(f.line).toLowerCase();
  // v1.1: sort by line, then subline index, then name (name is the existing
  // stable tiebreak in applyFilters). Composite string so a single compare
  // does line-then-index: line name groups first, zero-padded index within.
  // No-subline figures (flat lines, or a group that matches nothing) sort
  // last within their line via the 9999 sentinel.
  if (key === 'subline'){
    const sub = sublineOf(f);
    return lineName(f.line).toLowerCase() + '\u0001' + String(sub ? sub.idx : 9999).padStart(4,'0');
  }
  if (key === 'year')   return f.year ?? -1;
  return (f[key] ?? '').toString().toLowerCase();
};

function applyFilters(){
  $('clear').disabled = !(filters.q.trim() || filters.line || filters.status);   // v1.18
  const q = filters.q.trim().toLowerCase();
  view = CAT.filter(f => {
    if (filters.line && f.line !== filters.line) return false;
    if (filters.status){
      const s = statusOf(f.id);
      if (filters.status === '__none'){ if (s) return false; }
      else if (s !== filters.status) return false;
    }
    if (q && !((f.name||'').toLowerCase().includes(q) || (f.sourceName||'').toLowerCase().includes(q))) return false;
    return true;
  });
  view.sort((a,b) => {
    const av = sortVal(a, sort.key), bv = sortVal(b, sort.key);
    if (av < bv) return -1*sort.dir;
    if (av > bv) return  1*sort.dir;
    return (a.name||'').localeCompare(b.name||'');   // stable tiebreak
  });
  renderBody();
  $('count').textContent = `${view.length.toLocaleString()} of ${CAT.length.toLocaleString()}`;
}

function rowHTML(f){
  const s = statusOf(f.id);
  const opts = ['<option value="">—</option>'].concat(
    STATUSES.map(st => `<option value="${st}"${st===s?' selected':''}>${STATUS_LABEL[st]}</option>`)).join('');
  const img = f.slug
    ? `<img class="thumb" loading="lazy" src="${esc(figPicURL(f))}" alt="" data-fallback="thumb ph">`
    : `<span class="thumb ph">—</span>`;
  const sub = sublineOf(f);
  return `<tr data-id="${esc(f.id)}"${s?` data-status="${s}"`:''}>
    <td class="col-own"><input type="checkbox" data-own ${s==='owned'?'checked':''} aria-label="Owned: ${esc(f.name)}"></td>
    <td class="col-img">${img}</td>
    <td><span class="name">${esc(f.name)}${f.sourceName && f.sourceName!==f.name?`<span class="src">${esc(f.sourceName)}</span>`:''}</span></td>
    <td class="col-line">${esc(lineName(f.line))}</td>
    <td class="col-subline" title="${esc(sub ? sub.label : '')}">${sub ? esc(sub.label) : '—'}</td>
    <td class="col-wave" title="${esc(f.wave||'')}">${esc(f.wave||'—')}</td>
    <td class="col-yr">${f.year ?? '—'}</td>
    <td class="col-faction">${esc(f.faction||'—')}</td>
    <td class="col-status"><select class="status" data-status-sel aria-label="Status: ${esc(f.name)}">${opts}</select></td>
  </tr>`;
}

function renderBody(){
  const body = $('body');
  if (!view.length){
    body.innerHTML = '';
    $('state').style.display = 'block';
    $('state').innerHTML = `<h2>No figures match</h2><div>Nothing fits these filters.</div><button class="ghost" type="button" data-clear-filters style="margin-top:12px">Clear filters</button>`;   // v1.17
    return;
  }
  $('state').style.display = 'none';
  body.innerHTML = view.map(rowHTML).join('');
}

// Targeted single-row refresh after a status change (no full re-render → no scroll jump)
function updateRow(id){
  const tr = document.querySelector(`tr[data-id="${CSS.escape(id)}"]`);
  if (!tr) return;
  const s = statusOf(id);
  if (s) tr.setAttribute('data-status', s); else tr.removeAttribute('data-status');
  const cb = tr.querySelector('[data-own]'); if (cb) cb.checked = (s === 'owned');
  const sel = tr.querySelector('[data-status-sel]'); if (sel) sel.value = s;
  // If a status filter is active and this row no longer qualifies, drop it.
  if (filters.status){
    const keep = filters.status === '__none' ? !s : s === filters.status;
    if (!keep){ tr.remove(); view = view.filter(f => f.id !== id); $('count').textContent = `${view.length.toLocaleString()} of ${CAT.length.toLocaleString()}`; }
  }
}

function renderSummary(){
  let owned=0, wl=0, ord=0, sale=0;
  for (const f of CAT){
    const s = statusOf(f.id);
    if (s==='owned') owned++; else if (s==='wishlist') wl++; else if (s==='ordered') ord++; else if (s==='for-sale') sale++;
  }
  const pct = !owned ? 0 : owned >= CAT.length ? 100 : Math.min(99, Math.max(1, Math.round(owned/CAT.length*100)));   // v1.19: 100% only when complete, as in the app
  const cell = (n,label,color)=>`<div class="sm"><span class="n">${color?`<span class="dot" style="background:${color}"></span>`:''}${n.toLocaleString()}</span><span class="l">${label}</span></div>`;
  $('summary').innerHTML =
    `<div class="sm"><span class="n">${owned.toLocaleString()}<span class="l" style="margin-left:4px">/ ${CAT.length.toLocaleString()}</span></span><span class="l">owned · <span class="pct">${pct}%</span></span></div>`
    + cell(wl,'wishlist',STATUS_DOT.wishlist) + cell(ord,'ordered',STATUS_DOT.ordered) + cell(sale,'for sale',STATUS_DOT['for-sale']);
}

// ── Events ───────────────────────────────────────────────────────────
$('body').addEventListener('change', e => {
  const tr = e.target.closest('tr[data-id]'); if (!tr) return;
  const id = tr.dataset.id;
  if (e.target.matches('[data-own]'))      applyStatus(id, e.target.checked ? 'owned' : null);
  else if (e.target.matches('[data-status-sel]')) applyStatus(id, e.target.value || null);
});
$('head').addEventListener('click', e => {
  const btn = e.target.closest('button[data-sort]'); if (!btn) return;
  const key = btn.dataset.sort;
  if (sort.key === key) sort.dir *= -1; else { sort.key = key; sort.dir = 1; }
  renderHead(); applyFilters();
});
// v1.18 (audit): / jumps to the search box, as in the app.
document.addEventListener('keydown', e => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select') || !$('q').offsetParent) return;
  e.preventDefault(); $('q').focus(); $('q').select();
});
$('q').addEventListener('input', e => { filters.q = e.target.value; applyFilters(); });
$('fline').addEventListener('change', e => { filters.line = e.target.value; applyFilters(); });
$('fstatus').addEventListener('change', e => { filters.status = e.target.value; applyFilters(); });
$('toggleImg').addEventListener('change', e => { $('scroll').classList.toggle('hide-img', !e.target.checked); });
$('state').addEventListener('click', e => { if (e.target.closest('[data-clear-filters]')) $('clear').click(); });   // v1.17
$('clear').addEventListener('click', () => {
  filters.q=''; filters.line=''; filters.status='';
  $('q').value=''; $('fline').value=''; $('fstatus').value='';
  applyFilters();
});

// ── v1.2/v1.3: shared want-list view ──────────────────────────────────
// Mirrors js/share.js's buildShareURL/decodeShareURL format exactly (now
// the v7.36 binary encoding, with a fallback for older text-format links
// — see the full explanation there). Kept as a plain duplicate rather
// than a shared import, since this page is deliberately self-contained
// (see the header comment) and this is a handful of lines, not worth a
// new module boundary just to avoid repeating them.
function decodeShareURL(hash){
  const m = hash.match(/[#&]wl=([A-Za-z0-9\-_]+)/);
  if (!m) return null;
  try {
    const b64 = m[1].replace(/-/g,'+').replace(/_/g,'/');
    const bin = atob(b64);
    if (bin.charCodeAt(0) === 0xFE) {
      // v1.11 (matches app v7.58): items are { t, note?, price? } — 0x02
      // note and 0x03 target price attach to the preceding figure token.
      const items = [];
      let i = 1;
      const readStr = () => {
        if (i + 1 > bin.length) return null;
        const len = bin.charCodeAt(i++);
        if (i + len > bin.length) return null;
        const strBytes = new Uint8Array(len);
        for (let j = 0; j < len; j++) strBytes[j] = bin.charCodeAt(i + j);
        i += len;
        return new TextDecoder().decode(strBytes);
      };
      while (i < bin.length) {
        const type = bin.charCodeAt(i++);
        if (type === 0x00) {
          if (i + 2 > bin.length) break;
          const num = (bin.charCodeAt(i) << 8) | bin.charCodeAt(i + 1);
          i += 2;
          items.push({ t: String(num) });
        } else if (type === 0x01) {
          const s = readStr();
          if (s === null) break;
          items.push({ t: 'm:' + s });
        } else if (type === 0x02) {
          const s = readStr();
          if (s === null) break;
          if (items.length) items[items.length - 1].note = s;
        } else if (type === 0x03) {
          if (i + 2 > bin.length) break;
          const p = (bin.charCodeAt(i) << 8) | bin.charCodeAt(i + 1);
          i += 2;
          if (items.length) items[items.length - 1].price = p;
        } else break;
      }
      return items;
    }
    return bin.split(',').map(n => n.trim()).filter(Boolean).map(t => ({ t }));
  } catch { return null; }
}

function sharedCardHTML(f, owned, note, targetPrice){
  const img = f.slug
    ? `<img class="shared-thumb" loading="lazy" src="${esc(figPicURL(f))}" alt="" data-fallback="shared-thumb ph">`
    : `<span class="shared-thumb ph">—</span>`;
  const sub = sublineOf(f);
  const lnName = lineName(f.line);
  const meta = [lnName, sub ? sub.label : null, f.year].filter(Boolean).join(' · ');
  const price = Number.isFinite(f.retail) ? `<div class="price">$${f.retail.toFixed(2)} MSRP</div>` : '';
  // v1.10: barcode number on the card — the buyer can compare it against
  // the box (or their phone's scanner) to confirm the exact release.
  const upc = f.upc ? `<div class="price" style="font-family:monospace" title="Barcode on the box">UPC ${esc(f.upc)}</div>` : '';
  // v1.11: sender's note and target price (opt-in on the sending side).
  const noteHtml = note ? `<div class="price" style="font-style:italic;color:var(--t2)">💬 ${esc(note)}</div>` : '';
  const priceHtml = targetPrice ? `<div class="price" style="color:var(--gold)">Try to pay ≤ $${targetPrice}</div>` : '';
  // v7.39: someone viewing a shared want list is often not a collector —
  // they need to identify the ONE correct product, not just "He-Man" in
  // general (Origins/Masterverse/Classics/200x He-Man are all different,
  // non-interchangeable releases). "Masters of the Universe" is included
  // explicitly since the line name alone (e.g. just "Origins") isn't
  // recognizable out of context to someone who doesn't already know it's
  // a MOTU line.
  const searchQuery = ['Masters of the Universe', f.name, lnName, f.year, 'toy figure']
    .filter(Boolean).join(' ');
  const searchUrl = 'https://www.google.com/search?q=' + encodeURIComponent(searchQuery);
  return `<div class="shared-card${owned ? ' owned' : ''}">
    ${img}
    <div class="shared-info">
      <div class="n">${esc(f.name)}</div>
      <div class="meta">${esc(meta)}</div>
      ${price}
    ${upc}
    ${noteHtml}
    ${priceHtml}
      <a class="shared-search-link" href="${esc(searchUrl)}" target="_blank" rel="noopener"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg><span>Look this one up</span></a>
    </div>
    ${owned ? `<div class="shared-owned-badge">✓ You already<br>have this</div>` : ''}
  </div>`;
}

// v8.99: offline, or on a connection too slow to wait for, the catalog the app
// saved on this device is used.
async function getCatalog(){
  const net = (async () => {
    const r = await fetch(FIGS_URL + '?v=' + Date.now(), { cache:'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  })();
  net.catch(() => {});
  let saved = null;
  try { await hydrate(['motu-figs-cache'], { migrate:false }); saved = bigGet('motu-figs-cache')?.rows; } catch {}
  if (!Array.isArray(saved) || !saved.length) return net;
  return Promise.race([net.catch(() => saved), new Promise(res => setTimeout(() => res(saved), 4000))]);
}

async function initSharedView(ids){
  // v1.13: the v1.12 mobile→app handoff is REVERTED (user verdict after
  // real use: this page's shared view is simply better — bigger cards,
  // per-figure Google search — and the app sheet fought three releases
  // of polish without winning anyone over). ALL recipients land here
  // again; scan-to-verify now lives on THIS page (below) so phones lose
  // nothing by staying.
  $('normalView').style.display = 'none';
  const sv = $('sharedView');
  sv.style.display = 'block';
  sv.innerHTML = `<div class="shared-head"><div class="brand"><b>MOTU</b> COLLECTOR</div><h2>Loading want list…</h2></div>`;

  let figs;
  try { figs = await getCatalog(); } catch (err) {
    sv.innerHTML = `<div class="shared-head"><div class="brand"><b>MOTU</b> COLLECTOR</div></div><div class="state"><h2>Couldn't load this want list</h2><div>${esc(err.message)} — check your connection and reload.</div></div>`;
    return;
  }
  // v7.35: two lookup maps — bare numeric tokens match a catalog figure's
  // trailing AF411 id; 'm:' tokens match a manually-added figure's
  // trailing unique code, since those ids are a randomly-generated string
  // with no reliable trailing digit.
  // v1.7 (matches app v7.41): trailing numbers turned out NOT to be
  // unique for catalog figures either — a real collision exists (13924,
  // two kids-core sets), the same silent-substitution failure the manual
  // fix closed. New links encode ambiguous figures by FULL id inside the
  // same string-token type, so 'm:' resolution tries the manual map
  // first, then a full-id map. Old links with an ambiguous bare number
  // can't be disambiguated — first catalog match wins, as before.
  const byNum = new Map(), byManual = new Map(), byFullId = new Map();
  (Array.isArray(figs) ? figs : []).forEach(f => {
    if (!f.id) return;
    byFullId.set(f.id, f);
    if (f.id.startsWith('manual-')) {
      const suffix = f.id.slice('manual-'.length);
      const code = suffix.includes('-') ? suffix.slice(suffix.lastIndexOf('-') + 1) : suffix;
      byManual.set(code, f);
    }
    else { const m = f.id.match(/(\d+)$/); if (m && !byNum.has(m[1])) byNum.set(m[1], f); }
  });
  const wanted = ids.map(it => {
    const t = it.t;
    const fig = t.startsWith('m:') ? (byManual.get(t.slice(2)) || byFullId.get(t.slice(2))) : byNum.get(t);
    return fig ? { fig, note: it.note, price: it.price } : null;   // v1.11: carry note/price
  }).filter(Boolean);

  if (!wanted.length) {
    sv.innerHTML = `<div class="shared-head"><div class="brand"><b>MOTU</b> COLLECTOR</div></div><div class="state"><h2>Empty want list</h2><div>This link didn't match any figures in the current catalog.</div></div>`;
    return;
  }

  // Best-effort: if this device happens to have its own local collection
  // (someone opening their own share link, or a fellow collector who uses
  // the app), flag anything they already have — same courtesy the old
  // in-app want-list view gave. Harmless and empty for a first-time
  // visitor with no local data at all.
  let localColl = {};
  try { localColl = await peekCollection(); } catch {}   // v1.14: read-only
  const isOwned = f => { const s = localColl[f.id] && localColl[f.id].status; return s === 'owned' || s === 'for-sale'; };

  // v1.12: click a card thumbnail for a full-size view (user request).
  sv.addEventListener('click', e => {
    const t = e.target.closest('.shared-thumb');
    if (!t || !t.src) return;
    const full = t.src.replace(/(\.jpg)$/, '$1');   // same asset; browsers scale up cleanly
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(6,3,12,0.92);z-index:999;display:grid;place-items:center;cursor:zoom-out';
    ov.innerHTML = `<img src="${full}" alt="" style="max-width:92vw;max-height:92vh;border-radius:12px">`;
    ov.addEventListener('click', () => ov.remove());
    document.body.appendChild(ov);
  });
  // v1.13: scan-to-verify (ported from the app's v7.57 feature, now living
  // where recipients actually are). Feature-gated on BarcodeDetector
  // (Chrome/Android — exactly the phone-in-a-store case it serves).
  const norm = s => String(s || '').replace(/[^0-9]/g, '').replace(/^0+/, '');
  const byUpc = new Map();
  for (const it of wanted) if (it.fig.upc) byUpc.set(norm(it.fig.upc), it.fig);
  const scannable = byUpc.size;
  const scanBtn = ('BarcodeDetector' in window && scannable)
    ? `<button id="scanVerify" style="margin-top:10px;padding:11px 22px;border-radius:10px;border:1px solid var(--acc);background:transparent;color:var(--acc);font-size:14px;font-weight:700;cursor:pointer">📷 Scan a barcode to verify</button>
       <div style="font-size:11px;color:var(--t3);margin-top:5px">${scannable} of ${wanted.length} can be verified by barcode</div>`
    : '';
  sv.innerHTML = `
    <div class="shared-head">
      <div class="brand"><b>MOTU</b> COLLECTOR</div>
      <h1>Want List</h1>
      <p>${wanted.length} figure${wanted.length === 1 ? '' : 's'}</p>
      ${scanBtn}
    </div>
    ${wanted.map(it => sharedCardHTML(it.fig, isOwned(it.fig), it.note, it.price)).join('')}
  `;

  const btn = document.getElementById('scanVerify');
  if (btn) btn.addEventListener('click', async () => {
    // camera
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    } catch (err) {
      const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
      alert(denied ? 'Camera blocked. Tap the lock icon in the address bar → Permissions → Camera → Allow, then try again.' : 'Could not start the camera.');
      return;
    }
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:#000;z-index:999;display:flex;flex-direction:column;align-items:center;justify-content:center';
    ov.innerHTML = `<video playsinline muted style="max-width:100%;max-height:70vh"></video>
      <div id="svHint" style="color:#fff;font-size:15px;margin:14px;text-align:center;padding:0 16px">Point at the barcode on the box</div>
      <button id="svClose" style="padding:10px 26px;border-radius:10px;border:1px solid #777;background:transparent;color:#fff;font-size:14px">Close</button>`;
    document.body.appendChild(ov);
    const video = ov.querySelector('video');
    video.srcObject = stream;
    try { await video.play(); } catch {}
    let live = true;
    const stop = () => { live = false; stream.getTracks().forEach(t => t.stop()); ov.remove(); };
    ov.querySelector('#svClose').addEventListener('click', stop);
    let detector;
    try { detector = new BarcodeDetector({ formats: ['upc_a', 'upc_e', 'ean_13', 'ean_8'] }); }
    catch { detector = new BarcodeDetector(); }
    const hint = ov.querySelector('#svHint');
    const tick = async () => {
      if (!live) return;
      try {
        const codes = await detector.detect(video);
        const raw = codes.length ? String(codes[0].rawValue || '').replace(/[^0-9]/g, '') : '';
        if (raw.length >= 6) {
          const hit = byUpc.get(norm(raw));
          if (hit) { hint.innerHTML = `<span style="color:#3ecf6a;font-weight:800;font-size:17px">✓ ON THE LIST</span><br>${esc(hit.name)}`; }
          else {
            // known catalog figure that's just not wanted? name it.
            const other = (Array.isArray(figs) ? figs : []).find(f => f.upc && norm(f.upc) === norm(raw));
            hint.innerHTML = other
              ? `<span style="color:#e5533d;font-weight:800;font-size:17px">✗ NOT ON THE LIST</span><br>This is "${esc(other.name)}"`
              : `<span style="color:#e5a13d;font-weight:800;font-size:17px">? No match for ${esc(raw)}</span><br>Can't verify this one by barcode`;
          }
          setTimeout(tick, 1600);   // hold the verdict, keep scanning
          return;
        }
      } catch {}
      setTimeout(tick, 250);
    };
    tick();
  });
}

(async function init(){
  // v1.2: a #wl= link means this page was opened via "Share Want List,"
  // not by the owner browsing their own collection — skip the normal
  // table/toolbar entirely and show the focused card view instead.
  const sharedIds = decodeShareURL(location.hash);
  if (sharedIds && sharedIds.length) { await initSharedView(sharedIds); return; }

  coll = await loadCollection();
  if (_readOnly) setReadOnly();
  else $('store').innerHTML = idbAvailable()
    ? '<b>Storage:</b> IndexedDB (shared with the app)'
    : '<b>Storage:</b> localStorage fallback';
  let figs;
  try { figs = await getCatalog(); } catch (err){
    $('state').innerHTML = `<h2>Couldn’t load the catalog</h2><div>${esc(err.message)} — check your connection and reload.</div>`;
    return;
  }
  CAT = Array.isArray(figs) ? figs.filter(f => f && f.id) : [];

  // Populate the line filter from lines actually present, in catalog order.
  const lines = [...new Set(CAT.map(f => f.line).filter(Boolean))]
    .sort((a,b) => lineName(a).localeCompare(lineName(b)));
  $('fline').insertAdjacentHTML('beforeend',
    lines.map(l => `<option value="${esc(l)}">${esc(lineName(l))}</option>`).join(''));

  renderHead();
  renderSummary();
  applyFilters();
})();
