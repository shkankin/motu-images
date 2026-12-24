// ── Lazy shims for window-only handlers (resolve at call time) ──
const batchAddCopy = (...a) => window.batchAddCopy?.(...a);
const batchUpdateExisting = (...a) => window.batchUpdateExisting?.(...a);
const closeSheet = (...a) => window.closeSheet?.(...a);
const refreshEditSheet = (...a) => window.refreshEditSheet?.(...a);

// ════════════════════════════════════════════════════════════════════
// MOTU Vault — ui-sheets.js
// ────────────────────────────────────────────────────────────────────
// Sheet renderers: filter, sort, import, batch-edit, edit-figure,
// theme, menu. The dispatcher is renderSheet(); each S.sheet value
// routes to a specific render function.
// ════════════════════════════════════════════════════════════════════

import {
  S, store, ICO, icon, DISCORD_URL, IMG, THEMES, LINES, FACTIONS, STATUSES,
  STATUS_LABEL, STATUS_COLOR, STATUS_HEX, ACCESSORIES, OPTIONAL_ACCESSORIES, CONDITIONS,
  SUBLINES, SERIES_MAP, GROUP_MAP, CACHE_KEY, FILTERS, ORIGIN_COUNTRIES, ORIGIN_LINES,
  ln, normalize, esc, jsArg, _clone, getThemeTitles, priceNum,
} from './state.js';
import { checkCompletion } from './eggs.js';
import { bigGet } from './idb-store.js';
// v7.89: identify.js is no longer imported — Identify by Photo was removed.
import {
  MAX_PHOTOS, photoStore, photoURLs,
} from './photos.js';
import {
  figById, figIsHidden, getStats, getSortedFigs, getLineStats, orderDue,
  hasFilters, filtersSet, HAS_FILTERS, originGroups, getOverrideField, getOverridesFor, getAccAvail, getCopyCompleteness,
  entryCopyCount, getPrimaryCopy, copyVariant, copyCondition,
  copyPaid, copyNotes, getAllLocations,
  renderExportSheet, renderSheetBody,
  renderAccessoryPickerSheet, SETTINGS_KEYS,
  _derived, clearOverrides, backupDue, getBackupMeta,
  getPacks,   // v7.82: Edit Pack sheet
  getAllVendors, saveColl, saveRecent, applyStatusChange,   // v8.70: quick details
  fillQueue, fillAskAgain, setFillSkip,   // v8.72: fill in the blanks
} from './data.js';
import {
  renderKidsCoreAdminSheet,
  renderContent, render, appConfirm, renderVendorPicker, renderEditCopySheet, editCopyTitle, patchFigRow, toastUndo, toast, haptic,
} from './render.js';
import {
  renderQR, renderShareSheet,
  renderWantListViewSheet, buildShareURL,
} from './share.js';
import { renderStatsSheet, renderMissingDetailsSheet, renderSoldSheet } from './stats.js';
import { pushNav } from './handlers.js';
import { isPricingConfigured, fetchPricing, getPriceAge, renderEbaySalesSheet, renderEbayListingsSheet, getCachedPriceInfo, getCachedPriceKind } from './pricing.js';   // v8.13: offline prices; v8.18: sales list; v8.50: Price Watch; v8.52: listings

// § RENDER-SHEETS ── renderSheet, filter/sort/import/export/theme/menu/stats/edit/batch/share sheets ──
// v7.60: the sheet-body builder, extracted from renderSheet so a sheet can
// refresh ITS OWN body without a full app render. Full render() rebuilds
// everything behind the overlay (the app visibly repaints "in the
// background") and replaces the sheet wholesale, losing scroll position —
// user-reported as "clicking [the found circle] refreshes the whole page
// and resets you to the top".
function buildSheetBody() {
  let body = '';
  if (S.sheet === 'filter') body = renderFilterSheet();
  else if (S.sheet === 'sort') body = renderSortSheet();
  // v7.89: Import and Export are ONE concept, now one "Backup & Restore"
  // sheet. 'export' and 'import' stay routable and render the combined sheet
  // — the backup nag (app.js) and any saved deep link still land correctly.
  else if (S.sheet === 'backup' || S.sheet === 'export' || S.sheet === 'import') body = renderBackupSheet();
  else if (S.sheet === 'missing') body = renderMissingDetailsSheet();   // v7.89
  else if (S.sheet === 'theme') body = renderThemeSheet();
  else if (S.sheet === 'menu') body = renderMenuSheet();
  else if (S.sheet === 'stats') body = renderStatsSheet();
  else if (S.sheet === 'sold') body = renderSoldSheet();   // v8.03
  else if (S.sheet === 'offline') body = renderOfflineSheet();   // v8.04
  else if (S.sheet === 'edit') body = renderEditFigureSheet();
  else if (S.sheet === 'batch') body = renderBatchEditSheet();
  // v7.89: "Want List" = sharing your list + the lists you've viewed, which
  // used to be a separate Viewed Wishlists sheet that only appeared once
  // non-empty. 'wishlistHistory' stays routable for existing entry points.
  else if (S.sheet === 'share') body = renderShareSheet() + renderViewedListsSection();
  else if (S.sheet === 'wantListView') body = renderWantListViewSheet();
  else if (S.sheet === 'kidsCoreAdmin') body = renderKidsCoreAdminSheet();
  else if (S.sheet === 'accessoryPicker') body = renderAccessoryPickerSheet();
  else if (S.sheet === 'editCopy') body = renderEditCopySheet();   // v8.67
  else if (S.sheet === 'quick') body = renderQuickSheet();   // v8.70
  else if (S.sheet === 'missingAcc') body = renderMissingAccSheet();   // v8.65
  else if (S.sheet === 'pricing') body = renderPricingSheet();
  else if (S.sheet === 'wishlistHistory') body = renderWishlistHistorySheet();
  else if (S.sheet === 'about') body = renderAboutSheet();
  else if (S.sheet === 'locations') body = renderLocationsSheet();
  else if (S.sheet === 'packEdit') body = renderPackEditSheet();   // v7.82
  else if (S.sheet === 'ebaySales') body = renderEbaySalesSheet();   // v8.18
  else if (S.sheet === 'priceWatch') body = renderPriceWatchSheet();   // v8.50
  else if (S.sheet === 'ebayListings') body = renderEbayListingsSheet();   // v8.52
  return body;
}

// Scroll-preserving in-place refresh of the open sheet's body. Bridged to
// window for share.js / delegate handlers.
// v8.56 (audit): redrawing a sheet's controls dropped keyboard focus to the
// page. It goes back to the same button, or to the sheet if that one is gone.
// (Not text fields: that would bring up the phone's keyboard.)
function _redraw(el, html) {
  const a = document.activeElement;
  const had = el.contains(a) && /^(BUTTON|SELECT)$/.test(a.tagName) ? a : null;
  const key = x => JSON.stringify([x.tagName, x.id, { ...x.dataset }]), want = had && key(had);
  el.innerHTML = html;
  if (had) ([...el.querySelectorAll(had.tagName)].find(x => key(x) === want) || el.closest('.sheet-panel'))?.focus({ preventScroll: true });
}
function refreshSheetBody() {
  const el = document.querySelector('.sheet-body');
  if (!el || !S.sheet) { render(); return; }
  const top = el.scrollTop;
  const body = buildSheetBody();
  if (!body) { render(); return; }   // unknown sheet → let renderSheet's fallback handle it
  _redraw(el, body);
  el.scrollTop = top;
}
window.refreshSheetBody = refreshSheetBody;

function renderSheet() {
  const titles = {filter:'Filter', sort:'Sort By', import:'Backup & Restore', export:'Backup & Restore', backup:'Backup & Restore', missing:'Missing Details', theme:'Theme', menu:'Menu', stats:'Collection Stats', sold:'Sold', offline:'Offline Images', edit:'Edit Figure Info', batch:'Edit Selected Figures', share:'Want List', wantListView:'Want List', kidsCoreAdmin:'Kids Core — Add Figure', accessoryPicker:'Accessories', pricing:'Market values', wishlistHistory:'Viewed Wishlists', about:'About', locations:'Locations',
    packEdit: 'Edit Pack', ebaySales: 'eBay Sales', priceWatch: 'Price Watch', ebayListings: 'eBay Listings', missingAcc: 'Missing Accessories', editCopy: editCopyTitle(), quick: quickTitle(),
  };
  let body = buildSheetBody();

  // v6.30: Defensive fallback. If a deep link / shortcut / typo lands us on
  // an unknown sheet name, S.sheet is set but no body renders. Without this,
  // the user sees a blank sheet with no way to understand what's wrong.
  if (!body && S.sheet) {
    body = `<div style="text-align:center;padding:32px 16px">
      <div class="state-ico">${icon(ICO.question,32,1.75)}</div>
      <div style="font-size:14px;color:var(--t2);margin-bottom:8px">Nothing to show here</div>
      <div style="font-size:12px;color:var(--t3)">Tap outside to close.</div>
    </div>`;
  }

  // v8.54 (audit): opened from another sheet → ‹ goes back to it.
  const hs = history.state;
  const under = hs?.sheet === S.sheet && Array.isArray(hs.under) ? hs.under[hs.under.length - 1] : null;
  const backBtn = under && !S._quick?.run ? `<button class="sheet-back" data-action="sheet-back" aria-label="Back to ${esc(titles[under] || 'the previous screen')}">${icon(ICO.back, 20)}</button>` : '';

  return `<div class="sheet-overlay" id="sheetOverlay" data-sheet="${esc(S.sheet)}" data-action="close-sheet-bg">
    <div class="sheet-backdrop" aria-hidden="true"></div>
    <div class="sheet-panel" role="dialog" aria-modal="true" aria-labelledby="sheetTitle" tabindex="-1">
      <div class="sheet-handle" aria-hidden="true"><div class="sheet-handle-bar"></div></div>
      <div class="sheet-header">
        ${backBtn}<div class="sheet-title" id="sheetTitle">${titles[S.sheet]||'Options'}</div>
        ${S.sheet === 'editCopy' ? '<button class="sheet-done" data-action="close-sheet">Done</button>' : S.sheet === 'quick' ? `<button class="qk-skip" data-action="close-sheet">${S._quick?.run ? 'Done' : 'Skip'}</button>` : `<button class="sheet-close" data-action="close-sheet" aria-label="Close">${icon(ICO.x,20)}</button>`}
      </div>
      <div class="sheet-body">${body}</div>
      ${S.sheet === 'filter' ? `<div class="sheet-footer" id="filterFooter">${_filterFooter()}</div>` : ''}
      ${S.sheet === 'wantListView' ? `<div class="sheet-footer" style="text-align:center">
        <!-- v7.60 (user request): the pitch + history links returned. Closing
             the sheet lands the visitor in the full app they're already
             running — the cheapest "try it yourself" there is. -->
        <!-- v7.61: "Past want lists" removed on user request; the history
             sheet remains reachable from Settings as before. -->
        <button data-action="close-sheet" style="display:inline-block;padding:10px 20px;border-radius:10px;background:var(--acc);color:var(--btn-t);border:none;font-size:13px;font-weight:700;margin:0 4px 8px">Track your own collection — free</button>
        <div style="font-size:12px;color:var(--t3);margin-top:4px"><a href="https://www.actionfigure411.com/masters-of-the-universe/" target="_blank" rel="noopener" style="color:var(--t2)">Browse the full MOTU catalog on AF411 →</a></div>
      </div>` : ''}
    </div>
  </div>`;
}

// § QUICK DETAILS (v8.70) ──────────────────────────────────────────────
// Marking a figure Owned or Ordered used to save only the status; condition,
// price and shop were behind the figure screen's Edit button (10 taps in all),
// so price and shop were what got left blank. Now they're asked right away, one
// question at a time. Every answer is saved as it's tapped, so it can be closed
// at any point. Only what's blank is asked: an order that arrives has its price
// and shop, so it asks for the condition alone.
// S._quick: { id, kind, copyId, steps, i, more, same, at, prev, plus, acc }.
const QUICK_ASK = {
  owned: ['condition', 'paid', 'purchasedFrom'],
  ordered: ['orderedPaid', 'orderedFrom', 'orderedDate'],
};
// What "Same as last time" answers. The price is never carried over.
const QUICK_SAME = { owned: ['condition', 'purchasedFrom'], ordered: ['orderedFrom', 'orderedDate'] };
const QUICK_TEXT = {
  condition: 'What condition is it in?', paid: 'What did you pay?', purchasedFrom: 'Where did you get it?',
  orderedPaid: 'What’s the price?', orderedFrom: 'Where did you order it?', orderedDate: 'When is it expected?',
  acquired: 'When did you get it?', origin: 'Where was it made?',   // v8.72
};
const quickOn = () => store.get('motu-quick-details') !== false;
const _str = v => String(v ?? '').trim();
const _monthName = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }); };
const _nextMonths = n => { const d = new Date(); return Array.from({ length: n }, (_, i) => { const x = new Date(d.getFullYear(), d.getMonth() + i, 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; }); };

function _quickHolder(id, kind, copyId) {
  const c = S.coll[id];
  return kind === 'ordered' ? c : c?.copies?.find(x => copyId == null || x.id === copyId);
}
// The questions to ask now that `id` has gone from `was` to its present status.
function _quickSteps(id, was) {
  const kind = S.coll[id]?.status;
  if (!QUICK_ASK[kind] || kind === was || (kind === 'owned' && was === 'for-sale')) return [];
  if (!quickOn() || S.sheet || S.selectMode || document.body.classList.contains('touring')) return [];   // v8.81: the tour shows where they are
  const on = _quickHolder(id, kind);
  const ask = kind === 'owned' && ORIGIN_LINES.has(figById(id)?.line) ? [...QUICK_ASK.owned, 'origin'] : QUICK_ASK[kind];   // v8.74: the country, for a vintage figure
  return on ? ask.filter(k => !_str(on[k])) : [];
}
window.quickWants = (id, was) => _quickSteps(id, was).length > 0;

window.openQuick = (id, was, prev, plus) => {
  const steps = _quickSteps(id, was);
  if (!steps.length) return;
  const kind = S.coll[id].status, on = _quickHolder(id, kind);
  S._quick = { id, kind, was, prev, plus: !!plus && !was, steps, i: 0, more: false, same: false, at: performance.now(),
    copyId: kind === 'owned' ? on.id : null, acc: kind === 'owned' ? on.accessories : null };
  window.openSheet('quick');
};
window.quickBusy = () => S.sheet === 'quick' && !!S._quick && performance.now() - S._quick.at < 350;

// The questions left once "Same as last time" has answered two of them.
const _quickList = q => q.same ? q.steps.filter(k => k !== QUICK_SAME[q.kind][1]) : q.steps;
function _quickLast(q) {
  const keys = QUICK_SAME[q.kind];
  if (!keys.every(k => q.steps.includes(k))) return null;
  for (const id of S._recentChanges) {
    const c = id === q.id ? null : S.coll[id];
    const from = q.kind === 'ordered' ? (c?.status === 'ordered' ? c : null)
      : c?.status === 'owned' || c?.status === 'for-sale' ? c.copies?.[c.copies.length - 1] : null;
    if (!from || !keys.every(k => _str(from[k]))) continue;
    if (q.kind === 'ordered' && !(from.orderedDate >= _nextMonths(1)[0])) continue;
    return keys.map(k => _str(from[k]));
  }
  return null;
}
function _quickSave(q, key, val) {
  if (q.kind === 'ordered') return window.updateOrderedField(q.id, key, val);
  // A complete condition ticks the accessories; changing the answer starts over.
  if (key === 'condition' && _quickHolder(q.id, q.kind, q.copyId)?.accessories !== q.acc) window.updateCopy(q.id, q.copyId, 'accessories', q.acc || '');
  window.updateCopy(q.id, q.copyId, key, val, { quiet: true });
}
const _quickPrice = v => { const n = priceNum(v); return Number.isFinite(n) && n >= 0 ? n.toFixed(2) : ''; };
const _quickShop = v => { v = _str(v); return getAllVendors().find(x => x.toLowerCase() === v.toLowerCase()) || v; };
// Most used first, then the usual ones. v8.72: most used for this line, that is:
// a vintage figure didn't come from where this year's ones do.
function _quickShops(line) {
  const n = new Map(), add = (v, f) => { v = _str(v); n.set(v, (n.get(v) || 0) + (line && f?.line === line ? 1000 : 1)); };
  for (const id in S.coll) {
    const c = S.coll[id], f = figById(id);
    if (c?.status === 'ordered' && c.orderedFrom) add(c.orderedFrom, f);
    for (const cp of c?.copies || []) if (cp.purchasedFrom) add(cp.purchasedFrom, f);
  }
  return getAllVendors().map((v, i) => [v, n.get(v) || 0, i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(x => x[0]);
}

function _quickDraw() {
  const body = document.querySelector('.sheet-body');
  if (!body) return;
  body.innerHTML = renderQuickSheet();
  body.scrollTop = 0;
  (body.querySelector('[data-now]') || body.querySelector('.qk-q'))?.focus({ preventScroll: true });
}
function _quickGo(q, i, more) {
  q.i = i; q.more = more; q.at = performance.now();
  pushNav({ q: { i, more, d: (history.state?.q?.d || 0) + 1 } });   // Back returns to the question before
  _quickDraw();
}
function _quickNext(q, by = 1) {
  if (q.run) return _fillNext(q, by);
  if (q.i + 1 < _quickList(q).length) return _quickGo(q, q.i + 1, false);
  q.done = true;
  window.closeSheet();
}
// Too soon after the last one: a double tap mustn't answer the next question.
const _quickReady = () => { const q = S._quick; return q && !q.done && performance.now() - q.at > 250 ? q : null; };
window.quickPick = val => {
  const q = _quickReady();
  if (!q) return;
  const key = _quickList(q)[q.i], [k0, k1] = QUICK_SAME[q.kind];
  if (q.run) { _fillSet(q, key, val); haptic(); return _quickNext(q); }
  if (q.same && key === k0) { q.same = false; _quickSave(q, k1, ''); }   // back, and a different answer
  _quickSave(q, key, val);
  haptic();
  _quickNext(q);
};
window.quickSame = () => {
  const q = _quickReady(), run = q?.run && _fillSame(q), last = q && !q.run && _quickLast(q);
  if (run?.length) {
    run.forEach(k => _fillSet(q, k, q.last[k]));
    haptic();
    return _quickNext(q, run.length);
  }
  if (!last) return;
  QUICK_SAME[q.kind].forEach((k, n) => _quickSave(q, k, last[n]));
  q.same = true;
  haptic();
  _quickNext(q);
};
// v8.71: + Own is a list's only button, so the first question also offers the
// other two. Everything since the tap is taken back first.
window.quickInstead = status => {
  const q = _quickReady();
  if (!q?.plus) return;
  if (Object.keys(q.prev || {}).length) S.coll[q.id] = _clone(q.prev); else delete S.coll[q.id];
  applyStatusChange(q.id, status);
  saveColl(); saveRecent(); haptic();
  const steps = (QUICK_ASK[status] || []).filter(k => !_str(S.coll[q.id][k]));
  Object.assign(q, { kind: status, steps, i: 0, more: false, same: false, plus: false, copyId: null, acc: null, at: performance.now() });
  if (!steps.length) { q.done = true; return window.closeSheet(); }
  const t = document.getElementById('sheetTitle');
  if (t) t.innerHTML = quickTitle();
  _quickDraw();
};
window.quickMore = (to = true) => { const q = _quickReady(); if (q) q.run ? _fillGo(q, { n: q.n, i: q.i, more: to }) : _quickGo(q, q.i, to); };
// What's typed is saved when the field is left, however that happens.
// v8.93 FIX: a field that is taken away while it's being typed in reports its
// change late, when the next copy's question is already up. "Fill in the blanks"
// then wrote one figure's price on the next one too. So a field says whose it is.
window.quickKeep = (key, val, whose) => {
  const q = S._quick;
  if (!q || whose !== _quickWhose(q)) return;
  const v = /paid$/i.test(key) ? _quickPrice(val) : _quickShop(val);
  if (!v) return;
  _quickSave(q, key, v);
  const el = document.querySelector('.qk-type input');
  if (el?.dataset.key === key) el.defaultValue = val;   // v8.96: what emptying it takes away
};
const _quickWhose = q => `${q.id}|${q.copyId ?? ''}`;
window.quickTyped = () => {
  const el = document.querySelector('.qk-type input'), v = el && (/paid$/i.test(el.dataset.key) ? _quickPrice(el.value) : _quickShop(el.value));
  // v8.95 FIX: emptied, it's blank again (the button seemed dead, and the old price stayed)
  // v8.96 FIX: only when it had something in it. The retail price and the shops are
  // buttons above an empty field: Back to one of those and Next took the answer away.
  const q = S._quick, was = q && el && !el.value.trim() && !el.validity?.badInput && _str(_quickHolder(q.id, q.kind, q.copyId)?.[el.dataset.key]);
  if (v || (was && el.defaultValue)) window.quickPick(v);
  else if (was) { if (_quickReady()) _quickNext(q); }
  else el?.focus();
};
window.quickBack = to => {
  const q = S._quick;
  if (!q) return;
  if (q.run) return _fillBack(q, to?.d || 0);
  q.i = to?.i || 0; q.more = !!to?.more; q.at = performance.now();
  _quickDraw();
};
// Closed: the list or figure screen behind it is brought up to date in place.
window.dropQuick = () => {
  const q = S._quick;
  if (q?.run) { window.dropFill(); return false; }
  S._quick = null;
  if (!q || S.coll[q.id]?.status !== q.kind) return false;
  if (q.plus && q.kind === 'owned') checkCompletion(figById(q.id));   // v8.95: see setStatus
  if (S.screen === 'figure') return false;
  if (!patchFigRow(q.id)) render();
  document.getElementById('sheetOverlay')?.remove();
  const on = _quickHolder(q.id, q.kind, q.copyId) || {};
  const said = q.steps.filter(k => _str(on[k])).map(k => /paid$/i.test(k) ? '$' + on[k] : k === 'orderedDate' ? _monthName(on[k]) : on[k]);
  document.querySelectorAll(`#toastContainer [data-fig-id="${CSS.escape(q.id)}"]`).forEach(t => t.remove());
  toastUndo(`✓ ${figById(q.id)?.name || q.id} → ${STATUS_LABEL[q.kind]}${said.length ? ': ' + said.join(' · ') : ''}`, q.id, q.prev);
  return true;
};
window.quickToggle = () => { store.set('motu-quick-details', !quickOn()); refreshSheetBody(); };

// § FILL IN THE BLANKS (v8.72) ─────────────────────────────────────────
// The same questions, asked about one copy after another, from Menu → Missing
// Details. Filling in a figure's condition, price and shop took 9 taps, and 281
// of the owner's copies needed it. S._quick with `run` set, plus:
// { items, n, trail, last, d } — the copies, which one, the questions you came
// through (for Back), your last answers and how many Back steps are recorded.
window.fillBlanks = field => {
  const { items } = fillQueue(S._gapLine, field);
  if (!items.length || S._quick) return;
  S._quick = { run: true, kind: 'owned', items, n: -1, trail: [], last: {}, d: 0 };
  _fillTo(S._quick, { n: 0, i: 0, more: false });
  window.openSheet('quick');
};
window.fillAgain = () => { fillAskAgain(S._gapLine); refreshSheetBody(); };
const _figPic = f => (S.customPhotos[f?.id] && photoStore.get(f.id)) || (!S.imgErrors[f?.image] && f?.image) || '';
function _fillTo(q, { n, i, more }) {
  if (n !== q.n) {
    const it = q.items[n];
    Object.assign(q, { id: it.id, copyId: it.copyId, steps: it.keys });
    if (!('acc' in it)) it.acc = _quickHolder(it.id, q.kind, it.copyId)?.accessories;
    q.acc = it.acc;
    const next = _figPic(figById(q.items[n + 1]?.id));
    if (next) new Image().src = next;
  }
  Object.assign(q, { n, i, more, at: performance.now() });
}
// Ten steps of Back, then the oldest go: browsers keep 50 in all, and Done has
// to be able to step over every one of them.
function _fillGo(q, to) {
  q.trail.push({ n: q.n, i: q.i, more: q.more });
  if (q.d < 10) pushNav({ under: history.state?.under, q: { run: 1, d: ++q.d } });
  _fillTo(q, to);
  _quickDraw();
}
function _fillBack(q, d) {
  let to = null;
  for (let k = q.d - d; k > 0 && q.trail.length; k--) to = q.trail.pop();
  q.d = d;
  if (to) _fillTo(q, to);
  _quickDraw();
}
function _fillNext(q, by) {
  if (q.i + by < q.steps.length) return _fillGo(q, { n: q.n, i: q.i + by, more: false });
  if (q.n + 1 < q.items.length) return _fillGo(q, { n: q.n + 1, i: 0, more: false });
  q.done = true;
  window.closeSheet();
}
function _fillSet(q, key, val) {
  _quickSave(q, key, val);
  q.last[key] = val;
  setFillSkip(q.id, q.copyId, key, !val);
}
// The seven shops shown keep their places while you work through a line. One
// picked from "More shops" takes the last place, the next one the place before.
function _fillShops(q, line, shops, cur) {
  if (q.shops?.line !== line) q.shops = { line, top: shops.slice(0, 7), used: 0 };
  const s = q.shops;
  for (const v of [q.last.purchasedFrom, cur]) if (v && !s.top.includes(v)) s.top[6 - s.used++ % 7] = v;
  return s.top;
}
// The questions, from this one on, that "Same as last time" answers.
function _fillSame(q) {
  const keys = [];
  for (const k of q.more ? [] : q.steps.slice(q.i)) { if (k === 'paid' || !(k in q.last)) break; keys.push(k); }
  return keys.some(k => q.last[k]) ? keys : [];
}
const _fillWhen = v => v.includes('/') ? _monthName(v.replace(/^(\d+)\/(\d+)$/, '$2-$1')) : v;
const _fillSaid = (k, v) => !v ? { condition: 'condition', purchasedFrom: 'shop', acquired: 'date', origin: 'country' }[k] + ' not sure' : k === 'acquired' ? _fillWhen(v) : v;
window.quickSkipFig = () => {
  const q = _quickReady();
  if (!q?.run) return;
  const on = _quickHolder(q.id, q.kind, q.copyId) || {};
  q.steps.slice(q.i).forEach(k => { if (!_str(on[k])) setFillSkip(q.id, q.copyId, k, true); });
  _fillNext(q, q.steps.length - q.i);
};
window.dropFill = () => {
  const q = S._quick;
  if (!q?.run) return;
  S._quick = null;
  let n = 0;
  for (const it of q.items) { const on = _quickHolder(it.id, q.kind, it.copyId) || {}; n += it.keys.filter(k => _str(on[k])).length; }
  if (n) toast(`✓ ${n} detail${n === 1 ? '' : 's'} filled in`);
};
// Which copy this is: its picture, line and year, and what's known about it.
function _fillHead(q) {
  const f = figById(q.id) || {}, cps = S.coll[q.id]?.copies || [], cp = _quickHolder(q.id, q.kind, q.copyId) || {}, pic = _figPic(f);
  const which = [ln(f.line), f.year, cps.length > 1 ? `Copy ${cps.indexOf(cp) + 1} of ${cps.length}` : ''].filter(Boolean);
  const known = [cp.condition, cp.variant, _str(cp.paid) && '$' + cp.paid, cp.purchasedFrom, cp.acquired && _fillWhen(cp.acquired), cp.origin].filter(Boolean);
  return `<div class="fill-fig">
      <span class="fill-pic">${pic ? `<img src="${esc(pic)}" alt="" data-error-action="img-letter" data-letter="${esc((f.name || '?')[0])}">` : esc((f.name || '?')[0])}</span>
      <div><b>${esc(f.name || q.id)}</b><span>${esc(which.join(' · '))}</span>${known.length ? `<span>${esc(known.join(' · '))}</span>` : ''}</div>
    </div>
    <div class="fill-bar" aria-hidden="true"><i style="width:${(q.n / q.items.length * 100).toFixed(1)}%"></i></div>`;
}
// The year, then the month or "just" the year: for a toy from the eighties the
// year is often all you know.
function _fillWhenPick(q, cur, opt) {
  const now = new Date(), Y = now.getFullYear(), f = figById(q.id), at = String(q.more || '');
  if (/^\d{4}$/.test(at)) {
    const months = Array.from({ length: +at === Y ? now.getMonth() + 1 : 12 }, (_, m) => String(m + 1).padStart(2, '0'));
    return `<div class="qk-grid one">${opt(at, `Just ${at}`)}</div>
      <div class="qk-grid three">${months.map(m => opt(`${m}/${at}`, new Date(+at, m - 1, 1).toLocaleDateString('en-US', { month: 'short' }))).join('')}</div>`;
  }
  const from = Math.min(+f?.year || 1982, Y), all = Array.from({ length: Y - from + 1 }, (_, i) => from + i);
  const list = q.more ? Array.from({ length: Y - 1980 }, (_, i) => 1981 + i) : all.length > 11 ? [...all.slice(0, 5), ...all.slice(-6)] : all;
  return `<div class="qk-grid ${q.more ? 'four' : 'three'}">${list.map(y => `<button class="qk-opt" data-action="quick-year" data-val="${y}" aria-pressed="${cur.endsWith(y)}">${y}</button>`).join('')}${
    q.more ? '' : '<button class="qk-opt quiet" data-action="quick-more">Other years</button>'}</div>`;
}

function quickTitle() {
  const q = S._quick;
  if (!q) return '';
  if (q.run) return 'Fill in the blanks';
  return `${esc(figById(q.id)?.name || 'This figure')} ${q.kind === 'ordered' ? 'is on the way' : q.was === 'ordered' ? 'has arrived' : 'is yours'}`;
}
function renderQuickSheet() {
  const q = S._quick;
  if (!q) return '';
  const list = _quickList(q), key = list[q.i], cur = _str(_quickHolder(q.id, q.kind, q.copyId)?.[key]);
  const opt = (val, label = val) => `<button class="qk-opt" data-action="quick-pick" data-val="${esc(val)}" aria-pressed="${val === cur}">${esc(label)}</button>`;
  const type = (attrs, now) => `<div class="qk-type">
      <input autocomplete="off" data-key="${key}" data-whose="${esc(_quickWhose(q))}" ${attrs} ${now ? 'data-now' : ''} enterkeyhint="next" aria-label="${esc(QUICK_TEXT[key])}" data-change-action="quick-typed" data-keydown-action="quick-enter">
      <button data-action="quick-next">Next</button>
    </div>`;
  let h = '';
  const last = !q.run && key === QUICK_SAME[q.kind][0] && !q.more ? _quickLast(q) : null, same = q.run ? _fillSame(q) : [];
  if (same.length) h += `<button class="qk-same" data-action="quick-same"><b>Same as last time</b><span>${esc(same.map(k => _fillSaid(k, q.last[k])).join(' · '))}</span></button>`;
  if (last) {
    const [a, b] = q.kind === 'ordered' ? [last[0], _monthName(last[1])] : last;
    h += `<button class="qk-same" data-action="quick-same"><b>Same as last time</b><span>${esc(a)} · ${esc(b)}</span></button>`;
  }
  if (key === 'condition') h += `<div class="qk-grid">${CONDITIONS.map(c => opt(c)).join('')}</div>`;
  else if (key === 'acquired') h += _fillWhenPick(q, cur, opt);
  else if (key === 'origin') h += `<div class="qk-grid three">${ORIGIN_COUNTRIES.map(c => opt(c)).join('')}</div>`;
  else if (key === 'orderedDate') h += `<div class="qk-grid three">${_nextMonths(12).map(m => opt(m, _monthName(m))).join('')}</div>`;
  else if (key === 'paid' || key === 'orderedPaid') {
    const r = Number(figById(q.id)?.retail), retail = r > 0 ? r.toFixed(2) : '';
    if (retail) h += `<div class="qk-grid one">${opt(retail, `Retail $${retail}`)}</div>`;
    h += type(`type="number" inputmode="decimal" step="0.01" min="0" placeholder="${retail ? 'Another price' : '0.00'}" value="${cur === retail ? '' : esc(cur)}"`, !retail);
  } else {
    const line = figById(q.id)?.line, shops = _quickShops(line), top = q.run ? _fillShops(q, line, shops, cur) : shops.slice(0, 7);
    h += q.more
      ? type('type="text" maxlength="60" autocapitalize="words" placeholder="Type a shop"') + `<div class="qk-grid">${shops.filter(s => !top.includes(s)).map(s => opt(s)).join('')}</div>`
      : `<div class="qk-grid">${top.map(s => opt(s)).join('')}<button class="qk-opt quiet" data-action="quick-more">More shops</button></div>`;
  }
  const back = (history.state?.q?.d || 0) > 0;
  const not = q.plus && !q.i && !q.more && !back ? `<div class="qk-not"><span>Not yours yet?</span>
      <button data-action="quick-instead" data-status="wishlist">${icon(ICO.heart, 14)} Wishlist</button>
      <button data-action="quick-instead" data-status="ordered">${icon(ICO.box, 14)} Ordered</button></div>` : '';
  // v8.78: during the tour, what these questions are.
  const name = q.run ? _fillHead(q) : '', ask = key === 'acquired' && /^\d/.test(q.more || '') ? `Which month in ${q.more}?` : QUICK_TEXT[key];
  return `<div class="qk${q.run ? ' run' : ''}">${name}
    <div class="qk-top">${back ? `<button class="qk-back" data-action="sheet-back">${icon(ICO.back, 18)} Back</button>` : not}${q.run ? `<span>${q.n + 1} of ${q.items.length}</span>` : list.length > 1 ? `<span>${q.i + 1} of ${list.length}</span>` : ''}</div>
    <h3 class="qk-q" tabindex="-1"${q.run ? ` aria-label="${esc(`${figById(q.id)?.name || ''}: ${ask}`)}"` : ''}>${ask}</h3>
    ${h}
    <div class="qk-end"><button class="qk-unsure" data-action="quick-pick" data-val="">Not sure</button>${q.run ? q.i < list.length - 1 ? '<button class="qk-unsure" data-action="quick-skip-fig">Skip this one</button>' : '<span></span>' : ''}</div>
  </div>`;
}

// ── v6.68: Locations browser ─────────────────────────────────────────
// Top level: every distinct copy location with figure/copy counts.
// Drill-down (S._locView): the figures whose copies live there, with
// per-copy condition; tap a row to open the figure's detail screen.
// Helps physically find figures and doubles as a shelf/bin inventory.
function _locIndex() {
  const map = new Map(); // location → [{fig, copies:[cp,…]}]
  for (const id in S.coll) {
    const e = S.coll[id];
    if (!e || !Array.isArray(e.copies)) continue;
    // v8.58 FIX: only figures you have. A copy's details outlive its status (so a
    // mis-tap loses nothing), and figures no longer owned were still listed here.
    if (e.status !== 'owned' && e.status !== 'for-sale') continue;
    const f = figById(id);
    if (!f || figIsHidden(f)) continue;
    const byLoc = {};
    for (const cp of e.copies) {
      if (!cp || !cp.location) continue;
      (byLoc[cp.location] = byLoc[cp.location] || []).push(cp);
    }
    for (const loc in byLoc) {
      const arr = map.get(loc) || [];
      arr.push({ fig: f, copies: byLoc[loc] });
      map.set(loc, arr);
    }
  }
  return map;
}

function renderLocationsSheet() {
  const idx = _locIndex();
  if (S._locView && idx.has(S._locView)) {
    const entries = idx.get(S._locView).sort((a, b) => a.fig.name.localeCompare(b.fig.name));
    let h = `<button data-action="loc-sheet-back" style="display:inline-flex;align-items:center;gap:6px;padding:8px 12px;margin-bottom:12px;border-radius:10px;border:1px solid var(--bd);background:var(--bg3);color:var(--t2);font-size:12px;font-weight:600">‹ All locations</button>
      <div style="font-family:'Cinzel',serif;font-size:16px;font-weight:700;color:var(--gold);margin-bottom:10px">${esc(S._locView)}</div>`;
    entries.forEach(({ fig, copies }) => {
      const img = (S.customPhotos[fig.id] && photoStore.get(fig.id)) || (!S.imgErrors[fig.image] && fig.image) || '';
      const condStr = copies.map(cp => cp.condition).filter(Boolean).join(', ');
      h += `<button data-action="loc-open-fig" data-fig-id="${esc(fig.id)}" style="width:100%;display:flex;align-items:center;gap:12px;padding:9px 0;border:none;background:none;border-bottom:1px solid color-mix(in srgb, var(--bd) 30%, transparent);text-align:left;cursor:pointer">
        <div style="width:40px;height:40px;border-radius:8px;overflow:hidden;background:var(--bg3);flex-shrink:0;display:flex;align-items:center;justify-content:center">
          ${img ? `<img src="${esc(img)}" alt="" loading="lazy" data-error-action="img-letter" data-letter="${esc(fig.name[0])}" style="width:100%;height:100%;object-fit:cover">` : `<span style="font-family:'Cinzel',serif;color:var(--t3);font-size:16px">${esc(fig.name[0])}</span>`}
        </div>
        <div style="flex:1;min-width:0">
          <div style="font-size:13px;font-weight:600;color:var(--t1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(fig.name)}${copies.length > 1 ? ` <span style="color:var(--gold);font-size:11px">×${copies.length}</span>` : ''}</div>
          ${condStr ? `<div style="font-size:11px;color:var(--t3)">${esc(condStr)}</div>` : ''}
        </div>
        <span style="color:var(--t3)">${icon(ICO.chevR, 14)}</span>
      </button>`;
    });
    return h;
  }
  // Top level
  const locs = [...idx.keys()].sort((a, b) => a.localeCompare(b));
  if (!locs.length) {
    return `<div style="text-align:center;padding:28px 12px;color:var(--t3);font-size:13px">No locations yet.<br>Set a copy's Location field on any figure's detail screen and it'll show up here.</div>`;
  }
  let h = `<div style="font-size:12px;color:var(--t3);margin-bottom:12px">Where your figures physically live — tap a location to see what's there.</div>`;
  locs.forEach(loc => {
    const entries = idx.get(loc);
    const copies = entries.reduce((n, e) => n + e.copies.length, 0);
    h += `<button data-action="loc-drill" data-loc="${esc(loc)}" style="width:100%;display:flex;align-items:center;gap:12px;padding:13px 0;border:none;background:none;border-bottom:1px solid color-mix(in srgb, var(--bd) 30%, transparent);text-align:left;cursor:pointer">
      <span style="color:var(--acc)">${icon(ICO.box || ICO.tag, 18)}</span>
      <div style="flex:1;min-width:0">
        <div style="font-size:14px;font-weight:600;color:var(--t1)">${esc(loc)}</div>
        <div style="font-size:11px;color:var(--t3)">${entries.length} figure${entries.length === 1 ? '' : 's'}${copies !== entries.length ? ` · ${copies} copies` : ''}</div>
      </div>
      <span style="color:var(--t3)">${icon(ICO.chevR, 14)}</span>
    </button>`;
  });
  return h;
}

// In-place drill-down — same pattern as patchFilter (sheet body only).
window.patchLocSheet = (loc) => {
  S._locView = loc;
  const body = document.querySelector('.sheet-body');
  if (body && S.sheet === 'locations') body.innerHTML = renderLocationsSheet();
};

// v7.89: MENU REDESIGN (owner-approved). The old sheet was titled "Settings"
// but only 2 of its ~12 entries were settings; everything else was a tool,
// in one flat list with no grouping. It also RESHUFFLED as data changed —
// Locations spliced in at position 3 once you had one, and Viewed Wishlists
// appeared at the bottom once non-empty — so muscle memory broke every time.
// Now: fixed order, fixed sections, nothing appears or vanishes.
//   • Identify by Photo — REMOVED (owner: "never worked well").
//   • Pull-to-refresh toggle + its whole "Sync" section — REMOVED; the header
//     sync button is the refresh path.
//   • Import + Export → one "Backup & Restore".
//   • Share Want List + Viewed Wishlists → one "Want List".
//   • Data completeness moved out of Stats → "Missing Details".
//   • Pricing Backend demoted under Settings → Advanced (one-time setup).
function _menuBtn({ action, sheet, glyph, label, hint, badge, on, href }) {   // `on`: true/false makes it a switch; `href`: a link out of the app
  return `
    <${href ? `a href="${esc(href)}" target="_blank" rel="noopener noreferrer"` : `button data-action="${esc(action)}"`} ${on == null ? '' : `role="switch" aria-checked="${on}"`} ${sheet ? `data-sheet="${esc(sheet)}"` : ''} class="menu-row">
      <span class="menu-ico" aria-hidden="true">${glyph}</span>
      <span class="menu-label">${label}${hint ? `<span class="menu-hint">${hint}</span>` : ''}</span>
      ${badge || ''}${on == null ? '' : `<span class="menu-badge quiet${on ? ' on' : ''}" aria-hidden="true">${on ? 'On' : 'Off'}</span>`}${href ? '<span class="menu-out" aria-hidden="true">↗</span>' : ''}
    </${href ? 'a' : 'button'}>`;
}
function _menuSection(title, first) {
  return `${first ? '' : '<div style="height:1px;background:var(--bd);margin:10px 12px 14px"></div>'}
    <div class="text-xs text-upper text-dim" style="padding:0 12px 4px;letter-spacing:1.2px">${title}</div>`;
}

// § OFFLINE IMAGES (v8.04) ─────────────────────────────────────────────
// Catalog pictures are cached only once a figure has been viewed, so at a
// show with no signal the catalog and barcode scan work but unviewed
// figures — often the want-list ones you're hunting — show a letter.
// This sheet saves them ahead of time into the same unversioned image
// cache the service worker uses ('motu-vault-images'), so they survive
// app updates. When the SW controls the page, each fetch goes through it
// (it caches and timestamps the image); otherwise the page stores it.
const OFFLINE_CACHE = 'motu-vault-images';
const OFFLINE_AVG_MB = 0.061;   // measured average catalog image (Oct 2026)
function _offlineUrls(scope) {
  const urls = new Set();
  for (const f of S.figs) {
    if (!f.image || f.image.startsWith('blob:') || figIsHidden(f)) continue;   // v8.85: pack pictures are on the device already
    if (scope === 'mine' && !S.coll[f.id]?.status) continue;
    urls.add(f.image);
  }
  return [...urls];
}
// v8.13: My figures (collection + want list) whose free eBay price is missing
// or over a week old. Offline Images saves these too, so prices show at a show
// with no signal. Never a paid sold lookup — those only start from Check sold.
function _offlinePriceFigs() {
  if (!isPricingConfigured()) return [];
  return S.figs.filter(f => {
    if (figIsHidden(f) || !S.coll[f.id]?.status) return false;
    if (f.source === 'custom-local' || String(f.source || '').startsWith('pack:')) return false;
    const age = getPriceAge(f.id);
    return age == null || age > 7 * 86400000;
  });
}
async function _offlineCount() {
  let have = new Set();
  try {
    const c = await caches.open(OFFLINE_CACHE);
    have = new Set((await c.keys()).map(r => r.url));
  } catch {}
  const out = {};
  for (const scope of ['mine', 'all']) {
    const urls = _offlineUrls(scope);
    out[scope] = { total: urls.length, have: urls.filter(u => have.has(u)).length };
  }
  let used = null;
  try { const e = await navigator.storage?.estimate?.(); if (e?.usage) used = e.usage; } catch {}
  S._offlineCount = { ...out, used, haveSet: have, prices: _offlinePriceFigs().length };
  if (S.sheet === 'offline') refreshSheetBody();
}
function renderOfflineSheet() {
  const run = S._offline;
  const cnt = S._offlineCount;
  if (!cnt) { _offlineCount(); }
  const scope = S._offlineScope || 'mine';
  const conn = navigator.connection;
  const metered = !!(conn && (conn.saveData || conn.type === 'cellular' || /2g/.test(conn.effectiveType || '')));
  const opt = (key, title, sub) => {
    const on = scope === key;
    // v8.13: shared .choice classes (vault.css) instead of inline styles.
    return `<button class="choice${on ? ' on' : ''}" data-action="offline-scope" data-scope="${key}" role="radio" aria-checked="${on}" ${run ? 'disabled' : ''}>
      <span class="choice-dot" aria-hidden="true"></span>
      <span class="choice-text"><span class="choice-title">${title}</span><span class="choice-sub">${sub}</span></span>
    </button>`;
  };
  const line = k => {
    if (!cnt) return 'Checking…';
    const c = cnt[k], miss = c.total - c.have;
    return `${c.have} of ${c.total} saved${miss ? ` · about ${Math.max(1, Math.round(miss * OFFLINE_AVG_MB))} MB to download` : ' ✓'}`;
  };
  let html = `<p class="sheet-intro">Pictures save on this phone as you browse. Save the rest ahead of time so figures still show at a show or store with no signal.</p>`;
  html += opt('mine', 'My figures', 'Collection and want list — ' + line('mine'));
  html += opt('all', 'Everything', 'The whole catalog, minus hidden lines — ' + line('all'));
  const progressText = r => `Saving ${r.done} of ${r.total} picture${r.total === 1 ? '' : 's'}…${r.pTotal ? ` · prices ${r.pDone} of ${r.pTotal}` : ''}`;
  if (run) {
    const all = run.total + run.pTotal;
    const pct = all ? Math.round(((run.done + run.pDone) / all) * 100) : 0;
    html += `<div class="progress">
      <div class="progress-track"><div id="offlineBar" class="progress-bar" style="width:${pct}%"></div></div>
      <div id="offlineProgress" class="progress-text">${progressText(run)}</div>
    </div>
    <button data-action="offline-stop" class="btn btn-block">Stop</button>`;
  } else {
    const miss = cnt ? cnt[scope].total - cnt[scope].have : 0;
    const pMiss = cnt?.prices || 0;
    const online = navigator.onLine !== false;
    const what = [miss ? `${miss} picture${miss === 1 ? '' : 's'}` : '', pMiss ? `${pMiss} price${pMiss === 1 ? '' : 's'}` : ''].filter(Boolean).join(' + ');
    const label = !cnt ? 'Checking…' : !what ? 'All saved' : !online ? 'Connect to the internet to save' : `Save ${what}`;
    html += `<button data-action="offline-start" class="btn btn-block btn-primary choice-go" ${(!cnt || !what || !online) ? 'disabled' : ''}>${label}</button>`;
    if (metered && miss) html += `<div class="sheet-note warn">You look to be on mobile data — Wi-Fi is better for this.</div>`;
  }
  if (cnt?.used) html += `<div class="sheet-note first">MOTU Collector is using ${cnt.used < 1e6 ? 'less than 1' : 'about ' + Math.round(cnt.used / 1e6)} MB on this phone.</div>`;
  html += `<div class="sheet-note">Figures added to the catalog later save when you view them, or come back here.</div>`;
  if (isPricingConfigured()) html += `<div class="sheet-note">Also saves current eBay prices for My figures (free — sold lookups only run when you tap Check sold).</div>`;
  return html;
}
async function startOfflineSave() {
  if (S._offline) return;
  const scope = S._offlineScope || 'mine';
  const have = S._offlineCount?.haveSet || new Set();
  const todo = _offlineUrls(scope).filter(u => !have.has(u));
  const pTodo = _offlinePriceFigs();
  if (!todo.length && !pTodo.length) return;
  // v8.27 (review #26): pictures share this app's storage allowance with the
  // collection, photos and journal. Before a big download, check there is
  // room for it with plenty to spare; if not, say so and let the user choose.
  if (todo.length && navigator.storage?.estimate) {
    try {
      const { usage = 0, quota = 0 } = await navigator.storage.estimate();
      const need = todo.length * 70 * 1024;                 // ~63 KB per catalog picture, rounded up
      const free = quota - usage;
      const reserve = 50 * 1024 * 1024;                     // keep room for the collection, photos and backups
      if (quota && free - need < reserve) {
        const mb = n => Math.max(0, Math.round(n / 1048576));
        const ok = await appConfirm(`This saves about ${mb(need)} MB of pictures, but this app has only about ${mb(free)} MB of storage left on this device. Filling it up could stop your collection changes and photos from saving. Download anyway?`, { danger: true, ok: 'Download anyway', cancel: 'Cancel' });
        if (!ok) return;
      }
    } catch {}
  }
  const run = S._offline = { total: todo.length, done: 0, failed: 0, stop: false, pTotal: pTodo.length, pDone: 0, pGot: 0 };
  refreshSheetBody();
  let cache = null;
  try { cache = await caches.open(OFFLINE_CACHE); } catch {}
  const viaSW = !!navigator.serviceWorker?.controller;
  let i = 0, pi = 0;
  const showProgress = () => {
    const bar = document.getElementById('offlineBar');
    const txt = document.getElementById('offlineProgress');
    const all = run.total + run.pTotal;
    if (bar) bar.style.width = (all ? Math.round(((run.done + run.pDone) / all) * 100) : 0) + '%';
    if (txt) txt.textContent = `Saving ${run.done} of ${run.total} picture${run.total === 1 ? '' : 's'}…${run.pTotal ? ` · prices ${run.pDone} of ${run.pTotal}` : ''}`;
  };
  const priceWorker = async () => {
    while (!run.stop && pi < pTodo.length) {
      const f = pTodo[pi++];
      const r = await fetchPricing(f.id, { line: f.line, wave: f.wave, year: f.year }).catch(() => null);
      if (r?.data && (r.data.sealed || r.data.loose)) run.pGot++;
      run.pDone++;
      showProgress();
    }
  };
  const worker = async () => {
    while (!run.stop && i < todo.length) {
      const url = todo[i++];
      try {
        const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
        if (!res.ok) throw new Error(String(res.status));
        if (!viaSW && cache) await cache.put(url, res); else await res.arrayBuffer();
      } catch { run.failed++; }
      run.done++;
      showProgress();
    }
  };
  await Promise.all([...Array.from({ length: 6 }, worker), ...Array.from({ length: 2 }, priceWorker)]);
  const saved = run.done - run.failed;
  const stopped = run.stop;
  S._offline = null;
  S._offlineCount = null;
  const pics = `${saved} picture${saved === 1 ? '' : 's'}`;
  const prices = run.pTotal ? ` and ${run.pGot} price${run.pGot === 1 ? '' : 's'}` : '';
  if (stopped) window.toast?.(`Stopped — ${pics}${prices} saved`);
  else if (run.failed) window.toast?.(`⚠ Saved ${pics}${prices} · ${run.failed} picture${run.failed === 1 ? '' : 's'} couldn’t be saved — try again later`);
  else window.toast?.(`✓ Saved ${pics}${prices} for offline use`);
  if (S.sheet === 'offline') refreshSheetBody(); else _offlineCount();
}
window.startOfflineSave = startOfflineSave;
window.stopOfflineSave = () => { if (S._offline) S._offline.stop = true; };
window.setOfflineScope = sc => { if (S._offline) return; S._offlineScope = sc === 'all' ? 'all' : 'mine'; refreshSheetBody(); };

function renderMenuSheet() {
  const nLoc = _locIndex().size;   // v8.58: the places the sheet lists
  // v8.28 (UI review #10): neutral "N changes since backup"; red only when due.
  const nCh = getBackupMeta().changes || 0;
  const unsaved = !nCh ? '' : backupDue()
    ? `<span class="menu-badge" style="background:var(--rd)">Back up · ${nCh} change${nCh === 1 ? '' : 's'}</span>`
    : `<span class="menu-badge quiet">${nCh} change${nCh === 1 ? '' : 's'} since backup</span>`;
  const tState = (typeof window.tutorialState === 'function') ? window.tutorialState() : { seen: false };

  let html = '';
  html += _menuSection('My Collection', true);
  html += _menuBtn({ action: 'open-sheet', sheet: 'stats',   glyph: icon(ICO.chart, 20), label: 'Stats' });
  {   // v8.75: straight to what's on the way
    const ord = S.figs.filter(f => S.coll[f.id]?.status === 'ordered' && !figIsHidden(f)), late = ord.filter(f => orderDue(S.coll[f.id])?.overdue).length;
    if (ord.length) html += _menuBtn({ action: 'menu-orders', glyph: icon(ICO.box, 20), label: 'Orders', hint: `${ord.length} on the way${late ? ` · ${late} overdue` : ''}` });
  }
  html += _menuBtn({ action: 'open-sheet', sheet: 'share',   glyph: icon(ICO.heart, 20), label: 'Want List',   // v8.31 (#18): heart, like the Wishlist tab
                     hint: 'Share yours, and revisit lists you\'ve viewed' });
  // v8.50: the daily "at or below your target price" alert had nowhere to
  // find it again once the toast was gone.
  {
    const pw = _priceWatchRows();
    const nDeal = pw.filter(r => r.deal).length;
    html += _menuBtn({ action: 'open-sheet', sheet: 'priceWatch', glyph: icon(ICO.tag, 20), label: 'Price Watch',
                       hint: pw.length ? `${pw.length} figure${pw.length === 1 ? '' : 's'} with a target price · past price alerts` : 'Set a Target Price on a Wishlist figure to watch it',
                       badge: nDeal ? `<span class="menu-badge" style="background:var(--gn)">${nDeal} at target</span>` : '' });
  }
  html += _menuBtn({ action: 'menu-open-locations',          glyph: icon(ICO.pin, 20),   // v8.31 (#18): was the Ordered box icon
                     label: nLoc ? `Locations (${nLoc})` : 'Locations' });
  html += _menuBtn({ action: 'menu-manage-collections',      glyph: icon(ICO.sort, 20), label: 'Manage Collections' });
  html += _menuBtn({ action: 'open-sheet', sheet: 'missing', glyph: icon(ICO.question, 20), label: 'Missing Details',
                     hint: 'Fill in what’s blank, one figure after another' });

  html += _menuSection('Catalog &amp; Backup');   // v8.54: the catalog update is in here too
  // v8.29 (UI review #11, option A): the catalog refresh, named for what it
  // does (it used to be an unlabeled header icon that read like "sync my
  // collection"). The hint says when it last ran.
  {
    const ts = S.syncTs, now = Date.now();
    const days = ts ? Math.floor((now - ts) / 86400000) : null;
    const when = S.syncStatus === 'syncing' ? 'Updating now…'
      : !ts ? 'Not updated yet'
      : now - ts < 3600000 ? 'Updated just now'
      : days === 0 ? 'Updated today' : days === 1 ? 'Updated yesterday' : `Updated ${days} days ago`;
    html += _menuBtn({ action: 'menu-update-catalog', glyph: icon(ICO.sync, 20), label: 'Update figure catalog', hint: `${when} · ${S.figs.length.toLocaleString()} figures` });
  }
  html += _menuBtn({ action: 'open-sheet', sheet: 'backup',  glyph: icon(ICO.export, 20), label: 'Backup &amp; Restore', badge: unsaved });

  html += _menuSection('Settings');
  html += _menuBtn({ action: 'open-sheet', sheet: 'theme',   glyph: icon(ICO.palette, 20), label: 'Theme' });
  html += _menuBtn({ action: 'quick-toggle', on: quickOn(), glyph: icon(ICO.edit, 20), label: 'Ask for details when adding',
                     hint: 'Condition, price and shop, when you mark a figure Owned or Ordered' });   // v8.70
  html += _menuBtn({ action: 'open-sheet', sheet: 'offline', glyph: icon(ICO.img, 20), label: 'Offline Images',
                     hint: 'Save figure pictures for shows and stores with no signal' });
  // v8.31 (UI review #19): named for what it gives a collector, not the plumbing.
  html += _menuBtn({ action: 'open-sheet', sheet: 'pricing', glyph: icon(ICO.dollar, 20), label: 'Market values',
                     hint: isPricingConfigured() ? 'eBay prices on figures and in Stats · connected' : 'eBay prices on figures and in Stats · needs a one-time setup' });

  html += _menuSection('Help');
  html += _menuBtn({ action: 'menu-start-tutorial',          glyph: icon(ICO.play, 20),
                     label: tState.seen ? 'Take the tour again' : 'Take the tour',
                     hint: 'Add a figure and find your way around' });
  html += _menuBtn({ href: DISCORD_URL,                      glyph: icon(ICO.chat, 20), label: 'Join the Discord',   // v8.86
                     hint: 'Get more lines, ask for figures, report bugs' });
  html += _menuBtn({ action: 'open-sheet', sheet: 'about',   glyph: icon(ICO.info, 20), label: 'About MOTU Collector' });
  return html;
}

// v7.89: Backup & Restore — the old separate Export and Import sheets,
// composed in the order you use them (back up first; restore is rarer).
// Both renderers are reused unchanged, and neither checks S.sheet
// internally (verified), so rendering them under 'backup' is safe.
function renderBackupSheet() {
  const head = t => `<div class="text-xs text-upper text-dim" style="padding:2px 4px 10px;letter-spacing:1.2px">${t}</div>`;
  return head('Back up') + renderExportSheet()
    + '<div style="height:1px;background:var(--bd);margin:22px 4px 16px"></div>'
    + head('Restore') + renderImportSheet();
}

// v7.89: viewed lists, shown inside Want List. Renders NOTHING when there are
// none — the standalone empty-state card would just be clutter under the
// share controls. Deleting an entry re-renders via delete-wishlist-entry,
// whose sheet check was widened to include 'share' for exactly this.
function renderViewedListsSection() {
  const arr = (typeof window.getWishlistHistory === 'function') ? window.getWishlistHistory() : [];
  if (!arr.length) return '';
  return `<div style="height:1px;background:var(--bd);margin:22px 4px 16px"></div>
    <div class="text-xs text-upper text-dim" style="padding:2px 4px 10px;letter-spacing:1.2px">Lists you've viewed</div>`
    + renderWishlistHistorySheet();
}

function renderPricingSheet() {
  // v6.28: configure the pricing backend URL + optional API key. The Worker
  // README walks through deployment; this sheet is the client-side pairing.
  const cfg = (typeof window.getPricingBackend === 'function') ? window.getPricingBackend() : null;
  const configured = !!cfg;
  return `<div class="text-sm text-dim" style="line-height:1.5;margin-bottom:14px">
    Shows what figures are currently selling for, on each figure's screen and in Stats.
    Prices refresh daily in the background; older ones stay visible, marked with their date.
    You only need this if you run your own pricing server — leave it blank otherwise.
  </div>
  <div class="field-label text-dim text-sm">Backend URL</div>
  <input id="pricingBackendUrl" type="url" inputmode="url" autocomplete="off" autocapitalize="off"
    spellcheck="false" placeholder="https://motu-vault-pricing.example.workers.dev"
    value="${esc(cfg?.url || '')}"
    style="width:100%;padding:12px;border-radius:10px;border:1px solid var(--bd);background:var(--bg2);color:var(--t1);font-family:ui-monospace,monospace;font-size:13px;margin-bottom:12px">
  <div class="field-label text-dim text-sm">API Key (optional)</div>
  <input id="pricingBackendKey" type="password" autocomplete="off" placeholder="${configured && cfg.hasKey ? '••••••••' : 'The APP_KEY you set on the worker (blank if none)'}"
    style="width:100%;padding:12px;border-radius:10px;border:1px solid var(--bd);background:var(--bg2);color:var(--t1);font-family:ui-monospace,monospace;font-size:13px;margin-bottom:14px">
  <div style="display:flex;gap:8px">
    <button data-action="save-pricing-backend" style="flex:1;padding:12px;border-radius:10px;border:none;background:var(--acc);color:var(--btn-t);font-size:14px;font-weight:700">Save & test</button>
    ${configured ? `<button data-action="disconnect-pricing-backend" style="padding:12px 16px;border-radius:10px;border:1px solid var(--rd);background:color-mix(in srgb,var(--rd) 10%,transparent);color:var(--rd);font-size:14px;font-weight:600">Disconnect</button>` : ''}
  </div>
  ${configured ? `<button data-action="clear-pricing-cache" style="width:100%;margin-top:10px;padding:10px;border-radius:10px;border:1px solid var(--bd);background:var(--bg3);color:var(--t2);font-size:13px;font-weight:500">Clear pricing cache</button>` : ''}`;
}

window.savePricingBackend = async () => {
  const urlInput = document.getElementById('pricingBackendUrl');
  const keyInput = document.getElementById('pricingBackendKey');
  const url = (urlInput?.value || '').trim();
  const key = (keyInput?.value || '').trim();
  if (!url) {
    window.toast?.('✗ Backend URL is required');
    return;
  }
  try {
    window.configurePricingBackend(url, key);
  } catch (e) {
    window.toast?.('✗ ' + e.message);
    return;
  }
  // Quick health check — hit /health and report. Don't block on it.
  let healthOk = false, keyBad = false;
  try {
    const res = await fetch(url.replace(/\/$/, '') + '/health', { headers: key ? { Authorization: 'Bearer ' + key } : {} });
    healthOk = res.ok;
    // v8.19: worker v6.111 says whether the key just saved matches its APP_KEY.
    if (res.ok) { const h = await res.json().catch(() => null); if (h && h.keyOk === false) keyBad = true; }
  } catch {}
  window.toast?.(!healthOk ? '⚠ Saved, but health check failed'
    : keyBad ? '⚠ Connected, but the API key doesn’t match the worker’s APP_KEY'
    : '✓ Pricing backend connected');
  // Re-render the sheet so Disconnect/Clear-cache appear
  const body = document.querySelector('.sheet-body');
  if (body && S.sheet === 'pricing') body.innerHTML = renderPricingSheet();
};

window.disconnectPricingBackend = async () => {
  // v8.00: one tap used to clear the backend URL AND the whole price cache.
  const ok = await (window.appConfirm
    ? window.appConfirm('Disconnect the pricing backend? Your saved backend setting and all cached prices will be cleared.', { danger: true, ok: 'Disconnect' })
    : Promise.resolve(true));
  if (!ok) return;
  window.configurePricingBackend('');
  window.clearPricingCache?.();
  window.toast?.('✓ Disconnected');
  const body = document.querySelector('.sheet-body');
  if (body && S.sheet === 'pricing') body.innerHTML = renderPricingSheet();
};

// v6.31: About sheet. Surfaces version, repo/issues link, credits, and
// license. Uses masters_logo.png for visual polish at the top.
// v8.41: the background theme track (main-theme.mp3, 3.8 MB) and its
// mute button were removed at the owner's request.
// v8.06: About → Check for updates. The app already checks on resume and
// every 30 min, but after a deploy there was no way to ask "now?" — and no
// way to tell "no update yet" from "update failed". reg.update() refetches
// sw.js; a new one installs, skipWaiting()s and activates, and activation
// posts UPDATE_AVAILABLE, which shows the existing restart banner. So this
// only has to start the check and report the two non-banner outcomes.
let _updateChecking = false;
window.checkForAppUpdate = async (btn) => {
  if (_updateChecking) return;
  const reg = await navigator.serviceWorker?.getRegistration?.().catch(() => null);
  if (!reg) { window.toast?.('Updates aren’t available in this browser', { kind: 'warn' }); return; }
  _updateChecking = true;
  const label = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = 'Checking…'; }
  try {
    await reg.update();
    if (reg.installing || reg.waiting) {
      window.toast?.('New version found — downloading. A restart bar will appear when it’s ready.');
    } else {
      window.toast?.('You’re on the latest version. A new release can take about 10 minutes to show up here.', { kind: 'ok' });
    }
  } catch {
    window.toast?.('Couldn’t check for updates — are you online?', { kind: 'err' });
  } finally {
    _updateChecking = false;
    if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = label; }
  }
};

function renderAboutSheet() {
  // Pulled from the version display string in render.js so it's the
  // single source of truth.
  const verMatch = document.querySelector('.logo-subtitle')?.textContent?.match(/v\d+\.\d+/);
  const version = verMatch ? verMatch[0] : 'unknown';
  return `<div style="text-align:center;padding:0 0 8px;position:relative">
    <img src="${IMG}/masters_logo.png" alt="Masters of the Universe"
      data-error-action="img-hide"
      style="max-width:240px;width:75%;height:auto;margin:0 auto 16px;display:block;filter:drop-shadow(0 4px 14px rgba(0,0,0,0.5))">
    <div class="font-display text-gold" style="font-size:24px;letter-spacing:1.5px;margin-bottom:4px">MOTU COLLECTOR</div>
    <div style="font-size:12px;color:var(--t3);letter-spacing:0.5px">Version ${esc(version)}</div>
    <button class="btn btn-sm btn-quiet" data-action="check-for-update" style="margin-top:10px">Check for updates</button>
  </div>

  <div style="margin:20px 0 14px;padding:14px 16px;background:var(--bg3);border:1px solid var(--bd);border-radius:12px;line-height:1.55;font-size:13px;color:var(--t2)">
    A catalog and collection tracker for Masters of the Universe action figures.
    Mark what you own, build a wishlist, share it with friends, and track copies,
    accessories, and prices paid — all stored on your device, no account needed.
  </div>

  <div class="text-xs text-upper text-dim" style="padding:0 4px 8px;letter-spacing:1.2px;margin-top:18px">Support</div>
  <a href="https://buymeacoffee.com/btring" target="_blank" rel="noopener noreferrer"
    style="width:100%;display:flex;align-items:center;gap:14px;padding:14px 16px;border-radius:12px;border:1px solid var(--gold);background:color-mix(in srgb, var(--gold) 8%, transparent);margin-bottom:8px;text-decoration:none;color:var(--gold);font-size:14px">
    <span style="font-size:18px">☕</span>
    <div style="flex:1">
      <div style="font-weight:600">Buy Me a Coffee</div>
      <div style="font-size:11px;color:var(--t3);margin-top:2px">Enjoying the app? Fuel the next release.</div>
    </div>
    <span style="color:var(--t3)">↗</span>
  </a>

  <div class="text-xs text-upper text-dim" style="padding:0 4px 8px;letter-spacing:1.2px;margin-top:18px">Links</div>
  <a href="https://github.com/shkankin/motu-images" target="_blank" rel="noopener noreferrer"
    style="width:100%;display:flex;align-items:center;gap:14px;padding:14px 16px;border-radius:12px;border:1px solid var(--bd);background:var(--bg3);margin-bottom:8px;text-decoration:none;color:var(--t1);font-size:14px">
    <span style="color:var(--acc);font-size:16px">⌂</span>
    <div style="flex:1">
      <div style="font-weight:600">GitHub Repository</div>
      <div style="font-size:11px;color:var(--t3);margin-top:2px">github.com/shkankin/motu-images</div>
    </div>
    <span style="color:var(--t3)">↗</span>
  </a>
  <a href="https://github.com/shkankin/motu-images/issues" target="_blank" rel="noopener noreferrer"
    style="width:100%;display:flex;align-items:center;gap:14px;padding:14px 16px;border-radius:12px;border:1px solid var(--bd);background:var(--bg3);margin-bottom:8px;text-decoration:none;color:var(--t1);font-size:14px">
    <span style="color:var(--acc);font-size:16px">⚑</span>
    <div style="flex:1">
      <div style="font-weight:600">Report a Bug / Request a Feature</div>
      <div style="font-size:11px;color:var(--t3);margin-top:2px">Opens GitHub Issues</div>
    </div>
    <span style="color:var(--t3)">↗</span>
  </a>
  <a href="https://wingkongtoyexchange.com" target="_blank" rel="noopener noreferrer"
    style="width:100%;display:flex;align-items:center;gap:14px;padding:14px 16px;border-radius:12px;border:1px solid var(--bd);background:var(--bg3);margin-bottom:8px;text-decoration:none;color:var(--t1);font-size:14px">
    <span style="color:var(--acc);font-size:16px">⇄</span>
    <div style="flex:1">
      <div style="font-weight:600">Wing Kong Toy Exchange</div>
      <div style="font-size:11px;color:var(--t3);margin-top:2px">Buying &amp; selling vintage toys</div>
    </div>
    <span style="color:var(--t3)">↗</span>
  </a>

  <div class="text-xs text-upper text-dim" style="padding:0 4px 8px;letter-spacing:1.2px;margin-top:18px">Credits</div>
  <div style="padding:14px 16px;background:var(--bg3);border:1px solid var(--bd);border-radius:12px;margin-bottom:8px;line-height:1.7;font-size:13px;color:var(--t2)">
    <div><span style="color:var(--t3);width:80px;display:inline-block">Built by</span> <span style="color:var(--t1);font-weight:600">Brand-or, Defender of the Stash</span></div>
    <div><span style="color:var(--t3);width:80px;display:inline-block">Catalog</span> <a href="https://www.actionfigure411.com/masters-of-the-universe/" target="_blank" rel="noopener noreferrer" style="color:var(--acc);text-decoration:none">ActionFigure411</a></div>
    <div><span style="color:var(--t3);width:80px;display:inline-block">Database</span> <span style="color:var(--t1)">Curated &amp; maintained by Brand-or</span></div>
    <div><span style="color:var(--t3);width:80px;display:inline-block">Reference</span> <a href="https://www.figurerealm.com/" target="_blank" rel="noopener noreferrer" style="color:var(--acc);text-decoration:none">Figure Realm</a> <span style="color:var(--t3)">·</span> <a href="https://www.he-man.org/" target="_blank" rel="noopener noreferrer" style="color:var(--acc);text-decoration:none">He-Man.org</a></div>
    <div><span style="color:var(--t3);width:80px;display:inline-block">With</span> <span style="color:var(--t1)">Claude (Anthropic) as a coding collaborator</span></div>
  </div>

  <div class="text-xs text-upper text-dim" style="padding:0 4px 8px;letter-spacing:1.2px;margin-top:18px">License</div>
  <div style="padding:14px 16px;background:var(--bg3);border:1px solid var(--bd);border-radius:12px;margin-bottom:8px;font-size:12px;color:var(--t2);line-height:1.55">
    <div style="font-weight:600;color:var(--t1);margin-bottom:6px">CC BY-NC 4.0</div>
    Free to use, share, and modify for personal or non-commercial purposes.
    Please credit the original work. Not for sale or commercial redistribution.
    <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener noreferrer" style="color:var(--acc);text-decoration:none;display:block;margin-top:8px;font-size:11px">View full license terms ↗</a>
  </div>

  <div class="text-xs text-upper text-dim" style="padding:0 4px 8px;letter-spacing:1.2px;margin-top:18px">Privacy</div>
  <div style="padding:14px 16px;background:var(--bg3);border:1px solid var(--bd);border-radius:12px;margin-bottom:8px;font-size:12px;color:var(--t2);line-height:1.55">
    Your collection lives in your browser's local storage. Nothing is sent
    to any server unless you explicitly configure a pricing backend (see
    Menu → Market values). Backups stay on your device.
  </div>

  <div style="text-align:center;padding:20px 0 8px;color:var(--t3);font-size:11px;letter-spacing:0.5px">
    Masters of the Universe is a trademark of Mattel.<br>
    This is an unofficial fan-made tool, not affiliated with Mattel.
  </div>`;
}

// v6.31: Wishlist history sheet. Lists previously-viewed shared want
// lists with timestamps, names of the first few figures, and a
// re-open button for each.
// § PRICE WATCH (v8.50) ──────────────────────────────────────────────
// Owner: "a popup said a figure I'm watching was below my wanted price, I
// missed it and have no idea how to find that info now." The alert is a
// once-a-day toast (app.js). This sheet is where it lives afterwards: every
// Wishlist/Ordered figure with a Target Price — the ones at or below it
// first — and the last 10 alerts as they were shown. Prices are the last
// ones the app fetched (no network here), same as the alert and DEAL badge.
function _priceWatchRows() {
  const rows = [];
  for (const f of S.figs) {
    const c = S.coll[f.id];
    if (!c || (c.status !== 'wishlist' && c.status !== 'ordered')) continue;
    const t = parseFloat(c.targetPrice);
    if (!Number.isFinite(t)) continue;
    const info = getCachedPriceInfo(f);   // v8.52: + how many listings it rests on
    const p = info ? info.price : null;
    rows.push({ f, t, p, n: info ? info.n : null, deal: p != null && p <= t, ordered: c.status === 'ordered' });
  }
  return rows;
}
function renderPriceWatchSheet() {
  const rows = _priceWatchRows();
  let log = store.get('motu-deal-alerts');
  if (!Array.isArray(log)) log = [];
  const money = n => '$' + Number(n).toFixed(2);
  const when = ts => { const d = new Date(ts); return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`; };
  const head = t => `<div class="text-xs text-upper text-dim" style="padding:14px 4px 6px;letter-spacing:1.2px">${t}</div>`;
  const figRow = r => {
    const img = (S.customPhotos[r.f.id] && photoStore.get(r.f.id)) || (!S.imgErrors[r.f.image] && r.f.image) || '';
    const sold = getCachedPriceKind(r.f) === 'sold';
    const word = sold ? 'Selling for' : 'Asking';
    const one = r.n === 1 ? ` (1 ${sold ? 'sale' : 'listing'})` : '';   // v8.52: same note as the figure screen
    const line = r.p == null ? `No price fetched yet · your target ${money(r.t)}`
      : `${word} ${money(r.p)}${one} · your target ${money(r.t)}`;
    return `<button data-action="loc-open-fig" data-fig-id="${esc(r.f.id)}" style="width:100%;display:flex;align-items:center;gap:12px;padding:9px 0;border:none;background:none;border-bottom:1px solid color-mix(in srgb, var(--bd) 30%, transparent);text-align:left;cursor:pointer">
      <div style="width:40px;height:40px;border-radius:8px;overflow:hidden;background:var(--bg3);flex-shrink:0;display:flex;align-items:center;justify-content:center">
        ${img ? `<img src="${esc(img)}" alt="" loading="lazy" data-error-action="img-letter" data-letter="${esc(r.f.name[0] || '?')}" style="width:100%;height:100%;object-fit:cover">` : `<span style="font-family:'Cinzel',serif;color:var(--t3);font-size:16px">${esc(r.f.name[0] || '?')}</span>`}
      </div>
      <div style="flex:1;min-width:0">
        <div style="font-size:13px;font-weight:600;color:var(--t1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.f.name)}${r.ordered ? ' <span style="color:var(--t3);font-size:11px;font-weight:400">· Ordered</span>' : ''}</div>
        <div style="font-size:11px;color:${r.deal ? 'var(--gn)' : 'var(--t3)'}">${r.deal ? '✓ ' : ''}${line}</div>
      </div>
      <span style="color:var(--t3)">${icon(ICO.chevR, 14)}</span>
    </button>`;
  };
  if (!rows.length && !log.length) {
    return `<div style="text-align:center;padding:28px 12px;color:var(--t3);font-size:13px;line-height:1.5">Nothing watched yet.<br>Open a Wishlist figure and set a <strong>Target Price</strong> under Price Watch. Once a day the app tells you when one is at or below it, and the alerts are kept here.</div>`;
  }
  const deals = rows.filter(r => r.deal).sort((a, b) => a.p / a.t - b.p / b.t);
  const rest = rows.filter(r => !r.deal).sort((a, b) => (a.p == null) - (b.p == null) || a.p / a.t - b.p / b.t);
  let h = `<div style="font-size:12px;color:var(--t3);line-height:1.5;margin-bottom:4px">Wishlist figures with a Target Price, using the last eBay price the app fetched. Open a figure to refresh its price.</div>`;
  h += head(`At or below your target (${deals.length})`);
  h += deals.length ? deals.map(figRow).join('') : `<div style="font-size:12px;color:var(--t3);padding:4px">None right now.</div>`;
  if (rest.length) h += head(`Watching (${rest.length})`) + rest.map(figRow).join('');
  h += head('Past alerts');
  if (!log.length) h += `<div style="font-size:12px;color:var(--t3);padding:4px">No alerts yet. They're kept here once one has shown.</div>`;
  for (const a of log) {
    const items = Array.isArray(a.items) ? a.items : [];
    h += `<div style="padding:9px 4px;border-bottom:1px solid color-mix(in srgb, var(--bd) 30%, transparent)">
      <div style="font-size:12px;font-weight:600;color:var(--t2)">${esc(when(a.ts))} · ${items.length} figure${items.length === 1 ? '' : 's'} at or below target</div>
      ${items.map(it => `<div style="font-size:11px;color:var(--t3);margin-top:2px">${esc(it.name || it.id)} — ${money(it.price)}${it.n === 1 ? ', 1 listing' : ''} (target ${money(it.target)})</div>`).join('')}
    </div>`;
  }
  return h;
}

// v8.65: what a figure is missing, opened from its count in the lists. Tap a
// piece you have to tick it; tap again to undo. The list is fixed when it opens
// (S._missAcc), so a ticked piece stays put instead of vanishing under the finger.
window.showMissingAcc = figId => {
  const c = S.coll[figId], items = {};
  for (const cp of (Array.isArray(c?.copies) ? c.copies : [])) {
    const comp = getCopyCompleteness(figId, cp);
    if (comp && comp.missingRequired.length) items[cp.id] = comp.missing;
  }
  if (!Object.keys(items).length) return;
  S._missAcc = { figId, items };
  window.openSheet('missingAcc');
};
window.toggleMissingAcc = (copyId, name) => {
  const figId = S._missAcc?.figId;
  const cp = S.coll[figId]?.copies?.find(x => x.id === Number(copyId));
  if (!cp) return;
  const i = (cp.accessories || []).indexOf(name);
  if (i >= 0) window.removeAccessory(figId, copyId, i); else window.addAccessory(figId, copyId, name);
};
function renderMissingAccSheet() {
  const m = S._missAcc, f = m && figById(m.figId), c = m && S.coll[m.figId];
  if (!f || !Array.isArray(c?.copies)) return '';
  const many = c.copies.length > 1;
  let h = `<div class="ma-fig">${esc(f.name)}</div><div class="ma-sub">${esc([ln(f.line), f.group].filter(Boolean).join(' · '))}</div>`;
  c.copies.forEach((cp, i) => {
    const names = m.items[cp.id];
    if (!names) return;
    const comp = getCopyCompleteness(f.id, cp), has = new Set(cp.accessories || []);
    h += `<div class="ma-copy"><span>${many ? `Copy ${i + 1}${cp.condition ? ' · ' + esc(cp.condition) : ''}` : esc(cp.condition || 'Your copy')}</span><span class="ma-n">${comp?.complete ? '✓ Complete' : `Has ${comp?.have ?? 0} of ${comp?.total ?? 0}`}</span></div>`;
    h += names.map(n => `<button class="ma-row" data-action="toggle-missing-acc" data-copy-id="${esc(String(cp.id))}" data-acc-name="${esc(n)}" aria-pressed="${has.has(n)}"><span class="ma-box" aria-hidden="true">${has.has(n) ? icon(ICO.check, 14, 3) : ''}</span><span class="ma-name">${esc(n)}</span>${OPTIONAL_ACCESSORIES.has(n) ? '<span class="ma-opt">optional</span>' : ''}</button>`).join('');
  });
  return h + `<div class="ma-hint">Tap a piece to mark that you have it.</div>
    <button class="btn btn-block" data-action="open-fig" data-fig-id="${esc(f.id)}">Open figure</button>`;
}

function renderWishlistHistorySheet() {
  const arr = (typeof window.getWishlistHistory === 'function') ? window.getWishlistHistory() : [];
  if (!arr.length) {
    return `<div style="text-align:center;padding:32px 16px">
      <div class="state-ico">${icon(ICO.list,32,1.75)}</div>
      <div style="font-size:15px;font-weight:600;color:var(--t1);margin-bottom:6px">No viewed wishlists</div>
      <div style="font-size:13px;color:var(--t3);line-height:1.5">When you scan a friend's QR code or open a shared want-list link, it'll be saved here so you can revisit it.</div>
    </div>`;
  }
  const fmtAge = (t) => {
    const ms = Date.now() - t;
    const m = Math.floor(ms / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    const d = Math.floor(h / 24);
    if (d < 30) return `${d}d ago`;
    const mo = Math.floor(d / 30);
    return `${mo}mo ago`;
  };
  let html = `<div class="text-sm text-dim" style="margin-bottom:12px;line-height:1.5">${arr.length} previously-viewed wishlist${arr.length===1?'':'s'}. Tap to re-open.</div>`;
  arr.forEach((entry, idx) => {
    const namesPreview = (entry.names || []).slice(0, 3).join(', ');
    const more = entry.figCount > 3 ? ` +${entry.figCount - 3} more` : '';
    html += `<div style="display:flex;align-items:center;gap:10px;padding:12px;background:var(--bg3);border:1px solid var(--bd);border-radius:10px;margin-bottom:8px">
      <button data-action="reopen-wishlist" data-idx="${idx}" style="flex:1;background:none;border:none;text-align:left;padding:0;color:var(--t1);cursor:pointer">
        <div style="font-size:13px;font-weight:600;color:var(--t1);margin-bottom:3px">${entry.figCount} figure${entry.figCount===1?'':'s'}</div>
        <div style="font-size:11px;color:var(--t3);line-height:1.45;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(namesPreview)}${more}</div>
        <div style="font-size:var(--fs-xs);color:var(--t3);margin-top:4px">${fmtAge(entry.viewedAt)}</div>
      </button>
      <button data-action="delete-wishlist-entry" data-idx="${idx}" title="Remove from history" style="flex-shrink:0;width:32px;height:32px;border-radius:8px;border:1px solid var(--bd);background:var(--bg2);color:var(--t3);font-size:18px;line-height:1;cursor:pointer">×</button>
    </div>`;
  });
  if (arr.length > 1) {
    html += `<button data-action="clear-wishlist-history" style="width:100%;margin-top:8px;padding:10px;border-radius:10px;border:1px solid color-mix(in srgb,var(--rd) 30%,var(--bd));background:color-mix(in srgb,var(--rd) 6%,var(--bg3));color:var(--rd);font-size:12px;font-weight:600">Clear all history</button>`;
  }
  return html;
}

// v8.54 (audit): filters set in this sheet — a search is separate (it has its
// own box and ×), so it neither shows the Reset button nor gets reset by it
// (filtersSet in data.js).
// How many figures the list behind the sheet shows now.
function _filterFooter() {
  const n = getSortedFigs().length;
  const also = S.search ? `<div class="filter-foot-note">Searching “${esc(S.search.trim())}” too</div>` : '';
  return (!n && filtersSet()
    ? `<button class="btn btn-block" data-action="filter" data-filter-op="clear">No matches — reset filters</button>`
    : `<button class="btn btn-block btn-primary" data-action="close-sheet">${n ? `Show ${n.toLocaleString()} figure${n === 1 ? '' : 's'}` : 'No figures match'}</button>`) + also;
}
function renderFilterSheet() {
  // v5.01: chip clicks call patchFilter() which rewrites only the sheet body
  // and invalidates _derived, instead of full render(). Eliminates the
  // visual flicker that came from regenerating the entire app shell.
  // v6.37: cleaner layout — Reset moved to top; Line list collapsed by
  // default with a chevron expand (LINES is long and dominated the sheet);
  // Search Scope and Variants combined into a Misc row of binary toggles
  // to reduce vertical scrolling.
  const lineFilter = S.filterLine || '';
  const lineExpanded = S._filterLineExpanded || !!lineFilter;
  let html = '';
  if (filtersSet()) {
    html += `<button class="clear-all-btn" data-action="filter" data-filter-op="clear" style="width:100%;margin-bottom:14px">Reset all filters</button>`;
  }

  // Line — collapsed by default, expand via chevron. Active line shown
  // in the header so users can see the current state without expanding.
  const activeLineName = lineFilter
    ? (LINES.find(l => l.id === lineFilter)?.name || lineFilter)
    : 'All Lines';
  html += `<button class="filter-section-header" data-action="filter" data-filter-op="toggleLineExpand" style="width:100%;display:flex;align-items:center;justify-content:space-between;padding:10px 0 8px;background:none;border:none;color:var(--t1);text-align:left;cursor:pointer">
    <span class="text-upper text-dim text-xs" style="letter-spacing:1.2px">Line · <span style="color:var(--t1);font-weight:600;letter-spacing:0">${esc(activeLineName)}</span></span>
    <span style="color:var(--t3);font-size:14px;transform:rotate(${lineExpanded?'90':'0'}deg);transition:transform 0.15s">›</span>
  </button>`;
  if (lineExpanded) {
    html += '<div class="chip-group" style="margin-bottom:14px">';
    [{id:'',name:'All Lines'}, ...LINES].forEach(l => {
      html += `<button class="chip ${lineFilter===l.id?'active':''}" data-action="filter" data-filter-op="line" data-filter-val="${esc(l.id)}">${esc(l.name)}</button>`;
    });
    html += '</div>';
  }

  html += '<div class="label text-upper text-dim text-xs" style="margin-bottom:8px">Status</div><div class="chip-group">';
  const statusOpts = [
    {v:'', l:'All'}, ...STATUSES.map(s => ({v:s, l:STATUS_LABEL[s]})), {v:'unowned', l:'Unowned'}
  ];
  statusOpts.forEach(s => {
    const active = S.filterStatus === s.v;
    html += `<button class="chip ${active?'active':''}" data-action="filter" data-filter-op="status" data-filter-val="${esc(s.v)}">${s.l}</button>`;
  });

  html += '</div><div class="label text-upper text-dim text-xs" style="margin-bottom:8px">Faction</div><div class="chip-group">';
  ['', ...FACTIONS].forEach(f => {
    html += `<button class="chip ${S.filterFaction===f?'active':''}" data-action="filter" data-filter-op="faction" data-filter-val="${esc(f)}">${f||'All'}</button>`;
  });

  // Loadout filter — implicit-owned, only meaningful for figures with
  // a loadout defined. v6.37.
  html += '</div><div class="label text-upper text-dim text-xs" style="margin-bottom:8px">Loadout (Owned only)</div><div class="chip-group">';
  const lo = S.filterLoadout || '';
  html += `<button class="chip ${lo===''?'active':''}" data-action="filter" data-filter-op="loadout" data-filter-val="">All</button>`;
  html += `<button class="chip ${lo==='complete'?'active':''}" data-action="filter" data-filter-op="loadout" data-filter-val="complete">Complete</button>`;
  html += `<button class="chip ${lo==='incomplete'?'active':''}" data-action="filter" data-filter-op="loadout" data-filter-val="incomplete">Incomplete</button>`;

  // v8.64 (owner): what a figure has. Tick more than one to narrow it further.
  html += '</div><div class="label text-upper text-dim text-xs" style="margin-bottom:8px">Has</div><div class="chip-group">';
  const has = S.filterHas.split(',');
  HAS_FILTERS.forEach(h => {
    const on = has.includes(h.key);
    html += `<button class="chip ${on?'active':''}" data-action="filter" data-filter-op="has" data-filter-val="${h.key}" aria-pressed="${on}">${on?'☑':'☐'} ${h.label}</button>`;
  });

  // v8.64 (owner): only countries your copies have; hidden when none of your
  // figures are from a line that asks.
  const origins = originGroups().map(g => g.origin || 'none');
  if (S.filterOrigin && !origins.includes(S.filterOrigin)) origins.push(S.filterOrigin);
  if (origins.length) {
    html += '</div><div class="label text-upper text-dim text-xs" style="margin-bottom:8px">Country of Origin</div><div class="chip-group">';
    ['', ...origins].forEach(o => {
      html += `<button class="chip ${S.filterOrigin===o?'active':''}" data-action="filter" data-filter-op="origin" data-filter-val="${esc(o)}">${o === 'none' ? 'Not set' : esc(o) || 'All'}</button>`;
    });
  }

  html += '</div><div class="label text-upper text-dim text-xs" style="margin-bottom:8px">Search</div><div class="chip-group">';
  const scope = S.searchScope || 'all';
  html += `<button class="chip ${scope==='name'?'active':''}" data-action="filter" data-filter-op="searchScope" data-filter-val="${scope==='name'?'all':'name'}">${scope==='name'?'☑':'☐'} Name-only search</button>`;
  html += '</div>';

  return html;
}

// v5.01: in-place filter chip update — no full-app re-render flicker.
// v6.04: also refresh the underlying figure list so the user sees the filter
// applied immediately (was: list updated only on next full render, i.e. when
// the sheet was closed). renderContent() is a no-op-ish call: cheap to run
// because _derived.invalidate() just clears the cache; the list rebuild is
// the same work that would happen on sheet-close anyway.
window.patchFilter = (key, val) => {
  if (key === 'clear') {
    Object.assign(S, FILTERS);
  } else if (key === 'line')     S.filterLine = val;
  else if (key === 'faction')    S.filterFaction = val;
  else if (key === 'status')     S.filterStatus = val;
  else if (key === 'origin')     S.filterOrigin = val;
  else if (key === 'has') {
    const on = S.filterHas.split(',');
    S.filterHas = HAS_FILTERS.map(h => h.key).filter(k => on.includes(k) !== (k === val)).join(',');
  }
  else if (key === 'loadout')    S.filterLoadout = val;   // v6.37: '' | 'complete' | 'incomplete'
  else if (key === 'toggleLineExpand') S._filterLineExpanded = !S._filterLineExpanded;
  else if (key === 'searchScope') {
    S.searchScope = val;
    store.set('motu-search-scope', val);
  }
  // v8.66 FIX: opening the list of lines filters nothing, so the list stays put.
  const listToo = key !== 'toggleLineExpand';
  if (listToo) { S.savedScroll = 0; _derived.invalidate(); }
  // Re-render only the sheet body — pills update without flicker.
  const body = document.querySelector('.sheet-body');
  if (body) _redraw(body, renderFilterSheet());
  const foot = document.getElementById('filterFooter');
  if (foot) _redraw(foot, _filterFooter());
  // v6.04: also patch the underlying contentArea so the figure list reflects
  // the active filter immediately. The sheet remains open on top.
  const contentArea = document.getElementById('contentArea');
  // v8.65: a changed filter starts at the top; the spacer keeps the list below the bar.
  if (contentArea && listToo) {
    contentArea.innerHTML = `<div id="topSpacer" style="height:${document.getElementById('topBar')?.offsetHeight || 0}px"></div>` + renderContent();
    contentArea.scrollTop = 0;
  }
};

function renderSortSheet() {
  const opts = [
    {v:'year',l:'Year — oldest first (default)'},{v:'year-desc',l:'Year — newest first'},
    {v:'added-desc',l:'Recently Added'},
    {v:'wave',l:'Wave'},{v:'name',l:'Name A → Z'},{v:'name-desc',l:'Name Z → A'},
    {v:'retail',l:'Price (low → high)'},{v:'retail-desc',l:'Price (high → low)'},
  ];
  // v8.64 (owner): offered once a copy has a country (or it's the current sort).
  if (S.sortBy === 'origin' || originGroups().some(g => g.origin)) opts.push({v:'origin',l:'Country of Origin'});
  // v8.04: only offered once something is on order (or it's the current sort).
  if (S.sortBy === 'expected' || Object.values(S.coll).some(c => c?.status === 'ordered')) {
    opts.push({v:'expected',l:'Expected date — orders first'});
  }
  return opts.map(o => `<button class="sort-option ${S.sortBy===o.v?'active':''}" data-action="set-sort" data-sort="${esc(o.v)}">
    ${o.l}${S.sortBy===o.v ? icon(ICO.check,18) : ''}
  </button>`).join('');
}

function renderImportSheet() {
  return `<p class="text-md text-muted" style="margin-bottom:16px;line-height:1.6">
    Import from ActionFigure411.com CSV, a MOTU Collector CSV export, a JSON collection backup, or an app settings file. The format is auto-detected.
  </p>
  <div class="overwrite-toggle" data-action="toggle-overwrite" role="switch" tabindex="0" aria-checked="${S.importOverwrite ? 'true' : 'false'}">
    <div class="checkbox${S.importOverwrite ? ' checked' : ''}"><span style="color:#fff">${icon(ICO.check,14)}</span></div>
    <div>
      <div class="text-md" style="font-weight:500">Replace existing entries</div>
      <div class="text-sm text-dim">Off: figures you already track are left alone. On: the file overwrites them — a backup file also replaces your local figure edits and sold log.</div>
    </div>
  </div>
  <div class="drop-zone" id="dropZone" data-action="trigger-file-import" role="button" tabindex="0" aria-label="Choose a backup or CSV file">
    <div style="font-size:48px;margin-bottom:12px">📂</div>
    <div class="text-md" style="font-weight:500;margin-bottom:4px">Choose a file</div>
    <div class="text-sm text-dim">Backup JSON, MOTU Collector CSV or ActionFigure411 CSV</div>
    <input type="file" id="csvInput" accept=".csv,.json,text/csv,application/json,application/vnd.ms-excel,text/comma-separated-values,text/plain" style="display:none" data-change-action="handle-import-file">
  </div>`;
}

// ─── Batch Edit Sheet (v4.50) ─────────────────────────────────────
// "Add Copy" sheet — opened from the select actionbar "Add Copy…" button.
// Status buttons in the actionbar handle quick status-only changes.
// This sheet adds a copy to each selected figure with full field control.
function renderBatchEditSheet() {
  const n = S.selected.size;
  if (!n) return '<div class="text-sm text-dim">No figures selected.</div>';
  const be = S.batchEdit || (S.batchEdit = _freshBatchEdit());
  if (!be.mode) be.mode = 'update';
  const isUpdate = be.mode === 'update';
  if (!isUpdate && (be.status === 'wishlist' || be.status === 'ordered')) be.status = '';   // v8.58: see batchAddCopy
  const orderMode = _batchOrderMode(be);
  // v8.56 (audit): what's filled in but won't be saved with this status. Copy
  // details only fit figures you have; order details only fit Ordered.
  const wishMode = isUpdate && be.status === 'wishlist';
  const copyF = [['condition', 'Condition'], ['variant', 'Variant'], ['acquired', 'Date Acquired'], ['purchasedFrom', 'Where Purchased'], ['origin', 'Country of Origin'], ['location', 'Location']];
  const lost = (orderMode ? copyF : [...(wishMode ? [...copyF, ['paid', 'Price Paid'], ['notes', 'Notes']] : []), ['orderedFrom', 'Ordered From'], ['orderedDate', 'Expected Date']])
    .filter(([k]) => be[k]).map(([, l]) => l);
  const lostNote = lost.length ? `<div class="sheet-note warn" role="status" style="margin:0 0 12px">Won’t be saved ${orderMode ? 'for Ordered figures' : wishMode ? 'for Wishlist figures' : 'unless the status is Ordered'}: ${lost.join(', ')}. ${lost.length === 1 ? 'It comes' : 'They come'} back if you change the status back.</div>` : '';

  const seg = (val, label) => `<button data-action="batch-set-mode" data-mode="${val}" style="flex:1;padding:9px 8px;border-radius:9px;border:1px solid ${be.mode===val?'var(--acc)':'var(--bd)'};background:${be.mode===val?'color-mix(in srgb,var(--acc) 16%,var(--bg3))':'var(--bg3)'};color:${be.mode===val?'var(--acc)':'var(--t2)'};font-size:13px;font-weight:${be.mode===val?'700':'500'}">${label}</button>`;

  // Status: update mode can leave it alone; add mode always assigns one.
  const statusOpts = `<option value="" ${!be.status?'selected':''}>${isUpdate ? '— Keep current —' : '— Keep current (new figures become Owned) —'}</option>` +
    STATUSES.filter(s => isUpdate || s === 'owned' || s === 'for-sale').map(s => `<option value="${s}" ${be.status===s?'selected':''}>${STATUS_LABEL[s]}</option>`).join('');

  const h = `
    <div style="display:flex;gap:8px;margin-bottom:8px">
      ${seg('update','Update existing')}
      ${seg('add','Add new copy')}
    </div>
    <div class="text-sm text-dim" style="line-height:1.5;margin-bottom:14px">
      ${orderMode
        ? `Fills in the order details on each selected figure. Blank fields are left as-is. Condition, accessories and location are added on the Owned tab once it arrives.`
        : wishMode ? 'Moves the selected figures to your Wishlist. Nothing else to fill in: copy details are for figures you have.'
        : isUpdate
        ? `Writes the filled-in fields onto each selected figure's existing copy — no duplicates. Blank fields are left as-is. A figure with no copy yet is marked Owned so the details can attach.${_anySelectedOrdered() ? ' To fill in order details instead, set Status to Ordered.' : ''}`
        : `Adds one new copy to each of the ${n} selected figure${n===1?'':'s'} with the fields below.`}
    </div>
    <div style="margin-bottom:12px">
      <div class="field-label text-dim text-sm">Status</div>
      <select data-change-action="batch-set-status-field">
        ${statusOpts}
      </select>
    </div>
    ${lostNote}
    ${wishMode ? '' : orderMode ? `
    <div style="margin-bottom:12px">
      <div class="field-label text-dim text-sm">Ordered From (optional)</div>
      ${renderVendorPicker(be.orderedFrom, 'data-batch="orderedFrom"', '')}
    </div>
    <div style="margin-bottom:12px">
      <div class="field-label text-dim text-sm">Expected Date (optional)</div>
      <input autocomplete="off" type="month" value="${esc(be.orderedDate || '')}" data-change-action="batch-set-ordered-date">
    </div>
    <div style="margin-bottom:12px">
      <div class="field-label text-dim text-sm">Price Paid (optional)</div>
      <input autocomplete="off" type="number" step="0.01" value="${esc(be.paid)}" placeholder="$0.00" data-input-action="batch-set-paid">
    </div>
    <div style="margin-bottom:12px">
      <div class="field-label text-dim text-sm">Notes (optional)</div>
      <textarea autocomplete="off" rows="3" placeholder="Order #, tracking, pre-order notes…" data-input-action="batch-set-notes">${esc(be.notes)}</textarea>
    </div>` : `
    <div style="margin-bottom:12px">
      <div class="field-label text-dim text-sm">Condition (optional)</div>
      <select data-change-action="batch-set-condition">
        <option value="">${isUpdate ? '— Leave unchanged —' : '— No condition —'}</option>
        ${CONDITIONS.map(c => `<option value="${esc(c)}" ${be.condition===c?'selected':''}>${esc(c)}</option>`).join('')}
      </select>
    </div>
    <div style="margin-bottom:12px">
      <div class="field-label text-dim text-sm">Variant (optional)</div>
      <input autocomplete="off" type="text" value="${esc(be.variant)}" placeholder="e.g. Dark Face" data-input-action="batch-set-variant">
    </div>
    <div style="margin-bottom:12px">
      <div class="field-label text-dim text-sm">Price Paid (optional)</div>
      <input autocomplete="off" type="number" step="0.01" value="${esc(be.paid)}" placeholder="$0.00" data-input-action="batch-set-paid">
    </div>
    <div style="margin-bottom:12px">
      <div class="field-label text-dim text-sm">Date Acquired (optional)</div>
      <input autocomplete="off" type="text" inputmode="numeric" maxlength="7" value="${esc(be.acquired || '')}" placeholder="MM/YYYY${isUpdate ? '' : ' — blank: this month'}" pattern="(\\d{1,2}/)?\\d{4}" title="MM/YYYY, or just the year" data-input-action="batch-format-acquired">
    </div>
    <div style="margin-bottom:12px">
      <div class="field-label text-dim text-sm">Where Purchased (optional)</div>
      ${renderVendorPicker(be.purchasedFrom, 'data-batch="purchasedFrom"', '')}
    </div>
    ${[...S.selected].some(id => ORIGIN_LINES.has(figById(id)?.line)) ? `<div style="margin-bottom:12px">
      <div class="field-label text-dim text-sm">Country of Origin (optional, Vintage and New Adventures only)</div>
      <select data-change-action="batch-set-origin">
        <option value="">${isUpdate ? '— Leave unchanged —' : '— Not set —'}</option>
        ${ORIGIN_COUNTRIES.map(c => `<option value="${esc(c)}" ${be.origin === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
      </select>
    </div>` : ''}
    <div style="margin-bottom:12px">
      <div class="field-label text-dim text-sm">Location (optional)</div>
      <input autocomplete="off" type="text" value="${esc(be.location || '')}" placeholder="e.g. Display shelf, On loan…" list="locationSuggestions" data-input-action="batch-set-location">
    </div>
    <div style="margin-bottom:12px">
      <div class="field-label text-dim text-sm">Notes (optional)</div>
      <textarea autocomplete="off" rows="3" placeholder="Notes…" data-input-action="batch-set-notes">${esc(be.notes)}</textarea>
    </div>`}
    <div style="position:sticky;bottom:0;margin:8px -20px 0;padding:12px 20px calc(12px + var(--safe-bottom,0px));background:var(--bg2);box-shadow:0 30px 0 var(--bg2);border-top:1px solid var(--bd);display:flex;gap:10px">
      <button data-action="close-sheet" style="flex:1;padding:14px;border-radius:12px;border:1px solid var(--bd);background:var(--bg3);color:var(--t1);font-size:14px;font-weight:600">Cancel</button>
      <button data-action="apply-batch-edit" style="flex:2;padding:14px;border-radius:12px;border:1px solid var(--acc);background:var(--acc);color:var(--btn-t);font-size:14px;font-weight:700">${isUpdate ? 'Apply to' : 'Add to'} ${n}</button>
    </div>`;
  return h;
}



// v8.16: batch edit was built for owned copies only. Selecting ordered
// figures offered "Date Acquired" (which refuses future dates) and no order
// fields, and a condition set with Status = Ordered was silently dropped. Now,
// when Status is Ordered — or every selected figure is already Ordered and
// Status is left alone — the sheet shows the order fields instead.
function _freshBatchEdit() {
  return { mode: 'update', condition: '', variant: '', paid: '', notes: '', status: '', acquired: '', location: '', purchasedFrom: '', origin: '', orderedFrom: '', orderedDate: '' };
}
function _anySelectedOrdered() {
  for (const id of S.selected) if (S.coll[id]?.status === 'ordered') return true;
  return false;
}
function _batchOrderMode(be) {
  if (!be || be.mode === 'add') return false;
  if (be.status === 'ordered') return true;
  if (be.status || !S.selected.size) return false;
  for (const id of S.selected) if (S.coll[id]?.status !== 'ordered') return false;
  return true;
}

window.openBatchEditor = () => {
  if (!S.selected.size) return;
  S.batchEdit = _freshBatchEdit();
  S.sheet = 'batch';
  pushNav();
  render();
};

let _batchAt = 0;   // v8.95 FIX: a double tap on the button added two copies to every figure
window.applyBatchEdit = () => {
  const be = S.batchEdit; if (!be || performance.now() - _batchAt < 600) return;
  if (_batchOrderMode(be)) {
    if (!be.status && !be.orderedFrom && !be.orderedDate && !be.paid && !be.notes) { window.toast?.('Nothing filled in'); return; }
    window.batchUpdateOrders?.({ orderedFrom: be.orderedFrom, orderedDate: be.orderedDate, orderedPaid: be.paid, notes: be.notes });
    _batchAt = performance.now();
    closeSheet();
    return;
  }
  // v7.90: same future-date guard as the single-copy field.
  if (be.acquired && !window.acquiredIsValid?.(be.acquired)) {
    window.toast?.('Date must be MM/YYYY or just the year, and not in the future');
    return;
  }
  const extras = { variant: be.variant, paid: be.paid, notes: be.notes, status: be.status, acquired: be.acquired, location: be.location, purchasedFrom: be.purchasedFrom, origin: be.origin };
  if (be.mode === 'add') batchAddCopy(be.condition, extras);
  else batchUpdateExisting(be.condition, extras);   // 'update' (default)
  _batchAt = performance.now();
  closeSheet();
};

// v6.102: re-render just the batch sheet body so the mode toggle swaps the
// field set without a full re-render (no flicker, keeps the sheet scrolled).
window.refreshBatchSheet = () => {
  const body = document.querySelector('.sheet-body');
  if (body && S.sheet === 'batch') _redraw(body, renderBatchEditSheet());
};


// ─── Edit Figure Sheet (v4.47) ────────────────────────────────────
// Local field overrides on top of figures.json. Useful for fixing entries
// that lack faction/group/year/etc. — the AF411 sync cannot stomp these.
function renderEditFigureSheet() {
  const figId = S.editingFigId;
  if (!figId) return '<div class="text-sm text-dim">No figure selected.</div>';
  const f = figById(figId);
  if (!f) return '<div class="text-sm text-dim">Figure not found.</div>';
  const eFigId = esc(figId);
  const jFigId = jsArg(figId);
  const ov = getOverridesFor(figId);
  const has = Object.keys(ov).length > 0;
  // For each editable field, show current effective value with an "overridden" hint.
  const row = (key, label, inputHtml, hint = '') => `
    <div style="margin-bottom:12px">
      <div class="field-label text-dim text-sm" data-live style="display:flex;align-items:center;gap:6px">
        <span>${label}</span>
        ${ov[key] != null ? '<span style="font-size:var(--fs-badge);color:var(--gold);background:color-mix(in srgb,var(--gold) 18%,transparent);padding:1px 6px;border-radius:6px;letter-spacing:.3px">EDITED</span>' : ''}
      </div>
      ${inputHtml}
      <div data-live>${hint ? `<div class="field-hint text-dim text-sm" style="margin-top:4px">${hint}</div>` : ''}</div>
    </div>`;

  let h = `<div class="text-sm text-dim" data-live style="line-height:1.5;margin-bottom:14px">
    Editing local info for <strong style="color:var(--gold)">${esc(f.name)}</strong>. Changes survive AF411 syncs and stay on this device. Leave a field blank to keep the source value.
  </div>`;

  // Line — allows reassigning a figure to a different line (e.g. Kids Core).
  // This override survives sync since applyOverrides runs after every fetch.
  const curLine = ov.line || f.line || '';
  h += row('line', 'Line',
    `<select data-change-action="edit-set-line" data-fig-id="${esc(figId)}">
      <option value="">— Use source —</option>
      ${LINES.map(l => `<option value="${esc(l.id)}" ${curLine===l.id?'selected':''}>${esc(l.name)}</option>`).join('')}
    </select>`,
    f.line && !ov.line ? `Source: ${esc(ln(f.line))}` : (ov.line ? `Overrides source: ${esc(ln(f.line))}` : '')
  );

  h += row('faction', 'Faction',
    `<select data-change-action="edit-set-faction" data-fig-id="${esc(figId)}">
      <option value="">— Use source —</option>
      ${FACTIONS.map(opt => `<option value="${esc(opt)}" ${(ov.faction||f.faction)===opt?'selected':''}>${esc(opt)}</option>`).join('')}
    </select>`,
    f.faction && !ov.faction ? `Source: ${esc(f.faction)}` : ''
  );

  // Group (pills from existing groups in this line, plus free text)
  // v6.62: use the EFFECTIVE line (override-aware) so moving a figure to a
  // new line shows that line's groups, not the source line's. Also fall back
  // to canonical groups from SUBLINES when no figures yet exist in the
  // effective line (otherwise a freshly-added line with no entries would
  // show zero pills and force users to type the group manually).
  const effectiveLine = curLine || f.line || '';
  const fromFigs = [...new Set(S.figs.filter(g => g.line === effectiveLine && g.group).map(g => g.group))];
  const fromSublines = (SUBLINES[effectiveLine] || []).flatMap(s => s.groups || []);
  const lineGroups = [...new Set([...fromFigs, ...fromSublines])].sort();
  const curGroup = ov.group || f.group || '';
  const groupInput = `
    <div data-live style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">
      ${lineGroups.map(g => `<button type="button" data-action="edit-set-group" data-fig-id="${esc(figId)}" data-group="${esc(g)}" style="padding:5px 12px;border-radius:20px;border:1px solid ${curGroup===g?'var(--acc)':'var(--bd)'};background:${curGroup===g?'color-mix(in srgb,var(--acc) 18%,transparent)':'var(--bg2)'};color:${curGroup===g?'var(--acc)':'var(--t2)'};font-size:12px;font-weight:500">${esc(g)}</button>`).join('')}
    </div>
    <input autocomplete="off" type="text" value="${esc(curGroup)}" placeholder="Or type a custom group…" data-change-action="edit-set-group-text" data-fig-id="${esc(figId)}">`;
  h += row('group', 'Group', groupInput,
    f.group && !ov.group ? `Source: ${esc(f.group)}` : ''
  );

  h += row('wave', 'Wave',
    `<input autocomplete="off" type="text" value="${esc(ov.wave || f.wave || '')}" placeholder="e.g. 1, 2, …" data-change-action="edit-set-wave" data-fig-id="${esc(figId)}">`,
    f.wave && !ov.wave ? `Source: ${esc(f.wave)}` : ''
  );

  h += row('year', 'Year',
    `<input autocomplete="off" type="number" value="${esc(ov.year || f.year || '')}" placeholder="e.g. 2024" data-change-action="edit-set-year" data-fig-id="${esc(figId)}">`,
    f.year && !ov.year ? `Source: ${esc(f.year)}` : ''
  );

  h += row('retail', 'Retail Price',
    `<input autocomplete="off" type="number" step="0.01" value="${esc(ov.retail || f.retail || '')}" placeholder="$0.00" data-change-action="edit-set-retail" data-fig-id="${esc(figId)}">`,
    f.retail && !ov.retail ? `Source: $${Number(f.retail).toFixed(2)}` : ''
  );

  h += row('name', 'Name',
    `<input autocomplete="off" type="text" value="${esc(ov.name || f.name || '')}" data-change-action="edit-set-name" data-fig-id="${esc(figId)}">`,
    // v7.45: was a bare `sourceName` — a ReferenceError that crashed the
    // whole Edit sheet for every figure the moment it rendered ("sourceName
    // is not defined" on the error screen). Same source-hint pattern as
    // the group/wave/year/retail rows above.
    f.sourceName && !ov.name ? `Source: ${esc(f.sourceName)}` : ''
  );

  h += '<div data-live>';
  if (has) {
    h += `<div style="height:1px;background:var(--bd);margin:18px 0"></div>
    <button data-action="reset-fig-overrides" data-fig-id="${esc(figId)}" style="width:100%;display:flex;align-items:center;justify-content:center;gap:8px;padding:14px;border-radius:12px;border:1px solid var(--rd);background:color-mix(in srgb,var(--rd) 10%,transparent);color:var(--rd);font-size:14px;font-weight:600">
      Reset all edits to source
    </button>`;
  }
  return h + '</div>';
}

// Re-render the edit sheet body in place after a field change so the
// "EDITED" badge and Reset button update without closing/reopening.
window.refreshEditSheet = () => {
  const body = document.querySelector('.sheet-body');
  if (!body || S.sheet !== 'edit') return;
  // v8.58 FIX: update the labels, hints and group buttons, and leave the fields
  // in place. A field saves when you leave it, so rebuilding the sheet there
  // removed the next field while it was being tapped, and what you typed was lost.
  const next = document.createElement('div');
  next.innerHTML = renderEditFigureSheet();
  const cur = body.querySelectorAll('[data-live]'), upd = next.querySelectorAll('[data-live]');
  if (!cur.length || cur.length !== upd.length) { _redraw(body, next.innerHTML); return; }
  cur.forEach((el, i) => { if (el.innerHTML !== upd[i].innerHTML) _redraw(el, upd[i].innerHTML); });
  const fields = next.querySelectorAll('[data-change-action]');
  body.querySelectorAll('[data-change-action]').forEach((el, i) => { if (fields[i] && el.value !== fields[i].value) el.value = fields[i].value; });
};

window.resetFigureOverrides = async figId => {
  if (!await appConfirm('Reset all local edits for this figure?', {danger: true, ok: 'Reset'})) return;
  clearOverrides(figId);
  refreshEditSheet();
};

// Open the editor for a specific figure id.
// ── v7.82: Edit Pack sheet ───────────────────────────────────────────
// Pack-LEVEL editing (meta, sublines, figure add/remove). Per-FIGURE
// editing deliberately reuses the existing Edit-Info sheet (overrides —
// they re-apply inside rebuildFigIndex, so they land on pack figures);
// Share bakes those overrides into the exported pack.json. Owner intent:
// modifying a pack should feel like editing anything else in the app.
function renderPackEditSheet() {
  const packId = S.editingPackId;
  const pack = packId && getPacks()[packId];
  if (!pack) return '<div class="text-sm text-dim">Pack not found.</div>';
  const jP = jsArg(packId);
  const field = (label, name, value, ph = '') => `
    <div style="margin-bottom:12px">
      <div class="field-label text-dim text-sm">${label}</div>
      <input autocomplete="off" type="text" value="${esc(value || '')}" placeholder="${esc(ph)}"
        data-change-action="pack-edit-meta" data-pack-id="${esc(packId)}" data-field="${name}">
    </div>`;

  let h = `<div class="text-sm text-dim" style="line-height:1.5;margin-bottom:14px">
    Structural edits to <strong style="color:var(--gold)">${esc(pack.name)}</strong> (v${pack.version}${pack._edited ? ' · edited' : ''}).
    Figure details (year, group, price…) are edited from each figure's <strong>Edit Info</strong> — Share bakes everything into the file and bumps the version.
  </div>`;

  h += field('Pack / line name', 'name', pack.name);
  h += field('Author', 'author', pack.author, 'shown on import');
  h += `<div style="display:flex;gap:10px">
    <div style="flex:1">${field('Years', 'yr', pack.line.yr, 'e.g. 2024–')}</div>
    <div style="flex:1">${field('Maker', 'mfr', pack.line.mfr)}</div>
    <div style="flex:1">${field('Scale', 'sc', pack.line.sc, 'e.g. 5.5\"')}</div>
  </div>`;
  h += field('Notes', 'notes', pack.notes, 'shown on import');

  // Sublines — optional; a pack with none lists its figures flat.
  h += `<div class="field-label text-dim text-sm" style="margin:16px 0 6px">Sublines <span style="opacity:.7">(optional — none = flat list)</span></div>`;
  h += (pack.sublines || []).map(sb => `
    <div class="reorder-item" style="margin-bottom:6px">
      <div style="flex:1;min-width:0">
        <div style="font-size:13px;color:var(--t1)">${esc(sb.label)}</div>
        <div class="text-sm text-dim" style="margin-top:1px">matches: ${esc((sb.groups || []).join(', '))}</div>
      </div>
      <button class="reorder-hide-btn" data-action="pack-edit-remove-subline" data-pack-id="${esc(packId)}" data-key="${esc(sb.key)}" aria-label="Remove subline ${esc(sb.label)}">Remove</button>
    </div>`).join('');
  h += `<button class="reorder-hide-btn" style="margin-bottom:16px" data-action="pack-edit-add-subline" data-pack-id="${esc(packId)}">+ Add subline</button>`;

  // Figures
  h += `<div class="field-label text-dim text-sm" style="margin:4px 0 6px">Figures (${pack.figures.length})</div>`;
  h += pack.figures.map(f => `
    <div class="reorder-item" style="margin-bottom:6px">
      <div style="flex:1;min-width:0">
        <div style="font-size:13px;color:var(--t1)">${esc(f.name)}</div>
        <div class="text-sm text-dim" style="margin-top:1px">${esc([f.group, f.year].filter(Boolean).join(' · ') || '—')}</div>
      </div>
      <button class="reorder-hide-btn" data-action="open-figure-editor" data-fig-id="${esc(f.id)}" aria-label="Edit ${esc(f.name)}">Edit Info</button>
      <button class="reorder-hide-btn" data-action="pack-edit-remove-fig" data-pack-id="${esc(packId)}" data-fig-id="${esc(f.id)}" aria-label="Remove ${esc(f.name)} from pack">Remove</button>
    </div>`).join('');
  h += `<button class="reorder-hide-btn" data-action="pack-edit-add-fig" data-pack-id="${esc(packId)}">+ Add figure</button>`;
  void jP;
  return h;
}

window.openFigureEditor = figId => {
  // Save list scroll position before opening sheet so it's restored on close
  const ca = document.getElementById('contentArea');
  if (ca && ca.scrollTop > 0) S.savedScroll = ca.scrollTop;
  S.editingFigId = figId;
  window.openSheet('edit');   // v8.58: from Edit Pack, Back returns to it
};

// v8.19 (audit G4): each theme row used to show two hex codes under its
// name. A plain description says the same thing in words.
const THEME_BLURB = {
  eternia:  'Dark · violet and cobalt',
  skeletor: 'Dark · purple and gold',
  heman:    'Dark · warm brown and orange',
  light:    'Light · pearl, gold and rose',
};
function renderThemeSheet() {
  // v7.62: Line Art controls, graduated from the art-preview sandbox on
  // user request ("users would like these"). Live preview: each control
  // triggers a full render, so the Lines tab updates visibly behind the
  // translucent sheet — here that flash IS the feature.
  const artOn = store.get('motu-line-art') !== '0';
  const scrimOn = store.get('motu-art-scrim') !== '0';
  const lineH = String(store.get('motu-line-h') || '95');
  const hBtn = (label, v) => `<button data-action="set-line-height" data-h="${v}" ${artOn ? '' : 'disabled'} style="${artOn ? '' : 'opacity:.45;'}flex:1;padding:9px 0;border-radius:9px;border:1px solid ${lineH === v ? 'var(--acc)' : 'var(--bd)'};background:var(--bg3);color:${lineH === v ? 'var(--acc)' : 'var(--t2)'};font-size:12px;font-weight:600">${label}</button>`;
  const toggleRow = (label, sub, on, action, off) => `<button data-action="${action}" role="switch" aria-checked="${on ? 'true' : 'false'}" ${off ? 'disabled' : ''} style="${off ? 'opacity:.45;' : ''}width:100%;display:flex;align-items:center;gap:10px;padding:11px 12px;border-radius:10px;border:1px solid ${on ? 'var(--acc)' : 'var(--bd)'};background:var(--bg3);margin-bottom:8px;text-align:left">
    <div style="width:18px;height:18px;border-radius:5px;border:2px solid ${on ? 'var(--acc)' : 'var(--bd)'};background:${on ? 'var(--acc)' : 'transparent'};color:var(--btn-t);font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0">${on ? '✓' : ''}</div>
    <div style="flex:1"><div style="font-size:13px;color:var(--t1)">${label}</div>
    <div style="font-size:11px;color:var(--t3)">${sub}</div></div>
  </button>`;
  const artSection = `
    <div style="font-size:11px;font-weight:700;letter-spacing:1px;color:var(--t3);text-transform:uppercase;margin:16px 0 8px">Line Art</div>
    ${toggleRow('Line background art', 'Hero artwork behind each line — off shows the classic thumbnails', artOn, 'toggle-line-art')}
    ${toggleRow('Darkening scrim', 'Keeps names readable over bright art', scrimOn, 'toggle-art-scrim', !artOn)}
    <div style="font-size:11px;color:var(--t3);margin:2px 0 6px">Row height</div>
    <div style="display:flex;gap:8px">${hBtn('Compact', '82')}${hBtn('Standard', '95')}${hBtn('Tall', '110')}</div>`;   // v8.56 (audit): stay put, dimmed — removing them moved the switch under your thumb
  return artSection + '<div style="font-size:11px;font-weight:700;letter-spacing:1px;color:var(--t3);text-transform:uppercase;margin:16px 0 8px">Theme</div>' + Object.entries(THEMES).map(([key, th]) =>
    `<button class="theme-option" aria-pressed="${S.theme===key}" style="border-color:${S.theme===key?th.acc:'var(--bd)'};background:${th.bg}" data-action="set-theme" data-theme="${esc(key)}">
      <div class="swatch" style="background:linear-gradient(135deg,${th.gold},${th.acc})"></div>
      <div style="flex:1">
        <div class="font-display" style="font-size:15px;color:${th.fg||'var(--t1)'}">${th.name}</div>
        <div class="text-sm" style="color:${th.fg2||'var(--t2)'};margin-top:2px">${THEME_BLURB[key] || ''}</div>
      </div>
      ${S.theme===key ? `<div style="color:${th.acc}">${icon(ICO.check,20)}</div>` : ''}
    </button>`
  ).join('');
}

// ── Exports ─────────────────────────────────────────────────
export {
  renderSheet, renderMenuSheet, renderFilterSheet, renderSortSheet, renderImportSheet, renderBatchEditSheet, renderEditFigureSheet, renderThemeSheet
};
