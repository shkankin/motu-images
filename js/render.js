// ── Lazy shims for window-only handlers (resolve at call time) ──
const enterSelectMode = (...a) => window.enterSelectMode?.(...a);
const exitSelectMode = (...a) => window.exitSelectMode?.(...a);
const goToFiltered = (...a) => window.goToFiltered?.(...a);
const nativeShare = (...a) => window.nativeShare?.(...a);
const onSearch = (...a) => window.onSearch?.(...a);
const openAF411 = (...a) => window.openAF411?.(...a);
const openSheet = (...a) => window.openSheet?.(...a);
const openSlideViewer = (...a) => window.openSlideViewer?.(...a);
const photoViewerNav = (...a) => window.photoViewerNav?.(...a);
const removePhoto = (...a) => window.removePhoto?.(...a);
const setDefaultPhoto = (...a) => window.setDefaultPhoto?.(...a);
const setPhotoLabel = (...a) => window.setPhotoLabel?.(...a);
const undoStatus = (...a) => window.undoStatus?.(...a);

// ════════════════════════════════════════════════════════════════════
// MOTU Vault — render.js
// ────────────────────────────────────────────────────────────────────
// Toast / haptic / pulse, the main render() pipeline (Loading→Main→
// Content), list + grid + detail screen renderers, photo viewer, and
// patchFigRow/patchDetailStatus surgical DOM updates that bypass the
// full re-render path on status toggles.
// ════════════════════════════════════════════════════════════════════

import {
  S, store, ICO, icon, IMG, THEMES, LINES, FACTIONS, ACCESSORIES,
  STATUSES, STATUS_LABEL, STATUS_COLOR, STATUS_HEX, SUBLINES, CONDITIONS, SEALED_CONDITIONS, ORIGIN_LINES, ORIGIN_COUNTRIES, FILTERS,
  SERIES_MAP, COND_MAP, GROUP_MAP, DEFAULT_TITLE,
  // v7.51: KIDS_CORE_KEY was used twice in renderKidsCoreAdminSheet but
  // never imported — the sheet threw a ReferenceError the moment it
  // opened (same class as the v7.45 Edit-sheet sourceName crash). Found
  // by the new eslint no-undef gate.
  KIDS_CORE_KEY,
  ln, normalize, esc, jsArg, isSelecting, _clone, getThemeTitles,
} from './state.js';
import {
  MAX_PHOTOS, photoStore, photoURLs, photoCopyOf,
  initPhotoViewerZoom,
} from './photos.js';
import {
  figById, figVariants, figIsHidden, getPrimaryCopy, copyVariant, copyCondition,
  copyPaid, copyNotes, entryCopyCount,
  getStats, getSortedFigs, searchSuggestion, getLineStats, ownedPct, hasFilters, filtersSet, figHasNote, originHeading, progressRing,
  isLineFullyHidden, isSublineHidden, getOrderedSublines, getAllLocations,
  getOverrideField, getAccAvail,
  getLoadout, getCopyCompleteness, getAllVendors, getVendorOf,
  buildFigIndexes, LINE_ID_MAP, SETTINGS_KEYS,
  isMigrated, saveColl, fetchFigs,
  getSoldLog, backupDue, orderDue,
  getPacks, vintageOriginalOf, originsVersionsOf, bafEntryOf, bafPartsOf, bafBaseName, bafPieceName,
} from './data.js';
import {
  playSound, preloadSound, getThemeIcon, getThemeSounds,
} from './eggs.js';
import { initLongPress, pushNav } from './handlers.js';
import { renderSheet } from './ui-sheets.js';
import { renderMarketValueBlock, renderMarketLine, getCachedAskingPrice, getCachedPriceKind, isPricingConfigured, fetchPricing, copyWorth } from './pricing.js';

// § TOAST-HAPTIC ── toast, toastUndo, undoStatus, haptic, showUpdateBanner, triggerPulse ──
// v6.04: container caps live toasts at 3. Any new toast trims the oldest
// (FIFO) so a rapid sequence of status changes doesn't flood the screen.
const MAX_TOASTS = 3;
function getToastContainer() {
  let c = document.getElementById('toastContainer');
  if (!c) {
    c = document.createElement('div');
    c.id = 'toastContainer';
    c.className = 'toast-container';
    // v6.27: a11y — toasts are status messages, announce politely to screen
    // readers without stealing focus.
    c.setAttribute('role', 'status');
    c.setAttribute('aria-live', 'polite');
    c.setAttribute('aria-atomic', 'false');
    document.body.appendChild(c);
  }
  // Trim oldest until we're below the cap (caller is about to append one more).
  while (c.children.length >= MAX_TOASTS) {
    c.removeChild(c.firstChild);
  }
  return c;
}
// v6.04: opts.large bumps font/padding for high-priority messages like
// "Press back again to exit". opts.persist disables the auto-fade animation
// so action toasts (Undo) don't visually disappear before the timeout ends.
// v8.03: one feedback vocabulary. Callers had hand-typed ✓/✗/⚠ prefixes
// (43 ✓, 30 ✗) — and some had none ("✓ Marked Loose Complete" next to
// "Marked Loose Incomplete"). The glyph now comes from a KIND: pass
// opts.kind ('ok' | 'err' | 'warn' | 'info'), or keep a leading ✓/✗/⚠/↩ in
// the message and it is read as the kind and re-drawn as a styled glyph.
// Errors and warnings stay up (no 2 s fade) so they can actually be read.
const TOAST_GLYPH = { ok: '✓', err: '✗', warn: '⚠', undo: '↩' };
function _toastKind(msg, kind) {
  let text = String(msg ?? '');
  let k = kind || '';
  const m = text.match(/^\s*(✓|✗|⚠\uFE0F?|↩)\s*/);
  if (m) {
    if (!k) k = m[1] === '✓' ? 'ok' : m[1] === '✗' ? 'err' : m[1] === '↩' ? 'undo' : 'warn';
    text = text.slice(m[0].length);
  }
  return { kind: k || 'info', text };
}
function _fillToast(el, msg, kind, target = el) {
  const { kind: k, text } = _toastKind(msg, kind);
  el.classList.add('tk-' + k);   // 'tk-' not 'toast-': .toast-undo is the Undo BUTTON's class
  if (TOAST_GLYPH[k]) {
    const g = document.createElement('span');
    g.className = 'toast-glyph';
    g.setAttribute('aria-hidden', 'true');
    g.textContent = TOAST_GLYPH[k];
    target.appendChild(g);
  }
  target.appendChild(document.createTextNode(text));
  return k;
}
function toast(msg, opts = {}) {
  const container = getToastContainer();
  const el = document.createElement('div');
  el.className = 'toast' + (opts.large ? ' large' : '') + (opts.persist ? ' persist' : '');
  const kind = _fillToast(el, msg, opts.kind);
  if ((kind === 'err' || kind === 'warn') && !opts.duration) {
    el.classList.add('persist');
    opts = { ...opts, duration: 5000 };
  }
  // v6.27: tap to dismiss. Plain toasts had no early-out — three rapid status
  // changes left toasts on screen for 4s each even after the user moved on.
  el.addEventListener('click', () => { if (el.parentNode) el.remove(); });
  container.appendChild(el);
  setTimeout(() => { if (el.parentNode) el.remove(); }, opts.duration || 4000);
}

function haptic(ms = 15) {
  if (navigator.vibrate) navigator.vibrate(ms);
}

// In-app confirmation dialog — replaces blocking confirm()/alert() calls.
// Returns a Promise<boolean> so callers can await it.
// danger:true styles the confirm button red for destructive actions.
// v7.88 A11Y-03: shared modal wiring for appConfirm/appPromptText. Both were
// bare <div> overlays: no role, no accessible name, no focus containment and
// no Escape — so a screen reader could wander behind them and a keyboard user
// could not dismiss them. Returns release(), which the caller runs on close to
// drop the listener and hand focus back to whatever opened the dialog.
//
// e.stopPropagation() is load-bearing, not tidiness: these dialogs routinely
// open ON TOP OF a sheet, and the sheet has its own document-level Escape and
// Tab handling (handlers.js). Without stopping propagation, one Escape would
// cancel the dialog AND close the sheet underneath it, and the two Tab traps
// would fight over focus.
function _wireModal(overlay, { labelEl, initial, onEscape }) {
  const opener = document.activeElement;
  const dialog = overlay.firstElementChild;
  dialog.setAttribute('role', 'alertdialog');
  dialog.setAttribute('aria-modal', 'true');
  if (labelEl) {
    labelEl.id = labelEl.id || ('dlg-' + Math.random().toString(36).slice(2, 9));
    dialog.setAttribute('aria-labelledby', labelEl.id);
  }
  const onKey = e => {
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      onEscape();
    } else if (e.key === 'Tab') {
      e.stopPropagation();
      const f = [...dialog.querySelectorAll('button:not([disabled]), input:not([disabled])')];
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  overlay.addEventListener('keydown', onKey);
  if (initial) setTimeout(() => initial.focus(), 60);
  return () => {
    overlay.removeEventListener('keydown', onKey);
    try { if (opener && opener.isConnected) opener.focus({ preventScroll: true }); } catch {}
  };
}

function appConfirm(message, {danger = false, ok = 'Confirm', cancel = 'Cancel'} = {}) {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    // v6.70: top-anchored (was bottom sheet) — the on-screen keyboard was
    // covering the input on Android, hiding what the user typed.
    overlay.style.cssText = 'position:fixed;inset:0;z-index:600;background:rgba(0,0,0,.55);display:flex;align-items:flex-start;justify-content:center;padding-top:max(48px, 10vh)';
    overlay.innerHTML = `
      <div style="width:100%;max-width:480px;background:var(--bg2);border-radius:16px;margin:0 16px;padding:22px 20px 16px;box-shadow:0 8px 32px rgba(0,0,0,.5)">
        <div data-dlg-msg style="font-size:15px;color:var(--t1);line-height:1.5;margin-bottom:18px;text-align:center">${esc(message)}</div>
        <div style="display:flex;gap:10px">
          <button id="appConfirmCancel" class="btn btn-block btn-quiet" style="flex:1">${esc(cancel)}</button>
          <button id="appConfirmOk" class="btn btn-block ${danger ? 'btn-destructive' : 'btn-primary'}" style="flex:1">${esc(ok)}</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    // v7.88 A11Y-03: for a DANGEROUS confirm, focus lands on Cancel, so a
    // stray Enter cannot delete or replace anything. Otherwise on OK.
    const release = _wireModal(overlay, {
      labelEl: overlay.querySelector('[data-dlg-msg]'),
      initial: overlay.querySelector(danger ? '#appConfirmCancel' : '#appConfirmOk'),
      onEscape: () => finish(false),
    });
    // Disable buttons after one tap to prevent double-fire on rapid taps
    const finish = result => {
      overlay.querySelector('#appConfirmOk').disabled = true;
      overlay.querySelector('#appConfirmCancel').disabled = true;
      release();
      overlay.remove();
      resolve(result);
    };
    overlay.querySelector('#appConfirmOk').addEventListener('click', () => finish(true));
    overlay.querySelector('#appConfirmCancel').addEventListener('click', () => finish(false));
    overlay.addEventListener('click', e => { if (e.target === overlay) finish(false); });
  });
}

// v6.66: text-input sibling of appConfirm. Resolves with the entered string,
// or null on cancel. Used by Add Variant; generic enough for future prompts.
function appPromptText(message, {placeholder = '', ok = 'OK', cancel = 'Cancel', value = ''} = {}) {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:600;background:rgba(0,0,0,.55);display:flex;align-items:flex-end;justify-content:center;padding-bottom:calc(16px + var(--safe-bottom,0px))';
    overlay.innerHTML = `
      <div style="width:100%;max-width:480px;background:var(--bg2);border-radius:20px 20px 16px 16px;padding:22px 20px 12px;box-shadow:0 -4px 32px rgba(0,0,0,.4)">
        <div data-dlg-msg style="font-size:15px;color:var(--t1);line-height:1.5;margin-bottom:14px;text-align:center">${esc(message)}</div>
        <input autocomplete="off" id="appPromptInput" type="text" placeholder="${esc(placeholder)}" value="${esc(value)}" maxlength="40"
               style="width:100%;box-sizing:border-box;padding:12px 14px;margin-bottom:16px;border-radius:12px;border:1px solid var(--bd);background:var(--bg3);color:var(--t1);font-size:15px">
        <div style="display:flex;gap:10px">
          <button id="appPromptCancel" class="btn btn-block btn-quiet" style="flex:1">${esc(cancel)}</button>
          <button id="appPromptOk" class="btn btn-block btn-primary" style="flex:1">${esc(ok)}</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const input = overlay.querySelector('#appPromptInput');
    // Label the input from the message too — it had a placeholder only,
    // which is not an accessible name.
    const msgEl = overlay.querySelector('[data-dlg-msg]');
    const release = _wireModal(overlay, { labelEl: msgEl, initial: null, onEscape: () => finish(null) });
    if (msgEl) input.setAttribute('aria-labelledby', msgEl.id);
    const finish = result => {
      overlay.querySelector('#appPromptOk').disabled = true;
      overlay.querySelector('#appPromptCancel').disabled = true;
      release();
      overlay.remove();
      resolve(result);
    };
    overlay.querySelector('#appPromptOk').addEventListener('click', () => finish(input.value));
    overlay.querySelector('#appPromptCancel').addEventListener('click', () => finish(null));
    input.addEventListener('keydown', e => { if (e.key === 'Enter') finish(input.value); });
    overlay.addEventListener('click', e => { if (e.target === overlay) finish(null); });
    setTimeout(() => input.focus(), 60);
  });
}

// v8.30 (UI review #3, owner chose "soft tint"): one fixed-size chip per row
// instead of a bare "+" circle and an unexplained coloured dot. Unowned:
// a quiet dashed "+ Own". With a status: icon + name on a wash of the status
// colour. Every chip is the same size whatever it says. It keeps the
// quick-own class, so the long-press guard, the pulse and the tour still find
// it. One tap owns; tapping a status opens a menu of them (v8.71).
function statusChip(id, st) {
  if (!st) return `<button class="quick-own own-chip st-none" data-action="set-status-owned" data-fig-id="${id}" title="Mark owned" aria-label="Mark owned">${icon(ICO.plus, 13, 2.4)}<span>Own</span></button>`;
  const ico = { owned: ICO.check, wishlist: ICO.heart, ordered: ICO.box || ICO.check, 'for-sale': ICO.tag || ICO.check }[st] || ICO.check;
  return `<button class="quick-own own-chip st-${st}" data-action="status-menu" aria-haspopup="menu" data-fig-id="${id}" style="--st:${STATUS_HEX[st]}" title="Change status" aria-label="Status: ${STATUS_LABEL[st]}. Tap to change">${icon(ico, 13, 2.4)}<span>${STATUS_LABEL[st]}</span></button>`;
}

// ─── Status Pulse Animation ──────────────────────────────────────
function triggerPulse(id, status) {
  requestAnimationFrame(() => {
    const badge = document.querySelector(`.fig-card[data-fig-id="${CSS.escape(id)}"] .card-status-btn`) ||
                  document.querySelector(`.fig-card[data-fig-id="${CSS.escape(id)}"] .status-badge`) ||
                  document.querySelector(`:is(.fig-row, .var-row)[data-fig-id="${CSS.escape(id)}"] .quick-own`);
    if (!badge) return;
    const color = status ? STATUS_HEX[status] : 'rgba(255,255,255,.3)';
    badge.style.setProperty('--pulse-color', color + '66');
    badge.classList.remove('pulsing');
    void badge.offsetWidth; // force reflow
    badge.classList.add('pulsing');
    badge.addEventListener('animationend', () => badge.classList.remove('pulsing'), {once: true});
  });
}

// ─── Undo Toast ──────────────────────────────────────────────────
function toastUndo(msg, figId, prevColl) {
  const container = getToastContainer();
  const el = document.createElement('div');
  // v6.04: 'persist' suppresses the 2s fade-out animation. Action toasts
  // run for 5.5s; without persist they were visually gone at 2s but still
  // technically clickable — confusing for users who reach for "Undo" or
  // the suggested action and find nothing there.
  el.className = 'toast has-undo persist';
  const msgSpan = document.createElement('span');
  msgSpan.className = 'toast-msg';
  _fillToast(el, msg, '', msgSpan);   // v8.03: kind glyph
  const btn = document.createElement('button');
  btn.className = 'toast-undo';
  btn.textContent = 'Undo';
  btn.onclick = () => undoStatus(figId);
  el.appendChild(msgSpan);
  el.appendChild(btn);
  el._undoPrev = prevColl;
  el.dataset.figId = figId;
  container.appendChild(el);
  setTimeout(() => { if (el.parentNode) el.remove(); }, 5500);
}

window.undoStatus = id => {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  // Multiple toasts may exist for the same figure (rapid cycling).
  // We want the most recent one — querySelectorAll + last element.
  const allToasts = container.querySelectorAll(`[data-fig-id="${CSS.escape(id)}"]`);
  const toastEl = allToasts[allToasts.length - 1];
  if (!toastEl || !toastEl._undoPrev) return;
  const prev = toastEl._undoPrev;
  // v7.97: restore whenever the snapshot had ANY content (an entry that kept
  // copies/order details but no status used to be deleted by Undo).
  if (Object.keys(prev).length) S.coll[id] = prev;
  else { delete S.coll[id]; }
  saveColl();
  // Remove all toasts for this figure so stale undos can't fire
  allToasts.forEach(el => el.remove());
  toast('↩ Undone');
  if (S.screen === 'figure' && S.activeFig && S.activeFig.id === id) patchDetailStatus();
  else if (!patchFigRow(id)) render();
};

// v6.03: General-purpose action toast — like toastUndo but the button label
// and handler are caller-supplied. v6.04: now uses 'persist' class so the
// toast stays visible the full 5.5s instead of fading at 2s. Currently
// retained for any caller that wants confirm-before-action UX; the loadout
// completeness path now auto-applies and uses a plain toast() instead.
function toastAction(msg, btnLabel, handler) {
  const container = getToastContainer();
  const el = document.createElement('div');
  el.className = 'toast has-undo persist';
  const msgSpan = document.createElement('span');
  msgSpan.className = 'toast-msg';
  _fillToast(el, msg, '', msgSpan);   // v8.03: kind glyph
  const btn = document.createElement('button');
  btn.className = 'toast-undo';
  btn.textContent = btnLabel;
  btn.onclick = () => {
    try { handler(); } catch {}
    if (el.parentNode) el.remove();
  };
  el.appendChild(msgSpan);
  el.appendChild(btn);
  container.appendChild(el);
  setTimeout(() => { if (el.parentNode) el.remove(); }, 5500);
}

// ─── Update Available Banner ─────────────────────────────────────
// Shown when SW fires UPDATE_AVAILABLE. Persists until tapped or app restarts.
function showUpdateBanner(version) {
  if (document.getElementById('updateBanner')) return; // already showing
  const el = document.createElement('div');
  el.id = 'updateBanner';
  el.style.cssText = `
    position:fixed;bottom:calc(56px + var(--safe-bottom, 0px));left:12px;right:12px;
    z-index:290;
    background:var(--acc);color:var(--btn-t);
    border-radius:14px;
    padding:12px 16px;
    display:flex;align-items:center;gap:10px;
    box-shadow:0 4px 24px rgba(0,0,0,.45);
    font-size:14px;font-weight:600;
    animation:toastIn 0.3s ease-out;
    cursor:pointer;
  `;
  el.innerHTML = `
    <span style="flex:1">✦ ${version ? `Version ${String(version).replace(/[^\w.]/g, '')} is ready` : 'Update ready'} — tap to restart</span>
    <button id="updateBannerDismiss" style="background:rgba(0,0,0,.18);border:none;border-radius:8px;color:inherit;font-size:12px;font-weight:700;padding:5px 10px;cursor:pointer;flex-shrink:0">Later</button>
  `;
  el.addEventListener('click', async e => {
    if (e.target.id === 'updateBannerDismiss') { el.remove(); return; }
    if (el.dataset.busy) return;
    el.dataset.busy = '1';
    const msg = el.querySelector('span');
    msg.textContent = '✦ Updating…';
    el.querySelector('#updateBannerDismiss')?.remove();
    // v8.26: a new version waits until asked (sw.js no longer skips waiting
    // on its own). Activate it, then reload once it controls the page.
    const reg = await navigator.serviceWorker?.getRegistration?.().catch(() => null);
    if (reg && reg.waiting) {
      navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
      // v8.34 (owner-reported): the new version can't take over while the old
      // worker still has a download open. Stop this page's loads (images still
      // arriving — unfinished <img>s lose their src, which cancels them) so those
      // downloads end, then ask. The old 4 s fallback just
      // reloaded into the old version with the banner back — it looked like the
      // tap did nothing — so now the banner says what's happening instead.
      try { window.stop(); } catch {}
      document.querySelectorAll('img').forEach(i => { if (!i.complete) { i.removeAttribute('srcset'); i.removeAttribute('src'); } });
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      setTimeout(() => { if (reg.waiting) msg.textContent = '✦ Still finishing a download — this can take a minute. It will restart on its own.'; }, 6000);
    } else window.location.reload();
  });
  document.body.appendChild(el);
}


// v7.88 A11Y-02: accessible name for a figure row/card. The row is the app's
// core navigation control but was a bare <div data-action> — no role, no
// tabindex, no key handling — so keyboard, switch-access and many
// screen-reader users could not open a figure at all (WCAG 2.1.1, 4.1.2).
// The name says WHICH figure and its current status, and in select mode what
// activating it will do, because a list is dozens of otherwise-identical rows.
function figA11yLabel(f, c) {
  const parts = [f.name];
  if (f.line) parts.push(ln(f.line));
  if (f.wave) parts.push('wave ' + f.wave);
  const st = c && c.status ? STATUS_LABEL[c.status] : null;
  parts.push(st || 'not in collection');
  const verb = S.selectMode
    ? (S.selected && S.selected.has && S.selected.has(f.id) ? 'selected. Toggle selection' : 'Select')
    : 'Open details';
  return esc(parts.join(', ') + '. ' + verb);
}

function patchFigRow(id) {
  window.cancelLongPress?.();  // v6.73: see render() — same mid-touch rebuild hazard
  const c = S.coll[id] || {};
  const statusCls = Object.hasOwn(STATUS_LABEL, c.status || '') ? c.status : '';   // v8.23 (#8): a class attribute — known values only
  const copyN = entryCopyCount(c);
  const eId = esc(id);
  const jId = jsArg(id);
  // Shared bit: rebuild the name's inline ×N pill inside a parent element.
  // The name HTML is `escapedName` + optional count span. Since patchFigRow
  // can be called for either view, factor the "update the name" step out.
  // v8.36: the same badges a full render draws (copies, variants, loadout,
  // note) — this used to rebuild only ×N, so a status tap wiped the rest.
  // Row: <span name> + badges. Card: the badges sit in the meta line after the
  // year (the 2-line clamped name would hide them), so only they are redrawn.
  const fig = figById(id);
  const updateRowName = (nameEl) => {
    if (!nameEl) return;
    nameEl.innerHTML = `<span class="fig-name-text">${esc(fig ? fig.name : id)}</span>` + (fig ? rowNameBadges(fig, c) : '');
  };
  const updateCardBadges = (metaEl) => {
    if (!metaEl || !fig) return;
    [...metaEl.children].forEach(ch => { if (!ch.classList.contains('card-meta-text')) ch.remove(); });
    metaEl.insertAdjacentHTML('beforeend', cardNameBadges(fig, c));
  };

  // v8.68: a variant's line under its original, and the dots on the original.
  const nested = _patchVariant(fig, c);

  // Try list view row
  const row = document.querySelector(`.fig-row[data-fig-id="${CSS.escape(id)}"]`);
  if (row) {
    const thumb = row.querySelector('.fig-thumb');
    if (thumb) {
      // v4.92: preserve the stacked-thumbnail classes when re-applying status.
      let cls = 'fig-thumb ' + statusCls;
      if (copyN > 1) cls += ' has-stack';
      thumb.className = cls.trim();
    }
    updateRowName(row.querySelector('.fig-name'));
    const actions = row.querySelector('.fig-actions');
    if (actions) {
      const isNew = S.newFigIds.has(id);
      // v6.70: VAR badge retired — variant info now lives in the nested
      // row/strip presentation, not a per-copy free-text flag.
      actions.innerHTML =
        (isNew ? '<div style="font-size:var(--fs-badge);font-weight:700;color:var(--acc);letter-spacing:0.5px">NEW</div>' : '') +
        (c.status
          ? statusChip(id, c.status) : statusChip(id, ''));   // v8.30
    }
    // v7.22: keep the swipe panel's active-button highlight in sync too —
    // otherwise reopening it after a quick tier-1/2 swipe commit (which
    // closes the panel immediately) would show the status it had BEFORE
    // that commit, not the one it was just set to.
    const panel = row.closest('.fig-row-wrap')?.querySelector('.fig-swipe-panel');
    if (panel) {
      panel.querySelectorAll('.fig-swipe-btn').forEach(btn => {
        const key = btn.dataset.swipeDo;
        const active = key !== 'detail' && c.status === key;
        btn.classList.toggle('active', active);
        btn.style.setProperty('--status-color', active ? STATUS_HEX[key] : '');
      });
    }
    updateNavBadge();
    return true;
  }

  // Try grid view card
  const card = document.querySelector(`.fig-card[data-fig-id="${CSS.escape(id)}"]`);
  if (card) {
    let cardCls = 'fig-card ' + statusCls;
    if (copyN > 1) cardCls += ' has-stack';
    // No has-stack-3plus on cards — all multi-copy uses standard 2-layer stack
    card.className = cardCls.trim();
    updateCardBadges(card.querySelector('.card-fig-meta'));
    const badge = card.querySelector('.card-status-btn') || card.querySelector('.status-badge');
    if (badge) {
      badge.className = (badge.classList.contains('card-status-btn') ? 'card-status-btn' : 'status-badge') + ' ' + statusCls;
      // v7.87 BUG-01. This used to be badge.setAttribute('onclick', ...).
      // script-src has had no 'unsafe-inline' since v7.00, so the handler
      // never ran AND data-action was never updated: a card first marked
      // with the + button kept data-action="set-status-owned", so the next
      // tap called setStatus(id,'owned') again — which setStatus treats as
      // a repeat of the current status and toggles ownership OFF. In grid
      // view the commonest action did the opposite of what it says. The
      // list view rebuilt its button with the right data-action, which is
      // why only grid was affected. Every patch also logged a CSP violation.
      badge.dataset.action = c.status ? 'status-menu' : 'set-status-owned';
      badge.dataset.figId = id;   // raw id: dataset assignment needs no HTML escaping
      badge.innerHTML = c.status
        ? `<div class="fig-status-dot ${statusCls}"></div>`
        : `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`;
    }
    updateNavBadge();
    return true;
  }

  if (nested) updateNavBadge();
  return nested;
}

// v8.28 (UI review #1): after a status change made in place (row dot, detail
// pill) every count on screen updates together. This used to write the OWNED
// count into the FIRST badge it found — the "All" catalog badge (1363 → 1) —
// while the header's "N Owned" and the Collection badge stayed stale until the
// next full render.
function updateNavBadge() {
  const st = getStats();
  const all = document.querySelector('.bottom-nav [data-badge="all"]');
  const col = document.querySelector('.bottom-nav [data-badge="collection"]');
  if (all) all.textContent = st.total;
  if (col) col.textContent = st.owned + st.ord + st.sale;
  const wl = document.querySelector('.bottom-nav [data-badge="wishlist"]');
  if (wl) wl.textContent = st.wish;
  const hdr = document.getElementById('hdrStats');
  if (hdr) hdr.textContent = `${st.total} Figures · ${st.owned} Owned`;
}
// § RENDER-CORE ── render(), renderLoading(), renderMain(), renderContent() ──
const $ = id => document.getElementById(id);
const app = () => document.getElementById('app');

// v8.22 (review #5): renders nobody asked for — a background sync finishing,
// the phone going on/offline — rebuilt the page under whatever field was
// being typed in, dropping focus and the keyboard mid-note. They now wait
// until focus leaves the field.
let _bgRenderQueued = false;
function _typingInField() {
  const a = document.activeElement;
  if (!a || a === document.body) return false;
  if (a.isContentEditable || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT') return true;
  return a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|range|color|file)$/i.test(a.type || '');
}
function renderBackground() {
  if (!_typingInField()) { render(); return; }
  if (_bgRenderQueued) return;
  _bgRenderQueued = true;
  const onOut = () => setTimeout(() => {
    if (_typingInField()) return;      // moved to another field: keep waiting
    document.removeEventListener('focusout', onOut, true);
    _bgRenderQueued = false;
    render();
  }, 0);
  document.addEventListener('focusout', onOut, true);
}

function render() {
  // v6.73: a rebuild mid-touch orphans the long-press cancel path — see
  // cancelLongPress in handlers.js. Clearing here is always safe: any
  // legitimate long-press has no render between touchstart and fire.
  window.cancelLongPress?.();
  try {
    // v5.04: stagger animation gate. Only fires when render is preceded by
    // navigation (tab change, line change, search clear, etc.) — NOT when
    // a status toggle or in-place patch triggers a render. Without this,
    // every status tap re-plays the entrance animation, which is annoying.
    if (S._justNavigated) {
      app().setAttribute('data-stagger', '1');
      // v6.24: reverse stagger — bottom items animate first.
      // v7.24 fix: STAGGER_CAP was being applied to the PER-ROW delay
      // (`min(last-i, CAP)`), not to which rows get staggered at all. For
      // a short list (Lines, ~10 items) `last` is small, so `last-i` never
      // actually reaches the cap and every item gets a real, distinct
      // delay — the intended wave. For a long list (All/Collection,
      // hundreds+) EVERY visible row is near the TOP, meaning `last-i` is
      // huge for all of them, so they ALL clamped to the same maxed-out
      // delay and just faded in together — no stagger, just a pause then
      // a simultaneous fade. That's the "never as smooth as Lines"
      // symptom. Fix: cap the EFFECTIVE list length to the stagger window
      // first, then compute delay within that — only the rows actually
      // visible after a fresh scroll-to-top navigation participate; rows
      // beyond the window get no explicit delay (CSS defaults to 0, which
      // is correct — they're off-screen until scrolled to regardless).
      requestAnimationFrame(() => {
        const STAGGER_CAP = 11;
        const nodes = app().querySelectorAll('.fig-row,.fig-card,.line-card,.line-row,.subline-card');
        const effectiveLast = Math.min(nodes.length - 1, STAGGER_CAP);
        for (let i = 0; i <= effectiveLast; i++) {
          nodes[i].style.setProperty('--stagger-i', effectiveLast - i);
        }
      });
      setTimeout(() => { try { app().removeAttribute('data-stagger'); } catch {} }, 600);
    }
    if (!S.loaded) { renderLoading(); return; }
    if (S.screen === 'figure' && S.activeFig) { renderDetail(); return; }
    renderMain();
  } catch(e) {
    console.error('Render error:', e);
    app().innerHTML = `<div style="padding:40px 20px;text-align:center">
      <div class="state-ico" style="color:var(--rd)">${icon(ICO.alert,40,1.75)}</div>
      <div style="color:var(--rd);font-size:16px;font-weight:600;margin-bottom:8px">Something went wrong</div>
      <div class="text-dim text-sm" style="margin-bottom:16px;line-height:1.6">${esc(e.message)}</div>
      <button class="retry-btn" data-action="recover-to-main">Recover</button>
    </div>`;
  }
}

function renderLoading() {
  const skeletonCards = Array(6).fill('').map((_, i) =>
    `<div class="skeleton-card" style="animation-delay:${i * 0.1}s"></div>`
  ).join('');
  app().innerHTML = `
    <div style="height:100%;display:flex;flex-direction:column;background:var(--bg)">
      <div class="skeleton-header">
        <div class="skeleton-circle"></div>
        <div class="skeleton-text">
          <div class="skeleton-text-line" style="width:55%"></div>
          <div class="skeleton-text-line" style="width:80%"></div>
        </div>
      </div>
      <div class="skeleton-bar" style="width:70%;margin-bottom:4px"></div>
      <div class="skeleton-bar" style="width:40%;margin-bottom:12px;height:8px"></div>
      ${S.fetchError ? `
        <div style="text-align:center;padding:40px 20px">
          <div class="state-ico" style="color:var(--rd)">${icon(ICO.sync,40,1.75)}</div>
          <div style="color:var(--rd);font-size:14px;font-weight:600;margin-bottom:8px">Could not load figures</div>
          <div class="text-dim text-sm" style="margin-bottom:24px;line-height:1.6">Check your connection and try again.</div>
          <button class="retry-btn" data-action="retry-fetch">Retry</button>
        </div>
      ` : `
        <div class="skeleton-grid">${skeletonCards}</div>
        <div style="text-align:center;padding:8px 0">
          <div class="loading-text" style="font-size:11px;color:var(--t3);letter-spacing:1px">Loading catalog…</div>
        </div>
      `}
    </div>`;
}

function renderMain() {
  // Capture scroll before wiping DOM — but NOT while a sheet is open
  // (content behind sheet may have changed due to filter, causing stale scroll)
  // and NOT when returning from detail screen (its scrollTop is the figure
  // detail's scroll position, not the list's — savedScroll handles that case).
  const _prevCa = document.getElementById('contentArea');
  const _returningFromDetail = !!S._returningFromDetail;
  if (_returningFromDetail) S._returningFromDetail = false;
  // v6.57: scope-aware scroll preservation. The old logic preserved scrollTop
  // across ANY re-render that wasn't sheet-open or detail-return. But when the
  // list scope changes (lines → subline → all → collection, or activeLine
  // switches), the contentArea is showing different items even though the DOM
  // element is the same — restoring the previous scrollTop dumps the user
  // somewhere unrelated. We only preserve scroll when the scope key matches.
  const _listKey = _scopeKey();
  const _prevListKey = S._lastListKey || '';
  const _scopeMatches = _listKey === _prevListKey;
  // v6.97: per-scope scroll memory. The scope-match check resets scroll to top
  // whenever the scope key changes — right when drilling INTO a new scope (a
  // subline should open at the top), but wrong when popping BACK out (lines →
  // line → subline → back should land where you left the parent list). So we
  // remember each scope's scrollTop as we leave it and restore it on return; a
  // brand-new scope has no memory and still opens at the top. (This is what the
  // detail-screen savedScroll already does for figure→list; it never covered
  // the line→subline drill-down within the main screen, hence the lines tab not
  // holding position while the flat tabs did.)
  S._scrollMemory = S._scrollMemory || {};
  if (_prevCa && _prevListKey && !S.sheet && !_returningFromDetail) {
    S._scrollMemory[_prevListKey] = _prevCa.scrollTop;
  }
  const _returningToKnownScope = !_scopeMatches &&
    Object.prototype.hasOwnProperty.call(S._scrollMemory, _listKey);
  // v8.65 FIX: opening or closing any sheet (Menu, Sort…) sent the list back to
  // the top — a redraw with a sheet open always started there, in case a filter
  // had changed the list. Now it starts at the top only when the search, sort or
  // filters did change.
  const _sameView = S._lastViewKey === undefined || S._lastViewKey === _viewKey();
  const _preservedScroll = (_prevCa && !_returningFromDetail)
    ? (_scopeMatches ? (_sameView ? _prevCa.scrollTop : 0)
                     : (_returningToKnownScope ? S._scrollMemory[_listKey] : 0))
    : 0;

  const stats = getStats();
  // v7.100: Filter/Sort do nothing on the Lines grid — hide them there (search widens to fill the row).
  const onLinesHome = S.tab === 'lines' && !S.activeLine;
  const sortBase = S.sortBy === 'expected' ? 'Expected' : S.sortBy === 'added-desc' ? 'Added' : S.sortBy.includes('year') ? 'Year' : S.sortBy === 'wave' ? 'Wave' : S.sortBy === 'origin' ? 'Country' : S.sortBy.includes('name') ? 'Name' : 'Price';
  const sortDesc = /-desc$/.test(S.sortBy);
  const sortLabel = sortBase + (sortDesc ? ' ↓' : ' ↑');   // v7.100: show the direction
  const hf = hasFilters();
  // v7.96: the Filter button's active state means a FILTER is set — typing a
  // search no longer lights it (hasFilters() also counts S.search).
  const filtersOnly = filtersSet();
  const syncCls = S.isOffline ? 'offline' : (S.syncStatus === 'syncing' ? 'syncing' : S.syncStatus === 'ok' ? 'sync-ok' : S.syncStatus === 'err' ? 'sync-err' : '');
  const syncClick = S.isOffline ? 'sync-offline' : 'sync-now';
  const syncTitle = S.isOffline ? 'Offline' : 'Sync';

  const themeTitles = getThemeTitles();
  const themeIcon = getThemeIcon();
  const hasTitleCycle = themeTitles.length > 1;
  const titleClick = hasTitleCycle
    ? 'title-cycle'
    : (S.theme === 'eternia'   ? 'title-tap-eternia'   :
       S.theme === 'heman'     ? 'title-tap-heman'     :
       /* v7.72: 'title-tap-grayskull' branch removed with the retired green theme */
       S.theme === 'skeletor'  ? 'title-tap-skeletor'  :
       S.theme === 'light'     ? 'title-tap-light'     : 'go-home');

  let html = `
  <div class="offline-banner${S.isOffline ? ' visible' : ''}" id="offlineBanner">
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M1 1l22 22M16.72 11.06A10.94 10.94 0 0119 12.55M5 12.55a10.94 10.94 0 015.17-2.39M10.71 5.05A16 16 0 0122.58 9M1.42 9a15.91 15.91 0 014.7-2.88M8.53 16.11a6 6 0 016.95 0M12 20h.01"/></svg>
    Offline — showing cached data
  </div>
  ${store.isBroken && store.isBroken() && !S.storageDismissed ? `
  <div class="storage-banner" role="alert">
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M12 9v4M12 17h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/></svg>
    <span style="flex:1">Storage unavailable — your changes won't persist after closing the app. Common in private/incognito browsing.</span>
    <button data-action="dismiss-storage-banner" aria-label="Dismiss">×</button>
  </div>` : ''}
  ${S._saveFailed ? `
  <div class="storage-banner" role="alert">
    <span style="flex:1">${S._saveFailed === 'lost'
      ? 'This device is out of storage, so your latest changes are not being saved. Free up space, then make a backup.'
      : 'This device is low on storage. Your changes are being kept in a spare spot for now — free up space, then make a backup.'}</span>
    <button class="banner-act" data-action="open-sheet" data-sheet="backup">Back up</button>
  </div>` : ''}
  ${S._collReadFailed ? `
  <div class="storage-banner" role="alert">
    <span style="flex:1">Couldn’t open your saved collection. Close the app completely and open it again. Until then nothing you change is saved, so your collection stays safe.</span>
  </div>` : ''}
  <div class="top-bar" id="topBar">
    <div class="header-row">
      <div class="logo-group">
        <img src="${themeIcon}" alt="" class="logo-icon" data-action="home-icon" style="cursor:pointer">
        <div>
          <div class="logo-title font-display text-gold" data-action="${titleClick}" style="cursor:pointer;user-select:none">${themeTitles[S.titleIdx % themeTitles.length]}</div>
          <div class="logo-subtitle text-dim text-upper"><span id="hdrStats">${stats.total} Figures · ${stats.owned} Owned</span><span>·</span><span class="text-gold" style="text-transform:none">v8.72</span></div>
        </div>
      </div>
      <div class="header-actions">
        ${S.isOffline ? `<button class="icon-btn ${syncCls}" title="${syncTitle}" aria-label="Offline" data-action="${syncClick}">${icon(ICO.sync,16)}</button>` : ''}
        ${/* v8.29 (UI review #11, option A): refreshing the catalog moved to Menu →
             "Update figure catalog"; the header keeps only the offline indicator. */ ''}
        ${/* v8.65: Print sits here on every screen (was a button inside a line only) */
          S.selectMode || S.editingOrder ? '' : `<button class="icon-btn" title="Print this screen" aria-label="Print this screen" data-action="print-checklist">${icon(ICO.printer,18)}</button>`}
        <button class="icon-btn" title="Menu" aria-label="${backupDue() ? 'Menu (backup due)' : 'Menu'}" data-action="open-sheet" data-sheet="menu">${icon(ICO.menu,20)}${backupDue() ? '<span class="menu-dot" aria-hidden="true"></span>' : ''}</button>
      </div>
    </div>
    <div class="search-bar-wrap" id="searchBar">
    <div class="search-row">
      <div class="search-wrap">
        <span class="search-icon">${icon(ICO.search,16)}</span>
        <input id="searchInput" value="${esc(S.search)}" placeholder="Search…" aria-label="${S.activeLine ? 'Search '+esc(ln(S.activeLine)) : 'Search figures'}" data-input-action="on-search" data-keydown-action="search-blur-on-enter" type="search" inputmode="search" enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
        ${S.search ? `<button class="search-clear" data-action="clear-search" aria-label="Clear search">${icon(ICO.x,14)}</button>` : ''}
        <button class="search-scan" data-action="open-barcode-scanner" title="Scan a barcode" aria-label="Scan barcode">${icon(ICO.qr,16)}</button>
      </div>
      ${onLinesHome ? '' : `<button class="filter-btn ${filtersOnly?'active':''}" data-action="open-sheet" data-sheet="filter" aria-label="${filtersOnly ? 'Filters (active)' : 'Filters'}">
        ${icon(ICO.filter,18)}${filtersOnly ? '<span class="filter-dot"></span>' : ''}
      </button>
      <button class="sort-btn" data-action="open-sheet" data-sheet="sort" aria-label="Sort: ${sortBase}, ${sortDesc ? 'descending' : 'ascending'}">
        ${icon(ICO.sort,18)}<span class="sort-label">${sortLabel}</span>
      </button>`}
    </div>
    </div>
    ${S.activeLine ? renderBreadcrumb() : ''}
  </div>

  <!-- Content -->
  <div class="content-area" id="contentArea">
    <div id="topSpacer"></div>
    ${renderContent()}
  </div>

  <div class="bottom-nav${S.selectMode ? ' hidden' : ''}" id="bottomNav">
    ${renderNavBtn('lines', ICO.lines, 'Lines')}
    ${renderNavBtn('all', ICO.list, 'All', `<span class="badge" data-badge="all">${stats.total}</span>`)}
    ${renderNavBtn('collection', ICO.shelf, 'Collection', `<span class="badge" data-badge="collection">${stats.owned + stats.ord + stats.sale}</span>`)}
    ${renderNavBtn('wishlist', ICO.heart, 'Wishlist', `<span class="badge" data-badge="wishlist">${stats.wish}</span>`)}
  </div>`;

  if (isSelecting()) html += renderSelectActionbar();
  if (S.sheet) html += renderSheet();
  app().innerHTML = html;

  // Re-apply visible class to sheet overlay (innerHTML wipes it)
  if (S.sheet) {
    const el = document.getElementById('sheetOverlay');
    if (el) requestAnimationFrame(() => el.classList.add('visible'));
  }

  // Set top spacer height to match fixed top bar, so content starts below it.
  // Fixed elements can return stale offsetHeight synchronously after innerHTML
  // on Android — run three passes: immediate + two rAFs to guarantee accuracy.
  const tb = document.getElementById('topBar');
  const bn = document.getElementById('bottomNav');
  const ca = document.getElementById('contentArea');
  const ts = document.getElementById('topSpacer');
  const applySpacerHeight = () => {
    if (!ts || !tb) return;
    const h = tb.offsetHeight;
    if (h > 0) ts.style.height = h + 'px';
  };
  applySpacerHeight();
  requestAnimationFrame(() => { applySpacerHeight(); requestAnimationFrame(applySpacerHeight); });

  // ResizeObserver keeps the spacer in sync whenever topBar changes height
  // (e.g. search bar slide-in/out, title wrap on small screens). Fennec and
  // older Android WebViews are unreliable with RO inside rAF so we keep the
  // triple-rAF above as the guaranteed initial-frame path and let RO handle
  // subsequent dynamic changes only.
  if ('ResizeObserver' in window) {
    if (window._topBarRO) window._topBarRO.disconnect();
    window._topBarRO = new ResizeObserver(() => {
      const t = document.getElementById('topBar');
      const s = document.getElementById('topSpacer');
      if (t && s) { const h = t.offsetHeight; if (h > 0) s.style.height = h + 'px'; }
    });
    if (tb) window._topBarRO.observe(tb);
  }

  // Re-apply immersive state after innerHTML rebuild
  if (S.barsHidden && !S.sheet) {
    if (tb) tb.classList.add('immersive-hide');
    if (bn) bn.classList.add('immersive-hide');
  } else {
    // Explicitly clear — covers the back-button case where S.barsHidden was
    // reset to false in popstate but the CSS class persisted across the render.
    if (tb) tb.classList.remove('immersive-hide');
    if (bn) bn.classList.remove('immersive-hide');
  }

  // Restore scroll — savedScroll from fig nav takes priority; else preserve across renders
  if (ca) {
    // v8.65 FIX: only the first 80 figures are in the page at this point, so a
    // place further down was cut to the end of those. Draw the rest first.
    const restoreTo = top => {
      if (top > ca.scrollHeight - ca.clientHeight) _fillList?.();
      ca.scrollTop = top;
    };
    if ((S.savedScroll || S._lastDetailFigId) && S.screen === 'main') {
      // v7.85: the highlight used to live behind `S.savedScroll &&`, but
      // ui-sheets.js only records savedScroll when scrollTop > 0 — so
      // returning to a list that was already at the top gave no highlight
      // at all. _lastDetailFigId alone is enough to want one.
      if (S.savedScroll) restoreTo(S.savedScroll);
      S.savedScroll = 0;
      // v6.40: after swiping through figures, scroll the list to the last
      // viewed figure and briefly highlight it so the user knows where they are.
      if (S._lastDetailFigId) {
        const figId = S._lastDetailFigId;
        S._lastDetailFigId = null;
        requestAnimationFrame(() => {
          // v7.85: a BARE [data-fig-id] selector matched .fig-row-wrap first
          // (render.js ~1303 puts the id on the wrapper), and the wrapper has
          // no background of its own while its .fig-row child is deliberately
          // opaque. The old background-based flash therefore painted BEHIND
          // the row and the only yellow that escaped was the wrapper's
          // border-bottom strip — reported as "a yellow line underlines the
          // figure". Target the actual card/row, and drive the flash off an
          // inset box-shadow so an opaque child can never mask it again.
          const figEl = ca.querySelector(`.fig-row[data-fig-id="${CSS.escape(figId)}"]`)
                     || ca.querySelector(`.fig-card[data-fig-id="${CSS.escape(figId)}"]`)
                     || ca.querySelector(`.var-row[data-fig-id="${CSS.escape(figId)}"]`)
                     || ca.querySelector(`:is(.fig-row, .fig-card)[data-fig-id="${CSS.escape(figById(figId)?.variantOf || '')}"]`)   // v8.68
                     || ca.querySelector(`[data-fig-id="${CSS.escape(figId)}"]`)?.querySelector('.fig-row, .fig-card')
                     || ca.querySelector(`[data-fig-id="${CSS.escape(figId)}"]`);
          if (!figEl) return;
          figEl.scrollIntoView({ block: 'nearest' });
          figEl.classList.add('fig-return-highlight');
          setTimeout(() => figEl.classList.remove('fig-return-highlight'), 1600);
        });
      }
    } else if (_preservedScroll > 0 && (!S._justNavigated || _returningToKnownScope)) {
      // v6.97: normally suppressed during a navigation (_justNavigated) so a
      // forward drill-down starts at the top — but when we're returning to a
      // scope we have a remembered position for, apply it even though the
      // back-nav set _justNavigated. _preservedScroll is already scope-correct.
      restoreTo(_preservedScroll);
    }
    S._justNavigated = false;
  }

  // Immersive scroll: hide/show bars via transform only — no layout changes.
  // v8.65 FIX: the search row also used to fold its height away here. The spacer
  // above the list follows the bar's height, so the whole list was laid out again
  // on every frame of the fold, while it was scrolling — the jerk. The bar slides
  // off whole now, search row included.
  if (ca) {
    let lastScrollTop = ca.scrollTop;
    let _suppressed = true; // suppress initial scroll events from restore
    let _lastToggleTs = 0;  // v4.95: hysteresis timer to prevent header flashing
    requestAnimationFrame(() => { _suppressed = false; lastScrollTop = ca.scrollTop; });
    ca._scrollHandler && ca.removeEventListener('scroll', ca._scrollHandler);
    ca._scrollHandler = () => {
      if (_suppressed || S.editingOrder) return;
      const tb = document.getElementById('topBar');
      const bn = document.getElementById('bottomNav');
      if (!tb || !bn) return;
      const st = ca.scrollTop;
      const delta = st - lastScrollTop;
      lastScrollTop = st;
      const nearBottom = ca.scrollHeight - st - ca.clientHeight < 30;
      if (nearBottom) {
        if (S.barsHidden) {
          tb.classList.remove('immersive-hide');
          bn.classList.remove('immersive-hide');
          S.barsHidden = false;
          _lastToggleTs = Date.now();
        }
        return;
      }
      const now = Date.now();
      // v6.33: the lock matches the topBar's CSS transition (v8.65: 200ms). Previously the unlock fired before the
      // transform finished, and any tiny upward inertia bounce
      // (delta < -8) re-showed the bar mid-hide. Result was a visible
      // oscillation when the user started scrolling on All / Collection.
      // The down-threshold is also raised from 1px to 6px so the hide
      // requires a deliberate downward gesture, not finger-jitter.
      if (now - _lastToggleTs < 220) {
        _scheduleIdleShow();
        return;
      }
      // Scroll down: hide on a committed downward movement (>=6px) and
      // only after the user has scrolled past the topBar height. Below
      // that, the bar staying visible is the right answer anyway.
      if (delta > 6 && st > 60 && !S.barsHidden) {
        tb.classList.add('immersive-hide');
        bn.classList.add('immersive-hide');
        S.barsHidden = true;
        _lastToggleTs = now;
      // Scroll up: require 12px to filter held-finger micro-jitter and
      // the natural inertia bounce-back that happens right after hide.
      } else if ((delta < -12 || st < 20) && S.barsHidden) {
        tb.classList.remove('immersive-hide');
        bn.classList.remove('immersive-hide');
        S.barsHidden = false;
        _lastToggleTs = now;
      }
      _scheduleIdleShow();
    };
    // Idle show: bars reappear 10s after scrolling stops or any screen activity.
    // v8.07: was 2.5s (owner: too quick — the list barely got the full screen).
    // Scrolling up, or reaching the top or bottom, still brings them back at once.
    let _idleTimer = null;
    function _scheduleIdleShow() {
      if (_idleTimer) clearTimeout(_idleTimer);
      _idleTimer = setTimeout(() => {
        if (!S.barsHidden) return;
        const tb2 = document.getElementById('topBar');
        const bn2 = document.getElementById('bottomNav');
        if (!tb2 || !bn2) return;
        tb2.classList.remove('immersive-hide');
        bn2.classList.remove('immersive-hide');
        S.barsHidden = false;
        _lastToggleTs = Date.now();
      }, 10000);
    }
    ca._bumpIdleTimer = _scheduleIdleShow;
    ca.addEventListener('scroll', ca._scrollHandler, {passive: true});

    // v6.22: bump the idle-show timer on user interactions other than scroll.
    // Without this, tapping a status or invoking the long-press menu while
    // bars are hidden would still fire the 3.5s timer mid-action, popping
    // the bars back in unexpectedly. click covers taps; contextmenu is what
    // the long-press handler dispatches.
    ca._bumpHandler && ca.removeEventListener('click', ca._bumpHandler);
    ca._bumpHandler && ca.removeEventListener('contextmenu', ca._bumpHandler);
    ca._bumpHandler = () => { if (ca._bumpIdleTimer) ca._bumpIdleTimer(); };
    ca.addEventListener('click', ca._bumpHandler, {passive: true, capture: true});
    ca.addEventListener('contextmenu', ca._bumpHandler, {passive: true, capture: true});


    // Long-press context menu on figure rows and cards
    requestAnimationFrame(() => {
      document.querySelectorAll('.fig-row[data-fig-id], .fig-card[data-fig-id]').forEach(el => {
        if (el._lpBound) return;
        el._lpBound = true;
        initLongPress(el, el.dataset.figId);
      });
    });
  }
}

// v8.65: pull down to update is back (owner) — see initPullToUpdate in
// handlers.js. (v7.89 had removed it.)

function renderSelectActionbar() {
  const n = S.selected.size;
  const totalVisible = getSortedFigs().length;
  const allSelected = n > 0 && n === totalVisible;
  const dis = n ? '' : 'disabled';
  // Confirmation state — replace entire actionbar content
  if (S.confirmClear) {
    return `<div class="select-actionbar visible">
      <div class="sa-row" style="flex:1">
        <span style="flex:1;font-size:13px;font-weight:600;color:var(--t1)">Remove status from ${n} figure${n===1?'':'s'}?</span>
        <button data-action="cancel-confirm-clear"
          style="padding:10px 16px;border-radius:10px;border:1px solid var(--bd);background:var(--bg3);color:var(--t2);font-size:13px;font-weight:600">
          Cancel
        </button>
        <button data-action="confirm-batch-clear"
          style="padding:10px 18px;border-radius:10px;border:2px solid var(--rd);background:color-mix(in srgb,var(--rd) 18%,var(--bg3));color:var(--rd);font-size:13px;font-weight:800">
          Clear
        </button>
      </div>
    </div>`;
  }

  const statusRow = STATUSES.map(s =>
    `<button class="sa-status-btn" ${dis} style="--st-c:${STATUS_HEX[s]}"
      data-action="batch-set-status" data-status="${s}">${STATUS_LABEL[s]}</button>`
  ).join('');
  let anySelectedHasPhotos = false;
  for (const id of S.selected) {
    if ((S.customPhotos[id] || []).length) { anySelectedHasPhotos = true; break; }
  }
  return `<div class="select-actionbar visible">
    <div class="sa-row">
      <span class="count">${n}</span>
      <button data-action="select-all-visible" title="${allSelected ? 'Deselect all' : 'Select all'}">
        ${allSelected ? 'None' : 'All'}
      </button>
      <button class="primary" ${dis} data-action="open-batch-editor" style="flex:1">
        ${icon(ICO.edit, 14)} Batch Edit…
      </button>
      ${anySelectedHasPhotos ? `<button data-action="batch-delete-photos"
        style="padding:9px 12px;border-radius:10px;border:1px solid color-mix(in srgb,var(--rd) 35%,var(--bd));background:color-mix(in srgb,var(--rd) 6%,var(--bg3));color:var(--rd);font-size:12px;font-weight:600;flex-shrink:0">
        ${icon(ICO.trash,12)} Photos
      </button>` : ''}
      <button ${dis} data-action="begin-confirm-clear"
        style="padding:9px 14px;border-radius:10px;border:2px solid color-mix(in srgb,var(--rd) 50%,var(--bd));background:color-mix(in srgb,var(--rd) 10%,var(--bg3));color:var(--rd);font-size:13px;font-weight:800;flex-shrink:0">
        Clear
      </button>
      <button data-action="exit-select"
        style="padding:9px 14px;border-radius:10px;border:1px solid color-mix(in srgb,var(--gn) 40%,var(--bd));background:color-mix(in srgb,var(--gn) 12%,var(--bg3));color:var(--gn);font-size:13px;font-weight:800;flex-shrink:0">
        Done
      </button>
    </div>
    <div class="sa-status-row">${statusRow}</div>
  </div>`;
}

// v8.31: icon above label, count as a badge on the icon — with four tabs the
// side-by-side "icon label count" groups had different widths, so the gaps
// looked uneven and Wishlist ran into the edge. Every tab now has an icon.
function renderNavBtn(key, ico, label, extra='') {
  const active = (S.tab === key && !S.activeLine) || (key === 'lines' && S.activeLine && S.tab === 'all');
  return `<button class="${active?'active':''}" data-action="nav-to" data-target="${esc(key)}"${active ? ' aria-current="page"' : ''}><span class="nav-ico">${icon(ico,20,active?2.4:1.6)}${extra}</span><span class="nav-label">${label}</span></button>`;
}

function renderBreadcrumb() {
  let html = '<div class="breadcrumb">';
  // v4.91: "Lines" and the line-name crumb now use explicit state-setting
  // handlers instead of relying on history.back(). When there's no subline
  // active, the line name is also made tappable (goes to the same place as
  // "Lines" — the main lines grid — matching user expectation from the
  // feedback: "clicking lines should take you back to the main lines").
  html += `<button class="crumb-link" data-action="crumb-to-lines">${icon(ICO.back,14)} Lines</button><span class="sep">›</span>`;
  if (S.activeSubline) {
    html += `<button class="crumb-link" data-action="crumb-to-line">${esc(ln(S.activeLine))}</button><span class="sep">›</span>`;
    const slLabel = S.activeSubline === '__all__' ? 'All Figures' : getOrderedSublines(S.activeLine).find(s=>s.key===S.activeSubline)?.label || '';
    html += `<span class="current">${esc(slLabel)}</span>`;
  } else {
    html += `<span class="current">${esc(ln(S.activeLine))}</span>`;
  }
  // v5.00: Removed inline Kids Core "Add Figure" button. Adding figures is
  // now done via the standalone kids-core-editor.html that round-trips
  // through localStorage / repo JSON. Editing existing figures from the
  // detail screen still works (Edit button → openSheet kidsCoreAdmin).
  // v7.15: the subline-reorder trigger lived here briefly (v7.13) but was
  // the wrong spot — a breadcrumb is for wayfinding, not actions. Entry
  // point is now the hamburger menu's "Reorder Sublines" item (conditional,
  // ui-sheets.js renderMenuSheet), matching how "Manage Collections"
  // already handles this for lines. Nothing to render here anymore.
  html += '</div>';
  return html;
}

function renderKidsCoreAdminSheet() {
  const editing = S._kcEditId || null;
  const existing = editing ? (store.get(KIDS_CORE_KEY)||[]).find(f => f.id === editing) : null;
  const v = S._kcForm || {};

  const field = (label, key, type='text', placeholder='', extra='') =>
    `<div style="margin-bottom:12px">
      <div class="field-label text-dim text-sm">${label}</div>
      <input autocomplete="off" type="${type}" value="${esc(v[key]||existing?.[key]||'')}" placeholder="${placeholder}"
        data-input-action="kc-set-field" data-field="${esc(key)}" ${extra}>
    </div>`;

  // Group pills for kids-core
  const groups = ['Action Figures','Movie (2026)'];
  const curGroup = v.group || existing?.group || '';

  let h = '';
  if (editing) {
    h += `<div style="margin-bottom:14px;padding:10px 14px;border-radius:10px;background:color-mix(in srgb,var(--acc) 10%,transparent);border:1px solid var(--acc)">
      <div class="text-sm" style="color:var(--acc);font-weight:600">Editing: ${esc(existing?.name||editing)}</div>
    </div>`;
  }

  h += field('Name *', 'name', 'text', 'e.g. He-Man');
  h += field('Year', 'year', 'number', '2026');
  h += field('Wave', 'wave', 'text', 'e.g. 1');
  h += field('Retail Price', 'retail', 'number', '0.00');
  // v4.93: faction is a dropdown (FACTIONS list) instead of free text — keeps
  // values consistent with the rest of the catalog and prevents typos that
  const curFaction = v.faction != null ? v.faction : (existing?.faction || '');
  h += `<div style="margin-bottom:12px">
    <div class="field-label text-dim text-sm">Faction</div>
    <select data-change-action="kc-set-faction">
      <option value="">— Select —</option>
      ${FACTIONS.map(f => `<option value="${esc(f)}" ${curFaction===f?'selected':''}>${esc(f)}</option>`).join('')}
    </select>
  </div>`;

  // Group pills
  h += `<div style="margin-bottom:12px">
    <div class="field-label text-dim text-sm">Group *</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      ${groups.map(g => `<button type="button" data-action="kc-set-group" data-group="${esc(g)}" style="padding:6px 14px;border-radius:20px;border:1px solid ${curGroup===g?'var(--acc)':'var(--bd)'};background:${curGroup===g?'color-mix(in srgb,var(--acc) 18%,transparent)':'var(--bg2)'};color:${curGroup===g?'var(--acc)':'var(--t2)'};font-size:13px;font-weight:500">${g}</button>`).join('')}
    </div>
  </div>`;

  h += `<button data-action="save-kc-fig" style="width:100%;padding:14px;border-radius:12px;background:var(--acc);color:var(--btn-t);font-size:15px;font-weight:700;margin-bottom:10px">
    ${editing ? 'Save Changes' : 'Add Figure'}
  </button>`;

  if (editing) {
    h += `<button data-action="delete-kc-fig" data-fig-id="${esc(editing)}" style="width:100%;padding:12px;border-radius:12px;border:1px solid var(--rd);background:color-mix(in srgb,var(--rd) 10%,transparent);color:var(--rd);font-size:14px;font-weight:600">
      Delete Figure
    </button>`;
  }

  // List of existing local kids-core figures
  const localFigs = (store.get(KIDS_CORE_KEY)||[]);
  if (localFigs.length) {
    h += `<div style="margin-top:20px;border-top:1px solid var(--bd);padding-top:16px">
      <div class="label text-upper text-dim text-xs" style="margin-bottom:10px">Local Kids Core Figures (${localFigs.length})</div>`;
    localFigs.forEach(f => {
      h += `<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--bd)">
        <div>
          <div class="text-sm" style="color:var(--t1);font-weight:600">${esc(f.name)}</div>
          <div class="text-sm text-dim">${esc(f.group||'')}${f.year?' · '+f.year:''}</div>
        </div>
        <button data-action="kc-edit-fig" data-fig-id="${esc(f.id)}" style="padding:5px 12px;border-radius:8px;border:1px solid var(--bd);background:var(--bg3);color:var(--t2);font-size:12px">Edit</button>
      </div>`;
    });
    h += '</div>';
  }

  return h;
}

const _viewKey = () => JSON.stringify([S.sortBy, S.search, S.searchScope, ...Object.keys(FILTERS).map(k => S[k])]);
const _scopeKey = () => S.screen + '|' + (S.tab || '') + '|' + (S.activeLine || '') + '|' + (S.activeSubline || '');
function renderContent() {
  // v8.65: what the list on screen was drawn for (see renderMain). Set here, as
  // typing a search and tapping a filter redraw only the list.
  S._lastViewKey = _viewKey();
  S._lastListKey = _scopeKey();
  if (S.tab === 'lines' && !S.activeLine) return renderLinesGrid();
  if (!S.search && S.activeLine && !S.activeSubline && getOrderedSublines(S.activeLine).length) return renderSublines();
  return renderFigList();
}

// (Collection Stats sheet extracted to stats.js — v6.80)

// (Want-List share / QR / trade-list layer extracted to share.js — v6.81)

// § RENDER-LISTS ── renderLinesGrid, renderSublines, renderFigRow, renderFigCard, renderFigList ──
// v4.86: restored missing `function renderLinesGrid() {` declaration (orphan
// body, same pattern as getLineStats / exportCSV).
function renderLinesGrid() {
  const lineStats = getLineStats();
  const ordered = [...S.lineOrder].map(id => lineStats.find(l => l.id === id)).filter(Boolean)
    .concat(lineStats.filter(l => !S.lineOrder.includes(l.id)));

  let html = '';
  if (!S.onboarded) {
    // v7.08: show the tour button on every render so users who skipped
    // or completed can replay. Label switches between Take / Replay
    // based on tour state read via window.tutorialState() (exposed
    // from tutorial.js).
    const tState = (typeof window.tutorialState === 'function') ? window.tutorialState() : { seen: false };
    const tourLabel = tState.seen ? '🎓 Replay tour' : '🎓 Take a 1-minute tour';
    html += `<div class="onboard-banner">
      <div style="flex:1;position:relative;z-index:1">👋 <strong style="color:var(--t1)">Getting started:</strong> Tap a line below to browse its figures. Tap any figure to mark it Owned, Ordered, For Sale or Wishlist. Owned, Ordered and For Sale figures appear in your Collection tab; Wishlist figures in the Wishlist tab.<br><button data-action="start-tutorial" style="margin-top:10px;background:var(--acc-fill, var(--acc));color:var(--bg);border:none;padding:7px 14px;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer">${tourLabel}</button></div>
      <img class="onboard-mascot" src="${IMG}/he-man-icon.png" alt="" aria-hidden="true" data-error-action="img-hide">
      <button class="onboard-dismiss" data-action="dismiss-onboard" title="Dismiss" aria-label="Dismiss">×</button>
    </div>`;
  }
  if (S.editingOrder) {
    html += `<div class="reorder-toggle"><button class="active" data-action="toggle-reorder">✓ Done</button></div>
      <div style="font-size:12px;color:var(--t3);line-height:1.5;padding:2px 4px 10px">Drag ⠿ to reorder your lines, <b>Hide</b> the ones you don't collect, and tap › to do the same for a line's sublines. Changes save as you go — press Back or Done when finished.</div>`;
  }

  if (S.editingOrder) {
    html += '<div class="reorder-list" data-reorder-scope="lines">';
    ordered.forEach(l => {
      const hidden = isLineFullyHidden(l.id);
      const hasSublines = getOrderedSublines(l.id).length > 1;
      html += `<div class="reorder-item${hidden?' is-hidden':''}" data-reorder-item data-key="${esc(l.id)}">
        <button class="reorder-handle" aria-label="Drag to reorder ${esc(l.name)}" title="Drag to reorder">${icon(ICO.grip,18,3)}</button>
        <span class="reorder-move"><button class="reorder-up" data-action="reorder-move" data-dir="up" aria-label="Move ${esc(l.name)} up" title="Move up">▲</button><button class="reorder-down" data-action="reorder-move" data-dir="down" aria-label="Move ${esc(l.name)} down" title="Move down">▼</button></span>
        <div style="flex:1;min-width:0">
          <div class="font-display" style="font-size:14px;color:var(--t1)">${esc(l.name)}</div>
          <div class="text-sm text-dim" style="margin-top:2px">${esc(/[–-]$/.test(l.yr || '') ? l.yr.replace(/[–-]$/, '–present') : l.yr)} · ${l.total} figures · ${l.owned} owned · ${l.pct}%</div>
        </div>
        ${hasSublines ? `<button class="reorder-handle" data-action="reorder-drill-line" data-line-id="${esc(l.id)}" aria-label="Manage ${esc(l.name)} sublines" title="Manage sublines">${icon(ICO.chevR,18,3)}</button>` : ''}
        <button class="reorder-hide-btn" data-action="toggle-line-hidden" data-line-id="${esc(l.id)}" aria-label="${hidden?'Show':'Hide'} ${esc(l.name)}">
          ${hidden?'Show':'Hide'}
        </button>
      </div>`;
    });
    html += '</div>';
    // v7.79: Community Packs live here (Manage Collections — owner
    // decision). Import goes through a hidden file input: this page's
    // CSP has no unsafe-inline, so the button is data-action-driven and
    // the input fires data-CHANGE-action (per-event-type registry — the
    // v7.77 lesson; it is registered in the 'change' block).
    const packs = getPacks();
    const packIds = Object.keys(packs);
    html += `<div class="font-display text-dim text-upper" style="font-size:12px;margin:20px 6px 8px;letter-spacing:.06em">Community Packs</div>`;
    html += '<div class="reorder-list">';
    packIds.forEach(pid => {
      const pk = packs[pid];
      html += `<div class="reorder-item" data-key="pack:${esc(pid)}">
        <div style="flex:1;min-width:0">
          <div class="font-display" style="font-size:14px;color:var(--t1)">${esc(pk.name)}</div>
          <div class="text-sm text-dim" style="margin-top:2px">v${pk.version} · ${pk.figures.length} figures${pk.author ? ` · by ${esc(pk.author)}` : ''}</div>
        </div>
        <button class="reorder-hide-btn" data-action="pack-edit" data-pack-id="${esc(pid)}" aria-label="Edit ${esc(pk.name)} pack">Edit</button>
        <button class="reorder-hide-btn" data-action="pack-export" data-pack-id="${esc(pid)}" aria-label="Export ${esc(pk.name)} pack">Share</button>
        <button class="reorder-hide-btn" data-action="pack-remove" data-pack-id="${esc(pid)}" aria-label="Remove ${esc(pk.name)} pack">Remove</button>
      </div>`;
    });
    html += `<div class="reorder-item">
      <div style="flex:1;min-width:0">
        <div class="font-display" style="font-size:14px;color:var(--t1)">Import a pack</div>
        <div class="text-sm text-dim" style="margin-top:2px">${packIds.length ? 'Add another community line from a pack file or bundle' : 'Add community lines from a pack .json or bundle .zip (shared on Discord)'}</div>
        <div class="text-sm text-dim" style="margin-top:4px">From Discord: download the pack, then tap Import — or Share the file to MOTU Collector.</div>
      </div>
      <button class="reorder-hide-btn" data-action="pack-import" aria-label="Import a line pack file">Import</button>
      <input type="file" id="packFileInput" accept="application/json,.json,application/zip,.zip,text/plain,.txt" style="display:none" data-change-action="handle-pack-file">
    </div>`;
    html += '</div>';
  } else {
    // v5.01 added a list/grid choice here; v7.63 made list the only view.
    // is separate from 'motu-view' (which controls figures-list view) so users
    // can pick independently for each screen.
    // v7.63: the Lines tab is list-only now (user request, with the hero
    // art shipped in v7.62 doing the visual work the grid used to do).
    // Removed: the v5.04 lines-header (count + list/grid toggle — the
    // count was decoration, and the toggle's grid branch is deleted
    // below) and the motu-lines-view pref, which no longer has choices
    // to remember. Rows begin immediately under the search bar so the
    // art gets the space.
    const visibleOrdered = ordered.filter(l => !isLineFullyHidden(l.id));
    {
      html += '<div class="lines-list" style="margin-top:10px">';
      // v7.96: every line hidden used to render a blank screen (dead end).
      if (!visibleOrdered.length) {
        html += `<div class="empty-state">
          <div class="emoji">🙈</div>
          <div class="title">All lines are hidden</div>
          <div class="text-sm" style="margin-bottom:16px">Show at least one line to browse your figures.</div>
          <button data-action="toggle-reorder" class="btn btn-soft">Manage lines</button>
        </div>`;
      }
      visibleOrdered.forEach(l => {
        const completeCls = l.pct === 100 ? 'complete' : '';
        let newCount = 0;
        if (S.newFigIds.size > 0) {
          for (const f of S.figs) {
            if (f.line === l.id && S.newFigIds.has(f.id)) newCount++;
          }
        }
        const newPill = newCount > 0
          ? `<span class="new-count-badge new-count-badge-subline" title="${newCount} new">${newCount} NEW</span>`
          : '';
        // v7.62: {id}-hero.webp row art, graduated from the art-preview
        // sandbox. Gated by the Theme-sheet settings; the img simply 404s
        // and hides (img-hide) for lines without art, so coverage can grow
        // line by line.
        // v7.68: the classic square thumbnail (removed in v7.63) — since
        // v7.71 the new {id}.webp art, superseding the original {id}.jpg —
        // returns to every row — user request: art-off rows were too bare.
        // It is ALWAYS emitted but lazy-loaded: on art rows CSS hides its
        // container (a display:none box never intersects, so loading=lazy
        // never fetches) and the hero owns the row; with art off — has-art
        // absent at render time, or body.no-line-art from the live Theme-
        // sheet flip — the thumb displays and lazy-loads. So "art off = no
        // <img> at all" (v7.62) is retired by design: art off now means
        // the pre-v7.63 thumbnail look, not a bare row.
        const artOn = store.get('motu-line-art') !== '0';
        // v7.66: the scrim div is ALWAYS emitted on art rows; whether it
        // shows is body.no-art-scrim's decision (see vault.css). That
        // makes the Theme-sheet toggle a pure CSS flip — no re-render.
        // The art pref still gates the <img> itself (art off = zero
        // requests on natural renders; a live art-ON flip completes on
        // the next render, e.g. closing the sheet).
        html += `<button class="line-row${newCount>0?' has-new':''}${artOn?' has-art':''}" data-action="go-to-line" data-line-id="${esc(l.id)}">
          ${artOn ? `<img class="line-hero" loading="lazy" src="${IMG}/${esc(l.id)}-hero.webp" alt="" data-error-action="img-hide">` : ''}
          ${artOn ? '<div class="line-scrim"></div>' : ''}
          <!-- v7.68: badge thumbnail restored (removed v7.63) — visible
               only when the hero art is off; see vault.css visibility
               rules and the comment above. -->
          <div class="line-row-thumb"><img loading="lazy" src="${IMG}/${esc(l.id)}.webp" alt="" data-error-action="img-hide"></div>
          <div class="line-row-info">
            <div class="line-row-name font-display">${esc(l.name)}</div>
            <div class="line-row-meta">${esc(/[–-]$/.test(l.yr || '') ? l.yr.replace(/[–-]$/, '–present') : l.yr)}${l.total > 0 ? ` · ${l.owned}/${l.total} · ${l.pct}%` : ''}</div>   <!-- v8.31 (UI review #15): open-ended years read "2026–present" -->
            ${l.total > 0 ? `<div class="line-row-progress"><div class="line-row-progress-fill ${completeCls}" style="width:${l.pct}%"></div></div>` : ''}
          </div>
          ${newPill}
          <div class="line-row-arrow">${icon(ICO.chevR,16)}</div>
        </button>`;
      });
      html += '</div>';
    }
  }
  return html;
}

function renderSublines() {
  const subs = getOrderedSublines(S.activeLine);
  const allFigs = S.figs.filter(f => f.line === S.activeLine && !figIsHidden(f));
  const allOwned = allFigs.filter(f => S.coll[f.id]?.status === 'owned').length;
  const allPct = ownedPct(allOwned, allFigs.length);
  // v4.91: count total new figures in this line for the "All Figures" card
  const newInLine = S.newFigIds.size
    ? allFigs.filter(f => S.newFigIds.has(f.id)).length
    : 0;

  // v7.12: sublines with at least one figure — same set the normal view
  // shows (empty sublines are skipped below too), computed once so both
  // branches (reorder mode / normal mode) and the header count agree.
  const populated = subs
    .map(sl => ({ sl, slFigs: S.figs.filter(f => f.line === S.activeLine && sl.groups.includes(f.group)) }))
    .filter(x => x.slFigs.length);

  if (S.editingOrder) {
    let html = `<div class="reorder-toggle"><button class="active" data-action="toggle-reorder">✓ Done</button></div>
      <div style="font-size:12px;color:var(--t3);line-height:1.5;padding:2px 4px 10px">Drag to reorder this line's sublines, or Hide the ones you don't collect. Back returns to your lines.</div>`;
    html += '<div class="reorder-list" data-reorder-scope="sublines" data-line-id="' + esc(S.activeLine) + '">';
    populated.forEach(({ sl, slFigs }) => {
      const hidden = isSublineHidden(S.activeLine, sl.key);
      html += `<div class="reorder-item${hidden?' is-hidden':''}" data-reorder-item data-key="${esc(sl.key)}">
        <button class="reorder-handle" aria-label="Drag to reorder ${esc(sl.label)}" title="Drag to reorder">${icon(ICO.grip,18,3)}</button>
        <span class="reorder-move"><button class="reorder-up" data-action="reorder-move" data-dir="up" aria-label="Move ${esc(sl.label)} up" title="Move up">▲</button><button class="reorder-down" data-action="reorder-move" data-dir="down" aria-label="Move ${esc(sl.label)} down" title="Move down">▼</button></span>
        <div style="flex:1;min-width:0">
          <div class="font-display" style="font-size:14px;color:var(--t1)">${esc(sl.label)}</div>
          <div class="text-sm text-dim" style="margin-top:2px">${slFigs.length} figures</div>
        </div>
        <button class="reorder-hide-btn" data-action="toggle-subline-hidden" data-line-id="${esc(S.activeLine)}" data-subline="${esc(sl.key)}" aria-label="${hidden?'Show':'Hide'} ${esc(sl.label)}">
          ${hidden?'Show':'Hide'}
        </button>
      </div>`;
    });
    html += '</div>';
    return html;
  }

  let html = '<div class="subline-list">';
  html += `<button class="subline-card all-card${newInLine > 0 ? ' has-new' : ''}" data-action="select-subline" data-subline="__all__">
    <div class="subline-ring">${progressRing(allPct, 48, 'var(--gold)')}</div>
    <div class="subline-info">
      <div class="subline-name">${esc(ln(S.activeLine))} — All Figures</div>
      <div class="subline-stats">${allOwned} owned of ${allFigs.length}</div>
      <div class="subline-progress"><div class="subline-progress-fill ${allPct===100?'complete':''}" style="width:${allPct}%"></div></div>
    </div>
    ${newInLine > 0 ? `<div class="new-count-badge new-count-badge-subline">${newInLine} NEW</div>` : ''}
    <div class="subline-arrow">${icon(ICO.chevR,18)}</div>
  </button>`;
  html += '<div style="height:1px;background:var(--bd);margin:0 4px"></div>';
  populated.forEach(({ sl, slFigs }) => {
    const hidden = isSublineHidden(S.activeLine, sl.key);
    // v7.65: hidden sublines no longer render here at all (user request,
    // completing v7.64) — hiding/unhiding and the full subline list live
    // in Manage Collections.
    if (hidden) return;
    const visibleFigs = hidden ? [] : slFigs;
    const owned = visibleFigs.filter(f => S.coll[f.id]?.status === 'owned').length;
    const pct = ownedPct(owned, visibleFigs.length);
    // v4.91: count new figures in this specific subline
    const newInSub = (!hidden && S.newFigIds.size)
      ? slFigs.filter(f => S.newFigIds.has(f.id)).length
      : 0;
    // v6.29: Hide button uses its own data-action with stopPropagation in
    // the handler. Previously the outer card had an inline closest('.hide-btn')
    // guard; the delegation pattern handles this naturally because the inner
    // button matches its own data-action selector first via closest().
    html += `<div class="subline-card${newInSub > 0 ? ' has-new' : ''}" style="${hidden?'opacity:0.4':''}" data-action="select-subline" data-subline="${esc(sl.key)}">
      <div class="subline-ring">${progressRing(pct)}</div>
      <div class="subline-info">
        <div class="subline-name">${esc(sl.label)}</div>
        <div class="subline-stats">${hidden ? slFigs.length + ' figures (hidden)' : owned + ' owned of ' + slFigs.length}</div>
        ${!hidden ? `<div class="subline-progress"><div class="subline-progress-fill ${pct===100?'complete':''}" style="width:${pct}%"></div></div>` : ''}
      </div>
      ${newInSub > 0 ? `<div class="new-count-badge new-count-badge-subline">${newInSub} NEW</div>` : ''}
      <div class="subline-arrow">${icon(ICO.chevR,18)}</div>   <!-- v8.31 (UI review #16): every card that opens gets the chevron -->
      <!-- v7.64: per-subline Hide button removed (user request) — hiding
           now lives solely in Manage Collections (the reorder sheet keeps
           its Show/Hide, and the same toggle-subline-hidden handler
           serves it). Hidden sublines still render here with the
           "(hidden)" label so they stay discoverable. -->
    </div>`;
  });
  html += '</div>';
  return html;
}

const BATCH_SIZE = 80;

// v6.03: subtle list-view loadout-complete tick.
// v6.37: extended to a 3-state indicator (was binary). Owned + has-loadout:
//   complete   → green ✓
//   incomplete → gold "N!" badge with the worst copy's missing-required count
//   (not owned / no loadout) → no indicator (current behavior)
// For multi-copy figures we report the WORST copy's deficit so collectors
// looking to complete a loose still see the indicator even when their MIB
// satisfies the loadout. Per user instruction.
// v8.65: the missing count opens a list of what's missing. While selecting
// figures it stays a plain label, so a tap still selects the row.
function missBtn(f, cls, n, text) {
  const t = `${n} missing accessor${n === 1 ? 'y' : 'ies'}`;
  return S.selectMode ? `<span class="${cls}" title="${t}">${text}</span>`
    : `<button class="${cls} miss-btn" data-action="show-missing-acc" data-fig-id="${esc(f.id)}" title="${t}" aria-label="${t}: show the list">${text}</button>`;
}
function rowLoadoutTick(f, c) {
  if (c.status !== 'owned' || !isMigrated(c) || !c.copies || !c.copies.length) return '';
  if (!getLoadout(f.id)) return '';
  let worst = 0;
  let allComplete = true;
  for (const cp of c.copies) {
    const comp = getCopyCompleteness(f.id, cp);
    if (!comp) continue;
    if (!comp.complete) allComplete = false;
    const miss = (comp.missingRequired || []).length;
    if (miss > worst) worst = miss;
  }
  if (allComplete) {
    return '<span class="fig-loadout-tick" title="Loadout complete">✓</span>';
  }
  if (worst > 0) {
    const label = worst > 9 ? '9+' : String(worst);
    return missBtn(f, 'fig-loadout-tick incomplete', worst, label + '!');
  }
  return '';
}

// Grid card: missing-accessories count, orange to tell it from the gold ×N.
function cardMissingAcc(f, c) {
  if (c.status !== 'owned' || !isMigrated(c) || !c.copies?.length) return '';
  if (!getLoadout(f.id)) return '';
  let worst = 0, allComplete = true;
  for (const cp of c.copies) {
    const comp = getCopyCompleteness(f.id, cp);
    if (!comp) continue;
    if (!comp.complete) allComplete = false;
    const miss = (comp.missingRequired || []).length;
    if (miss > worst) worst = miss;
  }
  if (allComplete || worst === 0) return '';
  return missBtn(f, 'card-missing-acc', worst, '-' + (worst > 9 ? '9+' : worst));
}

// ── Name badges (v8.36: one builder per view, shared by render + patchFigRow)
// After the name: ×N copies, the loadout state, and a note icon.
const NOTE_SVG = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M2 2h12v8l-4 4H2z" fill="currentColor"/><path d="M14 10h-4v4" fill="none" stroke="var(--bg)" stroke-width="1.3" stroke-linejoin="round" opacity=".55"/><path d="M4.5 5.5h7M4.5 8h5" stroke="var(--bg)" stroke-width="1.1" stroke-linecap="round" opacity=".45"/></svg>';
function noteBadge(c) {
  return figHasNote(c) ? ` <span class="note-inline" title="Has a note" role="img" aria-label="Has a note">${NOTE_SVG}</span>` : '';
}
// v8.37: three more small icons after the note — your own photo (camera),
// a sealed copy (box: Mint in Box / Mint on Card / New/Sealed), and a
// build-a-figure piece (puzzle; filled once a copy has the piece ticked).
const PUZZLE_D = 'M10 3.5a2 2 0 014 0V5h4a1 1 0 011 1v4h-1.5a2 2 0 000 4H19v4a1 1 0 01-1 1h-4v-1.5a2 2 0 00-4 0V19H6a1 1 0 01-1-1v-4h1.5a2 2 0 000-4H5V6a1 1 0 011-1h4z';
const ownsCopies = c => (c?.status === 'owned' || c?.status === 'for-sale') && Array.isArray(c.copies);
function extraBadges(f, c) {
  let h = '';
  if ((S.customPhotos[f.id] || []).length) h += ` <span class="mini-ico ico-photo" title="Your own photo" role="img" aria-label="Has your own photo">${icon(ICO.camera, 12, 2.2)}</span>`;
  if (ownsCopies(c) && c.copies.some(cp => SEALED_CONDITIONS.has(cp?.condition))) h += ` <span class="mini-ico ico-sealed" title="Sealed" role="img" aria-label="Sealed copy">${icon(ICO.box, 12, 2.2)}</span>`;
  const piece = bafPieceName(f);
  if (piece) {
    const have = ownsCopies(c) && c.copies.some(cp => Array.isArray(cp?.accessories) && cp.accessories.includes(piece));
    h += ` <span class="mini-ico ico-baf${have ? ' have' : ''}" title="${have ? 'Has its' : 'Comes with a'} Build-A-Figure piece" role="img" aria-label="${have ? 'Has its build-a-figure piece' : 'Build-a-figure piece'}"><svg viewBox="0 0 24 24" width="12" height="12" fill="${have ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="${PUZZLE_D}"/></svg></span>`;
  }
  return h;
}
function copyBadge(c) {
  const n = entryCopyCount(c);
  return n > 1 ? ` <span class="copy-count-inline" title="${n} copies">×${n}</span>` : '';
}
function rowNameBadges(f, c) {
  return copyBadge(c) + rowLoadoutTick(f, c) + noteBadge(c) + extraBadges(f, c);
}
function cardNameBadges(f, c) {
  return copyBadge(c) + varBadge(f, true) + cardMissingAcc(f, c) + noteBadge(c) + extraBadges(f, c);
}

// ── Variants in the lists (v8.68, owner's pick) ──────────────────────
// "2 vars ●●" on the original, a dot per variant in its status colour. Tapping
// it opens a line per variant under the row. Before, the names sat in tall grey
// pills that made the row up to 175px high and said nothing about wishlist or
// ordered, next to a ⧉ that many phones can't draw.
const _knownStatus = id => { const s = S.coll[id]?.status; return Object.hasOwn(STATUS_LABEL, s || '') ? s : ''; };
const MAX_DOTS = 5;
function varBadge(f, plain) {
  const vars = f.variantOf ? [] : figVariants(f.id);
  if (!vars.length) return '';
  const n = vars.length;
  const sts = vars.map(v => _knownStatus(v.id));
  const dots = (n > MAX_DOTS ? [...sts].sort((a, b) => !a - !b).slice(0, MAX_DOTS) : sts).map(s => `<i class="var-dot ${s}"></i>`).join('');
  const inner = `${n} var${n === 1 ? '' : 's'}<span class="var-dots" aria-hidden="true">${dots}</span>`;
  const label = `${n} variant${n === 1 ? '' : 's'}: ` + vars.map((v, i) => `${v.variantName || v.name}, ${sts[i] ? STATUS_LABEL[sts[i]] : 'not in collection'}`).join('; ');
  if (plain || S.selectMode) return ` <span class="var-badge" role="img" aria-label="${esc(label)}" title="${esc(label)}">${inner}</span>`;
  const open = S.openVars.has(f.id);
  return `<button class="var-badge var-btn" data-action="toggle-variants" data-fig-id="${esc(f.id)}" aria-expanded="${open}" aria-label="${esc(label)}">${inner}<svg class="var-caret" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>`;
}
const _varsShown = f => !S.selectMode && !f.variantOf && S.openVars.has(f.id) ? figVariants(f.id) : [];
function renderVarRows(f) {
  const vars = _varsShown(f);
  return vars.length ? `<div class="var-rows" data-of="${esc(f.id)}">${vars.map(renderVarRow).join('')}</div>` : '';
}
function renderVarRow(v) {
  const c = S.coll[v.id] || {}, st = _knownStatus(v.id), eId = esc(v.id);
  const img = (S.customPhotos[v.id] && photoStore.get(v.id)) || (!S.imgErrors[v.image] && v.image) || '';
  const nm = v.variantName || v.name;
  return `<div class="var-row" data-fig-id="${eId}" data-action="open-fig" role="button" tabindex="0" aria-label="${figA11yLabel(v, c)}">
    <div class="fig-thumb var-thumb ${st}">${img ? `<img src="${esc(img)}" alt="" loading="lazy" data-error-action="img-error" data-load-action="img-loaded" data-fig-id="${eId}">` : `<span class="initial">${esc((nm || '?')[0])}</span>`}</div>
    <div class="fig-text"><div class="fig-name"><span class="fig-name-text">${esc(nm)}</span>${rowNameBadges(v, c)}</div><div class="fig-meta">Variant</div></div>
    <div class="fig-actions">${statusChip(eId, st)}</div>
  </div>`;
}
// A variant's status changed: its line, and the dots on its original.
function _patchVariant(v, c) {
  if (!v?.variantOf) return false;
  let hit = false;
  const line = document.querySelector(`.var-row[data-fig-id="${CSS.escape(v.id)}"]`);
  if (line) {
    const st = _knownStatus(v.id);
    line.querySelector('.fig-thumb').className = `fig-thumb var-thumb ${st}`;
    line.querySelector('.fig-name').innerHTML = `<span class="fig-name-text">${esc(v.variantName || v.name)}</span>${rowNameBadges(v, c)}`;
    line.querySelector('.fig-actions').innerHTML = statusChip(esc(v.id), st);
    line.setAttribute('aria-label', [v.name, st ? STATUS_LABEL[st] : 'not in collection'].join(', ') + '. Open details');
    hit = true;
  }
  const orig = figById(v.variantOf), of = CSS.escape(v.variantOf);
  document.querySelectorAll(`.fig-row[data-fig-id="${of}"] .var-badge, .fig-card[data-fig-id="${of}"] .var-badge`).forEach(b => {
    if (orig) b.outerHTML = varBadge(orig, !!b.closest('.fig-card'));
    hit = true;
  });
  return hit;
}
window.toggleVariants = (id, btn) => {
  const f = figById(id), row = btn?.closest('.fig-row');
  if (!f || !row) return;
  const open = !S.openVars.has(id);
  if (open) S.openVars.add(id); else S.openVars.delete(id);
  const wrap = row.closest('.fig-row-wrap') || row;
  btn.setAttribute('aria-expanded', open);
  wrap.classList.toggle('vars-open', open);
  if (wrap.nextElementSibling?.classList.contains('var-rows')) wrap.nextElementSibling.remove();
  if (!open) return;
  wrap.insertAdjacentHTML('afterend', renderVarRows(f));
  const box = wrap.nextElementSibling;
  box.classList.add('opening');
  box.querySelectorAll('.var-row').forEach(el => { el._lpBound = true; initLongPress(el, el.dataset.figId); });
  // Opened at the foot of the screen, they would sit behind the bottom bar.
  box.children[Math.min(2, box.childElementCount - 1)].scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
};

function renderFigRow(f, standalone = false) {
  const c = S.coll[f.id] || {};
  const statusCls = Object.hasOwn(STATUS_LABEL, c.status || '') ? c.status : '';   // v8.23 (#8): a class attribute — known values only
  const copyN = entryCopyCount(c);
  const isNew = S.newFigIds.has(f.id);
  const hasCustom = S.customPhotos[f.id];
  // v7.81: error suppression is per-URL. Only hide the image when THE
  // SOURCE WE'D RENDER is known-bad — a broken catalog URL (pack art
  // not uploaded yet, stale repo link) no longer hides a valid user
  // photo, and a fresh user photo (new blob URL) always gets a chance.
  const imgSrc = (hasCustom && photoStore.get(f.id)) || f.image;
  const showImg = imgSrc && !S.imgErrors[imgSrc];
  const isSelected = S.selectMode && S.selected.has(f.id);
  const eId = esc(f.id);
  // v6.29: row click goes through delegation now. The dispatcher decides
  // open-fig vs select-toggle based on S.selectMode at click time, so we
  // no longer need to compute the action string at render time and risk
  // the row being stuck on whichever action mode existed at last render.
  const rowAction = S.selectMode ? 'select-toggle' : 'open-fig';
  const checkSvg = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>`;
  // v7.22: swipe-to-action. Off for select mode (own interaction model),
  // standalone (reused in non-list contexts), and variant-nested rows.
  const swipeEnabled = !S.selectMode && !standalone && !f.variantOf;
  const nVars = f.variantOf ? 0 : figVariants(f.id).length;
  const rowHtml = `<div class="fig-row${isSelected ? ' selected' : ''}${f.variantOf && !standalone ? ' variant-nested' : ''}" data-fig-id="${eId}" data-action="${rowAction}" role="button" tabindex="0" aria-label="${figA11yLabel(f, c)}"${S.selectMode ? ` aria-pressed="${isSelected ? 'true' : 'false'}"` : ''}>
    ${S.selectMode ? `<div class="select-checkbox ${isSelected ? 'checked' : ''}">${checkSvg}</div>` : ''}
    <div class="fig-thumb ${statusCls}${copyN > 1 ? ' has-stack' : ''}">
      ${showImg && imgSrc ? `<img src="${esc(imgSrc)}" alt="" loading="lazy" data-error-action="img-error" data-load-action="img-loaded" data-fig-id="${eId}">` :
        `<span class="initial">${esc(f.name[0])}</span>`}
    </div>
    <div class="fig-text">
      <div class="fig-name"><span class="fig-name-text">${esc(f.name)}</span>${rowNameBadges(f, c)}</div>
      <div class="fig-meta${nVars && !orderDue(c) ? ' has-vars' + (nVars > 1 ? ' many' : '') : ''}">
        ${nVars ? '<span class="meta-parts">' : ''}${(() => {
          // v8.28 (UI review #20): inside a subline every row repeated its
          // name ("Action Figures"); the breadcrumb already says it.
          const inSub = !S.search && S.activeLine && S.activeSubline && S.activeSubline !== '__all__'
            && (SUBLINES[S.activeLine] || []).some(sl => sl.key === S.activeSubline && sl.groups.includes(f.group));
          const parts = [];
          if (S.search) parts.push(`<span class="line-name">${esc(ln(f.line))}</span>`);
          if (f.group && !inSub) parts.push(`<span class="group-name">${esc(f.group)}</span>`);
          if (f.wave) parts.push(`<span>W${esc(f.wave)}</span>`);
          if (f.year) parts.push(`<span>${esc(f.year)}</span>`);
          return parts.join('<span> · </span>');
        })()}${nVars ? '</span>' : ''}
        ${(() => {
          // v8.04: an Ordered figure's expected month, right in the row.
          const due = orderDue(c);
          return due ? `<span class="due-chip${due.overdue ? ' overdue' : ''}">${due.overdue ? 'Overdue · ' : 'Due '}${due.label}</span>` : '';
        })()}
        ${varBadge(f)}
      </div>
    </div>
    ${S.selectMode ? '' : `<div class="fig-actions">
      ${isNew ? '<div style="font-size:var(--fs-badge);font-weight:700;color:var(--acc);letter-spacing:0.5px">NEW</div>' : ''}
      ${isWishDeal(f) ? '<div class="fig-deal-badge" title="At or below your target price">DEAL</div>' : ''}
      ${statusChip(eId, c.status || '')}
    </div>`}
  </div>`;

  const varRows = renderVarRows(f), varCls = varRows ? ' vars-open' : '';
  if (!swipeEnabled) return (varRows ? rowHtml.replace('class="fig-row', 'class="fig-row vars-open') : rowHtml) + varRows;

  // v7.25: panel starts EMPTY — buttons are built lazily by
  // swipePanelButtonsHtml() (below) the first time a row is actually
  // touched (handlers.js's touchstart), not upfront for every row. This
  // used to add ~1.7KB of markup per row for a panel that's invisible for
  // 99.9% of rows at any given time (only one can ever be open) — across
  // 1000+ figures on the All tab that was ~1.8MB of pure waste, and a
  // real contributor to the tab feeling slow to open.
  return `<div class="fig-row-wrap${varCls}" data-fig-id="${eId}">
    <div class="fig-swipe-panel" data-swipe-panel="${eId}"></div>
    ${rowHtml}
  </div>${varRows}`;
}

// v7.31: reordered — the old order (for-sale, ordered, detail, wishlist,
// owned) put Detail awkwardly in the middle of the four status options
// instead of grouped with or after them, which read as visually
// disorganized. Flex with justify-content:flex-end just aligns the whole
// group to the row's trailing edge when it doesn't fill the available
// width — it doesn't reverse child order — so DOM order here now matches
// left-to-right display order directly: Owned, Wishlist, Ordered, For
// Sale, Detail. Neutral by default, only the CURRENT status colored —
// reuses the exact icon/color choices the detail screen's own status-pill
// already established (STATUS_HEX, ICO.check/heart/box/tag).
function swipePanelButtonsHtml(figId) {
  const eId = esc(figId);
  const status = S.coll[figId]?.status;
  const swipeBtnMeta = {
    owned:      { i: ICO.check, l: 'Owned' },
    wishlist:   { i: ICO.heart, l: 'Wishlist' },
    ordered:    { i: ICO.box,   l: 'Ordered' },
    'for-sale': { i: ICO.tag,   l: 'For Sale' },
    detail:     { i: ICO.chevR, l: 'Detail' },
  };
  return ['owned', 'wishlist', 'ordered', 'for-sale', 'detail'].map(key => {
    const m = swipeBtnMeta[key];
    const active = key !== 'detail' && status === key;
    const styleAttr = active ? ` style="--status-color:${STATUS_HEX[key]}"` : '';
    return `<button class="fig-swipe-btn${active ? ' active' : ''}${key === 'detail' ? ' detail' : ''}" data-action="swipe-commit" data-fig-id="${eId}" data-swipe-do="${key}"${styleAttr}>${icon(m.i, 18)}<span>${m.l}</span></button>`;
  }).join('');
}
window.swipePanelButtonsHtml = swipePanelButtonsHtml;

// v6.69: price-watch deal check (cache-only, no network). True when a
// wishlist/ordered figure's cached asking is at or below its target price.
function isWishDeal(f) {
  const c = S.coll[f.id];
  if (!c || (c.status !== 'wishlist' && c.status !== 'ordered')) return false;
  const t = parseFloat(c.targetPrice);
  if (!Number.isFinite(t)) return false;
  const a = getCachedAskingPrice(f);
  return a != null && a <= t;
}

function renderFigCard(f, standalone = false) {
  const c = S.coll[f.id] || {};
  const statusCls = Object.hasOwn(STATUS_LABEL, c.status || '') ? c.status : '';   // v8.23 (#8): a class attribute — known values only
  const copyN = entryCopyCount(c);
  const isNew = S.newFigIds.has(f.id);
  const hasCustom = S.customPhotos[f.id];
  // v7.81: error suppression is per-URL. Only hide the image when THE
  // SOURCE WE'D RENDER is known-bad — a broken catalog URL (pack art
  // not uploaded yet, stale repo link) no longer hides a valid user
  // photo, and a fresh user photo (new blob URL) always gets a chance.
  const imgSrc = (hasCustom && photoStore.get(f.id)) || f.image;
  const showImg = imgSrc && !S.imgErrors[imgSrc];
  const eId = esc(f.id);
  const badgeAction = c.status ? 'status-menu' : 'set-status-owned';
  const isSelected = S.selectMode && S.selected.has(f.id);
  const cardAction = S.selectMode ? 'select-toggle' : 'open-fig';
  const checkSvg = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>`;


  const statusDot = c.status
    ? `<div class="fig-status-dot ${statusCls}"></div>`
    : `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`;

  // All multi-copy: standard 2-layer stack only (no 3plus variant on cards)
  const stackCls = copyN > 1 ? ' has-stack' : '';

  // v6.65: variant nesting. A variant card gets a gold connector tag with its
  // variantName; a parent with variants gets a small count chip.
  const isVarFig = !!f.variantOf;

  return `<div class="fig-card ${statusCls}${isSelected ? ' selected' : ''}${stackCls}${isVarFig && !standalone ? ' variant-nested' : ''}" data-fig-id="${eId}" data-action="${cardAction}" role="button" tabindex="0" aria-label="${figA11yLabel(f, c)}"${S.selectMode ? ` aria-pressed="${isSelected ? 'true' : 'false'}"` : ''}>
    <div class="card-image-wrap">
      ${showImg && imgSrc ? `<img src="${esc(imgSrc)}" alt="" loading="lazy" data-error-action="img-error" data-load-action="img-loaded" data-fig-id="${eId}">` :
        `<div class="card-initial">${esc(f.name[0])}</div>`}
      ${S.selectMode ? `<div class="select-checkbox select-checkbox-corner ${isSelected ? 'checked' : ''}">${checkSvg}</div>` : ''}
      ${!S.selectMode && isNew ? '<div class="new-badge">NEW</div>' : ''}
      ${!S.selectMode && isWishDeal(f) ? '<div class="deal-badge" title="At or below your target price">DEAL</div>' : ''}
    </div>
    <div class="card-strip">
      <div class="card-strip-info">
        <div class="card-fig-name">${esc(f.name)}</div>
        <div class="card-fig-meta"><span class="card-meta-text">${S.search ? esc(ln(f.line)) + (f.year ? ' · ' : '') : ''}${f.year ? esc(f.year) : ''}</span>${cardNameBadges(f, c)}</div>   <!-- v8.32 (UI review #9): year only — three tiles a row leave no room for the group -->
      </div>
      ${S.selectMode ? '' : `<button class="card-status-btn ${statusCls}" data-action="${badgeAction}" data-fig-id="${eId}" title="${c.status ? 'Change status' : 'Mark owned'}">${statusDot}</button>`}
    </div>
  </div>`;
}

function renderFigItem(f, standalone = false) {
  return S.viewMode === 'grid' ? renderFigCard(f, standalone) : renderFigRow(f, standalone);
}

function listHeader(text) {
  return `<div style="padding:12px 4px 6px;font-family:'Cinzel',serif;font-size:13px;font-weight:700;color:var(--gold);letter-spacing:1px;border-bottom:1px solid var(--bd);margin-bottom:4px">${esc(text || 'Unknown')}</div>`;   // v8.23 (#8)
}

// `prev`: the figure just above, when this is the second part of a list.
const ROWS_PER_BLOCK = 24;
function renderFigsWithHeaders(figs, renderFn, prev) {
  const byOrigin = S.sortBy === 'origin';   // v8.64: country headings
  const showHeaders = !S.search && (byOrigin || S.sortBy === 'year' || S.sortBy === 'year-desc') && S.viewMode === 'list';
  let html = '';
  // v6.82: normalize year for header grouping. Catalog years are ints, but
  // overrides/custom figures created via some paths can persist a STRING
  // year (e.g. "2026"). Strict !== then treated "2026" and 2026 as different
  // buckets, emitting a duplicate "2026" header that split otherwise-adjacent
  // figures. Compare (and display) a normalized key so same-year figures
  // group together regardless of how the value was stored.
  const yearKey = (y) => (y === '' || y == null) ? '' : String(y).trim();
  const keyOf = f => !showHeaders ? null : byOrigin ? originHeading(f) : yearKey(f.year);
  let lastKey = prev ? keyOf(prev) : null;   // v8.64 FIX: the heading was repeated where the two parts meet
  // v8.65: rows go in blocks of 24, and a whole block is skipped while it is
  // off screen (.fig-block). Skipping row by row meant that anything making the
  // browser measure the full list laid out 1,300+ rows one at a time.
  for (let i = 0; i < figs.length; i += ROWS_PER_BLOCK) {
    const part = figs.slice(i, i + ROWS_PER_BLOCK);
    let rows = '', heads = 0, subs = 0;
    part.forEach(f => {
      const key = keyOf(f);
      if (key !== lastKey) {
        lastKey = key;
        rows += listHeader(key);
        heads++;
      }
      rows += renderFn(f);
      if (S.viewMode === 'list' && S.openVars.size) subs += _varsShown(f).length;
    });
    html += `<div class="fig-block" style="--rows:${part.length};--heads:${heads};--subs:${subs}">${rows}</div>`;
  }
  return html;
}

// v8.25 (review #14): every list render gets a generation number. The grid
// adds its remainder in chunks over ~15 frames; a re-render in that window
// (typing a search, a filter tap, a sync) used to let the OLD loop keep
// appending its cards into the NEW list, leaving duplicate or wrong cards.
let _figListGen = 0;
let _fillList = null;   // v8.65: draws the rest of the current list at once (see restoreTo)
function renderFigList() {
  const gen = ++_figListGen;
  _fillList = null;
  const figs = getSortedFigs();
  const hf = hasFilters();
  const isGrid = S.viewMode === 'grid';
  let html = '<div class="fig-list">';
  // Compute spent for collection tab
  let spentInfo = '';
  if (S.tab === 'collection') {
    let spent = 0, paidCount = 0;
    figs.forEach(f => {
      const c = S.coll[f.id];
      if (!c) return;
      if (isMigrated(c)) {
        for (const cp of c.copies) {
          const p = parseFloat(cp.paid);
          if (p > 0) { spent += p; paidCount++; }
        }
      } else {
        const p = parseFloat(c.paid);
        if (p > 0) { spent += p; paidCount++; }
      }
    });
    if (spent > 0) {
      const avg = (spent / paidCount).toFixed(2);
      spentInfo = ` · <span style="color:var(--gold)">$${spent.toFixed(2)} spent</span> · <span style="color:var(--t2)">$${avg} avg</span>`;
    }
  }
  // v8.28 (UI review #2): a typo that wipes out the results offers the fix.
  if (S.search && figs.length < 5) {
    const sug = searchSuggestion(figs.length);
    if (sug) html += `<button class="search-suggest" data-action="apply-search-suggestion" data-q="${esc(sug.query)}">Showing matches for “${esc(S.search.trim())}” — did you mean <b>${esc(sug.query)}</b> (${sug.count})?</button>`;
  }
  // View toggle + count row
  const listActive = !isGrid ? 'active' : '';
  const gridActive = isGrid ? 'active' : '';
  html += `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;padding-left:4px;gap:8px">
    <div class="fig-count" style="margin-bottom:0;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${figs.length} figure${figs.length!==1?'s':''}${S.search?' across all lines':hf?' (filtered)':''}${spentInfo}</div>
    ${S.tab === 'wishlist' && !S.search && !S.selectMode && figs.length ? `<button class="select-btn" data-action="open-sheet" data-sheet="share" title="Share your want list">${icon(ICO.share || ICO.external,13)} Share</button>` : ''}
    <button class="select-btn${S.selectMode ? ' active' : ''}" data-action="${S.selectMode ? 'exit-select' : 'enter-select'}" title="Select mode">
      ${S.selectMode ? 'Done' : 'Select'}
    </button>
    <div class="view-toggle">
      <button class="${listActive}" data-action="set-view" data-view="list" title="List view" aria-label="List view" aria-pressed="${!isGrid}">${icon(ICO.list,14)}</button>
      <button class="${gridActive}" data-action="set-view" data-view="grid" title="Grid view" aria-label="Grid view" aria-pressed="${isGrid}">${icon(ICO.lines,14)}</button>
    </div>
  </div>`;
  // v7.46 added a status chip row here (All / Owned / Ordered / Want List /
  // For Sale); v7.49 removed it on user feedback — every one of those
  // options already exists as a Status chip in the filter sheet, so the row
  // was redundant UI in prime list space. The v7.46 membership change it
  // shipped alongside (wishlist excluded from the default Collection view,
  // see _computeSortedFigs) is unaffected: wishlist remains reachable via
  // the filter sheet's Status → Wishlist chip. v8.03: and from Menu → Want
  // List, whose count is now a button that opens the list (no chip row —
  // v7.49's "prime list space" decision stands).
  if (!figs.length) {
    // v5.01: clearer empty state on Collection tab when nothing has been
    // collected yet. Distinguish "you have nothing yet" from "your filters
    // returned nothing".
    if (S.tab === 'wishlist' && !S.search && !hf) {   // v8.29 (UI review #12)
      html += `<div class="empty-state">
        <div class="state-ico">${icon(ICO.heart,40,1.75)}</div>
        <div class="title">Nothing on your wishlist yet</div>
        <div class="text-sm" style="margin-bottom:16px">Open any figure and tap <strong>Wishlist</strong>. Figures you want show up here, and you can share the list from this tab.</div>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          <button data-action="nav-to" data-target="lines" class="btn btn-soft">Browse Lines</button>
          <button data-action="nav-to" data-target="all" class="btn">View All Figures</button>
        </div>
      </div>`;
    } else if (S.tab === 'collection' && !S.search && !hf) {
      html += `<div class="empty-state">
        <div class="state-ico">${icon(ICO.box,40,1.75)}</div>
        <div class="title">Your collection is empty</div>
        <div class="text-sm" style="margin-bottom:16px">Start tracking figures by browsing <strong>Lines</strong> or <strong>All</strong> and tapping a status. Owned, Ordered and For Sale figures show up here; Wishlist figures have their own tab.</div>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          <button data-action="nav-to" data-target="lines" class="btn btn-soft">Browse Lines</button>
          <button data-action="nav-to" data-target="all" class="btn">View All Figures</button>
        </div>
      </div>`;
    } else {
      // v6.27: when filters return no figures, give the user a one-tap escape.
      // Previously the empty state was a dead-end ("Try adjusting…" with no
      // affordance). Now offers Clear filters / Clear search inline.
      const showClearFilters = hf && !S.search;
      const showClearSearch = !!S.search;
      const showClearAll = hf && S.search;
      html += `<div class="empty-state">
        <div class="state-ico">${icon(ICO.search,40,1.75)}</div>
        <div class="title">No figures match</div>
        <div class="text-sm" style="margin-bottom:16px">Try adjusting your search or filters.</div>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          ${showClearAll ? `<button data-action="clear-search-and-filters" class="btn btn-soft">Clear all</button>` : ''}
          ${showClearFilters ? `<button data-action="clear-filters" class="btn btn-soft">Clear filters</button>` : ''}
          ${showClearSearch ? `<button data-action="clear-search" class="btn">Clear search</button>` : ''}
        </div>
      </div>`;
    }
  } else {
    // v4.87: collect pinned IDs so we can exclude them from the main list.
    // Previously the "New to Catalog" and "Recently changed" sections pinned
    // the top 5, but the main list still included them, so each pinned figure
    // rendered twice.
    const pinnedIds = new Set();
    // NEW figures section — pinned at top of All tab (not collection, not search, not filtered)
    if (S.tab === 'all' && !S.search && !hf && S.newFigIds.size > 0) {
      const newFigs = figs.filter(f => S.newFigIds.has(f.id)).slice(0, 5);
      if (newFigs.length) {
        newFigs.forEach(f => pinnedIds.add(f.id));
        html += `<div style="padding:4px 4px 2px;font-size:10px;color:var(--acc);text-transform:uppercase;letter-spacing:1.5px;display:flex;align-items:center;gap:6px">
          <span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--acc);flex-shrink:0"></span>New to Catalog
        </div>`;
        if (isGrid) {
          html += '<div class="fig-grid">';
          newFigs.forEach(f => { html += renderFigCard(f, true); });
          html += '</div>';
        } else {
          newFigs.forEach(f => { html += renderFigItem(f, true); });
        }
        html += `<div style="height:1px;background:var(--bd);margin:12px 0"></div>`;
      }
    }
    // Recently changed section for collection tab
    if (S.tab === 'collection' && !S.search && !hf && S._recentChanges?.length) {
      // v7.46 FIX (user-reported with screenshot): the pinned strip
      // rendered figById(id) with NO status check, so a figure whose
      // change was UNDONE (status cleared — e.g. an accidental "owned"
      // tap reverted) stayed pinned on the Collection tab even though it
      // was no longer in the collection. Pin only figures whose current
      // status is part of the collection view (owned / for-sale /
      // ordered — same membership rule as the list itself, see
      // _computeSortedFigs). The id stays in the recent ring, so if the
      // figure is re-statused it reappears here.
      const recent = S._recentChanges.slice(0, 5).map(id => figById(id))
        .filter(Boolean)
        .filter(f => {
          const st = S.coll[f.id]?.status;
          return !!st && st !== 'wishlist';
        });
      if (recent.length) {
        recent.forEach(f => pinnedIds.add(f.id));
        html += `<div style="padding:4px 4px 2px;font-size:10px;color:var(--t3);text-transform:uppercase;letter-spacing:1.5px">Recently changed</div>`;
        // v8.36 (owner-reported): in grid view these cards had no .fig-grid
        // around them, so each one filled the width — one tile per row.
        if (isGrid) html += `<div class="fig-grid">${recent.map(f => renderFigCard(f, true)).join('')}</div>`;
        else recent.forEach(f => { html += renderFigItem(f, true); });
        html += `<div style="height:1px;background:var(--bd);margin:12px 0"></div>`;
      }
    }
    // Main list — skip anything we just pinned above.
    const mainList = pinnedIds.size ? figs.filter(f => !pinnedIds.has(f.id)) : figs;
    const first = mainList.slice(0, BATCH_SIZE);
    const rest = mainList.slice(BATCH_SIZE);
    if (isGrid) {
      html += '<div class="fig-grid">';
      first.forEach(f => { html += renderFigCard(f); });
      if (rest.length) html += `<div id="figListRest" style="display:contents"></div>`;
      html += '</div>';
    } else {
      html += renderFigsWithHeaders(first, renderFigItem);
      if (rest.length) html += `<div id="figListRest"></div>`;
    }
    if (rest.length) {
      // Bind long-press to rendered rows (idempotent via the _lpBound guard).
      const bindLongPress = (root) => root.querySelectorAll('[data-fig-id]').forEach(el => {
        if (!el._lpBound) { el._lpBound = true; initLongPress(el, el.dataset.figId); }
      });
      if (isGrid) {
        // v6.100: render the deferred remainder in frame-sized chunks rather
        // than one big innerHTML, so opening a large line (e.g. origins = 326
        // figures) doesn't hitch on a single long frame after the first 80.
        // Grid rows are a flat card list and chunk cleanly; the header-
        // interleaved list path below stays single-pass (headers span the set).
        const REST_CHUNK = 80;
        let i = 0;
        const step = (count = REST_CHUNK) => {
          const container = document.getElementById('figListRest');
          if (!container || gen !== _figListGen || i >= rest.length) return;  // navigated away, re-rendered mid-render, or already filled
          container.insertAdjacentHTML('beforeend', rest.slice(i, i + count).map(f => renderFigCard(f)).join(''));
          bindLongPress(container);
          i += count;
          if (i < rest.length) requestAnimationFrame(() => step());
        };
        requestAnimationFrame(() => step());
        _fillList = () => step(rest.length);
      } else {
        _fillList = () => {
          const container = document.getElementById('figListRest');
          if (!container || gen !== _figListGen || container.firstChild) return;   // v8.25 (#14)
          container.innerHTML = renderFigsWithHeaders(rest, renderFigItem, first[first.length - 1]);
          bindLongPress(container);
        };
        requestAnimationFrame(_fillList);
      }
    }
  }
  html += '<div class="bottom-spacer"></div></div>';
  return html;
}

// v8.65: a sheet opens over the screen as it is. Drawing the whole screen again
// for it took a visible moment on a long list. Closing still redraws, since what
// was done in the sheet can change anything behind it.
window.showSheet = () => {
  if (!S.loaded || !document.getElementById(S.screen === 'figure' ? 'detailStatusBlock' : 'contentArea')) return render();   // v8.67: and over the figure screen
  window.cancelLongPress?.();
  document.getElementById('sheetOverlay')?.remove();
  app().insertAdjacentHTML('beforeend', renderSheet());
};
// v8.67: and closes off the figure screen the same way, for the sheets that only
// change what patchDetailStatus redraws. False: the caller redraws everything.
const OVER_FIGURE = new Set(['quick', 'editCopy', 'accessoryPicker', 'ebaySales', 'ebayListings']);
window.dropDetailSheet = was => {
  const o = document.getElementById('sheetOverlay');
  if (S.screen !== 'figure' || !OVER_FIGURE.has(was) || !o || !document.getElementById('detailStatusBlock')) return false;
  o.remove();
  patchDetailStatus();
  return true;
};

// § RENDER-DETAIL ── renderDetail, renderDetailStatusBlock, renderCopyCard, patchDetailStatus, renderPhotoViewer ──

// v8.58: its own function, so a new target can refresh the line beside it
// (patchPriceWatchNote) without redrawing the field you're leaving.
function _priceWatchNote(f, c) {
  const target = parseFloat(c?.targetPrice);
  if (!Number.isFinite(target)) return '';
  const now = getCachedAskingPrice(f), isDeal = now != null && now <= target;
  const word = getCachedPriceKind(f) === 'sold' ? 'Selling for' : 'Asking';   // v8.09
  return `<div class="price-watch-note" role="status" style="color:${isDeal ? 'var(--gn)' : 'var(--t3)'}">
    ${now == null ? 'No eBay price cached yet' : isDeal ? `✓ Deal! ${word} $${now.toFixed(2)} ≤ your $${target.toFixed(2)} target` : `${word} $${now.toFixed(2)} — above your $${target.toFixed(2)} target`}
  </div>`;
}
window.patchPriceWatchNote = id => {
  const el = document.getElementById('priceWatchNote');
  if (el && S.activeFig?.id === id) el.innerHTML = _priceWatchNote(S.activeFig, S.coll[id]);
};

// The status buttons + collection-details block. Factored out so we can swap
// just this chunk on status change without re-rendering the whole detail
// screen (which would otherwise reset scroll to the top).
function renderDetailStatusBlock(f, c) {
  const eId = esc(f.id);
  const jId = jsArg(f.id);
  // v6.91: status row is now a horizontal scrollable pill bar (matches the
  // showcase mock). Each pill is equal-flex; the active one takes its status
  // color as a tint + border. Icons sit inline before the label.
  // v8.29 (UI review #5): two groups — "I have it" (Owned) and "Not yet"
  // (Wishlist, Ordered). For Sale is no longer a fourth equal pill: it is a
  // switch in the Owned card beside Mark Sold…, where the selling happens.
  // A For Sale figure still counts as had, so Owned shows active; tapping it
  // clears the status, as tapping an active pill always has.
  const had = c.status === 'owned' || c.status === 'for-sale';
  const pill = (s, label, ic, active, statusVal) =>
    `<button class="status-pill ${active?'active':''}" style="--status-color:${STATUS_HEX[s]}" data-action="set-status" data-fig-id="${eId}" data-status="${esc(statusVal)}" aria-pressed="${active}">${icon(ic, 16)}<span>${label}</span></button>`;
  // v8.33 (owner): the "I have it" / "Not yet" captions are gone — one plain
  // row of three equal buttons. For Sale stays in the Owned card.
  let h = `<div class="status-row3">${pill('owned', 'Owned', ICO.check, had, c.status === 'for-sale' ? 'for-sale' : 'owned')}${pill('wishlist', STATUS_LABEL.wishlist, ICO.heart, c.status === 'wishlist', 'wishlist')}${pill('ordered', STATUS_LABEL.ordered, ICO.box || ICO.cart || ICO.check, c.status === 'ordered', 'ordered')}</div>`;

  // v8.67 (owner's pick): what you have, said in a few lines per copy, then what
  // it goes for. The form is behind each card's Edit button.
  if (had) h += copiesOf(c).map((cp, i, all) => renderCopySummary(f, cp, i, all.length > 1)).join('');
  // v8.60: the eBay prices sit under the buttons, so they can't move them.
  const prices = renderMarketLine(f);
  if (prices) h += `<div id="mktLine_${eId}">${prices}</div>`;

  if (c.status) {
    // v6.69: Price Watch — wishlist/ordered figures can carry a target price.
    // v8.58: and Ordered ones that have a target. The daily alert covers them, but
    // there was nowhere to change or clear it once the figure was on order.
    if (c.status === 'wishlist' || (c.status === 'ordered' && c.targetPrice)) {
      h += `<div class="databox">
        <div class="databox-header">
          <div class="databox-title-wrap">
            <h3 class="databox-title" style="color:${STATUS_HEX.wishlist}">Price Watch</h3>
          </div>
        </div>
        <div class="ghost-grid" style="margin-bottom:0">
          <div class="input-group">
            <label>Target Price</label>
            ${moneyInput(c.targetPrice, 'At or below…', `data-change-action="update-ordered-field" data-fig-id="${eId}" data-field="targetPrice"`)}
          </div>
          <div class="input-group" id="priceWatchNote" style="justify-content:flex-end">${_priceWatchNote(f, c)}</div>
        </div>
      </div>`;
    }

    if (c.status === 'ordered') {
      h += `<div class="databox ordered-state">
        <div class="databox-header">
          <div class="databox-title-wrap">
            <h3 class="databox-title">Order Details</h3>
          </div>
        </div>
        <div class="ghost-grid" style="margin-bottom:0">
          <div class="input-group">
            <label>Ordered From</label>
            ${renderVendorPicker(c.orderedFrom, `data-fig-id="${eId}"`)}
          </div>
          <div class="input-group">
            <label>Expected Date</label>
            <input autocomplete="off" type="month" class="ghost-input" value="${esc(c.orderedDate||'')}" data-change-action="update-ordered-field" data-fig-id="${eId}" data-field="orderedDate">
          </div>
          <div class="input-group">
            <label>Price Paid</label>
            ${moneyInput(c.orderedPaid, '0.00', `data-change-action="update-ordered-field" data-fig-id="${eId}" data-field="orderedPaid"`)}
          </div>
        </div>
      </div>`;
    }
  }
  // v8.16: accessories and notes were only on the Owned tab (inside the copy
  // card). What a figure comes with matters most when you DON'T have it yet —
  // checking a loose one at a show — so every other tab gets this box too.
  if (c.status !== 'owned' && c.status !== 'for-sale') h += renderInfoBox(f, c);
  return h;
}

// v8.60: a dollar field on the figure screen, with the $ in front of it.
function moneyInput(val, placeholder, attrs) {
  return `<div class="money-field"><span aria-hidden="true">$</span><input autocomplete="off" type="number" step="0.01" class="ghost-input" value="${esc(val || '')}" placeholder="${placeholder}" ${attrs}></div>`;
}

// v8.16: "Ordered From" picker — a real dropdown of shops (presets + any shop
// already used), with "Other…" opening a text box for anything else.
// `attrs` routes it: data-fig-id for a figure, data-batch="1" for batch edit.
// `cls` is the field style: ghost-input on the figure screen, plain in sheets.
function renderVendorPicker(cur, attrs, cls = 'ghost-input') {
  const curT = String(cur || '').trim();
  const vendors = getAllVendors();
  if (curT && !vendors.some(v => v.toLowerCase() === curT.toLowerCase())) vendors.push(curT);
  const opts = vendors.map(v =>
    `<option value="${esc(v)}"${v.toLowerCase() === curT.toLowerCase() ? ' selected' : ''}>${esc(v)}</option>`).join('');
  return `<select class="${cls} vendor-select" data-change-action="pick-vendor" ${attrs}>
      <option value=""${curT ? '' : ' selected'}>Choose a shop…</option>${opts}
      <option value="__other">Other (type it)…</option>
    </select>
    <input autocomplete="off" type="text" class="${cls} vendor-other" style="display:none;margin-top:6px" placeholder="Type the shop name" data-change-action="set-vendor-text" ${attrs}>`;
}

function renderInfoBox(f, c) {
  const eId = esc(f.id);
  const cp0 = isMigrated(c) && c.copies && c.copies.length ? c.copies[0] : null;
  const mine = cp0 && Array.isArray(cp0.accessories) ? cp0.accessories : [];
  const loadout = getLoadout(f.id) || [];
  const items = [...loadout, ...mine.filter(a => !loadout.includes(a))];
  const have = new Set(mine);
  const canNote = c.status === 'wishlist' || c.status === 'ordered';
  if (!items.length && !canNote) return '';
  // Once the figure has had a copy, its notes ARE that copy's notes, so
  // the Owned tab and this box always show the same text.
  const notes = cp0 ? (cp0.notes || '') : (c.entryNotes || '');
  let h = `<div class="databox info-box">
    <div class="databox-header">
      <div class="databox-title-wrap">
        <h3 class="databox-title">${canNote ? (items.length ? 'Accessories &amp; Notes' : 'Notes') : 'Accessories'}</h3>
      </div>
    </div>`;
  if (items.length) {
    h += `<div class="acc-group">
      <label><span>${mine.length ? 'Accessories' : 'Comes with'}</span></label>
      <div class="acc-chips">${items.map(a =>
        `<span class="acc-chip acc-chip-ro${have.has(a) ? ' have' : ''}"><span class="acc-chip-label">${esc(a)}</span></span>`).join('')}</div>
    </div>`;
  }
  if (canNote) {
    const ph = c.status === 'ordered' ? 'Order #, tracking, pre-order notes…' : 'Where you saw it, who has one…';
    h += `<div class="input-group"${items.length ? ' style="margin-top:12px"' : ''}>
      ${items.length ? '<label>Notes</label>' : ''}
      <textarea autocomplete="off" class="ghost-input" rows="3" aria-label="Notes" placeholder="${ph}" data-input-action="update-entry-notes-debounced" data-blur-action="update-entry-notes" data-fig-id="${eId}">${esc(notes)}</textarea>
    </div>`;
  }
  return h + `</div>`;
}

// There is always at least one copy to show.
const copiesOf = c => isMigrated(c) && c.copies.length ? c.copies : [{ id: 1 }];

// v8.67: one copy in a few lines: condition, pieces, what it's worth, where it
// came from. Only what's filled in; one line offers the rest.
function renderCopySummary(f, cp, i, isMulti) {
  const forSale = S.coll[f.id]?.status === 'for-sale', cond = cp.condition || '', has = v => v != null && v !== '';
  const attrs = `data-action="edit-copy" data-fig-id="${esc(f.id)}" data-copy-id="${esc(cp.id)}"`;
  const line = (html, cls = '') => html ? `<div class="yc-line${cls}">${html}</div>` : '';
  const comp = getCopyCompleteness(f.id, cp), acc = Array.isArray(cp.accessories) ? cp.accessories : [];
  let pieces = '';
  if (comp?.complete) pieces = `<span class="yc-ok">✓ ${comp.missing.length ? 'Complete' : 'All pieces'}</span>${SEALED_CONDITIONS.has(cond) || !acc.length ? '' : ` · ${esc(acc.join(', '))}`}`;
  else if (comp?.missing.length && (cond || acc.length)) pieces = `<span class="yc-miss">Missing ${comp.missing.length}</span> · ${esc(comp.missing.join(', '))}`;
  else if (acc.length) pieces = `With ${esc(acc.join(', '))}`;
  const [, mm, yy] = String(cp.acquired || '').match(/^(\d{1,2})\/(\d{4})$/) || [];
  const when = mm ? new Date(+yy, mm - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : cp.acquired;
  const facts = [cp.purchasedFrom, when, cp.origin && cp.origin !== 'Other' ? 'Made in ' + cp.origin : '', cp.variant, cp.location].filter(Boolean);
  const blank = [!cond && 'condition', !has(cp.paid) && 'price paid', forSale ? !has(cp.asking) && 'asking price' : !cp.acquired && 'date', !cp.purchasedFrom && 'shop'].filter(Boolean);
  const list = blank.length > 1 ? blank.slice(0, -1).join(', ') + ' and ' + blank[blank.length - 1] : blank[0];
  return `<div class="yc" data-copy-id="${esc(cp.id)}">
    <div class="yc-top">
      <div class="yc-head">
        <h3 class="yc-k">${isMulti ? `Copy ${i + 1}` : 'Your copy'}${forSale ? ' <span class="yc-sale">· For sale</span>' : ''}</h3>
        <div class="yc-cond${cond ? '' : ' is-empty'}">${esc(cond || 'Condition not set')}</div>
      </div>
      <button class="yc-edit" id="editCopy_${esc(cp.id)}" ${attrs} aria-label="Edit ${isMulti ? `copy ${i + 1}` : 'your copy'}">Edit</button>
    </div>
    ${line(pieces, ' yc-clamp')}
    <div class="yc-line yc-worth">${_worthLine(f, cp)}</div>
    ${line(forSale && has(cp.asking) ? `You're asking <b>${_money(cp.asking)}</b>` : '')}
    ${line(facts.map(esc).join(' · '))}
    ${line(cp.notes ? esc(cp.notes) : '', ' yc-clamp yc-note')}
    ${blank.length ? `<button class="yc-add" id="fillCopy_${esc(cp.id)}" ${attrs}>+ Add ${list}</button>` : ''}
  </div>`;
}
const _money = v => { const n = parseFloat(v); return Number.isFinite(n) ? '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : esc(String(v)); };
// "Paid $24.99, worth about $29 ▲ $4". An incomplete or damaged copy is worth
// less than the loose price, by an amount nobody knows: "up to", and no gain.
function _worthLine(f, cp) {
  const paid = parseFloat(cp.paid), w = copyWorth(f, cp.condition), part = /Incomplete|Damaged/.test(cp.condition || '');
  let h = Number.isFinite(paid) ? `Paid <b>${_money(paid)}</b>` : '';
  if (w == null) return h;
  const worth = part ? 'worth up to' : 'worth about';
  h += `${h ? ', ' + worth : worth.replace('w', 'W')} <b>${w === 'loading' ? '…' : w < 10 ? _money(w) : '$' + Math.round(w).toLocaleString('en-US')}</b>`;
  const gain = Number.isFinite(paid) && Number.isFinite(w) && !part ? Math.round(w - paid) : 0;
  return gain ? `${h} <span class="${gain > 0 ? 'yc-up' : 'yc-down'}"><span aria-hidden="true">${gain > 0 ? '▲' : '▼'}</span><span class="sr-only">${gain > 0 ? 'up' : 'down'}</span> $${Math.abs(gain).toLocaleString('en-US')}</span>` : h;
}

// v8.67: the Edit sheet: the whole form for one copy.
function _editedCopy() {
  const e = S._editCopy, f = e && S.activeFig?.id === e.figId ? S.activeFig : null, c = f && S.coll[f.id];
  if (!f || (c?.status !== 'owned' && c?.status !== 'for-sale')) return null;
  const all = copiesOf(c), i = all.findIndex(cp => cp.id === e.copyId);
  return i < 0 ? null : { f, cp: all[i], i, total: all.length };
}
window.openEditCopy = (figId, copyId) => {
  const c = S.coll[figId];
  if (!c) return;
  if (isMigrated(c) && !c.copies.length) S.coll[figId] = { ...c, copies: [{ id: 1 }] };
  S._editCopy = { figId, copyId: Number(copyId) || 1 };
  window.openSheet('editCopy');
};
// The copy was sold or removed: its sheet closes, once. True if it was open.
window.closeEditCopy = () => {
  if (S.sheet !== 'editCopy') return false;
  if (S._editCopy) { S._editCopy = null; window.closeSheet(); }
  return true;
};
export const editCopyTitle = () => { const e = _editedCopy(); return e && e.total > 1 ? `Edit copy ${e.i + 1}` : 'Edit your copy'; };
export function renderEditCopySheet() {
  const e = _editedCopy();
  return e ? renderCopyCard(e.f, e.cp, e.i, e.total > 1) : '';
}

// One copy's form. `i` is its position (0-based); `isMulti`: the figure has more
// than one (adds photos for this copy, and Remove).
function renderCopyCard(f, cp, i, isMulti) {
  const cond = cp.condition || '';
  const paid = cp.paid || '';
  const variant = cp.variant || '';
  const notes = cp.notes || '';
  const accessories = Array.isArray(cp.accessories) ? cp.accessories : [];
  const location = cp.location || '';
  const eId = esc(f.id);
  const cid = esc(cp.id);   // v8.23 (#8): attribute — ids from restored backups weren't coerced before v8.23
  const status = S.coll[f.id]?.status;
  const isForSale = status === 'for-sale';
  let h = `<div class="databox copy-form" data-copy-id="${cid}">`;

  // Ghost-input field grid.
  h += `<div class="ghost-grid">
    <div class="input-group">
      <label>Condition</label>
      <select class="ghost-input${cond ? '' : ' is-empty'}" data-change-action="update-copy-field" data-fig-id="${eId}" data-copy-id="${cid}" data-field="condition">
        <option value="">Not set</option>
        ${CONDITIONS.map(x => `<option value="${esc(x)}" ${cond===x?'selected':''}>${esc(x)}</option>`).join('')}
      </select>
    </div>
    <div class="input-group">
      <label>Price Paid</label>
      ${moneyInput(paid, '0.00', `data-focus-action="select-all" data-change-action="update-copy-field" data-fig-id="${eId}" data-copy-id="${cid}" data-field="paid"`)}
    </div>
    ${isForSale ? `<div class="input-group">
      <label>Asking Price</label>
      ${moneyInput(cp.asking, '0.00', `data-change-action="update-copy-field" data-fig-id="${eId}" data-copy-id="${cid}" data-field="asking"`)}
    </div>
    <div class="input-group">
      <label>Location</label>
      <input autocomplete="off" type="text" class="ghost-input" value="${esc(location)}" placeholder="e.g. Display shelf" list="locationSuggestions" data-change-action="update-copy-field" data-fig-id="${eId}" data-copy-id="${cid}" data-field="location">
    </div>` : `<div class="input-group">
      <label>Acquired</label>
      <input autocomplete="off" type="text" inputmode="numeric" maxlength="7" class="ghost-input" value="${esc(cp.acquired || '')}"
        placeholder="MM/YYYY" pattern="(\\d{1,2}/)?\\d{4}" title="MM/YYYY, or just the year"
        data-input-action="format-acquired"
        data-change-action="update-copy-field" data-fig-id="${eId}" data-copy-id="${cid}" data-field="acquired">
    </div>
    <div class="input-group">
      <label>Location</label>
      <input autocomplete="off" type="text" class="ghost-input" value="${esc(location)}" placeholder="e.g. Display shelf" list="locationSuggestions" data-change-action="update-copy-field" data-fig-id="${eId}" data-copy-id="${cid}" data-field="location">
    </div>`}
    <div class="input-group" style="grid-column:span 2">
      <label>Where Purchased</label>
      ${renderVendorPicker(cp.purchasedFrom || '', `data-fig-id="${eId}" data-copy-id="${cid}"`)}
      ${(() => {
        // v8.48 (review): the order's shop is a HINT, not a selected value.
        // Pre-selecting it showed a shop that was never saved (blank in CSV)
        // and came straight back when the field was cleared.
        const hint = i === 0 && !cp.purchasedFrom ? getVendorOf(S.coll[f.id]) : '';
        return hint ? `<div style="font-size:11px;color:var(--t3);margin-top:4px">Ordered from ${esc(hint)}</div>` : '';
      })()}
    </div>
    ${ORIGIN_LINES.has(f.line) ? (() => {
      // v8.42: country of origin — vintage lines only, per copy.
      const org = cp.origin || '';
      const opts = ORIGIN_COUNTRIES.includes(org) || !org ? ORIGIN_COUNTRIES : [org, ...ORIGIN_COUNTRIES];
      return `<div class="input-group" style="grid-column:span 2">
      <label>Country of Origin</label>
      <select class="ghost-input${org ? '' : ' is-empty'}" data-change-action="update-copy-field" data-fig-id="${eId}" data-copy-id="${cid}" data-field="origin" aria-label="Country of origin">
        <option value="">Not set</option>
        ${opts.map(x => `<option value="${esc(x)}" ${org === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}
      </select>
    </div>`;
    })() : ''}
    ${variant ? `<div class="input-group" style="grid-column:span 2">
      <label>Variant (legacy)</label>
      <input autocomplete="off" type="text" class="ghost-input" value="${esc(variant)}" data-change-action="update-copy-field" data-fig-id="${eId}" data-copy-id="${cid}" data-field="variant">
    </div>` : ''}
  </div>`;

  // Accessories block with completeness badge + chips.
  h += `<div class="acc-group">
    <label><span>Accessories</span>${(() => {
      const comp = getCopyCompleteness(f.id, cp);
      if (!comp) return '';
      if (comp.complete) return `<span class="badge-complete" title="All loadout items present">✓ Complete</span>`;
      return `<span class="acc-badge partial" title="${comp.have}/${comp.total} loadout items present">Missing ${comp.missing.length}</span>`;
    })()}</label>
    <div class="acc-chips">`;
  accessories.forEach((a, idx) => {
    h += `<span class="acc-chip"><span class="acc-chip-label">${esc(a)}</span><button class="acc-chip-x" title="Remove" data-action="remove-accessory" data-fig-id="${eId}" data-copy-id="${cid}" data-acc-idx="${idx}">×</button></span>`;
  });
  h += `<button class="acc-add" data-action="open-accessory-picker" data-fig-id="${eId}" data-copy-id="${cid}">+ Add</button>
    </div>
    ${(() => {
      const comp = getCopyCompleteness(f.id, cp);
      if (!comp || comp.complete || !comp.missing.length) return '';
      const items = comp.missing.map(name =>
        `<button class="acc-missing-pill" data-action="add-accessory" data-fig-id="${eId}" data-copy-id="${cid}" data-acc-name="${esc(name)}" title="Mark as present">+ ${esc(name)}</button>`
      ).join('');
      return `<div class="acc-missing-row"><span class="acc-missing-label text-dim">Missing:</span>${items}</div>`;
    })()}
  </div>`;

  // Collapsible "More details…" — per-copy photos (multi-copy) + notes.
  const copyPhotos = isMulti ? photoStore.getForCopy(f.id, cp.id, false) : [];
  h += `<details class="more-details">
    <summary>More details…</summary>
    <div class="details-content ghost-grid" style="margin-bottom:0">`;
  if (isMulti) {
    h += `<div class="input-group" style="grid-column:span 2">
      <label>Photos for this copy</label>
      <div class="copy-photos-strip">`;
    copyPhotos.forEach(p => {
      h += `<div class="copy-photo-thumb">
        <button class="copy-photo-open" data-action="open-copy-photo" data-fig-id="${eId}" data-photo-n="${p.n}" aria-label="Open photo"><img src="${esc(p.url)}" alt="${esc(p.label || '')}" loading="lazy"></button>
        <button class="copy-photo-unlink" title="Make shared" data-action="unlink-copy-photo" data-fig-id="${eId}" data-photo-n="${p.n}">⌫</button>
      </div>`;
    });
    h += `<label class="copy-photo-add" title="Add photo to this copy">
        ${icon(ICO.img,18)}
        <input type="file" accept="image/*" style="display:none" data-change-action="handle-copy-photo" data-fig-id="${eId}" data-copy-id="${cid}">
      </label>
      </div>
    </div>`;
  }
  h += `<div class="input-group" style="grid-column:span 2">
      <label>Notes</label>
      <textarea autocomplete="off" class="ghost-input" rows="3" placeholder="Notes…" data-input-action="update-copy-notes-debounced" data-blur-action="update-copy-notes" data-fig-id="${eId}" data-copy-id="${cid}">${esc(notes)}</textarea>
    </div>
    </div>
  </details>`;

  // Mark Sold action for for-sale copies.
  // v8.13: and Owned ones — at a show you sell what you own; switching the
  // figure to For Sale first was an extra step mid-trade.
  if (isForSale || status === 'owned') {
    // v8.29 (UI review #5): the For Sale switch sits with Mark Sold…
    // v8.67: on every copy's sheet; it's the figure's status, so it says so.
    const saleSwitch = `<label class="sale-toggle"><input type="checkbox" id="forSale-${eId}" data-change-action="toggle-for-sale" data-fig-id="${eId}" ${isForSale ? 'checked' : ''}> For sale${isMulti ? ' (all copies)' : ''}</label>`;
    h += `<div class="sale-row">${saleSwitch}<button class="mark-sold-btn" data-action="mark-copy-sold" data-fig-id="${eId}" data-copy-id="${cid}" title="Record the sale and remove this copy">
      ${icon(ICO.tag || ICO.check, 16)} Mark Sold…
    </button></div>`;
  }
  if (isMulti) h += `<button class="copy-remove" data-action="remove-copy" data-fig-id="${eId}" data-copy-id="${cid}">${icon(ICO.trash, 16)} Remove this copy</button>`;

  h += `</div>`;
  return h;
}


// v8.33: the figure screen's bottom bar, on its own so a status change can
// refresh it (patchDetailStatus) — it used to be built once with the screen,
// so its main button could go stale after tapping a status.
// v6.91: fixed bottom action bar. v8.29 (UI review #6): one main action and
// everything else in a "More" menu with full labels.
// v8.21 / v8.35: one chip of a "related figures" strip (vintage original,
// Origins versions, build-a-figure). Tapping opens that figure. mark: 'dot'
// (owned, the v8.21 look), 'tick' (owned, BAF pieces) or ''.
function relatedChip(m, label, sl, mark) {
  const mImg = (S.customPhotos[m.id] && photoStore.get(m.id)) || (!S.imgErrors[m.image] && m.image) || '';
  const badge = mark === 'tick' ? `<div class="variant-chip-dot chip-tick">${icon(ICO.check, 10, 3)}</div>` : mark === 'dot' ? '<div class="variant-chip-dot"></div>' : '';
  return `<div class="variant-chip related-chip" data-action="open-fig" data-fig-id="${esc(m.id)}" role="button" tabindex="0" aria-label="Open ${esc(m.name)}${sl ? ', ' + esc(sl) : ''}${mark ? ', owned' : ''}">
    <div class="variant-chip-thumb">${mImg ? `<img src="${esc(mImg)}" alt="" loading="lazy" data-error-action="img-letter" data-letter="${esc((m.name || '?')[0])}">` : `<span>${esc((m.name || '?')[0])}</span>`}${badge}</div>
    <div class="variant-chip-label">${esc(label)}</div>
    ${sl ? `<div class="variant-chip-sub">${esc(sl)}</div>` : ''}
  </div>`;
}

// v8.68: a variant showing the picture of the figure it's a variant of.
function usesOriginalPhoto(f) { return !!f.variantOf && f.source === 'custom-local' && !!f.image && figById(f.variantOf)?.image === f.image; }

function renderDetailActionBar(f, c) {
  const eId = esc(f.id);
    const supportsVariants = f.line !== 'kids-core' && f.line !== 'custom';
    const showsCopies = c.status === 'owned' || c.status === 'for-sale';
    const item = (action, label, ic, cls = '') => `<button class="detail-more-item${cls}" role="menuitem" data-action="${action}" data-fig-id="${eId}">${icon(ic, 16)}<span>${label}</span></button>`;
    const items = [item('open-figure-editor', 'Edit catalog info', ICO.edit)];
    if (supportsVariants) {
      items.push(item('open-af411', 'View on AF411 ↗', ICO.external));
      items.push(item('add-variant', 'Add a variant', ICO.plus));
    }
    items.push(item('print-figure', 'Print this figure', ICO.printer));   // v8.65
    if (usesOriginalPhoto(f)) items.push(item('drop-original-photo', 'Stop using Original’s photo', ICO.img));   // v8.68
    if (f.source === 'custom-local') items.push(item('delete-custom-fig', f.variantOf ? 'Delete this variant' : 'Delete this figure', ICO.trash, ' danger'));   // v8.67: variants too, was a bin on the Owned card
    // v8.33 (owner): a figure you don't own yet gets a real main button too —
    // "More" on its own looked unfinished. An order becomes "Mark as
    // received"; anything else "Mark as owned" (same as the Owned button).
    const main = showsCopies
      ? `<button data-action="add-copy" data-fig-id="${eId}" class="action-btn action-main">${icon(ICO.plus, 16)}<span>Add another copy</span></button>`
      : `<button data-action="set-status" data-fig-id="${eId}" data-status="owned" class="action-btn action-main">${icon(ICO.check, 16)}<span>${c.status === 'ordered' ? 'Mark as received' : 'Mark as owned'}</span></button>`;
    return `<div class="detail-more-menu" id="detailMoreMenu" role="menu" hidden>${items.join('')}</div>
      <div class="action-bar-bottom" style="grid-template-columns:1fr auto">${main}<button class="action-btn action-more" data-action="toggle-detail-more" aria-haspopup="menu" aria-expanded="false" aria-controls="detailMoreMenu" aria-label="More actions">${icon(ICO.more || ICO.menu, 18)}<span>More</span></button></div>`;
}

function patchDetailStatus() {
  if (S.screen !== 'figure' || !S.activeFig) return;
  const el = document.getElementById('detailStatusBlock');
  if (!el) return;
  // v6.92: changing status swaps this block's contents, and the different
  // states have very different heights (copy cards vs. price watch vs. order
  // details). Without preserving scroll, the container clamps/relayouts and
  // the status pills "bounce" under the user's finger. Save the scroll
  // position of the actual scroller and restore it after the swap.
  const scroller = document.querySelector('.detail-scroll');
  const savedTop = scroller ? scroller.scrollTop : 0;
  const c = S.coll[S.activeFig.id] || {};
  el.innerHTML = renderDetailStatusBlock(S.activeFig, c);
  // v8.33: the bottom bar's main button depends on the status too.
  const bar = document.querySelector('.action-bar-bottom'), menu = document.getElementById('detailMoreMenu');
  if (bar && menu) {
    const tmp = document.createElement('div');
    tmp.innerHTML = renderDetailActionBar(S.activeFig, c);
    menu.replaceWith(tmp.querySelector('#detailMoreMenu'));
    bar.replaceWith(tmp.querySelector('.action-bar-bottom'));
  }
  if (scroller) {
    // restore after layout settles; clamp to the new max so we never overscroll
    requestAnimationFrame(() => {
      const maxTop = scroller.scrollHeight - scroller.clientHeight;
      scroller.scrollTop = Math.max(0, Math.min(savedTop, maxTop));
    });
  }
  // v4.91: also refresh the location datalist. Before this fix, the datalist
  // was built once in renderDetail() and never refreshed — so a location
  // typed into copy #1 wouldn't show up as a suggestion when typing into
  // copy #2's location field until a full re-render happened.
  const dl = document.getElementById('locationSuggestions');
  if (dl) {
    dl.innerHTML = getAllLocations().map(l => `<option value="${esc(l)}"></option>`).join('');
  }
  const fam = document.getElementById('famStrip');
  if (fam) {   // v8.67: its owned dot stayed as it was
    const x = fam.querySelector('.variant-strip')?.scrollLeft;
    fam.innerHTML = renderFamilyStrip(S.activeFig);
    if (x) fam.querySelector('.variant-strip').scrollLeft = x;
  }
  _patchEditCopy();
}
function _patchEditCopy() {
  if (S.sheet !== 'editCopy') return;
  if (!_editedCopy()) { window.closeEditCopy(); return; }
  // More details stays open, and the form where it was (closed, it's shorter).
  const body = document.querySelector('.sheet-body'), top = body?.scrollTop, open = body?.querySelector('details')?.open;
  window.refreshSheetBody?.();
  if (open) { body.querySelector('details').open = true; body.scrollTop = top; }
}
window.patchDetailStatus = patchDetailStatus;
window.patchFigRow = patchFigRow;

// v6.57: re-render only the market-value block in place. Called by pricing.js
// when a deferred fetch completes, so the loading placeholder updates live
// instead of lingering until the user navigates away and back.
// v6.64: the container now holds "Original Retail · Asking" inline rather
// than a standalone block, so we rebuild that whole line.
function rerenderMVBlock(figId) {
  if (!figId) return;
  const el = document.getElementById('mvBlock_' + figId);
  if (!el) return;
  let paidArr = [];
  try { paidArr = JSON.parse(el.dataset.paid || '[]'); } catch {}
  const condition = el.dataset.condition || undefined;
  if (S.activeFig && S.activeFig.id === figId) {
    renderMarketValueBlock._meta = { line: S.activeFig.line, wave: S.activeFig.wave, year: S.activeFig.year };
  }
  // v6.91: Original Retail lives in the copy databox now; this header line is
  // only the eBay Asking context (for-sale screen), so don't duplicate retail.
  const asking = renderMarketValueBlock(figId, paidArr, condition);
  el.innerHTML = asking;
}
window.rerenderMVBlock = rerenderMVBlock;
// v8.11: redraw the figure screen's eBay line in place (after a fetch or Check sold).
window.rerenderMarketLine = (figId) => {
  const el = document.getElementById('mktLine_' + figId);
  if (!el) return;
  const f = figById(figId);
  if (f) el.innerHTML = renderMarketLine(f);
  // v8.67: and what your copies are worth. Only that line: a card redrawn under a
  // finger would lose the tap on Edit.
  const cps = f ? copiesOf(S.coll[figId] || {}) : [];
  document.querySelectorAll('#detailStatusBlock .yc').forEach(y => {
    const cp = cps.find(x => String(x.id) === y.dataset.copyId), w = y.querySelector('.yc-worth');
    if (cp && w) w.innerHTML = _worthLine(f, cp);
  });
  window.patchPriceWatchNote(figId);   // v8.60: it kept saying "No eBay price cached yet" under a price that had just loaded
};

// The variant family strip under the title.
function renderFamilyStrip(f) {
  // v6.65: variant tour. If this figure is part of a variant family
  // (it has variants, or it IS a variant), render a horizontal strip of
  // the whole family — parent first, then each variant — with thumbs.
  // Tapping a member opens its own detail screen; the current member is
  // highlighted. (v6.93: the "Variant of …" text line was removed — the
  // strip itself already conveys the family relationship.)
  const parent = f.variantOf ? figById(f.variantOf) : null;
  const root = parent || f;
  const fam = [root, ...figVariants(root.id)];
  // v6.89.1: only show the strip when there's an actual variant family
  // (2+ members) — as it behaved before the redesign. A solo figure with
  // no variants shows nothing here; "Add Variant" lives in the bottom
  // action bar instead.
  if (fam.length < 2) return '';
  const chip = (m) => {
    const cur = m.id === f.id;
    const mImg = (S.customPhotos[m.id] && photoStore.get(m.id)) || (!S.imgErrors[m.image] && m.image) || '';  // v7.81: URL-keyed
    const label = m.id === root.id ? 'Original' : (m.variantName || m.name);
    // v8.68: each one's real status; it was one green dot, for owned only.
    const st = _knownStatus(m.id);
    const mark = st ? `<div class="variant-chip-dot chip-st" style="--st:${STATUS_HEX[st]}">${icon({ owned: ICO.check, wishlist: ICO.heart, ordered: ICO.box, 'for-sale': ICO.tag }[st], 11, 2.8)}</div>` : '';
    const said = esc(label + ', ' + (st ? STATUS_LABEL[st] : 'not in collection'));
    return `<div class="variant-chip${cur ? ' current' : ''}" ${cur ? `aria-current="true" role="img" aria-label="${said}"` : `data-action="open-fig" data-fig-id="${esc(m.id)}" role="button" tabindex="0" aria-label="Open ${said}"`}>
      <div class="variant-chip-thumb">${mImg ? `<img src="${esc(mImg)}" alt="" loading="lazy" data-error-action="img-letter" data-letter="${esc(m.name[0])}">` : `<span>${esc(m.name[0])}</span>`}${mark}</div>
      <div class="variant-chip-label">${esc(label)}</div>
    </div>`;
  };
  return `<div class="variant-section">
    <div class="variant-strip">${fam.map(chip).join('')}<div class="variant-chip variant-chip-add" data-action="add-variant" data-fig-id="${esc(root.id)}" title="Add a variant" role="button" tabindex="0" aria-label="Add a variant">
      <div class="variant-chip-thumb"><span style="font-size:28px;color:var(--gold)">+</span></div>
      <div class="variant-chip-label">Add</div>
    </div></div>
  </div>`;
}
// v8.67: links to other figures, under what you have and the prices.
function renderRelated(f) { return _relatedVersions(f) + _relatedBaf(f); }
function _relatedVersions(f) {
  // v8.21: Origins ↔ vintage links (data.js vintageOriginalOf). Same
  // chip strip as the variant family above; tapping opens the figure.
  const orig = vintageOriginalOf(f);
  const versions = orig ? [] : originsVersionsOf(f);
  const members = orig ? [orig] : versions;
  if (!members.length) return '';
  const title = orig ? 'Vintage original' : `Origins version${versions.length === 1 ? '' : 's'} (${versions.length})`;
  const short = n => String(n || '').replace(/\s*\([^)]*\)\s*/g, ' ').trim() || n;
  const sub = m => {
    const par = (String(m.name || '').match(/\(([^)]*)\)/) || [])[1];
    return [par || (orig ? '' : (m.group !== 'Action Figures' ? m.group : '')), m.year].filter(Boolean).join(' · ');
  };
  const chip = m => relatedChip(m, short(m.name), sub(m), ['owned', 'for-sale'].includes(S.coll[m.id]?.status) ? 'dot' : '');
  return `<div class="variant-section related-section">
    <div class="related-title">${title}</div>
    <div class="variant-strip">${members.map(chip).join('')}</div>
  </div>`;
}
function _relatedBaf(f) {
  // v8.35: build-a-figure. A part figure links to its BAF; the BAF lists
  // the figures it is built from, owned ones ticked, "N of M pieces".
  const has = m => ['owned', 'for-sale'].includes(S.coll[m.id]?.status);
  const baf = bafEntryOf(f);
  if (baf) {
    return `<div class="variant-section related-section baf-section">
      <div class="related-title">Build-A-Figure piece${f.bafPart ? ` · ${esc(f.bafPart)}` : ''}</div>
      <div class="variant-strip">${relatedChip(baf, bafBaseName(baf), 'Build-A-Figure', has(baf) ? 'tick' : '')}</div>
    </div>`;
  }
  const parts = bafPartsOf(f);
  if (!parts.length) return '';
  const n = parts.filter(has).length;
  return `<div class="variant-section related-section baf-section">
    <div class="related-title">Built from <span class="baf-count${n === parts.length ? ' done' : ''}">${n} of ${parts.length} pieces</span></div>
    <div class="variant-strip">${parts.map(p => relatedChip(p, p.name, p.bafPart || '', has(p) ? 'tick' : '')).join('')}</div>
  </div>`;
}

function renderDetail() {
  const _ds = document.querySelector('.detail-scroll');
  const f = S.activeFig;
  // v8.60: only for the same figure — tapping a related one opened it scrolled partway down.
  const _same = _ds?.dataset.shows === String(f.id);
  const _dsScroll = _same ? _ds.scrollTop : 0;
  // v8.67: the photo you had swiped to stays too, and so does a sheet that is still
  // open (a photo added from the Edit sheet redraws the screen under it).
  const _strip = _same ? document.getElementById('photoCarousel') : null, _shots = _strip?.childElementCount, _left = _strip?.scrollLeft;
  const _over = _same && S.sheet ? document.querySelector(`#sheetOverlay.visible[data-sheet="${S.sheet}"]`) : null, _overTop = _over?.querySelector('.sheet-body')?.scrollTop;
  const eId = esc(f.id);
  const jId = jsArg(f.id);
  const c = S.coll[f.id] || {};
  const userPhotos = photoStore.getAll(f.id);    // [{n, url, label}, ...]
  const hasCustom = userPhotos.length > 0;
  const stockImg = (f.image && !S.imgErrors[f.image]) ? f.image : null;  // v7.81: URL-keyed
  // v8.61: two lines under the name — what it is, then its release (one long line
  // wrapped anywhere). "Other" says nothing, the Classics sublines ARE factions, and
  // a wave like "SDCC" or "Hot Topic" is a place, not a wave number.
  const faction = f.faction !== 'Other' && f.faction !== f.group ? f.faction : '';
  const wave = /^\d/.test(f.wave || '') ? 'Wave ' + f.wave : f.wave;
  const retail = Number(f.retail) > 0 ? `Retail $${Number(f.retail).toFixed(2)}` : '';   // v8.60: was inside the Owned card, so only figures you own showed it
  const subLines = [[ln(f.line), f.group, faction], [f.year, wave, retail]]
    .map(l => l.filter(Boolean).map(x => `<span>${esc(x)}</span>`).join(' ')).filter(Boolean);
  const canAddMore = userPhotos.length < MAX_PHOTOS;
  const defaultN = S.defaultPhoto?.[f.id] ?? (hasCustom ? userPhotos[0].n : -1);

  // Build slides: user photos + stock image at end (if exists)
  const slides = [];
  userPhotos.forEach(p => slides.push({...p, stock: false}));
  const orig = f.variantOf ? figById(f.variantOf) : null;
  const borrowed = usesOriginalPhoto(f);
  if (stockImg) slides.push({n: -1, url: stockImg, label: borrowed ? `${orig.name}’s photo` : 'Catalog photo', stock: true});

  // v8.65: once the photo has scrolled away, a small one sits at the right of the title.
  const dockSrc = (slides.find(s => s.n === defaultN) || slides[0])?.url || '';

  // v6.91: detail redesign — the photo area is a full-bleed "hero". v8.67: 252px
  // tall, not 400, with the whole photo over a blurred copy of itself, so what you
  // have and what it goes for fit on the first screen. Multi-photo figures keep
  // the swipeable carousel. Floating
  // circular FABs overlay the hero: back (top-left), share (top-right) and
  // camera/gallery (bottom-right). v8.60: the star on each photo says "Main
  // photo" itself; the separate "Default" badge stayed up over every photo you
  // swiped to. With one photo there is nothing to choose, so no star.
  // v8.68: without a photo, a short strip that says so and offers the ways to
  // add one. It was the full height with one big letter in it.
  const none = !slides.length;
  const canBorrow = none && f.source === 'custom-local' && orig?.image && !S.imgErrors[orig.image];
  const heroInner = none
    ? `<div class="no-photo"><div class="no-photo-title">No photo yet</div><div class="no-photo-btns">
        <button class="no-photo-btn" data-action="trigger-camera">${icon(ICO.camera, 16)}<span>Camera</span></button>
        <button class="no-photo-btn" data-action="trigger-gallery">${icon(ICO.img, 16)}<span>Gallery</span></button>
        ${canBorrow ? `<button class="no-photo-btn" data-action="use-original-photo" data-fig-id="${eId}"><span>Use Original’s photo</span></button>` : ''}
      </div></div>`
    : `<div class="photo-carousel" id="photoCarousel">
        ${slides.map((s, si) => {
          const isDef = s.n === defaultN;
          const star = slides.length > 1 || !isDef;
          return `
          <div class="photo-slide${star ? '' : ' no-star'}" data-action="open-slide-viewer" data-fig-id="${eId}" data-slide-idx="${si}" role="button" tabindex="0" aria-label="Open photo ${si + 1}">
            <span class="photo-blur" aria-hidden="true"><img src="${esc(s.url)}" alt=""></span>
            <img src="${esc(s.url)}" alt="${esc(s.label || f.name)}" ${s.stock ? `data-error-action="img-error" data-fig-id="${eId}"` : ''}>
            ${s.label && (!s.stock || borrowed) ? `<div class="photo-slide-label">${esc(s.label)}</div>` : ''}
            ${!s.stock ? `<button class="photo-slide-remove" data-action="remove-photo" data-fig-id="${eId}" data-photo-n="${s.n}" aria-label="Remove photo" title="Remove photo">${icon(ICO.x,14)}</button>` : ''}
            ${star ? `<button class="photo-slide-default${isDef ? ' active' : ''}" data-action="set-default-photo" data-fig-id="${eId}" data-photo-n="${s.n}" title="${isDef ? 'Main photo (shown in lists)' : 'Make this the main photo'}" aria-label="${isDef ? 'Main photo (shown in lists)' : 'Make this the main photo'}">${icon(ICO.star,16)}${isDef ? '<span>Main photo</span>' : ''}</button>` : ''}
          </div>`;
        }).join('')}
      </div>
      ${slides.length > 1 ? `<div class="photo-dots">${slides.map((_,i) => `<div class="photo-dot" data-idx="${i}"></div>`).join('')}</div>` : ''}`;

  let html = `
  <div class="detail-scroll" data-shows="${eId}">
    <div class="hero-image${none ? ' hero-none' : ''}">
      <button class="back-fab" data-action="close-detail" title="Back" aria-label="Back">${icon(ICO.back,24,2.5)}</button>
      <button class="back-fab share-fab" data-action="share-figure" data-fig-id="${eId}" title="Share" aria-label="Share ${esc(f.name)}">${icon(ICO.share,20,2.2)}</button>
      ${heroInner}
      <div class="photo-controls"${none ? ' hidden' : ''}>
        ${canAddMore ? `<button class="icon-fab" data-action="trigger-camera" title="Camera" aria-label="Take photo">${icon(ICO.camera,20)}</button>
        <button class="icon-fab" data-action="trigger-gallery" title="Gallery${userPhotos.length > 0 ? ` — ${userPhotos.length}/${MAX_PHOTOS}` : ''}" aria-label="Choose from gallery">${icon(ICO.img,20)}</button>`
        : `<button class="icon-fab" data-action="photo-limit" data-max="${MAX_PHOTOS}" style="opacity:0.5" title="Photo limit reached" aria-label="Photo limit reached (${MAX_PHOTOS})">${icon(ICO.img,20)}</button>`}
      </div>
      <input type="file" id="photoCamera" accept="image/*" capture="environment" style="display:none" data-change-action="handle-photo" data-fig-id="${eId}">
      <input type="file" id="photoGallery" accept="image/*" style="display:none" data-change-action="handle-photo" data-fig-id="${eId}">
    </div>

    <div class="detail-body">
    ${orig ? `<button class="var-of" data-action="open-fig" data-fig-id="${esc(orig.id)}"><span aria-hidden="true">‹</span> Variant of ${esc(orig.name)}</button>` : ''}
    <div class="sticky-title-bar${dockSrc ? ' has-dock' : ''}">
      <div class="detail-title">${esc(f.name)}</div>
      ${subLines.length ? `<div class="detail-subtitle">${subLines.map(l => `<div>${l}</div>`).join('')}</div>` : ''}
      ${dockSrc ? `<button class="photo-dock" data-action="detail-to-photo" title="Back to the photo" aria-label="Back to the photo"><img id="photoDock" src="${esc(dockSrc)}" alt="" data-error-action="img-hide"></button>` : ''}
    </div>
    <div id="famStrip">${renderFamilyStrip(f)}</div>
    <div id="detailStatusBlock">${renderDetailStatusBlock(f, c)}</div>
    ${renderRelated(f)}
    ${userPhotos.length > 0 ? `<details class="more-details photo-labels-details">
      <summary>Photo labels (${userPhotos.length})</summary>
      <div class="photo-labels">
      ${userPhotos.map(p => `
        <div class="photo-label-row">
          <span class="photo-label-num">#${userPhotos.indexOf(p)+1}</span>
          <input autocomplete="off" type="text" class="ghost-input" placeholder="Label (optional) — e.g. UPC, Back, Loose" value="${esc(p.label)}"
                 data-blur-action="save-photo-label" data-fig-id="${eId}" data-photo-n="${p.n}" maxlength="20">
        </div>
      `).join('')}
      </div>
    </details>` : ''}
    <datalist id="locationSuggestions">
      ${getAllLocations().map(l => `<option value="${esc(l)}"></option>`).join('')}
    </datalist>
    <div class="detail-spacer"></div>
    </div>
  </div>
  ${renderDetailActionBar(f, c)}`;
  if (S.photoViewer) html += renderPhotoViewer();
  if (S.sheet && !_over) html += renderSheet();
  _over?.remove();
  app().innerHTML = html;
  if (_over) {
    app().append(_over);
    if (S.sheet === 'editCopy') _patchEditCopy(); else window.refreshSheetBody?.();
    const sb = _over.querySelector('.sheet-body');
    if (sb && _overTop) sb.scrollTop = _overTop;
  }

  // Re-apply visible class to sheet overlay (innerHTML wipes it)
  if (S.sheet) {
    const el = document.getElementById('sheetOverlay');
    if (el) requestAnimationFrame(() => el.classList.add('visible'));
  }

  // Restore detail scroll position (lost when innerHTML rebuilds on edit sheet open/close)
  if (_dsScroll > 0) {
    const newDs = document.querySelector('.detail-scroll');
    if (newDs) newDs.scrollTop = _dsScroll;
  }

  // v8.65: the small photo follows the scroll in CSS (vault.css .photo-dock);
  // browsers without scroll-driven animations get it switched on past the photo.
  const hero = document.querySelector('.hero-image');
  if (hero && document.getElementById('photoDock') && !CSS.supports('animation-timeline: scroll()') && 'IntersectionObserver' in window) {
    new IntersectionObserver(es => hero.nextElementSibling?.classList.toggle('docked', !es[es.length - 1].isIntersecting),
      { root: hero.parentElement, rootMargin: '-90px 0px 0px 0px' }).observe(hero);
  }

  // Init pinch-to-zoom on photo viewer if open
  initPhotoViewerZoom();

  // Wire up carousel dot indicator
  const carousel = document.getElementById('photoCarousel');
  // v7.98: opening/navigating/closing the photo viewer re-renders the detail
  // screen, which rebuilt the hero carousel at slide 1. Restore where it was.
  if (carousel && S._heroScroll != null) {
    carousel.scrollLeft = S._heroScroll;
    if (!S.photoViewer) S._heroScroll = null;
  } else if (carousel && _left && carousel.childElementCount === _shots) carousel.scrollLeft = _left;
  if (carousel) {
    const dots = document.querySelectorAll('.photo-dot');
    if (dots.length) {
      const updateDots = () => {
        const idx = Math.round(carousel.scrollLeft / carousel.clientWidth);
        dots.forEach((d, i) => d.classList.toggle('active', i === idx));
        const dock = document.getElementById('photoDock'), src = carousel.children[idx]?.querySelector('img')?.src;   // v8.65: the photo you were looking at
        if (dock && src && dock.src !== src) dock.src = src;
      };
      updateDots();
      carousel.addEventListener('scroll', updateDots, {passive: true});
    }
  }
}

function renderPhotoViewer() {
  const v = S.photoViewer;
  if (!v || !v.photos.length) return '';
  const p = v.photos[v.idx];
  const multi = v.photos.length > 1;
  // v6.28: "Set as default" button shown when this photo isn't already the
  // default thumbnail. Stock photos (n=-1) and stub-less viewers skip it.
  const isStock = !!p.stock || p.n === -1;
  const figId = v.figId;
  // v6.85: resolve the EFFECTIVE default the same way the detail carousel
  // does. Previously this checked S.defaultPhoto[figId] === p.n by strict
  // equality only — so a photo that is the IMPLICIT default (no explicit
  // entry yet; the first user photo) was wrongly shown as "Set as default".
  // Tapping it then wrote a redundant explicit entry that fought the implicit
  // fallback and broke list-thumbnail behavior. Mirror the carousel's
  // `?? firstPhoto.n` fallback so implicit and explicit defaults agree.
  const explicitDefault = (figId && S.defaultPhoto) ? S.defaultPhoto[figId] : undefined;
  const userNs = v.photos.filter(ph => !ph.stock && ph.n !== -1).map(ph => ph.n);
  const effectiveDefault = explicitDefault != null
    ? explicitDefault
    : (userNs.length ? userNs[0] : -1);
  const isAlreadyDefault = !isStock && effectiveDefault === p.n;
  const showSetDefault = !isStock && figId && !isAlreadyDefault;
  return `<div class="photo-viewer" data-action="close-photo-viewer-bg" role="dialog" aria-modal="true" aria-label="Photo viewer">
    <button class="photo-viewer-close" data-action="close-photo-viewer" aria-label="Close photo">${icon(ICO.x,28)}</button>
    ${multi ? `<button class="photo-viewer-nav prev" data-action="photo-viewer-nav" data-dir="-1" aria-label="Previous photo">${icon(ICO.back,28)}</button>` : ''}
    <div class="photo-viewer-img-wrap" data-action="photo-viewer-noop">
      <img src="${esc(p.url)}" alt="${esc(p.label || figById(v.figId)?.name || 'Photo')}">
      ${p.label ? `<div class="photo-viewer-label">${esc(p.label)}</div>` : ''}
      ${multi ? `<div class="photo-viewer-counter">${v.idx + 1} / ${v.photos.length}</div>` : ''}
      ${showSetDefault ? `<button class="photo-viewer-default" data-action="set-default-photo" data-fig-id="${esc(figId)}" data-photo-n="${p.n}" title="Use this as the list/grid thumbnail">★ Make main photo</button>` : ''}
      ${isAlreadyDefault ? `<div class="photo-viewer-default-badge">★ Main photo</div>` : ''}
    </div>
    ${multi ? `<button class="photo-viewer-nav next" data-action="photo-viewer-nav" data-dir="1" aria-label="Next photo">${icon(ICO.chevR,28)}</button>` : ''}
  </div>`;
}

// v6.31: window mirrors so delegated handlers can call them without
// import cycles. (checkShareLink moved to share.js in v6.81.)
window.appConfirm = appConfirm;

// § PRINT-CHECKLIST ── v8.21: printable checklist of the current list ──
// Prints exactly what the screen shows (line, subline, filters, sort), so
// "Missing" + Print makes a shopping list. "All Figures" on a line with
// sublines is grouped by subline in the app's order. Works through the
// browser's print dialog (Save as PDF on Android): the checklist is added
// as #printArea and print CSS hides everything else (vault.css), so no
// popup, blob page or download is needed, and it works in the installed app.
// v8.65: works on every screen, from the printer button in the header. Lists
// that cross lines (All, Collection, Wishlist, a search) are grouped by line,
// and the Lines screen prints progress per line.
function printChecklist() {
  if (S.tab === 'lines' && !S.activeLine && !S.search) { printLines(); return; }
  const figs = getSortedFigs();
  if (!figs.length) { toast('Nothing on this screen to print'); return; }
  const groups = [];
  const lineScope = S.activeLine && !S.search;
  let title;
  if (lineScope) {
    const subs = getOrderedSublines(S.activeLine).filter(sl => !isSublineHidden(S.activeLine, sl.key));
    const all = !S.activeSubline || S.activeSubline === '__all__';
    const subLabel = !all ? (subs.find(s => s.key === S.activeSubline)?.label || '') : (subs.length ? 'All Figures' : '');
    title = ln(S.activeLine) + (subLabel ? ' — ' + subLabel : '');
    if (all && subs.length > 1) {
      const used = new Set();
      for (const sl of subs) {
        const g = figs.filter(f => !used.has(f.id) && sl.groups.includes(f.group));
        g.forEach(f => used.add(f.id));
        if (g.length) groups.push({ label: sl.label, figs: g });
      }
      const rest = figs.filter(f => !used.has(f.id));
      if (rest.length) groups.push({ label: 'Other', figs: rest });
    } else {
      groups.push({ label: '', figs });
    }
  } else {
    title = S.search ? `Search: “${S.search.trim()}”` : S.tab === 'collection' ? 'My Collection' : S.tab === 'wishlist' ? 'Wishlist' : 'All Figures';
    const byLine = new Map();
    for (const f of figs) (byLine.get(f.line) || byLine.set(f.line, []).get(f.line)).push(f);
    for (const id of _printLineOrder()) if (byLine.has(id)) { groups.push({ label: ln(id), figs: byLine.get(id) }); byLine.delete(id); }
    for (const [id, g] of byLine) groups.push({ label: ln(id), figs: g });
  }
  const STATUS = { owned: '', ordered: 'Ordered', wishlist: 'Want', 'for-sale': 'For sale' };
  const owned = figs.filter(f => S.coll[f.id]?.status === 'owned' || S.coll[f.id]?.status === 'for-sale').length;
  const row = f => {
    const c = S.coll[f.id], st = c?.status || '';
    const have = st === 'owned' || st === 'for-sale';
    const n = have ? entryCopyCount(c) : 0;
    const meta = [n > 1 ? '×' + n : '', f.wave ? 'W' + f.wave : '', f.year || ''].filter(Boolean).join(' · ');
    return `<div class="pc-row${have ? ' pc-have' : ''}"><span class="pc-box" aria-hidden="true">${have ? '✓' : ''}</span><span class="pc-name">${esc(f.name)}${STATUS[st] ? ` <em>${STATUS[st]}</em>` : ''}</span><span class="pc-meta">${esc(String(meta))}</span></div>`;
  };
  const filtered = filtersSet() ? ' · filtered' : '';
  const count = !lineScope && (S.tab === 'collection' || S.tab === 'wishlist') && !S.search
    ? `${figs.length} figure${figs.length === 1 ? '' : 's'}` : `${owned} of ${figs.length} owned`;
  _printHtml(`${_printHead(title, count + filtered)}
    ${groups.map(g => `<section class="pc-group">${g.label ? `<h2>${esc(g.label)} <span>(${g.figs.length})</span></h2>` : ''}<div class="pc-list">${g.figs.map(row).join('')}</div></section>`).join('')}`);
}
function _printLineOrder() {
  const ids = LINES.map(l => l.id);
  return [...S.lineOrder.filter(id => ids.includes(id)), ...ids.filter(id => !S.lineOrder.includes(id))];
}
function _printHead(title, sub) {
  return `<div class="pc-head"><div class="pc-title">${esc(title)}</div>
      <div class="pc-sub">${esc(sub)} · ${esc(new Date().toLocaleDateString())} · MOTU Collector</div></div>`;
}
function printLines() {
  const stats = getLineStats(), rows = [];
  let have = 0, total = 0;
  for (const id of _printLineOrder()) {
    const l = stats.find(x => x.id === id);
    if (!l || !l.total || isLineFullyHidden(id)) continue;
    have += l.owned; total += l.total;
    rows.push(`<tr class="pc-line"><td>${esc(l.name)}</td><td>${esc(l.yr || '')}</td><td>${l.owned} of ${l.total}</td><td>${l.pct}%</td></tr>`);
    const subs = getOrderedSublines(id).filter(sl => !isSublineHidden(id, sl.key));
    if (subs.length < 2) continue;
    for (const sl of subs) {
      const g = S.figs.filter(f => f.line === id && sl.groups.includes(f.group) && !figIsHidden(f));
      if (!g.length) continue;
      const n = g.filter(f => S.coll[f.id]?.status === 'owned').length;
      rows.push(`<tr><td class="pc-sl">${esc(sl.label)}</td><td></td><td>${n} of ${g.length}</td><td>${ownedPct(n, g.length)}%</td></tr>`);
    }
  }
  _printHtml(`${_printHead('My Lines', `${have} of ${total} owned`)}<table class="pc-table"><thead><tr><th>Line</th><th>Years</th><th>Owned</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table>`);
}
// One figure: photo, catalog details, and each copy you have.
function printFigure(figId) {
  const f = figById(figId);
  if (!f) return;
  const c = S.coll[f.id] || {};
  const img = photoStore.get(f.id) || (f.image && !S.imgErrors[f.image] ? f.image : '');
  const dl = pairs => `<dl class="pc-dl">${pairs.filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(String(v))}</dd>`).join('')}</dl>`;
  const money = v => Number(v) > 0 ? '$' + Number(v).toFixed(2) : '';
  const copies = (c.status === 'owned' || c.status === 'for-sale') && isMigrated(c) ? c.copies : [];
  const copyHtml = copies.map((cp, i) => {
    const comp = getCopyCompleteness(f.id, cp);
    return `<section class="pc-copy"><h2>${copies.length > 1 ? `Copy ${i + 1}` : 'My copy'}</h2>${dl([
      ['Condition', cp.condition], ['Paid', money(cp.paid)], ['Acquired', cp.acquired], ['Bought from', getVendorOf(cp)],
      ['Location', cp.location], ['Made in', cp.origin], ['Accessories', (cp.accessories || []).join(', ')],
      ['Missing', comp ? comp.missingRequired.join(', ') : ''], ['Notes', cp.notes]])}</section>`;
  }).join('');
  _printHtml(`${_printHead(f.name, STATUS_LABEL[c.status] || 'Not in my collection')}
    <div class="pc-fig">${img ? `<img class="pc-photo" src="${esc(img)}" alt="">` : ''}
    ${dl([['Line', ln(f.line)], ['Subline', f.group], ['Faction', f.faction], ['Year', f.year], ['Wave', f.wave], ['Retail', money(f.retail)], ['UPC', f.upc],
      ['Comes with', (getLoadout(f.id) || []).join(', ')], ['Notes', c.entryNotes]])}</div>${copyHtml}`);
}
window.printFigure = printFigure;
let _printing = '';   // v8.66 FIX: a double tap opened the print dialog twice
async function _printHtml(html) {
  if (_printing === html) return;
  _printing = html;
  document.getElementById('printArea')?.remove();
  const area = document.createElement('div');
  area.id = 'printArea';
  area.innerHTML = html;
  document.body.appendChild(area);
  document.documentElement.classList.add('printing-checklist');
  const free = () => { if (_printing === html) _printing = ''; };
  const done = () => { document.documentElement.classList.remove('printing-checklist'); area.remove(); free(); };
  window.addEventListener('afterprint', done, { once: true });
  // The photo has to be decoded first, or the page prints without it.
  const img = area.querySelector('img');
  if (img) await Promise.race([img.decode().catch(() => img.remove()), new Promise(res => setTimeout(res, 2500))]);
  if (!area.isConnected) return;   // another page was asked for meanwhile
  try { window.print(); } catch { done(); toast('Printing is not available on this device'); }
  setTimeout(free, 1000);
}
window.printChecklist = printChecklist;

window.appPromptText = appPromptText;
window.toast = toast;
// v6.33: tab-swipe handler in handlers.js needs renderContent so it can
// pre-render the destination tab into a sibling pane during a swipe.
window.renderContent = renderContent;

// ── Exports ─────────────────────────────────────────────────
// v6.79: trimmed to names actually imported by other modules. Several
// render helpers (renderFigRow/Card, renderCopyCard, listHeader, etc.)
// are internal-only and were dropped from this list — they're still
// defined and used within render.js, just no longer part of the public
// surface, which keeps the module boundary honest.
export {
  toast, haptic, appConfirm, appPromptText, triggerPulse, renderVendorPicker, toastUndo, toastAction, showUpdateBanner, patchFigRow, updateNavBadge, render, renderBackground, renderLoading, renderMain, renderSelectActionbar, renderNavBtn, renderBreadcrumb, renderKidsCoreAdminSheet, renderContent, renderLinesGrid, renderSublines, renderFigList, patchDetailStatus, renderDetail, renderPhotoViewer
};


// ── v8.00: link visible field labels to their controls ───────────────────
// The sheets/detail forms render <div class="field-label">Price Paid</div><input>
// with no for/id, so TalkBack announced every field as just "edit box". Rather than
// touch ~60 templates, name each unlabeled control from its adjacent label after any
// DOM change (attribute writes don't re-trigger the observer).
function _autoLabelFields() {
  document.querySelectorAll('.field-label, .input-group > label').forEach(l => {
    const box = l.parentElement;
    if (!box) return;
    const ctl = box.querySelector('input:not([type=hidden]):not([type=file]), select, textarea');
    if (!ctl || ctl.hasAttribute('aria-label') || ctl.hasAttribute('aria-labelledby')) return;
    const txt = (l.textContent || '').replace(/\s+/g, ' ').trim().replace(/\s*EDITED$/i, '');
    if (txt) ctl.setAttribute('aria-label', txt);
  });
}
let _autoLabelRaf = 0;
if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
  const startAutoLabel = () => new MutationObserver(() => {
    if (_autoLabelRaf) return;
    _autoLabelRaf = requestAnimationFrame(() => { _autoLabelRaf = 0; _autoLabelFields(); });
  }).observe(document.body, { childList: true, subtree: true });
  if (document.body) startAutoLabel(); else document.addEventListener('DOMContentLoaded', startAutoLabel);
}
