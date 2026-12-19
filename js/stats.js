// ════════════════════════════════════════════════════════════════════
// stats.js — Collection Stats sheet (extracted from render.js in v6.80)
// ════════════════════════════════════════════════════════════════════
// Self-contained: renderStatsSheet() builds the entire Collection Stats
// sheet body (status breakdown, collection-value dashboard, by-line bars,
// waves-in-progress, and the activity/spend charts). Two window-exposed
// companions live here too: fetchAllOwnedPricing (bulk price fetch) and
// toggleWaveExpand (waves drill-down). Cross-module data comes through
// explicit imports below; render() / openFig() / goToWave() etc. are
// reached via window.* (already bridged in app.js) to avoid a circular
// import with render.js.

import { S, store, esc, ln, icon, ICO, jsArg, SUBLINES } from './state.js';
import {
  getStats, getLineStats, getSoldLog, figIsHidden, isMigrated, figById, orderDue, getVendorOf,
  isLineFullyHidden, getEvents, getCompletenessStats, getGapFigures, ownedPct, collSavesSuspended,
} from './data.js';
import {
  getCachedAskingPrice, getCachedPriceKind, isPricePending, isPricingConfigured, fetchPricingBulk,
  getPriceAge, getPriceAskedAge,
} from './pricing.js';
import { toast } from './render.js';

// ── v7.42: Vault Worth history ──────────────────────────────────────
// hobbyDB's flagship (paywalled) feature is "track your collection's value
// over time"; CLZ/iCollect have no equivalent at all. This records one
// compact snapshot per day — {t: ts, o: owned figures, c: copies,
// p: total paid, v: est. market value} — on app boot, entirely local.
// Value per copy prefers the cached asking price, then retail, then what
// was paid (same precedence as the insurance report), so the series is
// meaningful even before a pricing backend is configured. Capped at 730
// entries (~2 years daily); the array lives under one store key so a
// snapshot is a single write.
const VALUE_HISTORY_KEY = 'motu-value-history';

// v8.57: the totals are for the whole collection wherever Stats was opened.
// Inside a hidden subline, that subline counts as shown (figIsHidden).
const _wholeColl = fn => {
  const at = S.activeSubline;
  S.activeSubline = null;
  try { return fn(); } finally { S.activeSubline = at; }
};

function _computeWorth() {
  let owned = 0, copies = 0, paid = 0, value = 0;
  for (const f of S.figs) {
    if (figIsHidden(f)) continue;
    const c = S.coll[f.id];
    const st = c?.status;
    if (st !== 'owned' && st !== 'for-sale') continue;
    owned++;
    const cps = (isMigrated(c) && c.copies?.length) ? c.copies : [{}];
    const market = getCachedAskingPrice(f);
    for (const cp of cps) {
      copies++;
      const cpPaid = parseFloat(cp.paid);
      if (Number.isFinite(cpPaid)) paid += cpPaid;
      const per = market != null ? market
        : (Number.isFinite(f.retail) ? f.retail
        : (Number.isFinite(cpPaid) ? cpPaid : 0));
      value += per;
    }
  }
  return { owned, copies, paid, value };
}

// v8.55: reading the Worth over time chart. `_worth` is what's drawn.
let _worth = null;
const _worthText = d => `<b>${esc(new Date(d.t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }))}</b>
  <span><i class="key worth"></i>Worth <b>${_usd(d.v)}</b></span><span><i class="key paid"></i>Paid <b>${_usd(d.p)}</b></span>`;
function _worthShow(box, i) {
  if (!_worth || !box) return;
  _worth.i = Math.max(0, Math.min(_worth.pts.length - 1, i));
  const d = _worth.pts[_worth.i], line = box.querySelector('.cross');
  line?.setAttribute('x1', d.x); line?.setAttribute('x2', d.x); line?.setAttribute('visibility', 'visible');
  const out = box.querySelector('.worth-read');
  if (out) out.innerHTML = _worthText(d);
}
const _worthPoint = e => {
  const box = _worth && e.target.closest?.('.worth-plot'), svg = box && box.querySelector('svg');
  if (!svg) return;
  const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * _worth.W;
  let best = 0;
  _worth.pts.forEach((d, i) => { if (Math.abs(d.x - x) < Math.abs(_worth.pts[best].x - x)) best = i; });
  _worthShow(box, best);
};
document.addEventListener('pointerdown', _worthPoint);
document.addEventListener('pointermove', _worthPoint);
document.addEventListener('keydown', e => {
  if (!_worth || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || !e.target.classList?.contains('worth-plot')) return;
  e.preventDefault();
  _worthShow(e.target, _worth.i + (e.key === 'ArrowLeft' ? -1 : 1));
});

// Oldest first, damaged entries left out (one of those used to blank the chart).
function getValueHistory() {
  const h = store.get(VALUE_HISTORY_KEY);
  return (Array.isArray(h) ? h : []).filter(x => x && Number.isFinite(x.t) && Number.isFinite(x.v) && Number.isFinite(x.p)).sort((a, b) => a.t - b.t);
}

// One point per calendar day, refreshed as the day goes on. Called from app.js
// boot after the collection is loaded, and whenever Stats is drawn, so the
// chart's last point is what the cards say.
// v8.57 FIX: it was one per 20 hours. Opening the app in the evening and again
// the next morning moved yesterday's point to today, and a figure added today
// wasn't in the chart until the next start. Never records the tour's demo data.
function recordValueSnapshot() {
  try {
    if (!S._collLoaded || collSavesSuspended()) return;
    const w = _wholeColl(_computeWorth);
    if (!w.owned) return;   // nothing to track yet
    const hist = getValueHistory();
    const last = hist[hist.length - 1];
    const snap = { t: Date.now(), o: w.owned, c: w.copies,
                   p: +w.paid.toFixed(2), v: +w.value.toFixed(2) };
    if (last && new Date(last.t).toDateString() === new Date(snap.t).toDateString()) {
      if (['o', 'c', 'p', 'v'].every(k => snap[k] === last[k])) return;   // nothing new today
      hist[hist.length - 1] = snap;                     // refresh today's point
    } else {
      hist.push(snap);
    }
    if (hist.length > 730) hist.splice(0, hist.length - 730);
    store.set(VALUE_HISTORY_KEY, hist);
  } catch { /* never let stats bookkeeping break boot */ }
}

// ── v6.67: bulk price fetch ─────────────────────────────────────────
// Fetches asking prices for every owned/for-sale figure that has no cached
// price. v8.42: sent to the worker in batches of 20 (fetchPricingBulk); capped at
// 150 per run (re-tap to continue on huge collections). Updates the stats
// sheet in place when done.
let _bulkFetchRunning = false;
// v6.78: expand/collapse a Waves-in-Progress row to reveal missing figures.
// DOM-only toggle (no render) so the sheet scroll position and other open
// rows are preserved.
// v8.55: which rows are open is kept for the session, so a price fetch, or Back
// from a figure opened in one, shows the same rows open. Every row says whether
// it's open (aria-expanded), not just its arrow.
const _rows = new Map();   // row id → open?
const _rowOpen = (wid, def = false) => (_rows.has(wid) ? _rows.get(wid) : def);
const _rowAttrs = (wid, def) => `data-action="toggle-wave-expand" data-wave-id="${wid}" aria-expanded="${_rowOpen(wid, def)}" aria-controls="${wid}"`;
const _rowCaret = (wid, def) => `<span class="wave-caret${_rowOpen(wid, def) ? ' open' : ''}" id="${wid}_caret" aria-hidden="true">${icon(ICO.chevR, 14)}</span>`;
const _rowPanel = (wid, css = '', def = false) => `id="${wid}" style="display:${_rowOpen(wid, def) ? 'block' : 'none'}${css ? ';' + css : ''}"`;
window.toggleWaveExpand = (wid) => {
  const panel = document.getElementById(wid);
  if (!panel) return;
  const open = panel.style.display === 'none';
  _rows.set(wid, open);
  panel.style.display = open ? 'block' : 'none';
  document.getElementById(wid + '_caret')?.classList.toggle('open', open);
  document.querySelector(`[data-wave-id="${CSS.escape(String(wid))}"]`)?.setAttribute('aria-expanded', String(open));
};

// $1.24M · $1,234 · $12.50 — cents only under a thousand.
const _usd = n => {
  const a = Math.round(Math.abs(n) * 100) / 100;
  return (n < 0 && a ? '−' : '') + '$' + (a >= 1e6 ? (a / 1e6).toFixed(2) + 'M' : a >= 1000 ? Math.round(a).toLocaleString() : a.toFixed(2));
};
const _usd0 = n => '$' + Math.round(n).toLocaleString();   // whole dollars
const _usdC = n => Number.isInteger(n) ? _usd0(n) : _usd(n);   // one price: $20 · $9.50
const _signed = n => (n >= 0 ? '+' : '') + _usd(n);

// v8.55: progress of the running price fetch, drawn into the Stats price row
// (and by renderStatsSheet, if the sheet is reopened while it runs).
let _fetchState = null;   // {done, total}
function _paintFetch() {
  const label = document.getElementById('fetchAllLabel'), bar = document.getElementById('fetchAllBar');
  if (label && _fetchState) label.textContent = `${_fetchState.done} of ${_fetchState.total}`;
  if (bar && _fetchState) { bar.hidden = false; bar.firstElementChild.style.width = `${Math.round(_fetchState.done / _fetchState.total * 100)}%`; }
  const btn = document.getElementById('fetchAllPricesBtn');
  if (btn) btn.disabled = !!_fetchState;
}

window.fetchAllOwnedPricing = async () => {
  if (_bulkFetchRunning) { toast('Already fetching…'); return; }
  if (!isPricingConfigured()) { toast('Set up market values first (Menu → Market values)'); return; }
  if (!navigator.onLine) { toast('✗ You\'re offline — connect and try again'); return; }   // v7.100
  const wanted = S.figs.filter(f => {
    if (figIsHidden(f)) return false;
    const c = S.coll[f.id];
    const st = c?.status;
    const watched = (st === 'wishlist' || st === 'ordered') && Number.isFinite(parseFloat(c.targetPrice));
    if (st !== 'owned' && st !== 'for-sale' && !watched) return false;
    // v8.09: also re-ask figures still showing a placeholder while sold prices load.
    // v8.10: and prices over a week old. The button has offered "Refresh N older
    // than a week" since v7.91, but this filter skipped any figure with a cached
    // price of any age, so those never refreshed.
    const age = getPriceAge(f.id);
    return getCachedAskingPrice(f) == null || isPricePending(f.id) || (age != null && age > 7 * 86400000);
  });
  // v8.56: longest-unasked first, leaving out any asked in the last hour (the
  // server would only repeat itself). With 150+ figures eBay has nothing for,
  // every tap used to ask for the same 150 and never reach the rest.
  const asked = f => getPriceAskedAge(f.id) ?? 1e15;
  const due = wanted.filter(f => asked(f) > 3600000 || isPricePending(f.id)).sort((a, b) => asked(b) - asked(a));
  const targets = due.slice(0, 150), left = due.length - targets.length;
  if (!targets.length) {
    toast(wanted.length ? `eBay had no newer price for ${wanted.length} figure${wanted.length === 1 ? '' : 's'} — try again in an hour` : '✓ All owned figures already priced');
    return;
  }
  _bulkFetchRunning = true;
  _fetchState = { done: 0, total: targets.length };
  _paintFetch();
  let got = 0, failed = 0, lostConnection = false;
  try {
    // v8.42: batched through POST /pricing/bulk — see fetchPricingBulk.
    // v8.48 (review): counts come from the fetch itself. Counting every target
    // with ANY cached price called week-old prices "priced" even when every
    // request failed.
    ({ got, failed } = await fetchPricingBulk(targets, done => {
      _fetchState = { done, total: targets.length };
      _paintFetch();
    }));
  } catch (e) { lostConnection = true; got = e?.got || 0; }   // v7.100: offline mid-run stops instead of reporting "no listings"
  finally {
    _bulkFetchRunning = false;
    _fetchState = null;
  }
  toast(lostConnection
    ? `✗ Connection lost — priced ${got} of ${targets.length} so far`
    : failed
      ? `✗ The price server didn't answer for ${failed} figure${failed === 1 ? '' : 's'} — priced ${got} of ${targets.length}. Try again later.`
      : `✓ Priced ${got} of ${targets.length} figures${got < targets.length ? ' (no listings found for the rest)' : ''}${left ? ` · ${left} to go — tap again` : ''}`);
  // Refresh the stats sheet in place if it's still open.
  if (S.sheet === 'stats') window.refreshSheetBody?.();
};

// v7.89: Menu → Missing Details. Moved out of the Stats sheet verbatim (same
// getCompletenessStats data, same gap-CSV export) — only the divider/heading
// are dropped, since the sheet title now names it, and a real empty state is
// added for a collection with nothing owned yet.
// v8.00: the catalog has five Grizzlors and several Anti-Eternia He-Mans — in a name-only chip
// list you can't tell which to open. Duplicated names get " · year" (then " · year line" if
// that still collides).
function _withDisambig(list) {
  const key = x => String(x.name).toLowerCase();
  const cnt = {};
  list.forEach(x => { cnt[key(x)] = (cnt[key(x)] || 0) + 1; });
  if (!Object.values(cnt).some(n => n > 1)) return list;
  const lab = (x, withLine) => {
    const f = figById(x.id);   // v8.25 (review #80): index lookup, not a catalog scan
    const bits = f ? [f.year, withLine ? ln(f.line) : ''].filter(Boolean) : [];
    return bits.length ? `${x.name} · ${bits.join(' ')}` : x.name;
  };
  const pass1 = list.map(x => (cnt[key(x)] > 1 ? lab(x, false) : x.name));
  const c2 = {};
  pass1.forEach(n => { c2[n.toLowerCase()] = (c2[n.toLowerCase()] || 0) + 1; });
  return list.map((x, i) => ({ ...x, name: cnt[key(x)] > 1 ? (c2[pass1[i].toLowerCase()] > 1 ? lab(x, true) : pass1[i]) : x.name }));
}

export function renderMissingDetailsSheet() {
  let html = '';
  // v6.83: Data Completeness — surfaces owned figures missing priority fields
  // (condition, acquired, paid, location) and offers a one-tap gap-CSV export
  // that round-trips back through Import (matched by stable ID).
  const comp = getCompletenessStats();
  if (comp._rows === 0) {
    return `<div style="text-align:center;padding:28px 12px;color:var(--t3);font-size:13px;line-height:1.6">
      Nothing to check yet — once you mark figures as owned, this lists any
      missing condition, date obtained, price or location.</div>`;
  }
  {
    const FIELD_ORDER = [
      ['condition', 'Condition'], ['acquired', 'Date obtained'],
      ['paid', 'Purchase price'], ['location', 'Location'],
    ];
    const anyGap = FIELD_ORDER.some(([k]) => comp[k] > 0);
    if (!anyGap) {
      html += `<div style="font-size:13px;color:var(--gn);padding:4px 0 10px">✓ Every owned figure has condition, date, price, and location filled.</div>`;
    } else {
      html += `<div style="font-size:12px;color:var(--t3);margin-bottom:8px">${comp._gapRows} of ${comp._rows} owned ${comp._rows === 1 ? 'copy is' : 'copies are'} missing data</div>`;
      for (const [k, label] of FIELD_ORDER) {
        const n = comp[k];
        if (!n) continue;
        const pctMissing = Math.round((n / comp._rows) * 100);
        // v7.92: tap a field to list the figures missing it; tap one to open
        // and fill it in. CSV export below stays for desktop use.
        html += `<button type="button" class="wave-row-head" ${_rowAttrs('gap_' + k)} aria-label="${label}: ${n} missing. Show figures">
          <div style="font-size:12px;color:var(--t2);font-weight:600;width:110px;flex-shrink:0">${label}</div>
          <div style="flex:1;height:6px;background:var(--bd);border-radius:3px;overflow:hidden">
            <div style="height:100%;width:${pctMissing}%;background:var(--acc);border-radius:3px"></div>
          </div>
          <div style="font-size:12px;color:var(--acc);font-weight:700;width:90px;text-align:right;flex-shrink:0">${n} missing</div>
          ${_rowCaret('gap_' + k)}
        </button>
        <div ${_rowPanel('gap_' + k, 'padding:2px 0 10px')}>${_withDisambig(getGapFigures(k)).map(g => `<button class="wave-missing-chip" data-action="open-fig" data-fig-id="${esc(g.id)}">${esc(g.name)}</button>`).join('')}</div>`;
      }
      html += `<button data-action="export-gaps" style="margin-top:12px;width:100%;padding:11px;border-radius:10px;border:1px solid var(--acc);background:color-mix(in srgb,var(--acc) 14%,transparent);color:var(--acc);font-size:13px;font-weight:600;cursor:pointer">
        ${icon(ICO.export, 15)} Export gaps to CSV
      </button>
      <div style="font-size:11px;color:var(--t3);margin-top:8px;line-height:1.5">Fill the blanks in any spreadsheet, then re-import (Menu → Backup &amp; Restore). Rows match by ID, so nothing else is touched.</div>`;
    }
  }

  return html;
}

// v8.55: one summary card. `act` = a status, to make it a button to that list.
function _kpi({ label, value, sub = '', delta = '', act = '' }) {
  const inner = `<span class="kpi-label">${label}${act ? icon(ICO.chevR, 13) : ''}</span>
    <span class="kpi-value">${value}</span>${delta}${sub ? `<span class="kpi-sub">${sub}</span>` : ''}`;
  return act ? `<button type="button" class="kpi" data-action="go-to-filtered" data-status="${act}">${inner}</button>` : `<div class="kpi">${inner}</div>`;
}

// v8.55 (owner: v8.42's folded-up version wasn't what "waaay too busy" meant —
// it meant the wall of small text lines). Four summary cards, the status bar,
// one row about the prices, then the details as rows that open.
function renderStatsSheet() {
  recordValueSnapshot();
  return _wholeColl(_renderStats);
}
function _renderStats() {
  const stats = getStats();
  const pct = n => stats.total ? (n / stats.total * 100).toFixed(1) : 0;

  // One pass over the figures you have: Owned and For Sale, hidden lines out.
  let figsHad = 0, copies = 0, spent = 0, paidCopies = 0;
  let priced = 0, pricedSold = 0, market = 0, gain = 0, gainCopies = 0;
  let oldestAge = 0, staleN = 0, notYet = 0, noPrice = 0;
  // On order: paid so far, the next expected month, how many are past theirs.
  let ordN = 0, ordPaid = 0, overdue = 0, next = null;
  for (const f of S.figs) {
    const c = S.coll[f.id];
    if (!c || figIsHidden(f)) continue;
    if (c.status === 'ordered') {
      ordN++;
      const p = parseFloat(c.orderedPaid);
      if (Number.isFinite(p)) ordPaid += p;
      const d = orderDue(c);
      if (d?.overdue) overdue++;
      else if (d && (!next || d.ym < next.ym)) next = d;
      continue;
    }
    if (c.status !== 'owned' && c.status !== 'for-sale') continue;
    figsHad++;
    const cps = isMigrated(c) && c.copies?.length ? c.copies : [{ paid: c.paid }];
    copies += cps.length;
    const price = getCachedAskingPrice(f), age = getPriceAge(f.id);
    if (price != null) {
      priced++;
      market += price * cps.length;
      if (getCachedPriceKind(f) === 'sold') pricedSold++;   // v8.13
      if (age != null) { if (age > oldestAge) oldestAge = age; if (age > 7 * 86400000) staleN++; }
    } else if (age == null || isPricePending(f.id)) notYet++;
    else noPrice++;
    for (const cp of cps) {
      const paid = parseFloat(cp.paid);
      if (paid > 0) { spent += paid; paidCopies++; }
      // Gain compares the same copies on both sides: an eBay price AND a price
      // paid. (Until v8.55 a copy with no price paid counted as all profit.)
      if (price != null && Number.isFinite(paid)) { gain += price - paid; gainCopies++; }
    }
  }

  const cards = [];
  if (priced) {
    cards.push(_kpi({ label: 'Market value', value: _usd(market), sub: `${priced} of ${figsHad} figure${figsHad === 1 ? '' : 's'} priced`,
      delta: gainCopies ? `<span class="kpi-delta ${gain >= 0 ? 'up' : 'down'}">${_signed(gain)} vs paid</span>${gainCopies < copies ? `<span class="kpi-sub">on ${gainCopies} ${gainCopies === 1 ? 'copy' : 'copies'} with both prices</span>` : ''}` : '' }));
  } else {
    const est = _computeWorth().value;
    cards.push(_kpi({ label: 'Estimated worth', value: est > 0 ? _usd(est) : '—',
      sub: est > 0 ? 'at retail, or what you paid' : 'no prices yet' }));
  }
  cards.push(_kpi({ label: 'Spent', value: paidCopies ? _usd(spent) : '—',
    sub: paidCopies ? `avg ${_usd(spent / paidCopies)}${paidCopies < copies ? ` · ${paidCopies} of ${copies} copies` : ' a copy'}` : 'no purchase prices yet' }));
  cards.push(_kpi({ label: 'Owned', value: stats.owned.toLocaleString(), act: 'owned',
    sub: `${stats.owned && stats.owned / stats.total < .01 ? 'under 1' : ownedPct(stats.owned, stats.total)}% of ${stats.total.toLocaleString()} figures` }));
  cards.push(_kpi({ label: 'On order', value: ordN.toLocaleString(), act: ordN ? 'ordered' : '',
    delta: overdue ? `<span class="kpi-delta down">${overdue} overdue</span>` : '',
    sub: !ordN ? 'nothing on the way' : [ordPaid > 0 ? `${_usd(ordPaid)} paid` : '', next ? `next due ${next.label.replace(' ', '&nbsp;')}` : ''].filter(Boolean).join(' · ') }));
  let top = `<div class="kpi-grid">${cards.join('')}</div>`;

  // Where every figure in the catalog stands; each count opens its list.
  const seg = [['owned', 'Owned', stats.owned], ['wishlist', 'Wishlist', stats.wish], ['ordered', 'Ordered', stats.ord], ['for-sale', 'For Sale', stats.sale]];
  top += `<div class="st-status">
    <div class="stats-segments" role="img" aria-label="${seg.map(([, l, n]) => `${l} ${n}`).join(', ')}, of ${stats.total} figures">
      ${seg.map(([k, , n]) => n ? `<div class="seg ${k}" style="width:${pct(n)}%"></div>` : '').join('')}
    </div>
    <div class="stats-legend">
      ${seg.map(([k, l, n]) => `<button type="button" class="stat-item" data-action="go-to-filtered" data-status="${k}"><span class="stat-num"><span class="stat-dot ${k}"></span>${n.toLocaleString()}</span>${l}</button>`).join('')}
    </div>
  </div>`;

  // The prices behind Market value: how complete, how old, and the one action.
  if (isPricingConfigured() && figsHad) {
    const need = [notYet ? `${notYet} not priced yet` : '', staleN ? `${staleN} over a week old` : '', noPrice ? `${noPrice} with no eBay price found` : ''].filter(Boolean);
    const asOf = priced ? `Prices as of ${new Date(Date.now() - oldestAge).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${pricedSold ? `${pricedSold} sold, ${priced - pricedSold} asking` : 'asking prices'}` : 'From eBay';
    const st = _fetchState;
    top += `<div class="st-prices">
      <div class="st-prices-text"><div>${need.length ? need.join(' · ') : 'All prices up to date'}</div><div class="kpi-sub">${asOf}</div></div>
      ${need.length || st ? `<button type="button" class="btn btn-sm btn-soft" id="fetchAllPricesBtn" data-action="fetch-all-pricing" aria-label="${notYet ? 'Fetch' : 'Refresh'} eBay prices"${st ? ' disabled' : ''}>${icon(ICO.sync, 14)}<span id="fetchAllLabel">${st ? `${st.done} of ${st.total}` : notYet ? 'Fetch' : staleN ? 'Refresh' : 'Try again'}</span></button>` : ''}
      <div class="st-prices-bar" id="fetchAllBar"${st ? '' : ' hidden'}><div style="width:${st ? Math.round(st.done / st.total * 100) : 0}%"></div></div>
    </div>`;
  }
  const soldLog = getSoldLog();
  if (soldLog.length) {
    // v8.03: was a dead-end summary; now opens the Sold list.
    let gross = 0, profit = 0, withPaid = 0;
    for (const x of soldLog) {
      gross += Number(x.price) || 0;
      if (Number.isFinite(x.paid)) { profit += (Number(x.price) || 0) - x.paid; withPaid++; }
    }
    top += `<button data-action="open-sold" class="btn-row">
      <span><b style="color:var(--t1)">${soldLog.length}</b> sold for ${_usd(gross)}${withPaid ? ` · <span class="kpi-delta ${profit >= 0 ? 'up' : 'down'}">${_signed(profit)} vs paid</span>` : ''}</span>
      ${icon(ICO.chevR, 16)}
    </button>`;
  }

  const sections = [];
  let html = '';

  // ── v7.42: Vault Worth over time ─────────────────────────────────
  // Two lines from the daily snapshots: estimated worth and what was paid.
  // v8.55: drawn to scale (it was stretched to the sheet's width), with dollar
  // lines, and the day under your finger read out below it.
  _worth = null;
  {
    const hist = getValueHistory();
    if (hist.length >= 2) {
      const W = 320, H = 130, L = 4, R = 40, T = 8, BT = 8;
      const t0 = hist[0].t, t1 = hist[hist.length - 1].t || (t0 + 1);
      const all = hist.flatMap(x => [x.v, x.p]);
      const hi = Math.max(1, ...all), lo = Math.min(...all) > hi / 2 ? Math.min(...all) : 0;
      const raw = (hi - lo || hi) / 3, mag = 10 ** Math.floor(Math.log10(raw));
      const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(k => k >= raw) || raw;
      const y0 = Math.floor(lo / step) * step, y1 = Math.max(y0 + step, Math.ceil(hi / step) * step);
      const px = t => L + ((t - t0) / Math.max(1, t1 - t0)) * (W - L - R);
      const py = v => H - BT - ((v - y0) / (y1 - y0)) * (H - T - BT);
      const tick = v => '$' + (y1 >= 10000 ? (v / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 }) + 'K' : v.toLocaleString(undefined, { maximumFractionDigits: 2 }));
      const ticks = [];
      for (let v = y0; v <= y1 + step / 1000 && ticks.length < 7; v += step) ticks.push(v);
      const pts = key => hist.map(x => `${px(x.t).toFixed(1)},${py(x[key]).toFixed(1)}`).join(' ');
      const cur = hist[hist.length - 1];
      // v8.57 FIX: the point nearest 30 days ago, never today's own. After a month
      // away that was the only one in range, so it read "+$0.00 in 1 day".
      const off = x => Math.abs(cur.t - x.t - 30 * 86400000);
      const back = hist.slice(0, -1).reduce((a, x) => (off(x) < off(a) ? x : a));
      const delta30 = cur.v - back.v;
      const dDays = Math.max(1, Math.round((cur.t - back.t) / 86400000));
      const oldYear = new Date(t0).getFullYear() !== new Date(t1).getFullYear();   // v8.57: "Dec 16 – Dec 18" could be a year apart
      const fmtD = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(oldYear ? { year: 'numeric' } : {}) });
      _worth = { W, pts: hist.map(x => ({ t: x.t, v: x.v, p: x.p, x: px(x.t) })), i: hist.length - 1 };
      const dot = (key, cls) => `<circle class="${cls}" cx="${px(cur.t).toFixed(1)}" cy="${py(cur[key]).toFixed(1)}" r="4"/>`;
      const vs = hist.map(x => x.v);
      html += `<div class="worth-plot" tabindex="0" role="group" aria-label="Estimated worth over time. Left and right arrow keys read each day.">
        <svg viewBox="0 0 ${W} ${H}" aria-hidden="true">
          ${ticks.map(v => `<line class="grid" x1="${L}" x2="${W - R}" y1="${py(v).toFixed(1)}" y2="${py(v).toFixed(1)}"/><text x="${W - R + 6}" y="${(py(v) + 3.5).toFixed(1)}">${tick(v)}</text>`).join('')}
          <line class="cross" y1="${T}" y2="${H - BT}" x1="0" x2="0" visibility="hidden"/>
          <polyline class="paid" points="${pts('p')}"/><polyline class="worth" points="${pts('v')}"/>
          ${dot('p', 'paid')}${dot('v', 'worth')}
        </svg>
        <div class="worth-dates"><span>${fmtD(t0)}</span><span>${fmtD(t1)}</span></div>
        <div class="worth-read" aria-live="polite">${_worthText(_worth.pts[_worth.i])}</div>
      </div>
      <div class="st-note">Estimated worth takes each copy's eBay price, or retail if there isn't one, or what you paid.${priced ? ' Market value at the top counts only figures with an eBay price.' : ''} High ${_usd(Math.max(...vs))}, low ${_usd(Math.min(...vs))} since ${fmtD(t0)}.</div>`;
      sections.push(['worth', 'Worth over time', `${Math.abs(delta30) < .005 ? 'no change' : `<span class="kpi-delta ${delta30 >= 0 ? 'up' : 'down'}">${_signed(delta30)}</span>`} in ${dDays} day${dDays === 1 ? '' : 's'}`, html]);
      html = '';
    } else if (hist.length === 1) {
      sections.push(['worth', 'Worth over time', 'started', `<div style="font-size:11px;color:var(--t3);margin:2px 0 4px">Daily worth tracking started ${new Date(hist[0].t).toLocaleDateString()} — the trend chart appears after the next snapshot.</div>`]);
    }
  }

  // Per-line breakdown
  const lineStats = getLineStats();
  const ordered = [...S.lineOrder].map(id => lineStats.find(l => l.id === id)).filter(Boolean)
    .concat(lineStats.filter(l => !S.lineOrder.includes(l.id)));
  // v7.92: rows open their line; lines with nothing owned fold into one
  // "Not started" group instead of a wall of 0% bars.
  const visibleLines = ordered.filter(l => !isLineFullyHidden(l.id) && l.total > 0);
  const notStarted = visibleLines.filter(l => !l.owned && !l.sale);   // v8.57: a For Sale figure is still yours
  visibleLines.filter(l => l.owned || l.sale).forEach(l => {
    html += `<button data-action="go-to-line" data-line-id="${esc(l.id)}" aria-label="${esc(l.name)}: ${l.owned} of ${l.total} owned${l.sale ? `, ${l.sale} for sale` : ''}. Open line" style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid color-mix(in srgb, var(--bd) 30%, transparent);width:100%;border:0;background:none;text-align:left;cursor:pointer;color:inherit;font:inherit">
      <div style="flex:1;min-width:0">
        <div style="font-size:13px;font-weight:600;color:var(--t1);margin-bottom:4px">${esc(l.name)}${l.sale ? `<span style="font-size:12px;font-weight:400;color:var(--t3)"> · ${l.sale} for sale</span>` : ''}</div>
        <div style="height:4px;background:var(--bd);border-radius:2px;overflow:hidden">
          <div style="height:100%;width:${l.pct}%;background:${l.pct===100?'var(--gn)':'var(--acc)'};border-radius:2px;transition:width 0.3s"></div>
        </div>
      </div>
      <div style="text-align:right;flex-shrink:0">
        <div style="font-size:13px;font-weight:700;color:${l.pct===100?'var(--gn)':'var(--gold)'}">${l.pct}%</div>
        <div style="font-size:var(--fs-xs);color:var(--t3)">${l.owned}/${l.total}</div>
      </div>
    </button>`;
  });
  if (notStarted.length) {
    html += `<button class="wave-row-head" ${_rowAttrs('bl_notstarted')} style="color:var(--t2);font-size:12px;font-weight:600"><span style="flex:1">Not started (${notStarted.length})</span>${_rowCaret('bl_notstarted')}</button><div ${_rowPanel('bl_notstarted')}>` + notStarted.map(l => `<button class="wave-missing-chip plain" data-action="go-to-line" data-line-id="${esc(l.id)}">${esc(l.name)} · ${l.total}</button>`).join('') + `</div>`;
  }

  {
    const started = visibleLines.length - notStarted.length;
    if (visibleLines.length) sections.push(['lines', 'By line', `${started} of ${visibleLines.length} started`, html]);
    html = '';
  }

  // ── v6.68: Waves in Progress ─────────────────────────────────────
  // Collectors complete by wave; this surfaces every line+wave the user
  // has started but not finished (0 < owned < total). v6.78: each row is
  // now tap-to-expand, listing the specific missing figures inline so the
  // section answers "what am I missing" without leaving the sheet. The
  // figure name still deep-links to that figure; a "View whole wave"
  // affordance jumps to the filtered checklist (goToWave).
  {
    // v7.89: grouped by SERIES, not just line. Waves are numbered per series,
    // so "line + wave" pooled unrelated series together — measured on the live
    // catalog, 52 of 99 buckets mixed 2+ series, e.g. "Original · Wave 1" was
    // She-Ra + Commemorative + Vehicles + Action Figures counted as one wave.
    // The series is resolved through SUBLINES, i.e. the series AS THE APP
    // PRESENTS IT, so group-name aliases the subline config already merges
    // (Original's 'Vehicles and Playsets' vs 'Vehicles & Playsets') stay one
    // series here too. Lines with no subline config fall back to the group.
    const seriesOf = f => {
      const g = f.group || '';
      const sub = (SUBLINES[f.line] || []).find(s => (s.groups || []).includes(g));
      return sub ? { key: sub.key, label: sub.label, group: g } : { key: g, label: g, group: g };
    };
    const waveAgg = {}; // "line\x00series\x00wave" → {line, series, seriesLabel, group, wave, total, owned, missing:[figs]}
    for (const f of S.figs) {
      if (figIsHidden(f) || !f.wave) continue;
      const ser = seriesOf(f);
      const k = f.line + '\x00' + ser.key + '\x00' + f.wave;
      const a = waveAgg[k] || (waveAgg[k] = { line: f.line, series: ser.key, seriesLabel: ser.label, group: ser.group, wave: String(f.wave), total: 0, owned: 0, missing: [] });
      a.total++;
      const st = S.coll[f.id]?.status;
      if (st === 'owned' || st === 'for-sale') a.owned++;
      else a.missing.push(f);
    }
    const lineIdx = id => { const i = S.lineOrder.indexOf(id); return i === -1 ? 99 : i; };
    const inProgress = Object.values(waveAgg)
      .filter(a => a.owned > 0 && a.owned < a.total)
      .sort((a, b) => lineIdx(a.line) - lineIdx(b.line) ||
        a.seriesLabel.localeCompare(b.seriesLabel) ||
        ((parseFloat(a.wave) || 99) - (parseFloat(b.wave) || 99)) ||
        a.wave.localeCompare(b.wave));
    if (inProgress.length) {
      // v7.91: was the first 14 waves in line order plus an un-tappable
      // "+N more" — in practice Origins and nothing else. Now grouped by
      // line, each collapsible; the first line starts open.
      const byLine = [];
      for (const a of inProgress) {
        let g = byLine[byLine.length - 1];
        if (!g || g.line !== a.line) byLine.push(g = { line: a.line, waves: [] });
        g.waves.push(a);
      }
      html += `<div style="font-size:11px;color:var(--t3);margin-bottom:6px">Tap a wave to see what you're missing.</div>`;
      byLine.forEach((g, gi) => {
        const gid = 'wl_' + String(g.line).replace(/[^\w]/g, '');
        html += `<button class="wave-row-head" ${_rowAttrs(gid, gi === 0)} style="color:var(--t1);font-size:13px;font-weight:700">
          <span style="flex:1">${esc(ln(g.line))}</span>
          <span style="font-size:11px;font-weight:400;color:var(--t3)">${g.waves.length} in progress</span>
          ${_rowCaret(gid, gi === 0)}
        </button>
        <div ${_rowPanel(gid, 'padding-left:10px', gi === 0)}>`;
      g.waves.forEach(a => {
        const pctW = Math.round(a.owned / a.total * 100);
        const missing = a.total - a.owned;
        // v7.89: series in the id too — two series can share a wave number.
        const wid = `wave_${esc(a.line)}_${esc(a.series)}_${esc(a.wave)}`.replace(/[^\w]/g, '');
        // Missing-figure chips, name-sorted; each deep-links to the figure.
        const missList = _withDisambig(a.missing
          .slice()
          .sort((x, y) => x.name.localeCompare(y.name)))
          .map(m => `<button class="wave-missing-chip" data-action="open-fig" data-fig-id="${esc(m.id)}" title="${esc(m.name)}">${esc(m.name)}${S.coll[m.id]?.status === 'ordered' ? ' · on order' : ''}</button>`)   // v8.57
          .join('');
        html += `<div class="wave-row">
          <button class="wave-row-head" ${_rowAttrs(wid)}>
            <div style="flex:1;min-width:0">
              <div style="font-size:12px;font-weight:600;color:var(--t1);margin-bottom:4px">${a.seriesLabel ? esc(a.seriesLabel) + ' · ' : ''}Wave ${esc(a.wave)}</div>
              <div style="height:3px;background:var(--bd);border-radius:2px;overflow:hidden">
                <div style="height:100%;width:${pctW}%;background:var(--acc);border-radius:2px"></div>
              </div>
            </div>
            <div style="text-align:right;flex-shrink:0;display:flex;align-items:center;gap:8px">
              <div>
                <div style="font-size:12px;font-weight:700;color:var(--gold)">${a.owned}/${a.total}</div>
                <div style="font-size:var(--fs-xs);color:var(--t3)">${missing} to go</div>
              </div>
              ${_rowCaret(wid)}
            </div>
          </button>
          <div class="wave-missing" ${_rowPanel(wid)}>
            <div class="wave-missing-chips">${missList}</div>
            <button class="wave-viewall" data-action="go-to-wave" data-line="${esc(a.line)}" data-wave="${esc(a.wave)}" data-series="${esc(a.series)}">View whole wave →</button>
          </div>
        </div>`;
      });
        html += `</div>`;
      });
      sections.push(['waves', 'Waves in progress', `${inProgress.length} wave${inProgress.length === 1 ? '' : 's'}`, html]);
      html = '';
    }
  }

  // v6.39: rebuilt activity & spend charts to walk owned copies directly
  // and use cp.acquired (MM/YYYY). Falls back to the v6.31 event-log
  // timestamp only for owned copies with no date set, so the chart now
  // shows truth-in-time even for AF411-imported collections going back
  // years (the original implementation would have grouped them all into
  // the import month, which was misleading).
  //
  // _bucketsByYM walks every owned copy across S.coll, returning
  //   {'YYYY-MM': {count, spend}, ...}
  function _bucketsByYM() {
    const out = {}, none = { n: 0, paidN: 0, paid: 0 };
    const events = getEvents();
    // Build a fallback map: figId → first 'to:owned' event timestamp.
    const evFallback = {};
    for (const ev of events) {
      if (ev.to !== 'owned') continue;
      if (!evFallback[ev.id]) evFallback[ev.id] = ev.t;
    }
    // v8.57 FIX: the catalog's shown figures, like the cards above. It walked the
    // stored collection, so lines you've hidden were still counted.
    for (const f of S.figs) {
      const id = f.id, c = S.coll[id];
      if (!c || figIsHidden(f) || (c.status !== 'owned' && c.status !== 'for-sale') || !isMigrated(c) || !c.copies) continue;   // v8.54: For Sale too
      for (const cp of c.copies) {
        let key = null;
        // Prefer cp.acquired ('MM/YYYY' string)
        if (cp.acquired && typeof cp.acquired === 'string') {
          const m = cp.acquired.match(/^(\d{1,2})\/(\d{4})$/);
          if (m) {
            key = m[2] + '-' + m[1].padStart(2, '0');
          }
        }
        // Fallback to event-log timestamp
        if (!key && evFallback[id]) {
          const d = new Date(evFallback[id]);
          key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
        }
        const paid = parseFloat(cp.paid) || 0;
        if (!key) {   // no usable date: counted, and said below the charts (v8.57)
          none.n++;
          if (paid > 0) { none.paidN++; none.paid += paid; }
          continue;
        }
        if (!out[key]) out[key] = { count: 0, spend: 0, items: [] };
        out[key].count += 1;
        out[key].items.push({ id, paid, acquired: cp.acquired || '' });   // v7.90: for Spend by Year drill-down
        if (paid > 0) out[key].spend += paid;
      }
    }
    return { out, none };
  }
  const { out: buckets, none: undated } = _bucketsByYM();
  const copiesN = n => `${n.toLocaleString()} ${n === 1 ? 'copy' : 'copies'}`;
  {
    // Build the last 12 months including any months with zero activity
    // (so the chart doesn't visually compress gaps and lie about pacing).
    const now = new Date();
    const months = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      const label = d.toLocaleString(undefined, { month: 'short' });
      months.push({ key, label, count: buckets[key]?.count || 0, spend: buckets[key]?.spend || 0, year: d.getFullYear(), items: buckets[key]?.items || [] });
    }
    const max = Math.max(1, ...months.map(m => m.count));
    const totalAdded = months.reduce((s, m) => s + m.count, 0);
    // v8.57: shown from your first month, and not when all twelve are empty.
    if (totalAdded) {
    html += `<div class="act-bars">
      ${months.map(m => {
        const wid = 'act_' + m.key, tag = m.count ? 'button' : 'div';
        return `<${tag} class="act-col"${m.count ? ` type="button" ${_rowAttrs(wid)} aria-label="${m.label} ${m.year}: ${m.count} added. Show figures"` : ''}>
          <span class="act-n">${m.count || ''}</span>
          <span class="act-bar${m.count ? '' : ' none'}" style="height:${m.count ? Math.max(4, Math.round((m.count / max) * 64)) : 1}px"></span>
          <span class="act-m">${esc(m.label.slice(0, 3))}</span>
        </${tag}>`;
      }).join('')}
    </div>`;
    // v7.92: per-month panels — "136 added" can now be opened.
    // v7.93: twelve columns don't fit the app-wide 44px minimum width, so
    // .act-col sets its own; at ~26px wide they clear the 24px WCAG minimum.
    const nm = id => (figById(id) || {}).name || id;   // v8.25 (#80)
    html += months.filter(m => m.count).map(m => `<div ${_rowPanel('act_' + m.key, 'padding:10px 0 4px')}>
      <div class="kpi-sub" style="margin-bottom:6px">${m.label} ${m.year}: ${m.count} added${m.spend > 0 ? ` · ${_usd(m.spend)} spent` : ''}</div>
      ${m.items.map(it => `<button class="wave-missing-chip plain" data-action="open-fig" data-fig-id="${esc(it.id)}">${esc(nm(it.id))}</button>`).join('')}</div>`).join('');
    if (undated.n) html += `<div class="st-note" style="margin-top:8px">${copiesN(undated.n)} with no date ${undated.n === 1 ? 'isn’t' : 'aren’t'} shown.</div>`;
    sections.push(['activity', 'Activity', `${totalAdded} added in 12 months`, html]);
    html = '';
    }
  }

  // v6.39: spend by year — same buckets, summed by YYYY.
  const yearSpend = {}, yearItems = {};
  for (const k in buckets) {
    const yr = k.slice(0, 4);
    yearSpend[yr] = (yearSpend[yr] || 0) + buckets[k].spend;
    (yearItems[yr] = yearItems[yr] || []).push(...(buckets[k].items || []));
  }
  const nameOf = id => (figById(id) || {}).name || id;   // v8.25 (#80)
  const thisYear = new Date().getFullYear();
  const years = Object.keys(yearSpend).filter(y => yearSpend[y] > 0).sort();
  if (years.length > 0) {
    const yearMax = Math.max(...years.map(y => yearSpend[y]));
    for (const y of years) {
      const v = yearSpend[y];
      const pct = (v / yearMax) * 100;
      // v7.90: each year expands to the copies behind it (tap a figure to open
      // it), and a FUTURE year is flagged — almost always a typo like 2056.
      const wid = 'spend_' + y;
      const future = +y > thisYear;
      const items = (yearItems[y] || []).slice().sort((a, b) => (b.paid || 0) - (a.paid || 0));
      html += `<div class="wave-row">
        <button class="wave-row-head" ${_rowAttrs(wid)} aria-label="${y}: ${_usd0(v)} spent. Show figures">
          <div style="font-size:12px;color:var(--t2);font-weight:600;width:40px;flex-shrink:0${future ? ';color:var(--rd)' : ''}">${y}</div>
          <div style="flex:1;height:6px;background:var(--bd);border-radius:3px;overflow:hidden">
            <div style="height:100%;width:${pct}%;background:var(--gold);border-radius:3px"></div>
          </div>
          <div style="font-size:12px;color:var(--gold);font-weight:700;width:70px;text-align:right;flex-shrink:0">${_usd0(v)}</div>
          ${_rowCaret(wid)}
        </button>
        ${future ? `<div style="font-size:11px;color:var(--rd);margin:-2px 0 6px">Future date — probably a typo. Tap the year to find it.</div>` : ''}
        <div ${_rowPanel(wid, 'padding:4px 0 10px')}>
          ${items.map(it => `<button class="wave-missing-chip plain" data-action="open-fig" data-fig-id="${esc(it.id)}">${esc(nameOf(it.id))}${it.acquired ? ' · ' + esc(it.acquired) : ''}${it.paid ? ' · ' + _usdC(it.paid) : ''}</button>`).join('')}
        </div>
      </div>`;
    }
    if (undated.paidN) html += `<div class="st-note" style="margin-top:8px">${_usd(undated.paid)} more on ${copiesN(undated.paidN)} with no date.</div>`;
    sections.push(['spend', 'Spend by year', yearSpend[thisYear] > 0 ? `${_usd0(yearSpend[thisYear])} in ${thisYear}` : `${years.length} year${years.length === 1 ? '' : 's'}`, html]);
    html = '';
  }

  // v8.16: By shop — every figure with an "Ordered From" (still on order, or
  // received: the shop stays on the entry now, and older received orders are
  // read from their "Ordered from: X" note). Tap a shop to see its figures.
  {
    const shops = new Map();
    for (const f of S.figs) {
      if (figIsHidden(f)) continue;
      const c = S.coll[f.id];
      if (!c || !['ordered', 'owned', 'for-sale'].includes(c.status)) continue;
      // v8.57 FIX: every copy counts at the shop it came from. Only a figure's first
      // copy was read, so a second one bought elsewhere was missing, price and all.
      const onOrder = c.status === 'ordered', cps = !onOrder && isMigrated(c) && c.copies?.length ? c.copies : [null];
      cps.forEach((cp, i) => {
        const v = (i ? String(cp.purchasedFrom || '') : getVendorOf(c)).trim();
        if (!v) return;
        const key = v.toLowerCase();
        const row = shops.get(key) || { key, name: v, ord: 0, got: 0, paid: 0, items: new Map() };
        const p = parseFloat(onOrder ? c.orderedPaid : cp?.paid || (i ? '' : c.orderedPaid));
        const it = row.items.get(f.id) || { id: f.id, name: f.name, onOrder, p: null, n: 0 };
        if (!it.n++) onOrder ? row.ord++ : row.got++;
        if (Number.isFinite(p)) { row.paid += p; it.p = (it.p || 0) + p; }
        row.items.set(f.id, it);
        shops.set(key, row);
      });
    }
    const rows = [...shops.values()].sort((a, b) => (b.ord + b.got) - (a.ord + a.got) || a.name.localeCompare(b.name));
    if (rows.length) {
      rows.forEach(r => {
        // v8.57 FIX: named for the shop, not its place in the list — when the order
        // changed, a different shop was open.
        const wid = 'shop_' + r.key.replace(/[^a-z0-9]/g, ch => '_' + ch.charCodeAt(0));
        const bits = [];
        if (r.ord) bits.push(`${r.ord} on order`);
        if (r.got) bits.push(`${r.got} received`);
        const items = [...r.items.values()].sort((a, b) => (b.onOrder - a.onOrder) || a.name.localeCompare(b.name));
        html += `<div class="wave-row">
          <button class="wave-row-head" ${_rowAttrs(wid)} aria-label="${esc(r.name)}: ${bits.join(', ')}. Show figures">
            <div style="flex:1;min-width:0">
              <div style="font-size:13px;font-weight:700;color:var(--t1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.name)}</div>
              <div style="font-size:11px;color:var(--t3)">${bits.join(' · ')}</div>
            </div>
            ${r.paid > 0 ? `<div style="font-size:12px;color:var(--gold);font-weight:700;flex-shrink:0">${_usd0(r.paid)}</div>` : ''}
            ${_rowCaret(wid)}
          </button>
          <div ${_rowPanel(wid, 'padding:4px 0 10px')}>
            ${items.map(it => `<button class="wave-missing-chip plain" data-action="open-fig" data-fig-id="${esc(it.id)}">${esc(it.name)}${it.n > 1 ? ` ×${it.n}` : ''}${it.onOrder ? ' · on order' : ''}${it.p != null ? ' · ' + _usdC(it.p) : ''}</button>`).join('')}
          </div>
        </div>`;
      });
      sections.push(['shops', 'By shop', `${rows.length} shop${rows.length === 1 ? '' : 's'}`, html]);
      html = '';
    }
  }

  // v7.85: the v7.42 Milestones panel (trophy chips + "N more to the next
  // milestone" progress bar) was REMOVED at the owner's direction — the
  // collection-size thresholds were judged a useless metric. The owned
  // figure count above is untouched, and line/subline completion
  // celebrations still fire from eggs.js checkCompletion.

  // v7.89: Data Completeness moved OUT of Stats into its own Menu → Missing
  // Details sheet (renderMissingDetailsSheet below). It is the owner's own
  // to-do list — owned copies lacking condition, date, price or location —
  // not a statistic, so it did not belong among the collection numbers.

  return top + `<div class="stats-secs">${sections.map(a => _statsSec(...a)).join('')}</div>`;
}

// v8.42: one collapsible Stats section. Closed by default; _statsOpen keeps
// what's open for the session. toggleStatsSec flips it in the DOM only (no
// re-render), so scroll position and nested open rows survive.
const _statsOpen = new Set();
function _statsSec(id, title, summary, body) {
  const open = _statsOpen.has(id);
  return `<div class="stats-sec${open ? ' open' : ''}" data-sec="${esc(id)}">
    <button class="stats-sec-head" data-action="toggle-stats-sec" data-sec="${esc(id)}" aria-expanded="${open}" aria-controls="statsSec_${esc(id)}">
      <span class="stats-sec-title">${esc(title)}</span>
      <span class="stats-sec-sum">${summary}</span>
      <span class="stats-sec-caret">${icon(ICO.chevR, 14)}</span>
    </button>
    <div class="stats-sec-body" id="statsSec_${esc(id)}"${open ? '' : ' hidden'}>${body}</div>
  </div>`;
}
window.toggleStatsSec = id => {
  const sec = document.querySelector(`.stats-sec[data-sec="${CSS.escape(String(id))}"]`);
  if (!sec) return;
  const open = !_statsOpen.has(id);
  if (open) _statsOpen.add(id); else _statsOpen.delete(id);
  sec.classList.toggle('open', open);
  sec.querySelector('.stats-sec-head')?.setAttribute('aria-expanded', String(open));
  const body = sec.querySelector('.stats-sec-body');
  if (body) body.hidden = !open;
};

// ── v8.03: Sold ────────────────────────────────────────────────────
// The sold log as a list you can open and correct: newest first, price and
// date editable in place (saved on change, so Back keeps the edit), the
// figure name opens its screen, and each sale can be returned to the
// collection or deleted — both with Undo.
const _localYMD = d => {
  const t = new Date(d);
  if (isNaN(t)) return '';
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
};
const _gainCls = n => n >= 0 ? 'gain-pos' : 'gain-neg';
function _soldSummary(log) {
  let gross = 0, profit = 0, withPaid = 0;
  for (const x of log) {
    gross += Number(x.price) || 0;
    if (Number.isFinite(x.paid)) { profit += (Number(x.price) || 0) - x.paid; withPaid++; }
  }
  return `<strong>${log.length}</strong> sold · ${_usd(gross)} gross${withPaid ? ` · <span class="${_gainCls(profit)}">${_signed(profit)} realized</span>` : ''}
    <div class="sheet-summary-sub">Edit a price or date in place — changes save as you go.</div>`;
}
function _soldMeta(sale) {
  const paid = Number.isFinite(sale.paid) ? sale.paid : null;
  const gain = paid == null ? null : (Number(sale.price) || 0) - paid;
  const meta = [ln(sale.line || figById(sale.figId)?.line || ''), sale.variant || ''].filter(Boolean).map(esc).join(' · ');
  return `${meta}${meta && paid != null ? ' · ' : ''}${paid != null ? `paid ${_usd(paid)} · <span class="${_gainCls(gain)}">${_signed(gain)}</span>` : ''}`;
}
// v8.57 FIX: an edited price or date updates its own row and the total. The whole
// list used to be redrawn, so the next field or button you tapped was replaced
// under your finger: the keyboard closed, and Delete needed a second tap. An
// edited sale keeps its place until the sheet is opened again.
window.patchSold = idx => {
  const log = getSoldLog(), sale = log[idx], sum = document.querySelector('.sheet-summary');
  const row = document.querySelector(`.sold-price input[data-idx="${idx}"]`)?.closest('.sold-row');
  if (!sale || !sum || !row) { window.refreshSheetBody?.(); return; }
  row.querySelector('.sold-price input').value = (Number(sale.price) || 0).toFixed(2);
  row.querySelector('.sold-date').value = _localYMD(sale.date);
  row.querySelector('.sold-meta').innerHTML = _soldMeta(sale);
  sum.innerHTML = _soldSummary(log);
};
export function renderSoldSheet() {
  const log = getSoldLog();
  if (!log.length) {
    return `<div class="empty-state">
      <div class="title">No sales yet</div>
      <div class="text-sm">When you sell a copy, open the figure and tap <strong>Mark sold</strong> on that copy. It moves here with its price, so Stats can show what you've made.</div>
    </div>`;
  }
  const today = _localYMD(Date.now());
  const rows = log.map((sale, idx) => ({ sale, idx }))
    .sort((a, b) => String(b.sale.date || '').localeCompare(String(a.sale.date || '')));
  // v8.13: shared classes (vault.css "Sold sheet") instead of inline styles.
  let html = `<div class="sheet-summary">${_soldSummary(log)}</div>`;
  for (const { sale, idx } of rows) {
    const f = figById(sale.figId);
    const name = sale.name || f?.name || 'Unknown figure';
    const price = Number(sale.price) || 0;
    html += `<div class="sold-row">
      ${f ? `<button class="sold-name" data-action="open-fig" data-fig-id="${esc(sale.figId)}">${esc(name)}${icon(ICO.chevR, 14)}</button>`
           : `<div class="sold-name">${esc(name)}</div>`}
      <div class="sold-meta">${_soldMeta(sale)}</div>
      <div class="sold-fields">
        <label class="sold-price">$
          <input class="field-input" type="text" inputmode="decimal" autocomplete="off" value="${price.toFixed(2)}" data-change-action="sold-price" data-idx="${idx}" aria-label="Sold price for ${esc(name)}">
        </label>
        <input class="field-input sold-date" type="date" value="${esc(_localYMD(sale.date))}" max="${today}" data-change-action="sold-date" data-idx="${idx}" aria-label="Date sold for ${esc(name)}">
      </div>
      <div class="sold-actions">
        ${f ? `<button data-action="sold-restore" data-idx="${idx}" class="btn btn-sm">Return to collection</button>` : ''}
        <button data-action="sold-delete" data-idx="${idx}" aria-label="Delete the sale of ${esc(name)}" class="btn btn-sm btn-danger">Delete</button>
      </div>
    </div>`;
  }
  return html;
}

export { renderStatsSheet, recordValueSnapshot, getValueHistory };
