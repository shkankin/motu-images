// ════════════════════════════════════════════════════════════════════
// MOTU Vault — pricing.js (v6.64)
// ────────────────────────────────────────────────────────────────────
// Client-side market-value layer. Talks to a configurable backend that
// returns recent-sold averages per figure. The backend is intentionally
// abstracted: it can be a Cloudflare Worker hitting eBay's APIs, a
// PriceCharting proxy, a community-curated static JSON file in the
// figures repo, or anything else that returns the documented JSON shape.
//
// Wire format the backend MUST return for GET <base>/pricing/<figId>:
//   {
//     "figId": "he-man-1234",
//     "sealed":  { "avg": 84.20, "median": 79.99, "n": 12, "low": 60, "high": 110,
//                  "confidence": "high"|"medium"|"low", "samples": [80, 90, ...] } | null,
//     "loose":   { ... same shape ... } | null,
//     "asof":    "2026-05-01T12:00:00Z",
//     "source":  "community" | "ebay-sold" | "ebay-active" | "unavailable" | string,
//     "currency": "USD",
//     "note":    "30-day window" (optional)
//   }
// v6.56: buckets now carry a `confidence` flag instead of being nulled
// for low sample size. The client renders the value with a "Low sample"
// badge so users can see the data exists but treat it as an estimate.
//
// Storage:
//   localStorage motu-pricing-backend = { url: string, apiKey?: string }
//   idb-store   motu-pricing-cache   = { [figId]: { data, fetchedAt } }   (v7.44: was localStorage)
//
// The cache is honored for CACHE_TTL after which a background refresh
// runs on next access. Stale-while-revalidate so users never wait.
// ════════════════════════════════════════════════════════════════════

import { S, store, esc, SEALED_CONDITIONS } from './state.js';
import { bigGet, bigSet, idbAvailable, isHydrated } from './idb-store.js';

const BACKEND_KEY = 'motu-pricing-backend';
const CACHE_KEY   = 'motu-pricing-cache';
const CACHE_TTL   = 24 * 60 * 60 * 1000;        // 24h
const STALE_TTL   = 7  * 24 * 60 * 60 * 1000;   // 7d — beyond this, treat as expired
// v8.09: eBay SOLD prices (backend v6.106+) take ~20 s to look up, longer than
// a request may wait. The backend answers with asking prices plus pending:true
// while the lookup runs; such an answer is only "fresh" for 40 s and the app
// asks again by itself after 45 s (up to 4 times) so the sold price replaces it.
const PENDING_TTL   = 15 * 1000;
// v8.11: re-ask sooner — at a show you're waiting on this number.
const PENDING_RETRY = [20, 15, 15, 20, 30].map(s => s * 1000);
const _pendingTries = new Map();   // figId → retries scheduled this session
const MIN_SAMPLES = 1;                           // v6.56: keep low-sample, flag confidence
const REQUEST_TIMEOUT = 8000;                    // 8s — backend SLO

let _cache = null;
let _backend = null;
let _persistWarned = false;
const _inflight = new Map();   // figId → Promise to dedupe concurrent calls

// v7.44: the price cache and history now live in the IndexedDB-backed
// big-value store (idb-store.js) instead of raw localStorage — the same
// engine the collection itself uses. ROOT CAUSE of "I bulk-fetched every
// price and it was all gone hours later": _saveCache() wrote the ENTIRE
// cache as one localStorage blob via store.set(), which catches
// QuotaExceededError and returns false — a return value nothing checked.
// On a large collection sharing localStorage's ~5MB with the collection
// journal, photo labels, etc., the write silently failed; the in-memory
// copy kept working for the rest of the session (so everything LOOKED
// fine), and the next launch loaded whatever stale/empty blob was last
// successfully written. bigSet() keeps a synchronous in-memory mirror,
// persists to IndexedDB (quota measured in hundreds of MB) in the
// background, and falls back to localStorage only when IDB is
// unavailable. Both keys are in app.js's idbHydrate() list, whose native
// migration copies any legacy localStorage value into IDB at boot and —
// only after a CONFIRMED IDB write — removes the localStorage copy,
// which also frees that quota for everything still living there.
function _loadCache() {
  if (_cache) return _cache;
  const data = bigGet(CACHE_KEY) || {};
  // Memoize only after IDB hydration: a read that races boot would see
  // the pre-migration localStorage fallback (or nothing), and caching
  // that would let a later _saveCache() overwrite the real persisted
  // cache with fetch-only contents.
  if (isHydrated()) _cache = data;
  return data;
}
// v8.25 (review #65): every fetched price used to write the WHOLE cache (and
// the whole price history) to IndexedDB at once — a bulk "Fetch prices" or
// Offline Images run made hundreds of ever-larger copies on the main thread.
// Writes are now coalesced: one save at most every 1.5 s, and pending saves
// are flushed when the app is hidden or closed.
const _priceDirty = new Set();
let _priceTimer = null;
function _schedulePriceSave(key) {
  _priceDirty.add(key);
  if (!_priceTimer) _priceTimer = setTimeout(_flushPriceSaves, 1500);
}
function _flushPriceSaves() {
  if (_priceTimer) { clearTimeout(_priceTimer); _priceTimer = null; }
  if (_priceDirty.has(CACHE_KEY) && _cache) _saveCacheNow();
  if (_priceDirty.has(HISTORY_KEY) && _history) bigSet(HISTORY_KEY, _history);
  _priceDirty.clear();
}
window.addEventListener('pagehide', _flushPriceSaves);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') _flushPriceSaves(); });
function _saveCache() {
  if (!_cache) return;
  _schedulePriceSave(CACHE_KEY);
}
function _saveCacheNow() {
  if (!_cache) return;
  bigSet(CACHE_KEY, _cache);
  // bigSet's memory mirror always succeeds; the only true persistence
  // failure left is IDB unavailable AND localStorage broken. Say so ONCE,
  // loudly, instead of the old silent data loss.
  if (!idbAvailable() && store.isBroken() && !_persistWarned) {
    _persistWarned = true;
    try { window.toast?.('⚠ Prices fetched but can\'t be saved — storage is full. They\'ll be lost when the app closes.', { large: true }); } catch {}
  }
}
function _loadBackend() {
  if (_backend !== null) return _backend;
  const v = store.get(BACKEND_KEY);
  _backend = (v && typeof v === 'object' && v.url) ? v : null;
  return _backend;
}

// ── Public API ──────────────────────────────────────────────────────

export function isPricingConfigured() { return !!_loadBackend(); }

// v6.88: drop the in-memory backend cache so the next read re-pulls from
// storage. Called after a settings import restores motu-pricing-backend, so
// a restored pricing backend works immediately without a page reload.
export function reloadBackend() { _backend = null; return _loadBackend(); }

export function getPricingBackend() {
  const b = _loadBackend();
  return b ? { url: b.url, hasKey: !!b.apiKey } : null;
}

let _keyWarned = false;   // v8.19: one "key missing or wrong" toast per session
export function configurePricingBackend(url, apiKey) {
  _keyWarned = false;      // a newly saved key gets a fresh chance to warn
  if (!url) {
    store.set(BACKEND_KEY, null);
    localStorage.removeItem(BACKEND_KEY);
    _backend = null;
    return;
  }
  // Validate URL — must be http(s), no embedded credentials, no fragment.
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error('Not a valid URL'); }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('Backend URL must be http(s)');
  if (parsed.username || parsed.password) throw new Error('Embedded credentials not allowed');
  // Strip trailing slash for predictable path-joining
  const cleanUrl = parsed.origin + parsed.pathname.replace(/\/$/, '');
  store.set(BACKEND_KEY, { url: cleanUrl, apiKey: apiKey || undefined });
  _backend = { url: cleanUrl, apiKey: apiKey || undefined };
}

// Synchronous read of cached pricing (no network). Returns the cached
// data if present and not too stale, regardless of TTL — callers decide
// whether to render stale data while a refresh is in flight.
// v7.91: { anyAge } lets DISPLAY callers keep last-known prices. Without it,
// anything fetched more than STALE_TTL (7d) ago returned null, so Stats'
// Collection Value silently lost every price a week after fetching and said
// "No cached prices yet" — reported as "the cached prices do not remain".
// Fetch logic keeps the default (stale = missing), which is what makes a
// fetch refresh old entries.
export function getCachedPricing(figId, { anyAge = false } = {}) {
  const cache = _loadCache();
  const entry = cache[figId];
  if (!entry || !entry.data || _refused(entry.data)) return null;
  const age = Date.now() - (entry.fetchedAt || 0);
  if (age > STALE_TTL && !anyAge) return null;
  const freshFor = entry.pending ? PENDING_TTL : CACHE_TTL;   // v8.09
  // v8.54: a price saved before its listings were kept is re-read once, the
  // next time its figure is opened (the price server answers from its own cache).
  const ask = entry.data.asking;
  const noList = !!(ask && (ask.sealed || ask.loose) && ask.listings === undefined);
  return { data: entry.data, age, fresh: age < freshFor && !noList, stale: age > STALE_TTL };
}

// v7.91: age in ms of a figure's cached price (any age), or null.
export function getPriceAge(figId) {
  const e = _loadCache()[figId];
  return e && e.data && !_refused(e.data) ? Date.now() - (e.fetchedAt || 0) : null;
}
// v8.56: ms since the price server last answered for a figure, price or not.
export function getPriceAskedAge(figId) {
  const e = _loadCache()[figId];
  return e && e.data && !_refused(e.data) ? Date.now() - Math.max(e.askedAt || 0, e.fetchedAt || 0) : null;
}

// v8.56: the server couldn't look (eBay down, too many lookups, no key). Not
// the same as "No market data found", a real answer: eBay has none listed.
function _refused(d) {
  return d?.source === 'unavailable' && !d.pending && !_valueOf(d) && /unavailable|too many|busy|not in the cache/i.test(d.note || '');
}
// v8.56 FIX: opening a figure saved whatever came back, so an empty answer
// erased a good price (the bulk fetch already kept it). Both paths save here:
// an older price stays, with its own date; a refusal is never saved. Returns
// false when there is still nothing saved for the figure.
function _saveAnswer(figId, clean) {
  const cache = _loadCache(), prev = cache[figId], now = Date.now();
  if (!_valueOf(clean) && _valueOf(prev?.data)) cache[figId] = { ...prev, askedAt: now };
  else if (_refused(clean)) {
    if (!prev || _refused(prev.data)) delete cache[figId];
  } else cache[figId] = { data: clean, fetchedAt: now, ...(clean.pending ? { pending: true } : {}) };
  _cache = cache;
  _saveCache();
  return !!cache[figId];
}

// Async fetch + cache. Returns the same shape getCachedPricing returns.
// Background-refreshes if cached data is older than CACHE_TTL but younger
// than STALE_TTL (stale-while-revalidate).
// v8.53: a figure's catalog variants, for the price server (v6.114+) to leave
// out — the extra words of every figure in the same line whose name contains
// this one: Catra → "storm|scratchin sound|scratchin sound clawdeen|shower power".
// Measured on real eBay results: Scratchin' Sound Catras were counted as
// Catra, Battle Armor Skeletors as Skeletor. Generic words never count.
// v8.66 FIX: nor do the brand's words or the figure's own line and subline.
// "Battle Cat and He-Man" left out every Battle Cat with "He-Man" in the title.
const _VAR_STOP = new Set(['and', 'with', 'the', 'for', 'original', 'vintage', 'variant', 'version', 'loose', 'figure', 'action',
  'mattel', 'motu', 'masters', 'universe', 'toy', 'edition', 'new', 'reissue', 'repaint', 'man', 'she', 'princess', 'power', 'heman', 'shera']);
let _varFigs = null, _varMemo = new Map();
function _variantParam(figId) {
  const figs = Array.isArray(S.figs) ? S.figs : [];
  if (_varFigs !== figs) { _varFigs = figs; _varMemo = new Map(); }
  if (_varMemo.has(figId)) return _varMemo.get(figId);
  const norm = t => ' ' + String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  const f = figs.find(x => x.id === figId);
  const me = f ? norm(f.name) : ' ';
  const own = new Set(f ? norm(`${EBAY_LINE[f.line] || ''} ${f.group || ''} ${ebaySubline(f)}`).split(' ') : []);
  const groups = new Set();
  if (me.trim()) {
    for (const g of figs) {
      if (g === f || g.line !== f.line || !g.name) continue;
      const n = norm(g.name);
      if (!n.includes(me)) continue;
      const ws = n.replace(me, ' ').trim().split(' ').filter(w => w.length >= 3 && w.length <= 24 && !_VAR_STOP.has(w) && !own.has(w)).slice(0, 6);
      if (ws.length) groups.add(ws.join(' '));
    }
  }
  const out = [...groups].slice(0, 20).join('|');
  _varMemo.set(figId, out);
  return out;
}

export async function fetchPricing(figId, opts = {}) {
  if (!figId) return null;
  const force = !!opts.force;
  const backend = _loadBackend();
  if (!backend) return null;

  const cached = getCachedPricing(figId);
  if (cached && cached.fresh && !force && !opts.sold) return cached;

  // Dedupe concurrent calls for the same figId
  if (_inflight.has(figId)) return _inflight.get(figId);

  const p = (async () => {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), REQUEST_TIMEOUT);
      const headers = { 'Accept': 'application/json' };
      if (backend.apiKey) headers['Authorization'] = 'Bearer ' + backend.apiKey;
      // Path encoding — figId can contain hyphens but never slashes; still safer to encodeURIComponent.
      // Pass fig metadata as query params so the worker can build a precise eBay search query.
      const urlObj = new URL(backend.url + '/pricing/' + encodeURIComponent(figId));
      if (opts.line) urlObj.searchParams.set('line', opts.line);
      if (opts.wave) urlObj.searchParams.set('wave', opts.wave);
      if (opts.year) urlObj.searchParams.set('year', String(opts.year));
      // v8.53: the figure's catalog variants, so their listings aren't counted (worker v6.114+).
      const vx = _variantParam(figId);
      if (vx) urlObj.searchParams.set('x', vx);
      const fig = (S.figs || []).find(x => x.id === figId);
      const sub = ebaySubline(fig);   // v8.65: worker v6.116+
      if (sub) urlObj.searchParams.set('g', sub);
      const nm = _ebayName(fig);   // v8.66: worker v6.117+
      if (nm) urlObj.searchParams.set('n', nm);
      // v6.59: force=true also bypasses the WORKER's KV cache, not just the
      // client cache. Without this the refresh button just re-reads the same
      // cached eBay result the worker stored 24h ago.
      if (force) urlObj.searchParams.set('fresh', '1');
      // v8.11: the "Check sold" button. Only this starts a paid sold lookup
      // (backend v6.108+); every other fetch just reads saved sold results.
      if (opts.sold) urlObj.searchParams.set('sold', '1');
      const url = urlObj.toString();
      const res = await fetch(url, { headers, signal: ctl.signal });
      clearTimeout(timer);
      // v8.19: worker v6.111 answers 401 when its APP_KEY is set and the key
      // saved in the Pricing Backend sheet is missing or different. Without
      // this the tap just did nothing. Said once per session.
      if (res.status === 401 && !_keyWarned) {
        _keyWarned = true;
        try { window.toast?.('⚠ Pricing key missing or wrong — check Menu → Market values', { duration: 6000 }); } catch {}
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (!data || typeof data !== 'object') throw new Error('Invalid response');
      // Light validation — drop obviously bad data so the renderer doesn't
      // need defensive checks.
      const clean = _sanitize(data);
      const cache = _loadCache();
      // v8.11: a "Check sold" that couldn't get sold prices (daily limit, no
      // sales) must not replace a sold price saved earlier with asking prices.
      const prev = cache[figId];
      if (opts.sold && clean.source !== 'ebay-sold' && !clean.pending && prev?.data?.source === 'ebay-sold') {
        return { data: prev.data, age: Date.now() - (prev.fetchedAt || 0), fresh: true, soldUnavailable: clean.soldUnavailable };
      }
      const saved = _saveAnswer(figId, clean);
      if (clean.pending) _schedulePendingRetry(figId, opts);
      else {
        _pendingTries.delete(figId);
        _recordHistory(figId, clean, opts.line);  // v6.69: sparkline history (sold/asking only, not placeholders)
      }
      if (!saved) return null;
      if (_valueOf(clean)) return { data: clean, age: 0, fresh: true, soldUnavailable: clean.soldUnavailable };
      return { ...(getCachedPricing(figId, { anyAge: true }) || { data: clean, age: 0 }), fresh: true, soldUnavailable: clean.soldUnavailable, pending: clean.pending, failed: _refused(clean) };
    } catch (e) {
      // Network/timeout/parse failure — return stale data if we have any,
      // otherwise null. Don't poison the cache.
      return cached ? { ...cached, failed: true } : null;
    } finally {
      _inflight.delete(figId);
    }
  })();
  _inflight.set(figId, p);
  return p;
}

// v8.42: the Stats "Fetch prices" button. It used to call fetchPricing once
// per figure — up to 150 GETs a tap — and every keyed GET also put the figure
// on the worker's hourly watched-sales list: ~2 KV writes a figure, ~300 a
// tap, against the free plan's 1,000 a day (the "50% of KV" emails). The
// worker's POST /pricing/bulk (BULK_LIVE_MAX = 14 live lookups a request)
// answers the same shape without the watch-list write, so figures go up in
// chunks of 14 (v8.65; was 20), one chunk per line (the worker keys its cache by line).
// v8.48: returns { got, failed } — got = figures that came back with a real
// price (placeholders and empty answers don't count), failed = figures whose
// chunk got no answer (timeout, network, HTTP error). Going offline mid-run
// throws, with err.got set to the count so far. onProgress(done).
const BULK_CHUNK = 14;
const BULK_TIMEOUT = 30000;
export async function fetchPricingBulk(figs, onProgress) {
  const backend = _loadBackend();
  if (!backend || !figs?.length) return { got: 0, failed: 0 };
  const byLine = new Map();
  for (const f of figs) {
    const k = f.line || '';
    if (!byLine.has(k)) byLine.set(k, []);
    byLine.get(k).push(f);
  }
  const chunks = [];
  for (const [line, list] of byLine) {
    for (let i = 0; i < list.length; i += BULK_CHUNK) chunks.push({ line, figs: list.slice(i, i + BULK_CHUNK) });
  }
  let done = 0, got = 0, failed = 0;
  for (const ch of chunks) {
    if (!navigator.onLine) throw Object.assign(new Error('offline'), { got });
    const headers = { 'Accept': 'application/json', 'Content-Type': 'application/json' };
    if (backend.apiKey) headers['Authorization'] = 'Bearer ' + backend.apiKey;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), BULK_TIMEOUT);
    let results = [], answered = false;
    try {
      const res = await fetch(backend.url + '/pricing/bulk', {
        method: 'POST', headers, signal: ctl.signal,
        body: JSON.stringify({ figIds: ch.figs.map(f => f.id), meta: { line: ch.line || undefined },
          x: Object.fromEntries(ch.figs.map(f => [f.id, _variantParam(f.id)]).filter(([, v]) => v)),   // v8.53
          g: Object.fromEntries(ch.figs.map(f => [f.id, ebaySubline(f)]).filter(([, v]) => v)),   // v8.65
          n: Object.fromEntries(ch.figs.map(f => [f.id, _ebayName(f)]).filter(([, v]) => v)) }),   // v8.66
      });
      if (res.status === 401 && !_keyWarned) {
        _keyWarned = true;
        try { window.toast?.('⚠ Pricing key missing or wrong — check Menu → Market values', { duration: 6000 }); } catch {}
      }
      if (res.ok) {
        const body = await res.json();
        if (Array.isArray(body?.results)) { results = body.results; answered = true; }
      }
    } catch { /* timeout / network — this chunk is skipped, the next tap retries it */ }
    finally { clearTimeout(timer); }
    if (!answered) failed += ch.figs.length;   // v8.48: reported, not silently skipped
    if (results.length) {
      const lineOf = new Map(ch.figs.map(f => [f.id, f.line]));
      for (const r of results) {
        if (!r || typeof r !== 'object' || !lineOf.has(r.figId) || r.source === 'error') continue;
        const clean = _sanitize(r);
        // v8.48 (review), v8.56: what an empty answer does is in _saveAnswer.
        if (_refused(clean)) failed++;
        _saveAnswer(r.figId, clean);
        if (clean.pending) _schedulePendingRetry(r.figId, { line: lineOf.get(r.figId) });   // v8.48: re-ask like fetchPricing does
        else {
          _pendingTries.delete(r.figId);
          _recordHistory(r.figId, clean, lineOf.get(r.figId));
        }
        if (_valueOf(clean)) got++;   // v8.48: a real price, not an empty asking/sold object
      }
    }
    done += ch.figs.length;
    try { onProgress?.(done); } catch {}
  }
  return { got, failed };
}

// v8.09: one quiet re-ask while a sold lookup is running; redraws the price line.
function _schedulePendingRetry(figId, opts) {
  const n = _pendingTries.get(figId) || 0;
  if (n >= PENDING_RETRY.length) return;
  _pendingTries.set(figId, n + 1);
  setTimeout(() => {
    fetchPricing(figId, { line: opts.line, wave: opts.wave, year: opts.year, sold: !!opts.sold }).then(r => {
      if (typeof window.rerenderMVBlock === 'function') window.rerenderMVBlock(figId);
      if (typeof window.rerenderMarketLine === 'function') window.rerenderMarketLine(figId);
      if (r?.data?.source === 'ebay-sold' && S.activeFig?.id === figId && typeof window.toast === 'function') {
        window.toast('✓ eBay sold prices are in');
      }
    });
  }, PENDING_RETRY[n]);
}

// v8.09: is this figure's cached price a placeholder while sold prices load?
export function isPricePending(figId) {
  return !!_loadCache()[figId]?.pending;
}

// v8.09: 'sold' when the cached price is from eBay sold listings, 'asking'
// for active listings (or anything else), null when nothing is cached.
export function getCachedPriceKind(fig) {
  const cached = fig && fig.id ? getCachedPricing(fig.id, { anyAge: true }) : null;
  if (!cached || !cached.data) return null;
  return _soldOf(cached.data) ? 'sold' : 'asking';
}

// v8.18: which prices a cached answer holds. Backend v6.110+ sends `sold`
// (sales it watched end + Apify sold lookups, merged) and `asking` (current
// Buy It Now) side by side; older answers only have the top-level pair,
// labelled by `source`. Sold and asking are never averaged together — they
// measure different things, and the gap between them is the useful part.
function _soldOf(d) {
  if (d?.sold && (d.sold.sealed || d.sold.loose)) return d.sold;
  if (d?.source === 'ebay-sold' && (d.sealed || d.loose)) return d;
  return null;
}
function _askingOf(d) {
  if (d?.asking && (d.asking.sealed || d.asking.loose)) return d.asking;
  if (d && d.source !== 'ebay-sold' && (d.sealed || d.loose)) return d;
  return null;
}
// A figure's value: what it sells for when known, else what it's listed at.
function _valueOf(d) { return _soldOf(d) || _askingOf(d); }
const _mid = b => { const p = b && (Number.isFinite(b.median) ? b.median : b.avg); return Number.isFinite(p) && p > 0 ? p : null; };
const _isPriced = f => !!f?.id && isPricingConfigured() && f.source !== 'custom-local' && !String(f.source || '').startsWith('pack:');
// v8.67: which eBay price a copy goes by. No condition set, no answer.
const _kindOf = cond => !cond ? '' : SEALED_CONDITIONS.has(cond) ? 'sealed' : 'loose';
// About what a copy in this condition goes for: a number, 'loading', or null.
export function copyWorth(f, cond) {
  const k = _kindOf(cond);
  if (!k || !_isPriced(f)) return null;
  const d = getCachedPricing(f.id, { anyAge: true })?.data;
  if (!d) return _mkFailed.has(f.id) ? null : 'loading';
  return _mid(_soldOf(d)?.[k]) ?? _mid(_askingOf(d)?.[k]);
}

// v8.11: the figure screen's eBay line, for every figure (not only For Sale) —
// sealed and loose side by side, for buying and trading at shows. It fills in
// by itself from free data (asking prices, or a sold price already looked up);
// a paid sold lookup only ever starts from its "Check sold" button.
const _soldInflight = new Set();
// v8.13: figures whose price lookup failed this session (no signal, timeout).
// Without this the line said "Loading eBay prices…" forever: the figure was
// marked fetched and never asked again.
const _mkFailed = new Set();
function _ageText(iso) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  const d = Math.floor((Date.now() - t) / 86400000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
}
// v8.60: a small card under the status buttons (was a line under the name, the
// v8.12 pick). Prices arriving used to push the buttons down as you tapped.
const fmt = n => '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });   // v8.60: $1,240.95
const _ICO_REFRESH = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.6-6.4M21 4v5h-5"/></svg>';
export function renderMarketLine(f) {
  if (!_isPriced(f)) return '';
  const cached = getCachedPricing(f.id, { anyAge: true });
  const meta = { line: f.line, wave: f.wave, year: f.year };
  if ((!cached || !cached.fresh) && !_fetched.has(f.id) && !_inflight.has(f.id)) {
    _fetched.add(f.id);
    fetchPricing(f.id, meta).then(r => {
      if (r?.data) _mkFailed.delete(f.id); else _mkFailed.add(f.id);
      if (typeof window.rerenderMarketLine === 'function') window.rerenderMarketLine(f.id);
    });
  }
  const d = cached?.data;
  const card = (btn, body, title = 'eBay prices') => `<div class="market-line"><div class="mk-head"><h3 class="mk-title">${title}</h3>${btn}</div>${body}</div>`;
  if (!d && _mkFailed.has(f.id)) {
    return card(`<button class="mk-btn mk-pill" data-action="retry-market-line" data-fig-id="${esc(f.id)}">Retry</button>`,
      `<div class="mk-cap">${navigator.onLine === false ? 'No connection — no saved eBay price for this figure' : 'Couldn’t load eBay prices'}</div>`);
  }
  // v8.18: Sold (what it actually went for) and Asking (what it's listed at
  // now), never one or the other: the gap between them is the useful part.
  // v8.62: on two tabs (owner's pick of Gemini's Option A), so each tile also
  // names the other tab's price. Only one kind of price: no tabs.
  const soldB = d ? _soldOf(d) : null;
  const askB  = d ? _askingOf(d) : null;
  const tabs = !!(soldB && askB);
  const onSold = !!soldB && !(tabs && S._mkAsk === f.id);
  const sales = d?.sold?.sales || [];
  const paidLookup = !!d?.sold?.apifyAsof || d?.source === 'ebay-sold';   // "Check sold" already used
  const pending = _soldInflight.has(f.id) || (isPricePending(f.id) && (cached?.age ?? Infinity) < 3 * 60 * 1000);
  const cnt = b => (b?.sealed?.n || 0) + (b?.loose?.n || 0);
  const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const seg = (t, on) => `<button class="mk-tab${on ? ' on' : ''}" data-action="set-market-tab" data-fig-id="${esc(f.id)}" data-tab="${t}" aria-pressed="${on}">${t === 'sold' ? 'Sold' : 'Asking'}</button>`;
  const head = tabs ? `<div class="mk-tabs" role="group" aria-label="Which eBay prices">${seg('sold', onSold)}${seg('asking', !onSold)}</div>`
    : d && !paidLookup && !pending ? `<button class="mk-btn mk-pill" data-action="check-sold-price" data-fig-id="${esc(f.id)}">Check sold</button>` : '';
  // Looks up sold prices only (15 a day), so the Asking tab doesn't offer it.
  const refresh = pending
    ? `<button class="mk-btn mk-round mk-spin" disabled aria-label="Checking sold prices">${_ICO_REFRESH}</button>`
    : paidLookup && (onSold || !tabs)
      ? `<button class="mk-btn mk-round" data-action="check-sold-price" data-fig-id="${esc(f.id)}" aria-label="Update sold prices" title="Update sold prices">${_ICO_REFRESH}</button>` : '';
  // While it loads, the same tiles with dots: the box keeps its height when
  // the prices come in.
  const now = onSold ? soldB : askB, other = onSold ? askB : soldB;
  const word = onSold ? 'sale' : 'listing';
  const price = b => fmt(Number.isFinite(b.median) ? b.median : b.avg);
  // v8.67: the tile your copy goes by is outlined.
  const own = S.coll[f.id], mine = new Set(own?.status === 'owned' || own?.status === 'for-sale' ? (own.copies || []).map(cp => _kindOf(cp.condition)) : []);
  const tile = ([k, label]) => {
    const b = now?.[k], o = other?.[k], tr = b ? _trend(f.id, onSold ? 's' : 'a', k) : null;
    // v8.27 (review #82): a price from ONE listing stands out — one outlier
    // could otherwise pass for a market value.
    return `<div class="mk-tile${mine.has(k) ? ' mine' : ''}">
      <div class="mk-top"><span class="mk-cond">${label}</span><span class="mk-n${b?.n === 1 ? ' mk-one' : ''}">${b ? pl(b.n, word) : d ? `no ${word}s` : ''}</span></div>
      <div class="mk-pr"><div class="mk-price${b ? '' : ' mk-none'}">${b ? price(b) : d ? '—' : '…'}</div>${tr && longest < 9 ? tr.line : ''}</div>
      ${tr ? tr.text : ''}
      ${tabs ? `<div class="mk-alt">${onSold ? 'Asking' : 'Sold'} <b>${o ? price(o) : '—'}</b></div>` : ''}
    </div>`;
  };
  const cols = [['sealed', 'Sealed'], ['loose', 'Loose']].filter(([k]) => !d || now?.[k] || other?.[k]);
  // --n: the longest price on either tab. The CSS shrinks the numbers to fit it.
  const longest = Math.max(1, ...cols.flatMap(([k]) => [now?.[k], other?.[k]]).filter(Boolean).map(b => price(b).length));
  const tiles = cols.length ? `<div class="mk-tiles${onSold ? ' mk-sold' : ''}" style="--n:${longest}"${d ? '' : ' aria-busy="true"'}>${cols.map(tile).join('')}</div>` : '';
  let foot;
  if (!d) foot = '<span class="mk-cap">Loading…</span>';
  else if (pending) foot = '<span class="mk-cap">Checking eBay sold listings…</span>';
  else {
    const parts = [];
    const nSold = cnt(soldB);
    if (sales.length && (onSold || !soldB)) parts.push(`<button class="mk-link" data-action="open-ebay-sales" data-fig-id="${esc(f.id)}">See ${nSold ? pl(nSold, 'sale') : 'sales'} ›</button>`);
    else if (onSold) parts.push(`<span class="mk-cap">${pl(nSold, 'sale')} in 90 days</span>`);
    // v8.52: which listings the Asking price came from. Worker v6.113+ sends
    // them; until then the link opens the same eBay search the server ran.
    if (askB && !onSold) parts.push(_askListings(d).length
      ? `<button class="mk-link" data-action="open-ebay-listings" data-fig-id="${esc(f.id)}">See ${pl(cnt(askB), 'listing')} ›</button>`
      : _ebayLink(f, '', `${pl(cnt(askB), 'listing')} on eBay`, 'mk-link'));
    if (!cols.length) parts.push('<span class="mk-cap">No eBay listings found. Search:</span>', _ebayLink(f, 'sealed', 'On card', 'mk-link'), _ebayLink(f, 'loose', 'Loose', 'mk-link'));   // v8.65
    if (!soldB && d.sold?.watching) parts.push(`<span class="mk-cap">watching ${d.sold.watching} for sales</span>`);
    // v8.56: an older price can stay on screen when the server has nothing newer, so it's dated.
    const days = Math.floor((cached?.age || 0) / 86400000);
    if (askB && days > 1) parts.push(`<span class="mk-cap mk-when">${days} days ago</span>`);
    foot = parts.join('');
  }
  return card(head, `${tiles}<div class="mk-foot"><div class="mk-links">${foot}</div>${refresh}</div>`,
    tabs || !cols.length || !d ? 'eBay prices' : onSold ? 'eBay sold prices' : 'eBay asking prices');
}

// v8.62: the Sold | Asking tabs. A figure always opens on Sold (openFig clears this).
window.setMarketTab = (figId, tab) => {
  S._mkAsk = tab === 'asking' ? figId : null;
  window.rerenderMarketLine?.(figId);
  document.querySelector('.market-line .mk-tab.on')?.focus({ preventScroll: true });   // the redraw drops keyboard focus
};

// v8.52: the Buy It Now listings behind the Asking price (worker v6.113+).
// Only eBay item links are kept — the sheet links straight to them.
function _askListings(d) {
  const L = d?.asking?.listings;
  if (!Array.isArray(L)) return [];
  return L.filter(l => l && typeof l.t === 'string' && Number.isFinite(Number(l.p)))
    .map(l => ({ t: l.t, p: Number(l.p), b: l.b === 'sealed' || l.b === 'loose' ? l.b : '', u: /^https:\/\/www\.ebay\.com\/itm\/\d{6,20}$/.test(l.u || '') ? l.u : '' }));
}
// v8.65 (owner): eBay searches are "motu <line> <subline> <figure>", with one
// link for carded figures and one for loose. eBay treats "motu" and "Masters of
// the Universe" as the same words (both gave 252 results for 200X Stratos).
// They open in eBay's own order: cheapest first was mostly comics, stickers and
// other figures (10 of the first 60 for Origins Skeletor named Skeletor, against
// about 50 of 60 in eBay's order).
const EBAY_LINE = { original: 'vintage', 'new-adventures': 'new adventures', '200x': '200x', classics: 'classics', origins: 'origins',
  masterverse: 'masterverse', 'kids-core': 'kids core', super7: 'super7', mondo: 'mondo', 'eternia-minis': 'eternia minis',
  chronicles: 'chronicles', 'mighty-masters': 'mighty masters', 'motu-giants': 'giants' };
// Sublines sellers write differently, or never write (''): left out, they'd only hide listings.
const EBAY_SUBLINE = { 'action figures': '', 'vehicles & playsets': '', 'vehicles and playsets': '', creatures: '', packs: '', exclusives: '',
  crossovers: '', 'vintage card back': '', none: '', 'designer & artist collaborations': '', 'fashion & collector dolls': '',
  'heroic warriors': '', 'evil warriors': '', 'evil horde': '', 'great rebellion': '', 'snake men': '', 'evil mutants': '', 'galactic protectors': '',
  'she-ra / princess of power': 'princess of power', 'motu x thundercats': 'thundercats', 'sketchbook series': 'sketchbook',
  'commemorative series': 'commemorative', 'hot wheels & die-cast': 'hot wheels', 'cgi cartoon': 'cgi', ultimate: 'ultimates',
  // v8.91: eBay takes "staction" for a misspelt "station" and hides listings; sellers write the maker's name.
  stactions: 'neca', busts: 'neca' };
const _ebayWords = t => String(t || '').replace(/\(([^)]*)\)/g, ' $1 ').replace(/[^\p{L}\p{N}'.-]+/gu, ' ').replace(/(^|\s)[-'.]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
// v8.66 FIX: the figure's name for the price server, in plain lowercase letters.
// It used to go by the id, and those of figures added by hand end in a random
// code that no listing says ("man at arms mw1iy0kt").
// 89 figures share their name with one of another subline (Origins He-Man and
// the Sketchbook one); theirs comes with the subline, so a listing must say it.
// v8.97 FIX: "(MC Exclusive)" is ours: sellers don't write it, and asking for it hid
// their listings of 26 figures. "Exclusive" stays where another has the same name.
function _saidName(f) {
  const n = String(f?.name || ''), plain = n.replace(/\s*\(MC Exclusive\)/i, '');
  return plain !== n && S.figs.some(g => g.line === f.line && g.name === plain) ? plain + ' exclusive' : plain;
}
function _ebayName(f) {
  const sub = ebaySubline(f), twin = sub && S.figs.some(g => g.line === f.line && g.name === f.name && ebaySubline(g) !== sub);
  return _ebayWords(`${twin ? sub : ''} ${_saidName(f)}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).toLowerCase().replace(/[^a-z0-9 .'-]/g, '').slice(0, 80).trim();
}
export function ebaySubline(f) {
  const g = String(f?.group || '').trim().toLowerCase();
  const t = Object.hasOwn(EBAY_SUBLINE, g) ? EBAY_SUBLINE[g] : _ebayWords(g.replace(/\([^)]*\)/g, ' ')).toLowerCase();
  const said = ' ' + _ebayWords(`${EBAY_LINE[f?.line] || ''} ${f?.name || ''}`).toLowerCase() + ' ';
  return t && !said.includes(' ' + t + ' ') ? t : '';
}
export function ebayQuery(f) {
  const sub = ebaySubline(f);   // v8.91: few NECA sellers also write "200x" (Hordak: 267 listings without it, 15 with)
  return ['motu', sub === 'neca' ? '' : EBAY_LINE[f?.line] || '', sub, _ebayWords(_saidName(f))].filter(Boolean).join(' ');
}
const EBAY_KIND = { sealed: ' (moc,carded,sealed,mib)', loose: ' loose' };
function _ebaySearchUrl(f, kind) {
  return 'https://www.ebay.com/sch/i.html?' + new URLSearchParams({ _nkw: ebayQuery(f) + (EBAY_KIND[kind] || ''), LH_BIN: '1' });
}
const _ebayLink = (f, kind, label, cls) => `<a class="${cls}" href="${esc(_ebaySearchUrl(f, kind))}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`;
window.openEbayListings = (figId) => { S._listingsFig = figId; window.openSheet?.('ebayListings'); };
export function renderEbayListingsSheet() {
  const id = S._listingsFig;
  const f = (S.figs || []).find(x => x.id === id) || (S.activeFig?.id === id ? S.activeFig : null);
  const cached = id ? getCachedPricing(id, { anyAge: true }) : null;
  const d = cached?.data;
  const askB = d ? _askingOf(d) : null;
  if (!f || !askB) return `<div style="padding:24px 8px;text-align:center;color:var(--t3);font-size:13px">No eBay listings saved for this figure.</div>`;
  const L = _askListings(d);
  const pick = b => Number.isFinite(b.median) ? b.median : b.avg;
  const cells = [['Sealed', askB.sealed], ['Loose', askB.loose]].filter(([, x]) => x)
    .map(([k, x]) => `<span>${k} <b>${fmt(pick(x))}</b> <i>(${x.n} listing${x.n === 1 ? '' : 's'})</i></span>`).join('');
  const total = (askB.sealed?.n || 0) + (askB.loose?.n || 0);
  const age = Number.isFinite(cached.age) ? (cached.age < 3600e3 ? 'within the hour' : cached.age < 86400e3 ? `${Math.round(cached.age / 3600e3)} h ago` : `${Math.round(cached.age / 86400e3)} days ago`) : '';
  const rows = L.map(l => {
    const inner = `<div class="es-main"><div class="es-title">${esc(l.t)}</div>
        <div class="es-meta">${[l.b === 'sealed' ? 'Sealed' : l.b === 'loose' ? 'Loose' : '', l.u ? 'Open on eBay ↗' : ''].filter(Boolean).join(' · ')}</div></div>
      <div class="es-price">${fmt(l.p)}</div>`;
    return l.u ? `<a class="es-row es-a" href="${esc(l.u)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : `<div class="es-row">${inner}</div>`;
  }).join('');
  return `<div class="es-head">
      <div class="es-fig">${esc(f.name || '')}</div>
      <div class="es-sum"><span class="es-kind">Asking</span>${cells}</div>
      <div class="es-note">Asking is the middle price of these Buy It Now listings, sealed and loose separately. Cheapest first${total > L.length ? ` — the ${L.length} cheapest of ${total}` : ''}. Prices before shipping, checked ${esc(age)}. Listings that don't say sealed or loose, or that name another line, aren't counted.</div>
    </div>
    <div class="es-list">${rows}</div>
    <div class="es-note es-find">Search eBay for “${esc(ebayQuery(f))}”<div>${_ebayLink(f, 'sealed', 'On card', 'btn btn-sm')}${_ebayLink(f, 'loose', 'Loose', 'btn btn-sm')}</div></div>`;
}

// v8.18: the sales behind the Sold price, newest first (AF411-style list).
window.openEbaySales = (figId) => { S._salesFig = figId; window.openSheet?.('ebaySales'); };
export function renderEbaySalesSheet() {
  const id = S._salesFig;
  const f = (S.figs || []).find(x => x.id === id) || (S.activeFig?.id === id ? S.activeFig : null);
  const d = id ? getCachedPricing(id, { anyAge: true })?.data : null;
  const sales = d?.sold?.sales || [];
  if (!f || !sales.length) return `<div style="padding:24px 8px;text-align:center;color:var(--t3);font-size:13px">No eBay sales recorded for this figure yet.</div>`;
  const soldB = _soldOf(d), askB = _askingOf(d);
  const pick = b => b ? (Number.isFinite(b.median) ? b.median : b.avg) : null;
  const sum = (label, b) => {
    if (!b) return '';
    const cells = [['Sealed', b.sealed], ['Loose', b.loose]].filter(([, x]) => x)
      .map(([k, x]) => `<span>${k} <b>${fmt(pick(x))}</b> <i>(${x.n})</i></span>`).join('');
    return `<div class="es-sum"><span class="es-kind">${label}</span>${cells}</div>`;
  };
  const day = iso => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) : ''; };
  const kind = s => s.ty === 'A' ? 'Auction' : s.ty === 'B' ? 'Buy It Now' : 'Sold search';
  const rows = sales.map(s => `<div class="es-row${s.bo ? ' es-gray' : ''}">
      <div class="es-main"><div class="es-title">${esc(s.t)}</div>
        <div class="es-meta">${[day(s.d), kind(s), s.b === 'sealed' ? 'Sealed' : s.b === 'loose' ? 'Loose' : '', s.days != null ? `${s.days} day${s.days === 1 ? '' : 's'} listed` : '', s.bo ? 'Best Offer — not counted' : ''].filter(Boolean).join(' · ')}</div></div>
      <div class="es-price">${fmt(s.p)}</div>
    </div>`).join('');
  return `<div class="es-head">
      <div class="es-fig">${esc(f.name || '')}</div>
      ${sum('Sold', soldB)}${sum('Asking', askB)}
      <div class="es-note">Sold = median of eBay sales in the last 90 days, shipping included: auctions and Buy It Now listings this app watched end, plus any <b>Check sold</b> lookups. Asking = Buy It Now listings now. Gray rows are Best Offer sales — eBay hides the accepted amount, so they're left out of the price.</div>
    </div>
    <div class="es-list">${rows}</div>
    ${d?.sold?.watching ? `<div class="es-note" style="text-align:center;margin-top:12px">Watching ${d.sold.watching} live listing${d.sold.watching === 1 ? '' : 's'} — new sales are added as they end.</div>` : ''}`;
}

// v8.13: Retry on the figure screen's eBay line after a failed lookup.
window.retryMarketLine = (figId) => {
  _fetched.delete(figId);
  _mkFailed.delete(figId);
  if (typeof window.rerenderMarketLine === 'function') window.rerenderMarketLine(figId);
};

window.checkSoldPrice = async (figId) => {
  const f = (S.activeFig && S.activeFig.id === figId) ? S.activeFig : (S.figs || []).find(x => x.id === figId);
  if (!f || _soldInflight.has(figId)) return;
  if (!navigator.onLine) { window.toast?.('✗ You’re offline — sold prices need a connection'); return; }
  _soldInflight.add(figId);
  window.rerenderMarketLine?.(figId);
  const r = await fetchPricing(figId, { sold: true, force: true, line: f.line, wave: f.wave, year: f.year });
  _soldInflight.delete(figId);
  window.rerenderMarketLine?.(figId);
  const d = r?.data;
  const why = r?.soldUnavailable;
  if (!d || r.failed) window.toast?.('✗ The price server didn’t answer — try again later');
  else if (d.pending || r.pending) window.toast?.('Checking eBay sold listings — about 30 seconds');
  else if (d.source === 'ebay-sold' && !why) window.toast?.('✓ Sold prices are up to date');
  else if (why === 'daily-limit') window.toast?.('⚠ Today’s sold-price lookups are used up — try again tomorrow');
  else if (why === 'no-sales') window.toast?.('⚠ No eBay sales found for this figure in the last 90 days');
  else if (why === 'failed') window.toast?.('✗ The sold lookup failed — try again later');
  else window.toast?.('⚠ Sold prices aren’t set up on this pricing backend');
};

// Drop everything cached. Useful for a Settings "clear pricing cache" button.
export function clearPricingCache() {
  _cache = {};
  bigSet(CACHE_KEY, {});                              // v7.44: IDB-backed
  try { localStorage.removeItem(CACHE_KEY); } catch {} // and any legacy copy
}

// ── Validation / sanitization ───────────────────────────────────────

function _sanitizeBucket(b) {
  if (!b || typeof b !== 'object') return null;
  const avg    = Number.isFinite(+b.avg)    ? +b.avg    : null;
  const median = Number.isFinite(+b.median) ? +b.median : null;
  const n      = Number.isInteger(+b.n) && +b.n >= 0 ? +b.n : 0;
  const low    = Number.isFinite(+b.low)    ? +b.low    : null;
  const high   = Number.isFinite(+b.high)   ? +b.high   : null;
  if (avg == null || n < MIN_SAMPLES) return null;
  // v6.56: preserve confidence flag from backend; default by sample size.
  const confidence = (b.confidence === 'high' || b.confidence === 'medium' || b.confidence === 'low')
    ? b.confidence
    : (n < 5 ? 'low' : n < 15 ? 'medium' : 'high');
  return { avg, median, n, low, high, confidence };
}
function _sanitize(d) {
  return {
    figId:    String(d.figId || ''),
    sealed:   _sanitizeBucket(d.sealed),
    loose:    _sanitizeBucket(d.loose),
    asof:     typeof d.asof === 'string' ? d.asof : null,
    source:   typeof d.source === 'string' ? d.source.slice(0, 40) : 'unknown',
    currency: typeof d.currency === 'string' ? d.currency.slice(0, 8) : 'USD',
    note:     typeof d.note === 'string' ? d.note.slice(0, 200) : null,
    pending:  d.pending === true,   // v8.09
    soldUnavailable: typeof d.soldUnavailable === 'string' ? d.soldUnavailable.slice(0, 20) : null,   // v8.11
    // v8.18: backend v6.110 — asking and sold side by side, plus the sales list.
    asking: d.asking && typeof d.asking === 'object'
      ? { sealed: _sanitizeBucket(d.asking.sealed), loose: _sanitizeBucket(d.asking.loose),
          // v8.54 FIX: these two were dropped here, so "See listings" (v8.52)
          // never appeared for a price fetched from the server.
          listings: _askListings(d).filter(l => l.p > 0).slice(0, 12).map(l => ({ ...l, t: l.t.slice(0, 100) })),
          q: typeof d.asking.q === 'string' ? d.asking.q.slice(0, 120) : '' } : null,
    sold: d.sold && typeof d.sold === 'object' ? {
      sealed: _sanitizeBucket(d.sold.sealed),
      loose:  _sanitizeBucket(d.sold.loose),
      sales:  _sanitizeSales(d.sold.sales),
      watching: Number.isInteger(+d.sold.watching) && +d.sold.watching > 0 ? +d.sold.watching : 0,
      apifyAsof: typeof d.sold.apifyAsof === 'string' ? d.sold.apifyAsof.slice(0, 30) : null,
    } : null,
  };
}
function _sanitizeSales(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.slice(0, 40).map(s => ({
    t:    typeof s?.t === 'string' ? s.t.slice(0, 100) : '',
    p:    Number.isFinite(+s?.p) && +s.p > 0 ? +s.p : null,
    d:    typeof s?.d === 'string' ? s.d.slice(0, 30) : null,
    ty:   s?.ty === 'A' || s?.ty === 'B' ? s.ty : null,
    days: Number.isInteger(+s?.days) && +s.days >= 0 && s?.days !== null ? +s.days : null,
    bo:   s?.bo === true,
    b:    s?.b === 'sealed' || s?.b === 'loose' ? s.b : null,
  })).filter(s => s.p != null);
}

// ── Render helpers ──────────────────────────────────────────────────

// Render a compact market-value block. Returns '' when there's no data
// to show (no backend, no cache, etc.) so callers can drop it inline
// without conditional wrappers.
const _fetched = new Set(); // figIds fetched this session — prevents re-fetch on re-render

// Modern lines use sealed-bucket median (figures sold mostly MOC); vintage lines
// use loose-bucket median (figures sold mostly out-of-package). Determined by
// line id; any line not in this set is treated as modern by default.
const VINTAGE_LINES = new Set(['original', 'new-adventures']);

// v6.64: inline "Asking" price renderer. Returns a small fragment meant to
// sit next to Retail (e.g. "Original Retail: $17.99 · Asking: $55"), not a
// full block. Drops the old condition rows, source labels, confidence
// badges, refresh button, and stale indicator — everything that made the
// market-value block a "production." Just one number.
//
// Returns:
//   ""        — when no backend is configured, or no data yet (silent fail)
//   "loading" sentinel HTML on first fetch so the caller can lay it out
//   "<span>…</span>" when data is available
export function renderMarketValueBlock(figId, paidArr, condition) {
  if (!figId) return '';
  const cached = getCachedPricing(figId);
  if (!cached || !cached.data) {
    if (!isPricingConfigured()) return '';
    if (!_fetched.has(figId) && !_inflight.has(figId)) {
      _fetched.add(figId);
      const meta = renderMarketValueBlock._meta || {};
      fetchPricing(figId, { line: meta.line, wave: meta.wave, year: meta.year }).then(() => {
        if (typeof window.rerenderMVBlock === 'function') window.rerenderMVBlock(figId);
      });
    }
    return `<span class="mv-inline mv-loading text-dim">eBay: …</span>`;
  }
  const dd = cached.data;
  const d = _valueOf(dd);   // v8.18: sold when known, else asking
  if (!d) return '';
  const meta = renderMarketValueBlock._meta || {};
  // v6.64: pick the bucket that matches the era. Modern → sealed; vintage → loose.
  // Fall back to whichever bucket is populated if the preferred one is empty.
  const prefersSealed = !VINTAGE_LINES.has(meta.line);
  const primary   = prefersSealed ? d.sealed : d.loose;
  const fallback  = prefersSealed ? d.loose  : d.sealed;
  const bucket = primary || fallback;
  if (!bucket) return '';
  const price = Number.isFinite(bucket.median) ? bucket.median : bucket.avg;
  if (!Number.isFinite(price) || price <= 0) return '';
  const fmtMoney = n => '$' + (Math.round(n * 100) / 100).toFixed(2);
  // Show low-sample as dim so users can tell it's an estimate without a badge.
  const dimClass = (bucket.confidence === 'low') ? ' mv-inline-dim' : '';
  // v8.09: say which kind of price this is — sold (last 90 days) or asking.
  const sold = d === _soldOf(dd);
  const label = sold ? 'eBay Sold' : 'eBay Asking';
  const title = sold ? `Median of ${bucket.n} eBay sales in the last 90 days` : `Median of ${bucket.n} eBay Buy It Now listings`;
  const one = bucket.n === 1 ? ` <span class="mv-one">(1 ${sold ? 'sale' : 'listing'})</span>` : '';   // v8.27 (review #82)
  return `<span class="mv-inline${dimClass}" title="${title}">${label}: <span class="price">${fmtMoney(price)}</span>${one}</span>`;
}

// v6.67: synchronous cached asking price for a figure record. Mirrors the
// bucket-selection logic in renderMarketValueBlock (modern → sealed median,
// vintage → loose median, fall back to the populated bucket). Used by the
// collection-value dashboard to aggregate without any network traffic.
export function getCachedAskingPrice(fig) {
  return getCachedPriceInfo(fig)?.price ?? null;
}
// v8.52: the same price plus what it rests on — n listings (or sales), and
// whether it's the sealed or loose price. Price Watch shows "(1 listing)".
export function getCachedPriceInfo(fig) {
  if (!fig || !fig.id) return null;
  const cached = getCachedPricing(fig.id, { anyAge: true });   // v7.91: dated, not dropped
  if (!cached || !cached.data) return null;
  const d = _valueOf(cached.data);   // v8.18: sold when known, else asking
  if (!d) return null;
  const prefersSealed = !VINTAGE_LINES.has(fig.line);
  const which = (prefersSealed ? (d.sealed ? 'sealed' : 'loose') : (d.loose ? 'loose' : 'sealed'));
  const bucket = d[which];
  if (!bucket) return null;
  const price = Number.isFinite(bucket.median) ? bucket.median : bucket.avg;
  if (!(Number.isFinite(price) && price > 0)) return null;
  return { price, n: Number.isFinite(bucket.n) ? bucket.n : null, bucket: which, kind: _soldOf(cached.data) ? 'sold' : 'asking' };
}

// ── v6.69: price history + sparkline ────────────────────────────────
// Every successful fetch appends a daily {d, p} point per figure (same-day
// fetches overwrite; capped at 40 points ≈ a year of weekly checks). The
// figure screen draws them as a trend once there are 3 (_trend).
// localStorage motu-pricing-history = { [figId]: [{d:'YYYY-MM-DD', p:number}] }
const HISTORY_KEY = 'motu-pricing-history';
const HISTORY_CAP = 40;
let _history = null;
function _loadHistory() {
  if (_history) return _history;
  const data = bigGet(HISTORY_KEY) || {};  // v7.44: IDB-backed, see _loadCache note
  if (isHydrated()) _history = data;       // same race guard as _loadCache
  return data;
}
function _recordHistory(figId, raw, line) {
  const data = _valueOf(raw);   // v8.18: same number the figure screen calls its value
  if (!data) return;
  const prefersSealed = !VINTAGE_LINES.has(line);
  const bucket = (prefersSealed ? data.sealed : data.loose) || (prefersSealed ? data.loose : data.sealed);
  if (!bucket) return;
  const price = Number.isFinite(bucket.median) ? bucket.median : bucket.avg;
  if (!Number.isFinite(price) || price <= 0) return;
  const h = _loadHistory();
  const arr = h[figId] || (h[figId] = []);
  const day = new Date().toISOString().slice(0, 10);
  const last = arr[arr.length - 1];
  // v8.67: all four prices, [sealed, loose] asking (a) and sold (s). p alone can't
  // be drawn as a trend: it moves between asking and sold, sealed and loose.
  const pt = { d: day, p: price }, both = b => [_mid(b.sealed), _mid(b.loose)];
  if (_askingOf(raw)) pt.a = both(_askingOf(raw));
  if (_soldOf(raw)) pt.s = both(_soldOf(raw));
  if (last && last.d === day) arr[arr.length - 1] = { ...last, ...pt };   // v8.97: a second look without sold prices dropped the first one's
  else arr.push(pt);
  if (arr.length > HISTORY_CAP) arr.splice(0, arr.length - HISTORY_CAP);
  _schedulePriceSave(HISTORY_KEY);   // v8.25 (#65): coalesced (v7.44: IDB-backed)
}
export function getPriceHistory(figId) {
  return _loadHistory()[figId] || [];
}
// v8.67: the trend on a price tile (figure screen): a small line and "▲ $4 since
// June", once this price has been seen on three days. Points saved before v8.67
// have no a/s, so they're left out (see _recordHistory). which: 'sealed' | 'loose'.
function _trend(figId, kind, which) {
  const i = which === 'sealed' ? 0 : 1;
  const pts = getPriceHistory(figId).filter(x => x?.[kind]?.[i] > 0).map(x => ({ d: x.d, p: x[kind][i] }));
  if (pts.length < 3) return null;
  const ps = pts.map(x => x.p), min = Math.min(...ps), span = Math.max(...ps) - min, diff = Math.round(ps[ps.length - 1] - ps[0]);
  const xy = ps.map((p, n) => `${(2 + n * 58 / (ps.length - 1)).toFixed(1)},${(span ? 21 - (p - min) / span * 18 : 12).toFixed(1)}`).join(' ');
  const from = new Date(pts[0].d + 'T12:00'), days = (Date.now() - from) / 86400000;
  const since = from.toLocaleDateString('en-US', days < 60 ? { month: 'short', day: 'numeric' } : days < 330 ? { month: 'long' } : { month: 'short', year: 'numeric' });
  const cls = diff > 0 ? ' up' : diff < 0 ? ' down' : '';
  return {
    line: `<svg class="mk-spark${cls}" viewBox="0 0 62 24" preserveAspectRatio="none" aria-hidden="true"><polyline points="${xy}"/></svg>`,
    text: `<div class="mk-tr${cls}">${diff ? `<span aria-hidden="true">${diff > 0 ? '▲' : '▼'}</span><span class="sr-only">${diff > 0 ? 'Up' : 'Down'}</span> $${Math.abs(diff).toLocaleString('en-US')}` : 'Steady'} since ${since}</div>`,
  };
}

// Inline action — exposed to inline-onclick. Forces a fresh fetch.
window.refreshPricing = async (figId) => {
  if (!figId) return;
  _fetched.delete(figId); // allow re-fetch
  const meta = renderMarketValueBlock._meta || {};
  const r = await fetchPricing(figId, { force: true, line: meta.line, wave: meta.wave, year: meta.year });
  // v6.57: prefer in-place MV re-render; fall back to patchDetailStatus.
  if (typeof window.rerenderMVBlock === 'function') window.rerenderMVBlock(figId);
  else if (typeof window.patchDetailStatus === 'function') window.patchDetailStatus();
  if (typeof window.toast === 'function') {
    window.toast(r?.data?.loose || r?.data?.sealed ? '✓ Pricing refreshed' : '✗ No pricing data found');
  }
};
