// ════════════════════════════════════════════════════════════════════
// MOTU Vault — app.js (entry point, v6.02)
// ────────────────────────────────────────────────────────────────────
// Imports every module for its side effects (window.* handler
// registration, etc.), then runs init() to boot OPFS, load cached
// figures, and fetch from the network.
// ════════════════════════════════════════════════════════════════════

// Side-effect imports (order matters — state.js is the leaf, others
// build on it; render.js exposes window.render which data.js + photos.js
// call lazily to break circular refs).
import { S, store, CACHE_KEY, LOADOUTS_CACHE_KEY, AF411_PATHS_CACHE_KEY, CACHE_TTL, IMG, figPicURL, SUBLINES } from './state.js';
// v7.51: bigSet added — the boot journal-recovery path called it WITHOUT
// importing it, a ReferenceError swallowed by the surrounding try{}catch{}.
// Net effect: a recovered journal was applied in-memory but never written
// back to IDB, and the journal file was deleted on the next line — so if
// the session ended without another collection write, the journaled
// changes were silently lost. Found by the new eslint no-undef gate.
import { hydrate as idbHydrate, bigGet, readFailed, openFailed, onPersistFail, seqOf, journalRecover } from './idb-store.js';
import {
  initOPFS, loadPhotoLabels, loadPhotoCopyMap,
  photoStore, _opfsReady, loadPackArt,
} from './photos.js';
import {
  loadOverrides, applyOverrides, fetchFigs, migrateColl, moveOrderedFromNotes,
  rebuildFigIndex, saveColl, loadPersistedNewFigIds, mergeCustomSublines,
  backupDue, getBackupMeta, resetCollBaseline,
} from './data.js';
import {
  render, toast, haptic, showUpdateBanner,
} from './render.js';
import {
  checkShareLink, checkShortcutAction,
} from './share.js';
import {
  SND, preloadSound, preloadImage, getThemeSounds, _syncThemeColor,
} from './eggs.js';
import './handlers.js';
import './ui-sheets.js';
import './tutorial.js';
// v6.28: pricing layer (eBay sold-listing market values via configurable
// backend). The module registers window.refreshPricing on load; the rest is
// pull-only — render.js calls renderMarketValueBlock when drawing the detail.
import * as pricing from './pricing.js';
import { recordValueSnapshot } from './stats.js';
// v6.29: event delegation. Replaces inline onclick="…" with data-action
// attributes resolved through a single document-level dispatcher. See
// delegate.js for rationale.
import { bootDelegation } from './delegate.js';
import './delegate-handlers.js';   // registers actions for delegated events


// ── Window bridge ─────────────────────────────────────────────────
// Inline `onclick=` handlers run in window scope, not module scope.
// Expose every name they reference. Most window-callable handlers are
// already attached via `window.X = ...` in their defining modules; these
// are the additional exposures (state, render, store, and a few funcs).
import * as data from './data.js';
import * as renderMod from './render.js';
import * as handlersMod from './handlers.js';
import * as uiSheets from './ui-sheets.js';
import * as photos from './photos.js';
import * as eggs from './eggs.js';

Object.assign(window, {
  // Core state + helpers (referenced from inline handlers in render templates)
  S, store, render, toast, haptic,
  toastAction: renderMod.toastAction,
  // Functions used in inline handlers but not previously mirrored
  renderSheetBody: data.renderSheetBody,
  initPhotoViewerZoom: photos.initPhotoViewerZoom,
  isMigrated: data.isMigrated,
  // Already-exposed in their modules but listed here for clarity / safety net:
  fetchFigs, saveColl,
  // Render helpers used in inline strings
  renderSelectActionbar: renderMod.renderSelectActionbar,
  // Sound triggers used in title-tap inline handlers
  playTitleSound: eggs.playTitleSound,
  // v6.28: pricing layer
  configurePricingBackend: pricing.configurePricingBackend,
  isPricingConfigured:     pricing.isPricingConfigured,
  getPricingBackend:       pricing.getPricingBackend,
  clearPricingCache:       pricing.clearPricingCache,
  fetchPricing:            pricing.fetchPricing,
  // Help is a thin re-export so tutorial.js can be triggered from Settings.
  // tutorial.js sets window.startTutorial itself; this is a no-op safety net.
});

// § INIT ── init(), OPFS setup, cache load, splash removal ─────────
async function init() {
  // v7.62: saved Lines-tab row height applies before first paint.
  const _lh = store.get('motu-line-h');
  if (_lh) document.documentElement.style.setProperty('--line-h', _lh + 'px');
  // v7.66: art/scrim prefs live as body classes so the Theme-sheet
  // toggles are pure CSS flips (no re-render). Applied here once so
  // boot state matches the store.
  document.body.classList.toggle('no-line-art', store.get('motu-line-art') === '0');
  document.body.classList.toggle('no-art-scrim', store.get('motu-art-scrim') === '0');
  // Splash-first: let the browser commit the splash animation's first frames
  // before we kick off heavy work (OPFS init, localStorage parsing, render,
  // figures.json fetch). Two rAFs ≈ 16-33ms — invisible to the user but
  // enough time for the CSS animation to be running on the compositor
  // thread before we start competing for the main thread.
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

  // v6.30: probe storage at boot so the persistent banner appears
  // immediately if we're in Safari private mode or otherwise can't write.
  // Uses the same store.set() path so the broken-state listeners fire.
  // The probe key is a tiny round-trip; cleaned up after.
  try {
    const ok = store.set('motu-storage-probe', 1);
    if (ok) localStorage.removeItem('motu-storage-probe');
  } catch {}

  // v6.96: hydrate the IndexedDB-backed stores into the in-memory mirror before
  // anything reads them. This single await covers the collection (motu-c2) and
  // the catalog cache (motu-figs-cache + its loadouts companion), performs a
  // one-time migration of any copy still in localStorage, and transparently
  // falls back to localStorage if IndexedDB is unavailable. After it resolves,
  // bigGet()/bigSet() are synchronous, so the rest of boot is unchanged.
  await idbHydrate(['motu-c2', CACHE_KEY, LOADOUTS_CACHE_KEY,
                    AF411_PATHS_CACHE_KEY,   // v7.85: generated AF411 deep-link paths
                    // v7.44: pricing cache + history moved to IDB (see
                    // pricing.js _loadCache note — silent localStorage
                    // quota failures were wiping bulk-fetched prices).
                    'motu-pricing-cache', 'motu-pricing-history',
                    // v7.79: community line packs (data.js applyPacks reads
                    // them synchronously right after this hydrate).
                    'motu-line-packs']);

  // v8.25 (review #72/#73): free localStorage space held by dead copies — the
  // old navlog, and a pre-IndexedDB catalog copy once IndexedDB holds the
  // catalog (it is ~1 MB of the ~5 MB the sold log and journal also need).
  try {
    localStorage.removeItem('navlog');
    if (!readFailed(CACHE_KEY) && bigGet(CACHE_KEY) && localStorage.getItem(CACHE_KEY) != null) {
      const { idbAvailable } = await import('./idb-store.js');
      if (idbAvailable()) localStorage.removeItem(CACHE_KEY);
    }
  } catch {}
  // Load collection (from the IndexedDB mirror)
  let c = bigGet('motu-c2');
  // v6.96: journal recovery — a journal still present at a cold boot means a
  // context was killed before its IndexedDB write committed.
  // v8.24 (review #2/#47): journals are per context, hold only changed
  // entries and carry a sequence number; only those NEWER than the stored
  // collection are folded in (a pre-v8.24 whole-collection journal still wins
  // over a pre-v8.24 stored value). The result is saved as a per-entry patch
  // below, once loading is done. Kept while the stored collection can't be
  // read — then the journals are the only copy.
  const storedColl = c;
  const rec = journalRecover(c, seqOf('motu-c2'), !readFailed('motu-c2'));
  if (rec.changed) c = rec.coll;
  let notesMoved = null;   // v8.51
  if (c) {
    let _stripped = false;
    let loaded = Object.fromEntries(Object.entries(c).map(([id, entry]) => {
      if (entry?.variants !== undefined && !/\w/.test(entry.variants)) {
        const { variants, ...rest } = entry;
        _stripped = true;
        return [id, rest];
      }
      return [id, entry];
    }));
    // v4.42 schema migration: flat fields → copies array. Idempotent.
    // v6.27: only persist if migration actually changed something. The previous
    // version called saveColl() unconditionally on every cold start, bumping
    // _collVersion and invalidating the _derived cache before the first render.
    // v8.25 (review #58): migrateColl reports whether it changed anything —
    // this used to serialize the whole collection twice on every cold start.
    const mig = {};
    loaded = migrateColl(loaded, mig);
    // v8.51: "Ordered from: X" note lines → Where Purchased. v8.59: and the import's "From: X", once.
    notesMoved = moveOrderedFromNotes(loaded, !store.get('motu-from-notes-moved'));
    S.coll = loaded;
    // v8.24: the save baseline is what is STORED, so journal entries and
    // migrated entries go out as a patch; untouched entries are never rewritten.
    resetCollBaseline(storedColl || {});
    if (rec.changed || mig.changed || _stripped || notesMoved.moved) saveColl();
  }
  // v6.72 CRITICAL: only after this point is it safe to persist S.coll.
  // The pagehide/beforeunload/visibilitychange flush in data.js previously
  // ran unconditionally — if boot failed before this line (module-version
  // mismatch during a partial deploy, SW serving a stale module, an init
  // exception), the first tab-hide overwrote the stored collection with
  // the empty initial S.coll = {}. That is a real data wipe. The flag
  // also covers legitimate first runs: no stored collection means an empty
  // write is harmless, and it's set here either way.
  // v8.14: if the stored collection could not be READ (not just absent), keep
  // _collLoaded false — that blocks every collection save this session, so the
  // empty stand-in can never overwrite the real one — and say so on screen.
  // v8.22 (review #3): when IndexedDB would not open at all, a localStorage
  // copy is at best an old rescue copy — show it, but block saving all the same.
  if (readFailed('motu-c2') && (!c || openFailed())) {
    S._collReadFailed = true;
  } else {
    S._collLoaded = true;
  }
  // v8.59: done only once a start finds nothing left to move, so a save that failed is tried again.
  if (!notesMoved?.moved && S._collLoaded && !store.get('motu-from-notes-moved')) store.set('motu-from-notes-moved', true);
  if (notesMoved?.moved && S._collLoaded) {
    const { moved, kept } = notesMoved;
    setTimeout(() => toast(`Moved the shop from ${moved} note${moved === 1 ? '' : 's'} into Where Purchased${kept ? ` · ${kept} left in notes: Where Purchased names another shop` : ''}`), 1500);
  }
  // Load persisted recent changes
  const rc = store.get('motu-recent');
  if (rc && Array.isArray(rc)) S._recentChanges = rc;
  const dp = store.get('motu-default-photo');
  if (dp && typeof dp === 'object') S.defaultPhoto = dp;
  // Load any field overrides — applied automatically inside rebuildFigIndex
  loadOverrides();
  // v6.28: restore persisted newFigIds so NEW pills survive a reload.
  // Auto-expires entries older than 14 days inside the loader.
  loadPersistedNewFigIds();
  // Initialize OPFS for photo storage
  await initOPFS();
  // One-time migrations (must run BEFORE loadAll so URL cache is correct)
  // v8.25 (review #49): they scanned all of OPFS and localStorage on EVERY
  // boot. Once a boot finds nothing left to migrate, that is recorded and
  // later boots skip them (old-format photos are only ever written by
  // versions from before v6.x, so none can appear afterwards).
  if (_opfsReady && store.get('motu-photomig-done') !== 1) {
    const m1 = await photoStore.migrateLegacyLS();     // Old LS single → OPFS
    const m2 = await photoStore.migrateToMulti();      // OPFS single → OPFS multi (photo-{id}.jpg → photo-{id}-0.jpg)
    if (m1 + m2 > 0) console.log(`Photo migrations: ${m1} from localStorage, ${m2} to multi-photo format`);
    else store.set('motu-photomig-done', 1);
  }
  // Load all photos into URL cache (OPFS + localStorage fallback)
  await Promise.all([photoStore.loadAll(), loadPackArt()]);   // v8.85: and pack pictures
  // Load cached figs (already hydrated into the mirror in the unified
  // idbHydrate() call near the top of boot — see v6.96 note above).
  const cached = bigGet(CACHE_KEY);
  if (cached?.rows?.length) {
    // v6.75 BUG FIX: custom figures/variants (CUSTOM_FIGS_KEY) were only
    // merged into S.figs during a full network sync. Adding a variant
    // writes it to CUSTOM_FIGS_KEY + S.figs but does NOT rewrite CACHE_KEY,
    // so on the next cold start the cached rows are stale and the variant
    // vanishes until the next successful sync (its photo survived because
    // photos live in their own store — exactly the symptom reported).
    // Re-merge the custom store over the cached rows here, every boot.
    // v8.68 FIX: the cached rows hold copies of them too, as they were at the last
    // sync. Those won, so a figure you had deleted was back after a restart and
    // one you had changed was the old one. The store is what counts.
    const cachedRows = cached.rows.filter(f => f.source !== 'custom-local').map(f => ({...f, image: (f.pic && figPicURL(f)) || f.image || (f.slug ? `${IMG}/${f.slug}.jpg` : '')}));   // v8.92: pic
    const cachedIds = new Set(cachedRows.map(f => f.id));
    const localCustom = (store.get('motu-custom-figs') || []).map(f => ({
      ...f,
      source: 'custom-local',
      id: f.id && f.id.startsWith('custom-') ? f.id : 'custom-' + f.id,
      year: f.year ? Number(f.year) : f.year,
      retail: f.retail ? Number(f.retail) : f.retail,
      image: f.slug ? `${IMG}/${f.slug}.jpg` : (f.image || ''),
    })).filter(f => !cachedIds.has(f.id));
    S.figs = [...cachedRows, ...localCustom];
    rebuildFigIndex();
    S.syncTs = cached.ts;
    S.loaded = true;
    // v6.24: restore loadouts so complete badges render correctly before fetch
    // v6.33: cache shape is now {loadouts, customAccessories} but legacy entries
    // are a plain {[figId]: [...]} object — detect and migrate inline.
    // v7.85: restore the generated AF411 deep-link paths so the AF411 button
    // works on a cached (offline / pre-fetch) boot, not just after a sync.
    const cachedAF411Paths = bigGet(AF411_PATHS_CACHE_KEY);
    if (cachedAF411Paths && typeof cachedAF411Paths === 'object') S._af411Paths = cachedAF411Paths;
    const cachedLoadouts = bigGet(LOADOUTS_CACHE_KEY);
    if (cachedLoadouts && typeof cachedLoadouts === 'object') {
      if (cachedLoadouts.loadouts && typeof cachedLoadouts.loadouts === 'object') {
        S._repoLoadouts = cachedLoadouts.loadouts;
        if (Array.isArray(cachedLoadouts.customAccessories)) {
          S._repoCustomAccessories = cachedLoadouts.customAccessories;
        }
        // v6.39: restore and re-inject custom sublines from cache
        if (cachedLoadouts.customSublines && typeof cachedLoadouts.customSublines === 'object') {
          S._repoCustomSublines = cachedLoadouts.customSublines;
          mergeCustomSublines(SUBLINES, cachedLoadouts.customSublines);
        }
        // v6.43: restore subline display order from cache
        if (cachedLoadouts.sublineOrder && typeof cachedLoadouts.sublineOrder === 'object') {
          S._sublineOrder = cachedLoadouts.sublineOrder;
        }
      } else {
        S._repoLoadouts = cachedLoadouts;
      }
    }
  }
  // v7.79: merge community line packs into LINES/SUBLINES/S.figs.
  // Unconditional (not inside the cached-rows branch): clear-then-merge
  // is a no-op with no packs installed, and on a cache-less boot with
  // packs restored from a backup their lines must still exist before
  // first render.
  data.applyPacks();
  // Apply theme
  document.documentElement.setAttribute('data-theme', S.theme);
  _syncThemeColor(S.theme);   // v6.94: align browser chrome with a saved theme
  // v8.25 (review #83): sounds are no longer downloaded and decoded at every
  // launch (which also created an AudioContext without a user gesture — a
  // console warning on every boot). playSound loads each one the first time
  // it plays; later plays use the decoded buffer.
  // Preload easter egg images so they fire without load delay
  preloadImage(IMG + '/adam-icon.png');
  preloadImage(IMG + '/eternia2-icon.png');
  // v8.04: the v3.9 one-time 'wave → year' migration ran on EVERY boot, so a
  // chosen Wave sort reset to Year at each launch. Wave is a real option now
  // (Sort sheet), so the reset is gone.
  // v6.29: install the document-level event dispatcher before first render
  // so newly-rendered data-action elements are immediately responsive.
  bootDelegation();
  // Render the UI behind the splash so it's ready by the time splash fades.
  render();
  // v8.19 (audit A1): a failed IndexedDB write used to be invisible — the
  // listener existed in idb-store.js and nothing subscribed. Say so once per
  // session. S._saveFailed is 'kept' when the change is held in the rescue
  // copy (it comes back next launch) and 'lost' when that failed too.
  onPersistFail(saved => {
    const state = saved ? 'kept' : 'lost';
    if (S._saveFailed === state || S._saveFailed === 'lost') return;
    S._saveFailed = state;
    // A full render behind an open sheet flashes and resets its scroll
    // (handoff3 invariant) — the banner appears on the next ordinary render.
    if (!S.sheet && S.screen === 'main') render();
    toast(saved ? '⚠ Storage is full — free up space, then back up'
                : '⚠ Storage is full — recent changes are NOT saved', { duration: 6000 });
  });
  window.__motuBooted = true;   // v8.03: first screen is up — see the boot safety net in js/route.js
  // v8.24 (review #46): saved lists that could not be read are quarantined
  // (state.js store). Say so once, after the first screen, and let the user
  // start each one fresh — until then the app refuses to overwrite it.
  setTimeout(_askAboutCorrupt, 600);
  store.onCorrupt(() => setTimeout(_askAboutCorrupt, 0));
  // Defer the figures.json network request until the splash is well past its
  // entry phase (~1s in). Cached data already populated the view above, so
  // the user isn't waiting on this. Purely a politeness delay to keep the
  // network off the critical path during splash.
  const hasCache = !!(cached?.rows?.length);
  const needsFetch = !cached?.ts || Date.now() - cached.ts > CACHE_TTL;
  if (needsFetch) {
    // v8.03: no politeness delay on a first launch — with nothing cached the
    // user is staring at the skeleton, so fetch immediately.
    setTimeout(() => fetchFigs(false, !hasCache), hasCache ? 1000 : 0);
  }
  // v7.20: if a sync attempt failed (weak/no signal — e.g. inside a store),
  // retry automatically the moment connectivity returns, instead of leaving
  // it to the user noticing the sync icon or waiting for the next natural
  // CACHE_TTL-driven check on some future app open. fetchFigs()'s own
  // in-flight guard covers 'online' firing more than once in quick
  // succession (some browsers do this on network changes).
  window.addEventListener('online', () => {
    if (S.syncStatus === 'err') fetchFigs(false, false);
  });
  // Remove splash when the CSS animation finishes. animationend keeps it
  // tight — no hard timer, no drift. Safety timeout covers the 2.8s animation
  // in case the image failed silently.
  const splash = document.getElementById('splash');
  if (splash) {
    let _splashTimer;
    const kill = () => { clearTimeout(_splashTimer); splash.remove(); };
    const img = splash.querySelector('.splash-logo');
    if (img) img.addEventListener('animationend', kill, {once: true});
    _splashTimer = setTimeout(kill, 3000);
    splash.addEventListener('click', kill, {once: true});
  }
  // v6.67: backup nag. Local-only storage is evictable on mobile; if the
  // user has piled up edits with no recent export, surface a gentle nudge.
  // Throttled to once per 3 days so it never becomes wallpaper.
  // v7.38 fix: toastAction lives in render.js and was never bridged to
  // window — only ever usable as a module export. The `typeof window.
  // toastAction === 'function'` guard below was always false, so this
  // whole block silently did nothing no matter how backupDue() evaluated.
  // app.js already imports render.js wholesale as renderMod; using that
  // directly is also more correct than a window bridge would have been,
  // since this file is a normal ES module, not the intentionally
  // import-free delegate-handlers.js.
  setTimeout(() => {
    try {
      if (!backupDue()) return;
      const NAG_TS_KEY = 'motu-backup-nag-ts';
      const last = store.get(NAG_TS_KEY) || 0;
      if (Date.now() - last < 3 * 24 * 60 * 60 * 1000) return;
      store.set(NAG_TS_KEY, Date.now());
      const n = getBackupMeta().changes;
      renderMod.toastAction(`${n} change${n === 1 ? '' : 's'} since your last backup`, 'Back up', () => window.openSheet?.('export'));
    } catch {}
  }, 4000);

  // v6.69: price-watch deal toast. Cache-only check (no network) for
  // wishlist/ordered figures at/below their target. Once per day max.
  // v7.38 fix: same bug as the backup nag above — window.toastAction was
  // never bridged, so this never actually displayed either.
  setTimeout(() => {
    try {
      const DEAL_TS_KEY = 'motu-deal-nag-ts';
      const last = store.get(DEAL_TS_KEY) || 0;
      if (Date.now() - last < 24 * 60 * 60 * 1000) return;
      let deals = 0;
      const items = [];
      for (const f of S.figs) {
        const c = S.coll[f.id];
        if (!c || (c.status !== 'wishlist' && c.status !== 'ordered')) continue;
        const t = parseFloat(c.targetPrice);
        if (!Number.isFinite(t)) continue;
        const info = pricing.getCachedPriceInfo(f);   // v8.52: + n, for "1 listing" in Past alerts
        const a = info ? info.price : null;
        if (a != null && a <= t) { deals++; items.push({ id: f.id, name: f.name, price: a, target: t, n: info.n }); }
      }
      if (!deals) return;
      store.set(DEAL_TS_KEY, Date.now());
      // v8.50 (owner missed the alert and couldn't find it again): keep what
      // it said — Menu → Price Watch lists the last 10 alerts — and View
      // opens that sheet instead of the whole Wishlist.
      const log = store.get('motu-deal-alerts');
      store.set('motu-deal-alerts', [{ ts: Date.now(), items: items.slice(0, 30) }, ...(Array.isArray(log) ? log : [])].slice(0, 10));
      renderMod.toastAction(`${deals} want-list figure${deals === 1 ? '' : 's'} at or below your target price`, 'View', () => window.openSheet?.('priceWatch'));
    } catch {}
  }, 6000);

  // v7.42: record the daily Vault Worth snapshot (stats.js). Deferred like
  // the nags so it never competes with first paint; recordValueSnapshot is
  // internally throttled to one snapshot per ~20h and try/caught, so this
  // is safe to call unconditionally on every boot.
  setTimeout(() => recordValueSnapshot(), 3000);

  // Check for incoming share link in URL fragment
  checkShareLink();
  // v5.00: PWA shortcut deep-links via ?action=...
  checkShortcutAction();
}


// § BOOT ── SW registration, UPDATE_AVAILABLE handler, online/offline, init() call ──
if ('serviceWorker' in navigator) {
  // updateViaCache:'none' prevents the browser's HTTP cache from serving
  // a stale sw.js (otherwise a long Cache-Control on the SW script can
  // freeze users on an old service worker for up to 24h).
  navigator.serviceWorker.register('sw.js', {updateViaCache: 'none'}).then(reg => {
    // v7.94: actively look for a new version. Without this an installed app
    // that is resumed from the background (no page load) never re-checks
    // sw.js, so a fresh release could stay invisible across "restarts".
    const check = () => { if (document.visibilityState === 'visible') reg?.update().catch(() => {}); };
    // v8.26: a new version now WAITS after installing (sw.js). Offer it as
    // soon as it is ready — at launch or whenever one finishes installing.
    const offer = () => { if (reg?.waiting && navigator.serviceWorker.controller) showUpdateBanner(); };
    offer();
    reg?.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(); });
    });
    document.addEventListener('visibilitychange', check);
    setInterval(check, 30 * 60 * 1000);
  }).catch(() => {});
  // v7.18: request persistent storage. Without this, Cache Storage (incl.
  // sw.js's IMG_CACHE) is "best-effort" and the browser can silently evict
  // it under storage pressure — separate from, and more likely than, the
  // v6.84 versioned-cache-wipe bug (that fix is a different mechanism,
  // already in place, already verified intact). Matches the reported
  // symptom well: happens occasionally, not tied to any specific deploy,
  // fixed by anything that forces a full re-populate (which clearing site
  // data does). Not a guaranteed fix — the browser can still decline — but
  // it's the standard mitigation, and installed PWAs are usually granted it.
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  // Listen for background update notification from SW
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data?.type === 'UPDATE_AVAILABLE') {
      // Show a persistent update banner so the user can choose when to refresh.
      // v7.94: the old "silent reload when the page is hidden" fallback is
      // gone — the camera and file picker hide the page, so it could restart
      // the app mid-photo (audit BUG-05). The banner tap is the only reload.
      showUpdateBanner(e.data.version);
    }
  });
}
// v6.30: last-ditch global error handlers. The app handles its own errors
// in dozens of places, but for anything that escapes (logic bug, browser
// quirk, third-party tool injection), we want at least one user-visible
// surface so the failure isn't silent. Toasts are throttled — repeated
// errors within 10s are suppressed to avoid spam.
let _lastUncaughtToast = 0;
function _surfaceUncaught(label, detail) {
  console.error('[uncaught]', label, detail);
  const now = Date.now();
  if (now - _lastUncaughtToast < 10000) return;
  _lastUncaughtToast = now;
  try { toast('⚠ Something went wrong — please try again', { duration: 5000 }); } catch {}
}
window.addEventListener('error', e => {
  // Filter out resource load errors (img onerror etc.) — those bubble up
  // here too and aren't worth toasting.
  if (e?.target && e.target !== window && e.target.tagName) return;
  _surfaceUncaught('error', e?.error || e?.message);
});
window.addEventListener('unhandledrejection', e => {
  _surfaceUncaught('unhandledrejection', e?.reason);
});

// Online/offline detection
window.addEventListener('online', () => {
  S.isOffline = false;
  S.imgErrors = {};
  toast('✓ Back online');
  haptic && haptic();
  renderMod.renderBackground();   // v8.22 (review #5): not under a focused field
});
window.addEventListener('offline', () => {
  S.isOffline = true;
  toast('⚠ Offline — your collection still works');   // v8.03: a state, not an error
  haptic && haptic();
  renderMod.renderBackground();   // v8.22
});

// v8.03: a throw before the first render used to leave a blank page (the
// rejection only surfaced as a generic toast). Before boot, hand it to the
// safety-net screen; after boot, it is an ordinary uncaught error.
const _CORRUPT_NAMES = {
  'motu-sold-log': 'your sold log', 'motu-overrides': 'your figure edits', 'motu-custom-figs': 'your custom figures',
  'motu-acc-avail': 'your accessory lists', 'motu-photo-labels': 'your photo labels', 'motu-photo-copy': 'which photo belongs to which copy',
  'motu-events': 'your status history', 'motu-default-photo': 'your default photos', 'motu-hidden': 'your hidden lines',
};
let _corruptAsking = false;
async function _askAboutCorrupt() {
  if (_corruptAsking) return;
  _corruptAsking = true;
  try {
    for (const k of store.corruptKeys()) {
      const what = _CORRUPT_NAMES[k] || `saved data “${k}”`;
      const ok = await renderMod.appConfirm(`Some saved data couldn’t be read: ${what}. Its original text is kept on this phone (as “${k}.corrupt”) and goes into your next backup, and nothing has been written over it. Start ${what.startsWith('your') ? 'it' : 'this'} fresh now? Until you do, changes to it aren’t saved.`, { ok: 'Start fresh', cancel: 'Not now' });
      if (ok) store.ackCorrupt(k);
    }
  } finally { _corruptAsking = false; }
}

init().catch(err => {
  if (!window.__motuBooted && typeof window.__motuBootFail === 'function') {
    console.error('[boot]', err);
    window.__motuBootFail(err);
  } else {
    _surfaceUncaught('init', err);
  }
});
