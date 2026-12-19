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
  isLineFullyHidden, getEvents, getCompletenessStats, getGapFigures,
} from './data.js';
import {
  getCachedAskingPrice, getCachedPriceKind, isPricePending, isPricingConfigured, fetchPricingBulk,
  getPriceAge,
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

function getValueHistory() {
  const h = store.get(VALUE_HISTORY_KEY);
  return Array.isArray(h) ? h : [];
}

// Records at most one snapshot per ~20h. Called from app.js boot after the
// collection is loaded. Also re-records (replaces today's entry) when the
// value moved >1% within the same day, so a big bulk price-fetch shows up
// same-day instead of tomorrow.
function recordValueSnapshot() {
  try {
    const w = _computeWorth();
    if (!w.owned) return;   // nothing to track yet
    const hist = getValueHistory();
    const last = hist[hist.length - 1];
    const snap = { t: Date.now(), o: w.owned, c: w.copies,
                   p: +w.paid.toFixed(2), v: +w.value.toFixed(2) };
    if (last && (snap.t - last.t) < 20 * 3600 * 1000) {
      const moved = last.v > 0 ? Math.abs(snap.v - last.v) / last.v : 1;
      if (moved <= 0.01 && snap.o === last.o) return;   // nothing new today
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
window.toggleWaveExpand = (wid) => {
  const panel = document.getElementById(wid);
  const caret = document.getElementById(wid + '_caret');
  if (!panel) return;
  const open = panel.style.display !== 'none';
  panel.style.display = open ? 'none' : 'block';
  if (caret) caret.style.transform = open ? '' : 'rotate(90deg)';
};

window.fetchAllOwnedPricing = async () => {
  if (_bulkFetchRunning) { toast('Already fetching…'); return; }
  if (!isPricingConfigured()) { toast('Set up market values first (Menu → Market values)'); return; }
  if (!navigator.onLine) { toast('✗ You\'re offline — connect and try again'); return; }   // v7.100
  const targets = S.figs.filter(f => {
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
  }).slice(0, 150);
  if (!targets.length) { toast('✓ All owned figures already priced'); return; }
  _bulkFetchRunning = true;
  const btn = document.getElementById('fetchAllPricesBtn');
  if (btn) { btn.disabled = true; btn.style.opacity = '0.5'; btn.textContent = `Fetching 0/${targets.length}…`; }
  let got = 0, failed = 0, lostConnection = false;
  try {
    // v8.42: batched through POST /pricing/bulk — see fetchPricingBulk.
    // v8.48 (review): counts come from the fetch itself. Counting every target
    // with ANY cached price called week-old prices "priced" even when every
    // request failed.
    ({ got, failed } = await fetchPricingBulk(targets, done => {
      if (btn) btn.textContent = `Fetching ${done}/${targets.length}…`;
    }));
  } catch (e) { lostConnection = true; got = e?.got || 0; }   // v7.100: offline mid-run stops instead of reporting "no listings"
  finally {
    _bulkFetchRunning = false;
  }
  toast(lostConnection
    ? `✗ Connection lost — priced ${got} of ${targets.length} so far`
    : failed
      ? `✗ The price server didn't answer for ${failed} figure${failed === 1 ? '' : 's'} — priced ${got} of ${targets.length}. Try again later.`
      : `✓ Priced ${got} of ${targets.length} figures${got < targets.length ? ' (no listings found for the rest)' : ''}`);
  // Refresh the stats sheet in place if it's still open.
  const body = document.querySelector('.sheet-body');
  if (body && S.sheet === 'stats') body.innerHTML = renderStatsSheet();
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
      html += `<div style="font-size:12px;color:var(--t3);margin-bottom:8px">${comp._figs} of ${comp._rows} owned ${comp._rows === 1 ? 'copy is' : 'copies are'} missing data</div>`;
      for (const [k, label] of FIELD_ORDER) {
        const n = comp[k];
        if (!n) continue;
        const pctMissing = Math.round((n / comp._rows) * 100);
        // v7.92: tap a field to list the figures missing it; tap one to open
        // and fill it in. CSV export below stays for desktop use.
        html += `<div role="button" tabindex="0" data-action="toggle-wave-expand" data-wave-id="gap_${k}" aria-label="${label}: ${n} missing. Show figures" style="display:flex;align-items:center;gap:10px;padding:5px 0;cursor:pointer">
          <div style="font-size:12px;color:var(--t2);font-weight:600;width:110px;flex-shrink:0">${label}</div>
          <div style="flex:1;height:6px;background:var(--bd);border-radius:3px;overflow:hidden">
            <div style="height:100%;width:${pctMissing}%;background:var(--acc);border-radius:3px"></div>
          </div>
          <div style="font-size:12px;color:var(--acc);font-weight:700;width:90px;text-align:right;flex-shrink:0">${n} missing</div>
          <span class="wave-caret" id="gap_${k}_caret">${icon(ICO.chevR, 14)}</span>
        </div>
        <div id="gap_${k}" style="display:none;padding:2px 0 10px">${_withDisambig(getGapFigures(k)).map(g => `<button class="wave-missing-chip" data-action="open-fig" data-fig-id="${esc(g.id)}">${esc(g.name)}</button>`).join('')}</div>`;
      }
      html += `<button data-action="export-gaps" style="margin-top:12px;width:100%;padding:11px;border-radius:10px;border:1px solid var(--acc);background:color-mix(in srgb,var(--acc) 14%,transparent);color:var(--acc);font-size:13px;font-weight:600;cursor:pointer">
        ${icon(ICO.export, 15)} Export gaps to CSV
      </button>
      <div style="font-size:11px;color:var(--t3);margin-top:8px;line-height:1.5">Fill the blanks in any spreadsheet, then re-import (Menu → Backup &amp; Restore). Rows match by ID, so nothing else is touched.</div>`;
    }
  }

  return html;
}

function renderStatsSheet() {
  const stats = getStats();
  const unowned = stats.total - stats.owned - stats.wish - stats.ord - stats.sale;
  const pct = n => stats.total ? (n / stats.total * 100).toFixed(1) : 0;
  // Spent totals — sum paid across all copies of each owned figure.
  let totalSpent = 0, paidCount = 0;
  // v8.54 (audit): For Sale too — you still own it and still paid for it.
  // Marking a figure For Sale used to take its price out of "spent" while its
  // value stayed in Collection Value.
  S.figs.filter(f => !figIsHidden(f) && ['owned', 'for-sale'].includes(S.coll[f.id]?.status)).forEach(f => {
    const c = S.coll[f.id];
    if (isMigrated(c)) {
      for (const cp of c.copies) {
        const v = parseFloat(cp.paid) || 0;
        if (v > 0) { totalSpent += v; paidCount++; }
      }
    } else {
      const v = parseFloat(c.paid) || 0;
      if (v > 0) { totalSpent += v; paidCount++; }
    }
  });
  const avgStr = paidCount > 0 ? `$${(totalSpent / paidCount).toFixed(2)} avg` : '';

  // v8.42 (owner): "that screen is waaay too busy". The money is always
  // shown, first; every other section is a collapsible row, closed until
  // tapped (open state kept for the session, so a re-render after Fetch
  // prices doesn't fold everything back up). See _statsSec.
  const sections = [];
  let html = `<div class="stats-bar" style="padding:0 0 4px">
    <div class="stats-segments">
      ${stats.owned ? `<div class="seg owned" style="width:${pct(stats.owned)}%"></div>` : ''}
      ${stats.wish ? `<div class="seg wishlist" style="width:${pct(stats.wish)}%"></div>` : ''}
      ${stats.ord ? `<div class="seg ordered" style="width:${pct(stats.ord)}%"></div>` : ''}
      ${stats.sale ? `<div class="seg for-sale" style="width:${pct(stats.sale)}%"></div>` : ''}
    </div>
    <div class="stats-legend">
      <button class="stat-item" data-action="go-to-filtered" data-status="owned"><div class="stat-dot owned"></div><span class="stat-val">${stats.owned}</span> owned</button>
      <button class="stat-item" data-action="go-to-filtered" data-status="wishlist"><div class="stat-dot wishlist"></div><span class="stat-val">${stats.wish}</span> wishlist</button>
      <button class="stat-item" data-action="go-to-filtered" data-status="ordered"><div class="stat-dot ordered"></div><span class="stat-val">${stats.ord}</span> ordered</button>
      <button class="stat-item" data-action="go-to-filtered" data-status="for-sale"><div class="stat-dot for-sale"></div><span class="stat-val">${stats.sale}</span> for sale</button>
    </div>
  </div>`;
  const statusHtml = html;
  const spentHtml = totalSpent > 0 ? `<div style="margin-top:10px;font-size:13px;color:var(--gold);font-weight:600">$${totalSpent.toFixed(2)} spent${avgStr ? ` · ${avgStr}` : ''}</div>` : '';
  const onOrderHtml = (() => {
      // v8.04: what's on order — paid so far, the next expected month, and
      // how many are past theirs. Opens the Ordered list.
      let n = 0, paid = 0, overdue = 0, next = null;
      for (const f of S.figs) {
        const c = S.coll[f.id];
        if (c?.status !== 'ordered' || figIsHidden(f)) continue;
        n++;
        const p = parseFloat(c.orderedPaid);
        if (Number.isFinite(p)) paid += p;
        const d = orderDue(c);
        if (d?.overdue) overdue++;
        else if (d && (!next || d.ym < next.ym)) next = d;
      }
      if (!n) return '';
      const bits = [`<span style="font-weight:700;color:var(--t1)">${n}</span> on order`];
      if (paid > 0) bits.push(`$${paid.toFixed(2)} paid`);
      if (next) bits.push(`next due ${next.label}`);
      if (overdue) bits.push(`<span style="color:var(--rd);font-weight:600">${overdue} overdue</span>`);
      return `<button data-action="go-to-filtered" data-status="ordered" class="btn-row" style="margin-top:10px">
        <span>${bits.join(' · ')}</span>${icon(ICO.chevR, 16)}</button>`;
    })();
  html = '';

  // ── v6.67: Collection Value ──────────────────────────────────────
  // Aggregates cached asking prices (no network) across owned + for-sale
  // figures. Unrealized gain compares market value against paid for the
  // SAME priced subset — comparing against total spend would mix priced
  // and unpriced figures and overstate/understate the delta.
  {
    let haveTotal = 0, priced = 0, marketValue = 0, spentOnPriced = 0, pricedSold = 0;
    // v7.91: how old are the prices behind this number? v8.54 (audit): counted
    // here, over the figures in the total — a separate loop also counted hidden
    // lines and figures no longer in the catalog, so "Refresh N older than a
    // week" could ask for prices it never fetched.
    let oldestAge = 0, staleN = 0;
    S.figs.filter(f => !figIsHidden(f)).forEach(f => {
      const c = S.coll[f.id];
      const st = c?.status;
      if (st !== 'owned' && st !== 'for-sale') return;
      haveTotal++;
      const price = getCachedAskingPrice(f);
      if (price == null) return;
      priced++;
      const ag = getPriceAge(f.id);
      if (ag != null) { if (ag > oldestAge) oldestAge = ag; if (ag > 7 * 86400000) staleN++; }
      if (getCachedPriceKind(f) === 'sold') pricedSold++;   // v8.13
      const copies = isMigrated(c) && c.copies?.length ? c.copies.length : 1;
      marketValue += price * copies;
      if (isMigrated(c)) for (const cp of c.copies) { const v = parseFloat(cp.paid); if (Number.isFinite(v)) spentOnPriced += v; }
    });
    const soldLog = getSoldLog();
    let soldGross = 0, soldProfit = 0, soldWithPaid = 0;
    for (const s of soldLog) {
      soldGross += s.price || 0;
      if (Number.isFinite(s.paid)) { soldProfit += (s.price || 0) - s.paid; soldWithPaid++; }
    }
    if (priced > 0 || soldLog.length > 0 || isPricingConfigured()) {
      const unrealized = marketValue - spentOnPriced;
      const sign = n => (n >= 0 ? '+' : '−') + '$' + Math.abs(n).toFixed(2);
      html += `<div class="label text-upper text-dim text-xs" style="margin-bottom:10px">Collection Value</div>
      <div style="padding:0 0 6px">`;
      if (priced > 0) {
        html += `<div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap">
          <span style="font-family:'Cinzel',serif;font-size:22px;font-weight:700;color:var(--gold)">$${marketValue.toFixed(2)}</span>
          <span style="font-size:11px;color:var(--t3)">market · ${priced}/${haveTotal} priced${pricedSold ? ` · ${pricedSold} sold, ${priced - pricedSold} asking` : ''}</span>
        </div>
        <div style="font-size:11px;color:var(--t3);margin-top:2px">Prices as of ${new Date(Date.now() - oldestAge).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}${staleN ? ` · ${staleN} over a week old` : ''}</div>
        ${spentOnPriced > 0 ? `<div style="font-size:12px;color:${unrealized >= 0 ? 'var(--gn)' : 'var(--rd)'};margin-top:4px">${sign(unrealized)} unrealized vs $${spentOnPriced.toFixed(2)} paid (priced figures only)</div>` : ''}`;
      } else if (isPricingConfigured()) {
        html += `<div style="font-size:12px;color:var(--t3)">No cached prices yet — fetch below.</div>`;
      }
      if (isPricingConfigured() && (priced < haveTotal || staleN > 0)) {
        html += `<button id="fetchAllPricesBtn" data-action="fetch-all-pricing" style="margin-top:10px;display:inline-flex;align-items:center;gap:6px;padding:9px 14px;border-radius:10px;border:1px solid color-mix(in srgb,var(--gold) 45%,transparent);background:var(--bg3);color:var(--gold);font-size:12px;font-weight:600">
          ${icon(ICO.refresh || ICO.sort, 13)} ${priced < haveTotal ? `Fetch prices for ${haveTotal - priced} unpriced` : ''}${priced < haveTotal && staleN ? ' · ' : ''}${staleN ? `Refresh ${staleN} older than a week` : ''}
        </button>`;
      }
      if (soldLog.length) {
        // v8.03: was a dead-end summary; now opens the Sold list.
        html += `<button data-action="open-sold" class="btn-row" style="margin-top:12px">
          <span><span style="font-weight:700;color:var(--t1)">${soldLog.length}</span> sold · $${soldGross.toFixed(2)} gross${soldWithPaid ? ` · <span style="color:${soldProfit >= 0 ? 'var(--gn)' : 'var(--rd)'};font-weight:600">${sign(soldProfit)} realized</span>` : ''}</span>
          ${icon(ICO.chevR, 16)}
        </button>`;
      }
      html += `</div>`;
    }
  }
  html += spentHtml + onOrderHtml;
  const moneyHtml = `<div class="stats-money">${html}</div>`;
  html = '';
  sections.push(['status', 'Status', `${stats.owned} owned · ${stats.wish} wishlist · ${stats.ord} ordered`, statusHtml]);

  // ── v7.42: Vault Worth over time ─────────────────────────────────
  // Dual-series SVG line chart from the daily snapshots: est. market value
  // (gold) vs cumulative paid (dim). Appears once two snapshots exist;
  // before that, a one-line note says tracking has started.
  {
    const hist = getValueHistory();
    if (hist.length >= 2) {
      const W = 320, H = 84, PAD = 4;
      const t0 = hist[0].t, t1 = hist[hist.length - 1].t || (t0 + 1);
      const maxY = Math.max(1, ...hist.map(s => Math.max(s.v, s.p)));
      const px = t => PAD + ((t - t0) / Math.max(1, t1 - t0)) * (W - PAD * 2);
      const py = y => H - PAD - (y / maxY) * (H - PAD * 2);
      const pts = key => hist.map(s => `${px(s.t).toFixed(1)},${py(s[key]).toFixed(1)}`).join(' ');
      const cur = hist[hist.length - 1];
      const back = hist.find(s => cur.t - s.t <= 30 * 86400000) || hist[0];
      const delta30 = cur.v - back.v;
      const dSign = (delta30 >= 0 ? '+' : '−') + '$' + Math.abs(delta30).toFixed(2);
      const dDays = Math.max(1, Math.round((cur.t - back.t) / 86400000));
      const fmtD = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      html += `<div style="background:var(--bg2);border-radius:8px;padding:10px 8px 6px">
        <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" preserveAspectRatio="none" role="img" aria-label="Collection value trend">
          <polyline points="${pts('p')}" fill="none" stroke="var(--t3)" stroke-width="1.5" stroke-linejoin="round" opacity="0.7"/>
          <polyline points="${pts('v')}" fill="none" stroke="var(--gold)" stroke-width="2" stroke-linejoin="round"/>
        </svg>
        <div style="display:flex;justify-content:space-between;font-size:var(--fs-badge);color:var(--t3);padding:4px 2px 2px">
          <span>${fmtD(t0)}</span>
          <span><span style="color:var(--gold)">━ value</span> · <span>━ paid</span></span>
          <span>${fmtD(t1)}</span>
        </div>
      </div>
      <div style="font-size:11px;color:var(--t3);margin-top:6px">${(() => { const vs = hist.map(h => h.v); return `Tracking since ${fmtD(hist[0].t)} · high $${Math.max(...vs).toFixed(0)} · low $${Math.min(...vs).toFixed(0)} · ${cur.o} figures`; })()}</div>`;
      sections.push(['worth', 'Worth over time', `<span style="color:${delta30 >= 0 ? 'var(--gn)' : 'var(--rd)'}">${dSign}</span> · ${dDays}d`, html]);
      html = '';
    } else if (hist.length === 1) {
      sections.push(['worth', 'Worth over time', 'started', `<div style="font-size:11px;color:var(--t3);margin:2px 0 4px">📈 Daily worth tracking started ${new Date(hist[0].t).toLocaleDateString()} — the trend chart appears after the next snapshot.</div>`]);
    }
  }

  // Per-line breakdown
  const lineStats = getLineStats();
  const ordered = [...S.lineOrder].map(id => lineStats.find(l => l.id === id)).filter(Boolean)
    .concat(lineStats.filter(l => !S.lineOrder.includes(l.id)));
  // v7.92: rows open their line; lines with nothing owned fold into one
  // "Not started" group instead of a wall of 0% bars.
  const visibleLines = ordered.filter(l => !isLineFullyHidden(l.id) && l.total > 0);
  const notStarted = visibleLines.filter(l => !l.owned);
  visibleLines.filter(l => l.owned).forEach(l => {
    html += `<button data-action="go-to-line" data-line-id="${esc(l.id)}" aria-label="${esc(l.name)}: ${l.owned} of ${l.total} owned. Open line" style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid color-mix(in srgb, var(--bd) 30%, transparent);width:100%;border:0;background:none;text-align:left;cursor:pointer;color:inherit;font:inherit">
      <div style="flex:1;min-width:0">
        <div style="font-size:13px;font-weight:600;color:var(--t1);margin-bottom:4px">${esc(l.name)}</div>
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
    html += `<button class="wave-row-head" data-action="toggle-wave-expand" data-wave-id="bl_notstarted" style="width:100%;display:flex;align-items:center;gap:8px;padding:8px 2px;border:0;background:none;text-align:left;cursor:pointer;color:var(--t2);font-size:12px;font-weight:600"><span style="flex:1">Not started (${notStarted.length})</span><span class="wave-caret" id="bl_notstarted_caret">${icon(ICO.chevR, 14)}</span></button><div id="bl_notstarted" style="display:none">` + notStarted.map(l => `<button class="wave-missing-chip" data-action="go-to-line" data-line-id="${esc(l.id)}">${esc(l.name)} · ${l.total}</button>`).join('') + `</div>`;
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
        html += `<button class="wave-row-head" data-action="toggle-wave-expand" data-wave-id="${gid}" style="width:100%;display:flex;align-items:center;gap:8px;padding:10px 2px;border:0;background:none;text-align:left;cursor:pointer;color:var(--t1);font-size:13px;font-weight:700">
          <span style="flex:1">${esc(ln(g.line))}</span>
          <span style="font-size:11px;font-weight:400;color:var(--t3)">${g.waves.length} in progress</span>
          <span class="wave-caret" id="${gid}_caret" style="${gi === 0 ? 'transform:rotate(90deg)' : ''}">${icon(ICO.chevR, 14)}</span>
        </button>
        <div id="${gid}" style="display:${gi === 0 ? 'block' : 'none'};padding-left:6px">`;
      g.waves.forEach(a => {
        const pctW = Math.round(a.owned / a.total * 100);
        const missing = a.total - a.owned;
        // v7.89: series in the id too — two series can share a wave number.
        const wid = `wave_${esc(a.line)}_${esc(a.series)}_${esc(a.wave)}`.replace(/[^\w]/g, '');
        // Missing-figure chips, name-sorted; each deep-links to the figure.
        const missList = _withDisambig(a.missing
          .slice()
          .sort((x, y) => x.name.localeCompare(y.name)))
          .map(m => `<button class="wave-missing-chip" data-action="open-fig" data-fig-id="${esc(m.id)}" title="${esc(m.name)}">${esc(m.name)}</button>`)
          .join('');
        html += `<div class="wave-row">
          <button class="wave-row-head" data-action="toggle-wave-expand" data-wave-id="${wid}">
            <div style="flex:1;min-width:0">
              <div style="font-size:12px;font-weight:600;color:var(--t1);margin-bottom:4px">${esc(ln(a.line))}${a.seriesLabel ? ' · ' + esc(a.seriesLabel) : ''} · Wave ${esc(a.wave)}</div>
              <div style="height:3px;background:var(--bd);border-radius:2px;overflow:hidden">
                <div style="height:100%;width:${pctW}%;background:var(--acc);border-radius:2px"></div>
              </div>
            </div>
            <div style="text-align:right;flex-shrink:0;display:flex;align-items:center;gap:8px">
              <div>
                <div style="font-size:12px;font-weight:700;color:var(--gold)">${a.owned}/${a.total}</div>
                <div style="font-size:var(--fs-xs);color:var(--t3)">${missing} to go</div>
              </div>
              <span class="wave-caret" id="${wid}_caret" style="color:var(--t3);transition:transform 0.2s">${icon(ICO.chevR, 14)}</span>
            </div>
          </button>
          <div class="wave-missing" id="${wid}" style="display:none">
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
    const out = {};
    const events = getEvents();
    // Build a fallback map: figId → first 'to:owned' event timestamp.
    const evFallback = {};
    for (const ev of events) {
      if (ev.to !== 'owned') continue;
      if (!evFallback[ev.id]) evFallback[ev.id] = ev.t;
    }
    for (const id in S.coll) {
      const c = S.coll[id];
      if (!c || (c.status !== 'owned' && c.status !== 'for-sale') || !isMigrated(c) || !c.copies) continue;   // v8.54: For Sale too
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
        if (!key) continue;   // no usable date — skip silently
        const paid = parseFloat(cp.paid) || 0;
        if (!out[key]) out[key] = { count: 0, spend: 0, items: [] };
        out[key].count += 1;
        out[key].items.push({ id, paid, acquired: cp.acquired || '' });   // v7.90: for Spend by Year drill-down
        if (paid > 0) out[key].spend += paid;
      }
    }
    return out;
  }
  const buckets = _bucketsByYM();
  const monthKeys = Object.keys(buckets);
  if (monthKeys.length >= 2) {
    // Build the last 12 months including any months with zero activity
    // (so the chart doesn't visually compress gaps and lie about pacing).
    const now = new Date();
    const months = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      const label = d.toLocaleString(undefined, { month: 'short' });
      months.push({ key, label, count: buckets[key]?.count || 0, year: d.getFullYear(), items: buckets[key]?.items || [] });
    }
    const max = Math.max(1, ...months.map(m => m.count));
    const totalAdded = months.reduce((s, m) => s + m.count, 0);
    html += `<div style="display:flex;align-items:flex-end;gap:3px;height:80px;padding:8px 0 4px;background:var(--bg2);border-radius:8px;padding:10px 8px 8px">
      ${months.map(m => {
        const h = m.count ? Math.max(4, (m.count / max) * 60) : 2;
        const isCurrent = m.key === months[months.length - 1].key;
        return `<div ${m.count ? `role="button" tabindex="0" data-action="toggle-wave-expand" data-wave-id="act_${m.key}" aria-label="${m.label} ${m.year}: ${m.count} added. Show figures"` : ''} style="flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;align-items:center;gap:4px;${m.count ? 'cursor:pointer' : ''}" title="${m.label} ${m.year}: ${m.count} added">
          <div style="width:100%;height:${h}px;background:${m.count ? (isCurrent ? 'var(--acc)' : 'var(--gold)') : 'var(--bd)'};border-radius:2px;transition:height 0.3s"></div>
          <div style="font-size:var(--fs-badge);color:var(--t3);font-weight:600">${m.label[0]}</div>
        </div>`;
      }).join('')}
    </div>`;
    // v7.92: per-month panels — "136 added" can now be opened.
    // v7.93: the bars above carry role="button", which picks up the global
    // 44x44 touch-target rule (vault.css, WCAG 2.5.8 block). Twelve 44px bars
    // overflowed the sheet and scrolled the whole Stats screen sideways, and
    // the min-height misaligned the month letters. Each bar overrides it
    // inline (min-width/min-height:0); at ~26px wide they still clear the
    // 24px WCAG minimum.
    const nm = id => (figById(id) || {}).name || id;   // v8.25 (#80)
    html += months.filter(m => m.count).map(m => `<div id="act_${m.key}" style="display:none;padding:8px 0 4px">
      <div style="font-size:11px;color:var(--t3);margin-bottom:4px">${m.label} ${m.year} — ${m.count} added</div>
      ${m.items.map(it => `<button class="wave-missing-chip" data-action="open-fig" data-fig-id="${esc(it.id)}">${esc(nm(it.id))}</button>`).join('')}</div>`).join('');
    sections.push(['activity', 'Activity', `${totalAdded} added in 12 months`, html]);
    html = '';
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
        <button class="wave-row-head" data-action="toggle-wave-expand" data-wave-id="${wid}" style="display:flex;align-items:center;gap:10px;padding:6px 0;width:100%;text-align:left;border:0;background:none;cursor:pointer" aria-label="${y}: $${v.toFixed(0)} spent. Show figures">
          <div style="font-size:12px;color:var(--t2);font-weight:600;width:40px;flex-shrink:0${future ? ';color:var(--rd)' : ''}">${y}</div>
          <div style="flex:1;height:6px;background:var(--bd);border-radius:3px;overflow:hidden">
            <div style="height:100%;width:${pct}%;background:var(--gold);border-radius:3px"></div>
          </div>
          <div style="font-size:12px;color:var(--gold);font-weight:700;width:70px;text-align:right;flex-shrink:0">$${v.toFixed(0)}</div>
          <span class="wave-caret" id="${wid}_caret">${icon(ICO.chevR, 14)}</span>
        </button>
        ${future ? `<div style="font-size:11px;color:var(--rd);margin:-2px 0 6px">Future date — probably a typo. Tap the year to find it.</div>` : ''}
        <div id="${wid}" style="display:none;padding:4px 0 10px">
          ${items.map(it => `<button class="wave-missing-chip" data-action="open-fig" data-fig-id="${esc(it.id)}">${esc(nameOf(it.id))}${it.acquired ? ' · ' + esc(it.acquired) : ''}${it.paid ? ' · $' + it.paid.toFixed(0) : ''}</button>`).join('')}
        </div>
      </div>`;
    }
    sections.push(['spend', 'Spend by year', yearSpend[thisYear] > 0 ? `$${yearSpend[thisYear].toFixed(0)} in ${thisYear}` : `${years.length} year${years.length === 1 ? '' : 's'}`, html]);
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
      const v = getVendorOf(c);
      if (!v) continue;
      const key = v.toLowerCase();
      const row = shops.get(key) || { name: v, ord: 0, got: 0, paid: 0, items: [] };
      const onOrder = c.status === 'ordered';
      onOrder ? row.ord++ : row.got++;
      const p = parseFloat(onOrder ? c.orderedPaid : ((isMigrated(c) && c.copies?.[0]?.paid) || c.orderedPaid));
      if (Number.isFinite(p)) row.paid += p;
      row.items.push({ id: f.id, name: f.name, onOrder, p: Number.isFinite(p) ? p : null });
      shops.set(key, row);
    }
    const rows = [...shops.values()].sort((a, b) => (b.ord + b.got) - (a.ord + a.got) || a.name.localeCompare(b.name));
    if (rows.length) {
      rows.forEach((r, i) => {
        const wid = 'shop_' + i;
        const bits = [];
        if (r.ord) bits.push(`${r.ord} on order`);
        if (r.got) bits.push(`${r.got} received`);
        const items = r.items.slice().sort((a, b) => (b.onOrder - a.onOrder) || a.name.localeCompare(b.name));
        html += `<div class="wave-row">
          <button class="wave-row-head" data-action="toggle-wave-expand" data-wave-id="${wid}" style="display:flex;align-items:center;gap:10px;padding:7px 0;width:100%;text-align:left;border:0;background:none;cursor:pointer" aria-label="${esc(r.name)}: ${bits.join(', ')}. Show figures">
            <div style="flex:1;min-width:0">
              <div style="font-size:13px;font-weight:700;color:var(--t1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.name)}</div>
              <div style="font-size:11px;color:var(--t3)">${bits.join(' · ')}</div>
            </div>
            ${r.paid > 0 ? `<div style="font-size:12px;color:var(--gold);font-weight:700;flex-shrink:0">$${r.paid.toFixed(0)}</div>` : ''}
            <span class="wave-caret" id="${wid}_caret">${icon(ICO.chevR, 14)}</span>
          </button>
          <div id="${wid}" style="display:none;padding:4px 0 10px">
            ${items.map(it => `<button class="wave-missing-chip" data-action="open-fig" data-fig-id="${esc(it.id)}">${esc(it.name)}${it.onOrder ? ' · on order' : ''}${it.p != null ? ' · $' + it.p.toFixed(0) : ''}</button>`).join('')}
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

  return moneyHtml + `<div class="stats-secs">${sections.map(a => _statsSec(...a)).join('')}</div>`;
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
export function renderSoldSheet() {
  const log = getSoldLog();
  if (!log.length) {
    return `<div class="empty-state">
      <div class="title">No sales yet</div>
      <div class="text-sm">When you sell a copy, open the figure and tap <strong>Mark sold</strong> on that copy. It moves here with its price, so Stats can show what you've made.</div>
    </div>`;
  }
  const sign = n => (n >= 0 ? '+' : '−') + '$' + Math.abs(n).toFixed(2);
  let gross = 0, profit = 0, withPaid = 0;
  for (const x of log) {
    gross += Number(x.price) || 0;
    if (Number.isFinite(x.paid)) { profit += (Number(x.price) || 0) - x.paid; withPaid++; }
  }
  const today = _localYMD(Date.now());
  const rows = log.map((sale, idx) => ({ sale, idx }))
    .sort((a, b) => String(b.sale.date || '').localeCompare(String(a.sale.date || '')));
  // v8.13: shared classes (vault.css "Sold sheet") instead of inline styles.
  const gainCls = n => n >= 0 ? 'gain-pos' : 'gain-neg';
  let html = `<div class="sheet-summary">
    <strong>${log.length}</strong> sold · $${gross.toFixed(2)} gross${withPaid ? ` · <span class="${gainCls(profit)}">${sign(profit)} realized</span>` : ''}
    <div class="sheet-summary-sub">Edit a price or date in place — changes save as you go.</div>
  </div>`;
  for (const { sale, idx } of rows) {
    const f = figById(sale.figId);
    const name = sale.name || f?.name || 'Unknown figure';
    const price = Number(sale.price) || 0;
    const paid = Number.isFinite(sale.paid) ? sale.paid : null;
    const gain = paid == null ? null : price - paid;
    const meta = [ln(sale.line || f?.line || ''), sale.variant || ''].filter(Boolean).map(esc).join(' · ');
    html += `<div class="sold-row">
      ${f ? `<button class="sold-name" data-action="open-fig" data-fig-id="${esc(sale.figId)}">${esc(name)}${icon(ICO.chevR, 14)}</button>`
           : `<div class="sold-name">${esc(name)}</div>`}
      <div class="sold-meta">${meta}${meta && paid != null ? ' · ' : ''}${paid != null ? `paid $${paid.toFixed(2)} · <span class="${gainCls(gain)}">${sign(gain)}</span>` : ''}</div>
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
