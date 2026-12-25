// ════════════════════════════════════════════════════════════════════
// MOTU Vault — delegate-handlers.js (v6.29)
// ────────────────────────────────────────────────────────────────────
// Registry of `data-action` names → handler functions. Imported once
// from app.js for its side effects (the registerAll calls below).
//
// To add a new action:
//   1. Add a line here mapping the action name to its handler.
//   2. In the render template, replace
//        `<button onclick="myFn('${esc(id)}')">…</button>`
//      with
//        `<button data-action="my-action" data-fig-id="${esc(id)}">…</button>`
//
// Handlers receive (event, triggerElement, data). data === trigger.dataset
// — strings indexed by the camelCase form of data-* attribute names.
//
// During the migration, inline onclick handlers continue to work
// alongside delegated ones. Both attach independently. Once all surfaces
// have been migrated, the inline pattern can be removed and CSP can drop
// 'unsafe-inline' from script-src.
// ════════════════════════════════════════════════════════════════════

import { registerAll } from './delegate.js';
import { priceNum } from './state.js';

// All the existing functions are already on `window` because of the
// inline-onclick pattern. We can call them directly without re-importing
// — and keeping it that way means the migration is one-directional: any
// surface still using the inline pattern continues to work without
// requiring its handlers to also be in this file.

// ── Click actions ───────────────────────────────────────────────────

registerAll({
  // Figure rows / cards / items — the main list-view interaction surface.
  // Each row carries data-fig-id; the row is the click target unless a
  // child element (e.g. status button) intercepts.
  'open-fig': (e, el, d) => window.openFig?.(d.figId),
  'toggle-variants': (e, el, d) => { e.stopPropagation(); window.toggleVariants?.(d.figId, el); },   // v8.68
  'use-original-photo': (e, el, d) => window.useOriginalPhoto?.(d.figId, true),
  'drop-original-photo': (e, el, d) => window.useOriginalPhoto?.(d.figId, false),

  'count-menu': (e, el) => window.openCountMenu?.(el),   // v8.75
  'count-pick': (e, el, d) => window.pickCount?.(d.status || ''),
  'menu-orders': () => window.goToFiltered?.('ordered'),
  'status-menu': (e, el, d) => {   // v8.71 (was cycle-status)
    e.stopPropagation();
    window.openStatusMenu?.(d.figId, el);
  },

  'set-status-owned': (e, el, d) => {
    e.stopPropagation();
    window.setStatus?.(d.figId, 'owned', true);
  },

  // v7.22: the pinned-open swipe action bar. 'detail' reuses open-fig's
  // own function rather than touching status at all — full swipe was
  // deliberately designed to never force a status choice.
  // v7.26 fix: the v7.22 panel had three buttons; the redesign grew it to
  // five (swipePanelButtonsHtml in render.js emits owned/wishlist/ordered/
  // for-sale/detail) but this handler was never widened past the original
  // owned/wishlist pair — so tapping Ordered or For Sale closed the row
  // and silently did nothing. Now accepts any status key setStatus knows
  // (same STATUSES set the detail screen's status pills use, including
  // its toggle-off-on-retap behavior).
  'swipe-commit': (e, el, d) => {
    e.stopPropagation();
    window._closeSwipeRow?.(d.figId, false);
    if (d.swipeDo === 'detail') { window.openFig?.(d.figId); return; }
    if (['owned', 'wishlist', 'ordered', 'for-sale'].includes(d.swipeDo)) {
      window.setStatus?.(d.figId, d.swipeDo);
      window.patchFigRow?.(d.figId);
    }
  },

  'select-toggle': (e, el, d) => {
    // toggleSelect needs to receive the original event so it can
    // stopPropagation and check shift/meta if multi-select is used.
    window.toggleSelect?.(e, d.figId);
  },

  // Detail screen status grid — set-status with an explicit value.
  // Replaces inline `setStatus('${id}','owned');patchDetailStatus()` etc.
  'set-status': (e, el, d) => {
    if (!d.figId || !d.status) return;
    window.setStatus?.(d.figId, d.status);
    window.patchDetailStatus?.();
  },

  // Detail screen — open photo viewer / edit sheet / accessory picker
  'open-photo-viewer': (e, el, d) => {
    e.stopPropagation();
    const n = d.photoN != null ? parseInt(d.photoN, 10) : -1;
    window.openPhotoViewer?.(d.figId, isNaN(n) ? -1 : n);
  },

  'close-photo-viewer': () => window.closePhotoViewer?.(),

  'photo-viewer-nav': (e, el, d) => {
    e.stopPropagation();
    const dir = parseInt(d.dir, 10);
    if (Number.isFinite(dir)) window.photoViewerNav?.(dir);
  },

  'set-default-photo': (e, el, d) => {
    e.stopPropagation();
    const n = parseInt(d.photoN, 10);
    if (!d.figId || !Number.isFinite(n)) return;
    window.setDefaultPhoto?.(d.figId, n);
    // v8.60: tapping the main photo's own star clears the choice; it used to say it was set.
    window.toast?.(window.S.defaultPhoto?.[d.figId] === n ? '★ Main photo set' : 'Main photo is the first one again');
  },

  // Navigation
  'nav-to': (e, el, d) => {
    if (!d.target) return;
    window.navTo?.(d.target);
  },

  'go-to-line': (e, el, d) => {
    if (!d.lineId) return;
    window.goToLine?.(d.lineId);
  },

  // Breadcrumb navigation
  'crumb-to-lines': () => window.crumbToLines?.(),
  'crumb-to-line':  () => window.crumbToLine?.(),

  'select-subline': (e, el, d) => {
    window.selectSubline?.(d.subline || '__all__');
  },

  // Subline hide/show toggle. The card itself has data-action="select-subline";
  // because the dispatcher uses closest() to find the nearest data-action
  // ancestor, clicking the hide-btn naturally wins over the card without
  // any stopPropagation acrobatics.
  'toggle-subline-hidden': (e, el, d) => {
    if (!d.lineId || !d.subline) return;
    window.hideRow?.(el, d.lineId + ':' + d.subline);
  },

  // Search clear / filter clear (used by empty-state CTAs and search bar)
  'clear-search': () => window.onSearch?.('', true),   // v8.01: keep the cursor in the field
  'apply-search-suggestion': (e, el, d) => {   // v8.28 (UI review #2)
    const inp = document.getElementById('searchInput');
    if (inp) inp.value = d.q || '';
    window.onSearch?.(d.q || '');
  },
  'clear-filters': () => window.patchFilter?.('clear'),
  'clear-search-and-filters': () => {
    window.onSearch?.('');
    window.patchFilter?.('clear');
  },

  // Sheet open/close
  'open-sheet': (e, el, d) => {
    if (!d.sheet) return;
    window.openSheet?.(d.sheet);
  },
  'close-sheet': () => window.closeSheet?.(),
  'sheet-back':  () => history.back(),   // v8.54: to the sheet this one was opened from
  // v8.70: quick details
  'quick-pick': (e, el, d) => window.quickPick?.(d.val || ''),
  'quick-same': () => window.quickSame?.(),
  'quick-instead': (e, el, d) => window.quickInstead?.(d.status),   // v8.71
  'quick-more': () => window.quickMore?.(),
  'quick-year': (e, el, d) => window.quickMore?.(d.val),   // v8.72
  'quick-skip-fig': () => window.quickSkipFig?.(),
  'fill-blanks': (e, el, d) => window.fillBlanks?.(d.field),
  'fill-again': () => window.fillAgain?.(),
  'gap-line': (e, el, d) => { window.S._gapLine = d.line; window.refreshSheetBody?.(); window.gapLineShow?.(); },
  'quick-next': () => window.quickTyped?.(),
  'quick-toggle': () => window.quickToggle?.(),

  // v6.30: dismiss the storage-broken banner for this session. Banner
  // reappears next session if storage is still unavailable, intentionally —
  // we can't persist the dismissal in the same storage we're warning about.
  'dismiss-storage-banner': () => {
    window.S.storageDismissed = true;
    window.render?.();
  },

  // First-load fetch failure retry.
  'retry-fetch': () => window.fetchFigs?.(true, true),

  // v8.06: About → Check for updates.
  'check-for-update': (e, el) => window.checkForAppUpdate?.(el),

  // v6.31: wishlist history actions
  'reopen-wishlist': (e, el, d) => {
    const idx = parseInt(d.idx, 10);
    if (!Number.isFinite(idx)) return;
    const arr = window.getWishlistHistory?.() || [];
    const entry = arr[idx];
    if (!entry || !entry.nums) return;
    // Build the share URL and load it via the share-link path so
    // recordWishlistView() bumps the timestamp on the existing entry.
    const payload = btoa(entry.nums.join(','))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    // Set hash WITHOUT page reload — checkShareLink reads location.hash
    // directly, so just update it and call.
    window.S.sheet = null;   // close the menu/history sheet first
    history.replaceState({}, '', location.pathname + location.search + '#wl=' + payload);
    window.checkShareLink?.();
  },
  'delete-wishlist-entry': (e, el, d) => {
    const idx = parseInt(d.idx, 10);
    if (!Number.isFinite(idx)) return;
    // v8.03: one tap deleted with no confirm and no way back — offer Undo.
    const gone = (window.getWishlistHistory?.() || [])[idx];
    window.deleteWishlistHistoryEntry?.(idx);
    if (gone) window.toastAction?.('✓ Removed from viewed lists', 'Undo', () => {
      const arr = window.getWishlistHistory?.() || [];
      arr.splice(Math.min(idx, arr.length), 0, gone);
      window.saveWishlistHistory?.(arr);
      window.render?.();
    });
    // Re-render just the sheet body
    const body = document.querySelector('.sheet-body');
    // v7.89: viewed wishlists now also live inside the Want List ('share')
    // sheet. Checking only 'wishlistHistory' would leave a deleted entry on
    // screen there.
    if (body && (window.S.sheet === 'wishlistHistory' || window.S.sheet === 'share')) {
      // Defer the import-cycle-free way: call the registered renderer via
      // openSheet, which already re-renders. Or just call render() — this
      // is a settings-level action, performance is not the concern.
      window.render?.();
    }
  },
  'clear-wishlist-history': async (e) => {
    if (!await window.appConfirm?.('Clear all viewed-wishlist history?', { danger: true, ok: 'Clear' })) return;
    window.clearWishlistHistory?.();
    window.toast?.('✓ History cleared');
    window.render?.();
  },
});

// ── Context-menu actions (long-press popup) ──────────────────────
// v7.09: these were inline onclick="…" in handlers.js showContextMenu and
// were silently dead under the v7.00 strict CSP (script-src 'self'). The
// whole long-press menu — set status, add copy, AF411, open, edit, variant,
// select — did nothing on tap. Now routed through delegation like the rest.
registerAll({
  'ctx-set-status':  (e, el, d) => window.ctxSetStatus?.(d.figId, d.status),
  'ctx-add-copy':    (e, el, d) => { window.dismissContextMenu?.(); window.addCopy?.(d.figId); window.toast?.('✓ Copy added'); },
  'ctx-af411':       (e, el, d) => { window.dismissContextMenu?.(); window.openAF411?.(d.figId); },
  'ctx-open':        (e, el, d) => { window.dismissContextMenu?.(); window.openFig?.(d.figId); },
  'ctx-edit-info':   (e, el, d) => { window.dismissContextMenu?.(); window.openFigureEditor?.(d.figId); },
  'ctx-add-variant': (e, el, d) => { window.dismissContextMenu?.(); window.addVariant?.(d.figId); },
  'ctx-share':       (e, el, d) => { window.dismissContextMenu?.(); window.shareFigure?.(d.figId); },   // v8.02
  'share-figure':    (e, el, d) => window.shareFigure?.(d.figId),   // v8.02: detail screen share button
  'check-sold-price': (e, el, d) => window.checkSoldPrice?.(d.figId),  // v8.11: figure screen eBay line
  'retry-market-line': (e, el, d) => window.retryMarketLine?.(d.figId), // v8.13: after a failed lookup
  'set-market-tab': (e, el, d) => window.setMarketTab?.(d.figId, d.tab),   // v8.62: Sold | Asking on the price card
  'open-ebay-sales': (e, el, d) => window.openEbaySales?.(d.figId),     // v8.18: the sales behind the Sold price
  'open-ebay-listings': (e, el, d) => window.openEbayListings?.(d.figId),   // v8.52: the listings behind the Asking price
  'ctx-select':      (e, el, d) => { window.dismissContextMenu?.(); window.enterSelectModeWith?.(d.figId); },
});

// ── Error actions (capture phase — events don't bubble) ───────────
// Image load failures still need a per-row hook so the broken-image
// fallback fires. Use data-error-action="img-error" on the <img>.
//
// v7.09: img-hide / img-fallback replace inline onerror="…" attributes the
// v7.00 strict CSP blocked, so broken images showed the browser's broken
// glyph instead of hiding. img-hide removes the element; img-fallback swaps
// to data-fallback-src once and hides if that also fails.

// v8.92: a replaced picture that can't be fetched (no signal) shows the one it
// replaced, which this phone may still have.
const _olderPic = el => {
  const src = el.getAttribute('src') || '';
  if (!/\.jpg\?v=[0-9a-z]+$/.test(src)) return false;
  el.dataset.pic = src;
  el.src = src.split('?')[0];
  return true;
};
registerAll({
  // v7.81: pass the failing URL — imgErr keys errors by src now (a dead
  // repo link must not poison a figure's valid user-photo thumbnails).
  'img-error': (e, el, d) => {
    if (_olderPic(el)) return;
    window.imgErr?.(d.figId, el.currentSrc || el.getAttribute('src') || '');
    if (d.pic) window.imgErr?.(null, d.pic);
  },
  'img-older': (e, el) => { _olderPic(el); },   // v8.97: the photo viewer
  'img-hide':  (e, el) => { if (!_olderPic(el)) el.style.display = 'none'; },
  // v8.58: small pictures (Locations, Price Watch, variant chips) fall back to
  // the figure's letter; they showed the browser's broken-picture icon.
  'img-letter': (e, el, d) => {
    if (_olderPic(el)) return;
    window.imgErr?.(null, el.getAttribute('src') || '');
    if (d.pic) window.imgErr?.(null, d.pic);
    const s = document.createElement('span');
    s.textContent = d.letter || '?';
    if (el.style.width) s.style.cssText = "font-family:'Cinzel',serif;color:var(--t3);font-size:16px";
    el.replaceWith(s);
  },
  // v7.19: img-fallback previously only tried a different filename (.jpg ->
  // .png), which assumes the failure is "wrong extension." It never
  // considered that the SW's cached response for this exact URL could
  // itself be stale/bad — in which case swapping to another filename just
  // hits the same working-fine SW cache logic with a different key, while
  // the real broken entry sits there forever. Stage 0 now deletes that
  // specific cache entry directly (Cache Storage is available page-side,
  // not just inside the SW) and forces a real reload of the SAME url —
  // 'motu-vault-images' must match IMG_CACHE in sw.js; they can't share an
  // import since one runs in the SW scope, so keep them in sync by hand.
  // A cache miss re-fetches from network and re-populates under the same
  // key, so this also fixes it for every future load, not just this one.
  // Stage 1 (still broken after that) falls through to the old filename-
  // swap behavior. Stage 2 (both failed) hides the element as before.
  'img-fallback': (e, el, d) => {
    const stage = el.dataset.retryStage || '0';
    if (stage === '0') {
      el.dataset.retryStage = '1';
      const src = el.src;
      caches.open('motu-vault-images').then(c => c.delete(src)).catch(() => {}).then(() => {
        el.src = '';
        el.src = src;
      });
      return;
    }
    if (stage === '1' && d.fallbackSrc) {
      el.dataset.retryStage = '2';
      el.src = d.fallbackSrc;
      return;
    }
    el.style.display = 'none';
  },
}, 'error');

// v7.25: fade lazy-loaded thumbnails in once they actually have bytes,
// instead of the row's entrance animation finishing while the image is
// still blank and the picture popping in abruptly moments later on a
// cold cache. .fig-thumb img starts at opacity:0 in CSS; this just flips
// it once real content has arrived. For an already-cached image this
// fires within the same frame, so the fade is imperceptible — it only
// matters for the slow, first-load case it's meant to smooth over.
registerAll({
  'img-loaded': (e, el) => el.classList.add('img-loaded'),
}, 'load');

// ── Change/input/blur actions ───────────────────────────────────────
// Used for inputs in the detail/edit views. Less common but still need
// the same data-action style.

registerAll({
  // Photo label inputs on the detail screen save on blur. Previously:
  //   onblur="setPhotoLabel(${jId},${p.n},this.value)"
  'save-photo-label': (e, el, d) => {
    const n = parseInt(d.photoN, 10);
    if (!d.figId || !Number.isFinite(n)) return;
    window.setPhotoLabel?.(d.figId, n, el.value);
  },
}, 'blur');

// ── v6.103: Full migration — all new actions registered below ───────

// ── Additional click actions ────────────────────────────────────────

registerAll({

  // Header / navigation
  'home-icon':        () => window.homeIconClick?.(),
  'sync-now':         () => window.fetchFigs?.(true),
  // v8.29 (UI review #6): the figure screen's "More" menu.
  'toggle-detail-more': (e, el) => {
    const m = document.getElementById('detailMoreMenu');
    if (!m) return;
    if (!m.hidden) { window.closeDetailMore(); return; }
    m.hidden = false;
    el.setAttribute('aria-expanded', 'true');
    _moreClick = ev => {
      if (ev.target.closest('#detailMoreMenu') && !ev.target.closest('[data-action]')) return;
      if (ev.target.closest('[data-action="toggle-detail-more"]')) return;
      window.closeDetailMore();
    };
    const fn = _moreClick;
    setTimeout(() => { if (_moreClick === fn) document.addEventListener('click', fn, true); }, 0);
    m.querySelector('[data-action]')?.focus();
  },
  'menu-update-catalog': () => {   // v8.29 (UI review #11): from the menu row
    if (window.S.isOffline) { window.toast?.('✗ No connection — the catalog can update when you are back online'); return; }
    window.closeSheet?.();
    window.fetchFigs?.(true);
  },
  'sync-bg':          () => window.fetchFigs?.(),
  'recover-to-main':  () => { window.S.screen = 'main'; window.S.sheet = null; window.render?.(); },
  'start-tutorial':   () => window.startTutorial?.(),
  'dismiss-onboard':  () => { window.S.onboarded = true; window.store?.set('motu-onboarded', 1); window.render?.(); },
  'toggle-reorder':   () => window.toggleReorder?.(),
  'photo-limit':      (e, el) => window.toast?.(`✗ Photo limit reached (${el.dataset.max}) — remove one to add another`),   // v8.00
  'reorder-menu':     (e, el) => window.openMoveMenu?.(el),   // v8.73: moving without dragging (WCAG 2.5.7)
  'reorder-to':       (e, el, d) => window.reorderTo?.(d.to),
  'open-barcode-scanner': () => window.openBarcodeScanner?.(),
  // v7.57: shared want-list "Scan to verify" — arms the scanner's verify
  // mode (see photos.js) against the currently viewed shared list, then
  // opens the same scanner. One-shot per tap.
  'shared-scan-verify': () => {
    // v7.58: shared list items are { fig, note, price }; tolerate the
    // pre-7.58 plain-figure shape too.
    const items = window.S?._sharedWantList || [];
    window.S._scanVerifyIds = new Set(items.map(x => (x.fig || x).id));
    window.openBarcodeScanner?.();
  },
  'shared-toggle-found': (e, el) => window.toggleSharedFound?.(el.dataset.figId),
  'shared-img-zoom': (e, el) => window.sharedImgZoom?.(el.src),
  'toggle-share-extras': () => {
    window.store?.set('motu-share-extras', window.store?.get('motu-share-extras') ? '' : 1);
    window.familyChanged?.();
    // v7.60: refreshSheetBody (generic, scroll-preserving) — the previous
    // renderSheetBody bridge is data.js's accessoryPicker-scoped one,
    // which fell back to a FULL render here (background flash + scroll
    // reset, same class as the found-toggle report).
    window.refreshSheetBody ? window.refreshSheetBody() : window.render?.();
  },

  // Lines grid — reorder (drag handled separately in handlers.js; this is
  // just the per-row Hide toggle, still a plain click action)
  'toggle-line-hidden': (e, el, d) => {
    e.stopPropagation();
    window.hideRow?.(el, d.lineId);
  },

  // Lines view toggle
  // v7.63: 'set-lines-view' removed — the Lines tab is list-only now
  // (grid branch deleted in render.js alongside the header/toggle).

  // Figure list controls
  'enter-select': () => window.enterSelectMode?.(),
  'print-checklist': () => window.printChecklist?.(),
  'print-figure': (e, el, d) => { window.closeDetailMore?.(); window.printFigure?.(d.figId); },   // v8.65
  'show-missing-acc': (e, el, d) => window.showMissingAcc?.(d.figId),
  'toggle-missing-acc': (e, el, d) => window.toggleMissingAcc?.(d.copyId, d.accName),
  'detail-to-photo': () => document.querySelector('.detail-scroll')?.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }),
  'exit-select':  () => window.exitSelectMode?.(),
  'set-view': (e, el, d) => window.setViewMode?.(d.view),

  // Select actionbar
  'cancel-confirm-clear': () => {
    window.S.confirmClear = false;
    const bar = document.querySelector('.select-actionbar');
    if (bar) bar.outerHTML = window.renderSelectActionbar?.() ?? bar.outerHTML;
  },
  'confirm-batch-clear': () => {
    window.S.confirmClear = false;
    window.batchSetStatus?.('');
  },
  'begin-confirm-clear': (e, el) => {
    window.S.confirmClear = true;
    const bar = document.querySelector('.select-actionbar');
    if (bar) bar.outerHTML = window.renderSelectActionbar?.() ?? bar.outerHTML;
  },
  'batch-set-status': (e, el, d) => window.batchSetStatus?.(d.status),
  'select-all-visible': () => window.selectAllVisible?.(),
  'open-batch-editor':  () => window.openBatchEditor?.(),
  'batch-delete-photos': () => window.batchDeletePhotos?.(),

  // Kids Core admin
  'save-kc-fig':    () => window.saveKidsCoreAdminFig?.(),
  'delete-kc-fig':  (e, el, d) => window.deleteKidsCoreAdminFig?.(d.figId),
  'kc-edit-fig':    (e, el, d) => {
    window.S._kcEditId = d.figId;
    window.S._kcForm = null;
    window.render?.();
  },
  'kc-set-group':   (e, el, d) => {
    window.S._kcForm = window.S._kcForm || {};
    window.S._kcForm.group = d.group;
    window.render?.();
  },

  // Copy card actions
  'delete-custom-fig': (e, el, d) => window.deleteCustomFig?.(d.figId),
  'remove-copy':       (e, el, d) => window.removeCopy?.(d.figId, d.copyId),
  'remove-accessory':  (e, el, d) => window.removeAccessory?.(d.figId, d.copyId, parseInt(d.accIdx, 10)),
  'open-accessory-picker': (e, el, d) => window.openAccessoryPicker?.(d.figId, d.copyId),
  'add-accessory':     (e, el, d) => window.addAccessory?.(d.figId, d.copyId, d.accName),
  'mark-copy-sold':    (e, el, d) => window.markCopySold?.(d.figId, d.copyId),
  'ctx-sold':          (e, el, d) => { window.dismissContextMenu?.(); window.markCopySold?.(d.figId, d.copyId); },   // v8.77
  'open-copy-photo':   (e, el, d) => {
    const n = parseInt(d.photoN, 10);
    window.openCopyPhoto?.(d.figId, isNaN(n) ? 0 : n);
  },
  'unlink-copy-photo': (e, el, d) => {
    e.stopPropagation();
    const n = parseInt(d.photoN, 10);
    window.unlinkCopyPhoto?.(d.figId, isNaN(n) ? 0 : n);
  },

  // Detail screen
  'close-detail':   () => window.closeDetail?.(),
  'trigger-camera': () => document.getElementById('photoCamera')?.click(),
  'trigger-gallery': () => document.getElementById('photoGallery')?.click(),
  'remove-photo':   (e, el, d) => {
    e.stopPropagation();
    const n = parseInt(d.photoN, 10);
    window.removePhoto?.(d.figId, isNaN(n) ? 0 : n);
  },
  'open-slide-viewer': (e, el, d) => {
    const idx = parseInt(d.slideIdx, 10);
    window.openSlideViewer?.(d.figId, isNaN(idx) ? 0 : idx);
  },
  'add-variant':    (e, el, d) => window.addVariant?.(d.figId),
  'add-copy':       (e, el, d) => window.addCopy?.(d.figId),
  'edit-copy':      (e, el, d) => window.openEditCopy?.(d.figId, d.copyId),   // v8.67
  'open-af411':     (e, el, d) => { e.preventDefault(); window.openAF411?.(d.figId); },
  'open-figure-editor': (e, el, d) => window.openFigureEditor?.(d.figId),

  // Photo viewer
  'close-photo-viewer-bg': (e, el) => {
    if (e.target === el) window.closePhotoViewer?.();
  },
  'close-photo-viewer': () => window.closePhotoViewer?.(),
  'photo-viewer-nav':   (e, el, d) => {
    e.stopPropagation();
    const dir = parseInt(d.dir, 10);
    if (Number.isFinite(dir)) window.photoViewerNav?.(dir);
  },
  'photo-viewer-noop': (e) => e.stopPropagation(),

  // Sheet overlay — close when clicking backdrop
  'close-sheet-bg': (e, el) => {
    if (window.quickBusy?.()) return;   // v8.70: the second half of a double tap
    if (e.target === el || e.target.classList.contains('sheet-backdrop')) window.closeSheet?.();
  },

  // Location sheet
  'loc-sheet-back': () => window.patchLocSheet?.(null),
  // v8.50: openFig dismisses the sheet itself. closeSheet() first queued a
  // history.back() that landed AFTER openFig's push and closed the figure
  // again — tapping a figure in Locations (and Price Watch) did nothing.
  'loc-open-fig':   (e, el, d) => window.openFig?.(d.figId),
  'loc-drill':      (e, el, d) => window.patchLocSheet?.(d.loc),

  // v7.79: Community Packs (Manage Collections section). The file input
  // itself is data-change-action='handle-pack-file' — registered in the
  // 'change'-typed block below, NOT here (per-event-type registry).
  'pack-import': () => document.getElementById('packFileInput')?.click(),
  'pack-list': () => document.getElementById('packList')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }),   // v8.90
  'pack-export': (e, el, d) => window.exportPack?.(d.packId),
  'pack-remove': (e, el, d) => window.removePack?.(d.packId),
  // v7.82: Edit Pack sheet (pack-level structure; per-figure editing
  // reuses open-figure-editor / the overrides sheet).
  'pack-edit': (e, el, d) => window.openPackEdit?.(d.packId),
  'pack-edit-add-subline': (e, el, d) => window.packAddSubline?.(d.packId),
  'pack-edit-remove-subline': (e, el, d) => window.packRemoveSubline?.(d.packId, d.key),
  'pack-edit-add-fig': (e, el, d) => window.packAddFigure?.(d.packId),
  'pack-edit-remove-fig': (e, el, d) => window.packRemoveFigure?.(d.packId, d.figId),

  // Menu sheet actions
  'menu-manage-collections': () => {
    // v7.91: close the menu IN PLACE rather than via history.back(), so the
    // menu's history entry becomes Manage Collections' entry and the phone's
    // Back button exits it (handled in handlers.js popstate).
    window.S.sheet = null;
    window.S._manageDepth = 1;
    window.S.editingOrder = true;
    window.S.tab = 'lines';
    window.S.activeLine = null;
    window.S.activeSubline = null;
    window.S.search = '';   // v8.96: opened from results, those stayed
    window.dropStatus();    // v8.99
    // v8.96 FIX: at the top, where importing packs is (v8.90 scrolled the page, which isn't what scrolls)
    window.S.savedScroll = 0;
    window.S.barsHidden = window.S.searchBarHidden = false;
    window.S._justNavigated = true;
    window.render?.();
    const list = document.getElementById('contentArea');
    if (list) list.scrollTop = 0;
    window.unlockTip?.();
  },
  'menu-open-locations': () => {
    window.S._locView = null;
    window.openSheet?.('locations');
  },
  'menu-start-tutorial': () => {
    window.S.sheet = null;   // v8.96: its first screen takes the menu's place; closing it arrived later, as a Back
    window.startTutorial?.();
  },

  // Pricing sheet
  'save-pricing-backend':       () => window.savePricingBackend?.(),
  'disconnect-pricing-backend': () => window.disconnectPricingBackend?.(),
  'clear-pricing-cache':        async () => {
    // v8.54 (audit): one tap used to clear every saved price, with no undo.
    if (!await window.appConfirm?.('Clear every saved eBay price on this device? They come back as you open figures, or with Fetch prices in Stats.', { danger: true, ok: 'Clear' })) return;
    window.clearPricingCache?.();
    window.toast?.('✓ Pricing cache cleared');
  },

  // Import sheet
  // v7.99: the switch lives in state (it was a DOM class that reset on every re-render).
  'toggle-overwrite': () => { window.S.importOverwrite = !window.S.importOverwrite; window.refreshSheetBody?.(); },
  'trigger-file-import': () => document.getElementById('csvInput')?.click(),

  // Batch edit sheet
  'batch-set-mode': (e, el, d) => {
    if (window.S.batchEdit) window.S.batchEdit.mode = d.mode;
    window.refreshBatchSheet?.();
  },
  'apply-batch-edit': () => window.applyBatchEdit?.(),

  // Sort sheet
  'set-sort': (e, el, d) => {
    window.S.sortBy = d.sort;
    window.store?.set('motu-sort', d.sort);
    window.closeSheet?.();
  },

  // Edit figure sheet (overrides)
  'reset-fig-overrides': (e, el, d) => window.resetFigureOverrides?.(d.figId),
  'edit-set-group':      (e, el, d) => {
    window.setOverrideField?.(d.figId, 'group', d.group);
    window.refreshEditSheet?.();
  },

  // Theme sheet
  'set-theme': (e, el, d) => window.setTheme?.(d.theme),
  // v7.62: Line Art settings (Theme sheet). Full render on purpose — the
  // Lines tab updating behind the sheet is the live preview.
  // v7.66: no more render() here — the full re-render behind the sheet
  // was the "awkward refresh" (user report). Scrim and height are pure
  // CSS states (body class / --line-h var): instant, flicker-free.
  // refreshSheetBody() repaints only the sheet's own controls.
  'toggle-line-art': () => {
    const off = window.store?.get('motu-line-art') !== '0';
    window.store?.set('motu-line-art', off ? '0' : '');
    document.body.classList.toggle('no-line-art', off);
    window.refreshSheetBody?.();
  },
  'toggle-art-scrim': () => {
    const off = window.store?.get('motu-art-scrim') !== '0';
    window.store?.set('motu-art-scrim', off ? '0' : '');
    document.body.classList.toggle('no-art-scrim', off);
    window.refreshSheetBody?.();
  },
  'set-line-height': (e, el, d) => {
    window.store?.set('motu-line-h', d.h);
    document.documentElement.style.setProperty('--line-h', d.h + 'px');
    window.refreshSheetBody?.();
  },

  // Title tap: the theme-specific 'title-tap-*' actions are registered in
  // the "Dynamic title/sync actions" block further down, mapped to the
  // real trigger*Egg() bridges in eggs.js. A previous fallback block here
  // (v7.41 removal) registered the same five names against window.titleTap*
  // functions that were never defined anywhere — dead on arrival, then
  // silently overwritten by the later registrations, while still emitting
  // five '[delegate] re-registering' warnings at every boot.

  // Sync button — action name is dynamic ('sync-now' or 'sync-bg') set at render time
  // Both are registered above; this comment is for reference only.

  // Filter sheet (delegated via 'filter' action with data-filter-op)
  'filter': (e, el, d) => {
    if (!d.filterOp) return;
    if (d.filterVal !== undefined) {
      window.patchFilter?.(d.filterOp, d.filterVal === 'true' ? true : d.filterVal === 'false' ? false : d.filterVal);
    } else {
      window.patchFilter?.(d.filterOp);
    }
  },

});

// ── Additional blur actions ─────────────────────────────────────────

registerAll({

  'update-copy-notes': (e, el, d) => window.updateCopy?.(d.figId, d.copyId, 'notes', el.value),
  'update-entry-notes': (e, el, d) => window.updateEntryNotes?.(d.figId, el.value),   // v8.16

}, 'blur');

// ── Input actions ───────────────────────────────────────────────────

registerAll({

  'on-search':    (e, el) => window.onSearch?.(el.value, true),
  'format-acquired': (e, el) => window.formatAcquired?.(el, e),

  // Copy card inputs — update on each keystroke via the debounced path,
  // then commit on change (handled in the 'change' section below).
  'update-copy-notes-debounced': (e, el, d) =>
    window.updateCopyDebounced?.(d.figId, d.copyId, 'notes', el.value),
  'update-entry-notes-debounced': (e, el, d) => window.updateEntryNotesDebounced?.(d.figId, el.value),   // v8.16
  'acc-picker-find': (e, el) => window.filterAccPicker?.(el.value),   // v8.38

  // Kids core text field
  'kc-set-field': (e, el, d) => {
    window.S._kcForm = window.S._kcForm || {};
    window.S._kcForm[d.field] = el.value;
  },

  // Batch edit inputs
  'batch-set-variant':  (e, el) => { if (window.S.batchEdit) window.S.batchEdit.variant  = el.value; },
  'batch-set-paid':     (e, el) => { if (window.S.batchEdit) window.S.batchEdit.paid      = el.value; },
  'batch-set-notes':    (e, el) => { if (window.S.batchEdit) window.S.batchEdit.notes     = el.value; },
  'batch-set-location': (e, el) => { if (window.S.batchEdit) window.S.batchEdit.location  = el.value; },
  'batch-format-acquired': (e, el) => {
    window.formatAcquired?.(el, e);
    if (window.S.batchEdit) window.S.batchEdit.acquired = el.value;
  },

}, 'input');

// ── Change actions ──────────────────────────────────────────────────

registerAll({

  // Copy card field changes — commit to store
  // v8.29 (UI review #5): For Sale switch in the Owned card.
  'toggle-for-sale': (e, el, d) => { if (d.figId) { window.setStatus?.(d.figId, el.checked ? 'for-sale' : 'owned'); window.patchDetailStatus?.(); } },
  'update-copy-field': (e, el, d) => {
    if (el.tagName === 'SELECT') el.classList.toggle('is-empty', !el.value);   // v8.28 (UI review #7)
    // v7.90: refuse a future/invalid acquired date and put the old value back,
    // so the field never shows a value that was not saved.
    if (d.field === 'acquired' && !window.acquiredIsValid?.(el.value)) {
      window.toast?.('Date must be MM/YYYY or just the year, and not in the future');
      el.value = el.defaultValue;
      el._acqWas = undefined;
      return;
    }
    window.updateCopy?.(d.figId, d.copyId, d.field, el.value);
    if (d.field === 'acquired') el.defaultValue = el.value;   // v8.95 FIX: what a refused date goes back to
  },

  // Ordered figure fields
  'update-ordered-field': (e, el, d) => {
    window.updateOrderedField?.(d.figId, d.field, el.value);
    if (d.field === 'targetPrice') window.patchPriceWatchNote?.(d.figId);   // v8.58
  },

  // Kids Core faction select
  'kc-set-faction': (e, el) => {
    window.S._kcForm = window.S._kcForm || {};
    window.S._kcForm.faction = el.value;
  },

  // Photo file inputs
  'handle-photo':      (e, el, d) => window.handlePhoto?.(el, d.figId),
  // v7.76.1: identify capture input — MUST live in this 'change'-typed
  // block. It initially shipped in a click block: the delegate registry
  // is per event type, so the change event found no handler and taking a
  // photo silently did nothing (user report).
  'handle-copy-photo': (e, el, d) => window.handleCopyPhoto?.(el, d.figId, d.copyId),
  'handle-import-file': (e, el) => window.handleImportFile?.(el),
  // v7.79: community line pack import (Manage Collections).
  // v7.82: also accepts bundle zips (pack.json + photos).
  'handle-pack-file': (e, el) => window.handlePackFile?.(el),
  // v7.82: Edit Pack meta fields (change-typed text inputs).
  'pack-edit-meta': (e, el, d) => window.updatePackMeta?.(d.packId, d.field, el.value),

  // Batch edit selects
  // v8.16: refresh so choosing Ordered swaps in the order fields.
  'batch-set-status-field': (e, el) => { if (window.S.batchEdit) window.S.batchEdit.status    = el.value; window.refreshBatchSheet?.(); },
  'batch-set-condition':    (e, el) => { if (window.S.batchEdit) window.S.batchEdit.condition  = el.value; },
  'batch-set-origin':       (e, el) => { if (window.S.batchEdit) window.S.batchEdit.origin     = el.value; },   // v8.74
  'batch-set-ordered-date': (e, el) => { if (window.S.batchEdit) window.S.batchEdit.orderedDate = el.value; },

  // v8.16: "Ordered From" dropdown (figure screen, or batch edit when data-batch)
  'quick-typed': (e, el, d) => window.quickKeep?.(d.key, el.value, d.whose),   // v8.70
  'pick-vendor': (e, el, d) => {
    const box = el.nextElementSibling?.classList.contains('vendor-other') ? el.nextElementSibling : null;
    if (el.value === '__other') {
      if (box) { box.style.display = ''; box.focus(); }
      return;
    }
    if (box) { box.style.display = 'none'; box.value = ''; }
    if (d.batch) { if (window.S.batchEdit) window.S.batchEdit[d.batch] = el.value; }   // v8.74: orderedFrom or purchasedFrom
    else if (d.copyId) window.updateCopy?.(d.figId, d.copyId, 'purchasedFrom', el.value);   // v8.39: Where Purchased
    else window.updateOrderedField?.(d.figId, 'orderedFrom', el.value);
  },
  'set-vendor-text': (e, el, d) => {
    const v = el.value.trim();
    if (d.batch) { if (window.S.batchEdit) window.S.batchEdit[d.batch] = v; }
    else if (d.copyId) window.updateCopy?.(d.figId, d.copyId, 'purchasedFrom', v);   // v8.39
    else window.updateOrderedField?.(d.figId, 'orderedFrom', v);
  },

  // Edit figure sheet field changes
  'edit-set-line':    (e, el, d) => { window.setOverrideField?.(d.figId, 'line',    el.value);                                   window.refreshEditSheet?.(); },
  'edit-set-faction': (e, el, d) => { window.setOverrideField?.(d.figId, 'faction', el.value);                                   window.refreshEditSheet?.(); },
  'edit-set-group-text': (e, el, d) => { window.setOverrideField?.(d.figId, 'group', el.value);                                  window.refreshEditSheet?.(); },
  'edit-set-wave':    (e, el, d) => { window.setOverrideField?.(d.figId, 'wave',    el.value);                                   window.refreshEditSheet?.(); },
  'edit-set-year':    (e, el, d) => { window.setOverrideField?.(d.figId, 'year',    el.value ? Number(el.value) : '');           window.refreshEditSheet?.(); },
  'edit-set-retail':  (e, el, d) => { window.setOverrideField?.(d.figId, 'retail',  el.value ? Number(el.value) : '');          window.refreshEditSheet?.(); },
  'edit-set-name':    (e, el, d) => { window.setOverrideField?.(d.figId, 'name',    el.value);                                   window.refreshEditSheet?.(); },

}, 'change');

// ── Keydown actions ─────────────────────────────────────────────────

registerAll({

  // Search input — blur on Enter to dismiss keyboard (mobile)
  'search-blur-on-enter': (e, el) => {
    if (e.key === 'Enter') { e.preventDefault(); el.blur(); }
  },
  'quick-enter': e => { if (e.key === 'Enter') { e.preventDefault(); window.quickTyped?.(); } },   // v8.70

}, 'keydown');

// ── Focus actions ───────────────────────────────────────────────────

registerAll({

  // Price Paid field — select-all on focus so the prepopulated retail
  // price is easy to overwrite without clearing first.
  'select-all': (e, el) => el.select(),

}, 'focus');

// ── Dynamic title/sync actions ──────────────────────────────────────

registerAll({

  // Sync button — two named variants set at render time
  'sync-offline': () => window.toast?.('✗ No connection'),
  'sync-now':     () => window.fetchFigs?.(true),   // already registered above; harmless re-reg

  // Title tap — theme-specific eggs (registered by name so the delegate
  // framework can dispatch without evaluating any inline JS).
  'title-cycle': () => {
    const titles = window.getThemeTitles?.() || [];
    if (!titles.length) return;
    window.S.titleIdx = ((window.S.titleIdx || 0) + 1) % titles.length;
    window.playTitleSound?.(window.S.titleIdx);
    window.render?.();
  },
  'title-tap-eternia':   () => window.triggerEterniaEgg?.(),
  'title-tap-heman':     () => window.triggerHeManEgg?.(),
  // 'title-tap-grayskull': () => window.triggerGrayskullEgg?.(),   // v7.72: retired with the green Grayskull theme (render.js no longer emits it)
  // Skeletor's "egg" is the 3-title cycle + per-title sound, so its title
  // renders data-action="title-cycle", never this name (render.js only
  // emits 'title-tap-skeletor' for a single-title theme). There is no
  // window.triggerSkeletorEgg anywhere — the old handler here called it
  // via ?. and would have silently no-opped if the theme ever dropped to
  // one title (v7.41). Fall back to a plain re-render like the light theme.
  'title-tap-skeletor':  () => window.render?.(),
  'title-tap-light':     () => window.render?.(),   // light theme has no egg currently
  'go-home':             () => window.goHome?.(),

});

// ── v7.02: Export/backup, stats, share, and accessory picker ────────

registerAll({

  // Export sheet
  'export-csv':       (e, el, d) => { window.exportCSV?.(d.filter); window.closeSheet?.(); },
  'export-json':      () => { window.exportJSON?.(); window.closeSheet?.(); },
  'export-insurance': () => window.buildInsuranceReport?.(),
  'export-photos-zip':() => { window.exportPhotosZip?.(); window.closeSheet?.(); },
  'export-settings':  () => { window.exportSettings?.(); window.closeSheet?.(); },
  // v7.70: orphaned-entry maintenance (export sheet). Scan is read-only;
  // clean re-scans afterwards so the sheet always shows post-action truth.
  'orphan-scan':   () => { window.S._orphanScan = window.findOrphanedEntries?.() ?? null; window.refreshSheetBody?.(); },
  // v8.24 (review #24): confirm first, refuse against a stale catalog, and
  // offer Undo (the entries are snapshotted before they go).
  'orphan-clean':  async () => {
    const scan = window.S._orphanScan || [];
    if (!scan.length) return;
    const ok = await window.appConfirm?.(`Delete ${scan.length} orphaned ${scan.length === 1 ? 'entry' : 'entries'}? ${scan.length === 1 ? 'It isn’t' : 'They aren’t'} linked to any figure in the catalog. You can undo this for a few seconds.`, { danger: true, ok: 'Delete' });
    if (!ok) return;
    const snap = {};
    for (const o of scan) if (window.S.coll[o.id]) snap[o.id] = JSON.parse(JSON.stringify(window.S.coll[o.id]));
    const n = window.cleanOrphanedEntries?.(scan.map(o => o.id)) ?? 0;
    if (n === -1) window.toast?.('Refresh the catalog first — then delete');
    else if (n) window.toastAction?.(`✓ Removed ${n} orphaned ${n === 1 ? 'entry' : 'entries'}`, 'Undo', () => {
      for (const [id, e] of Object.entries(snap)) window.S.coll[id] = e;
      window.saveColl?.();
      window.toast?.('↩ Restored');
      window.S._orphanScan = window.findOrphanedEntries?.() ?? null;
      window.refreshSheetBody?.();
    });
    else window.toast?.('Nothing removed');
    window.S._orphanScan = window.findOrphanedEntries?.() ?? null;
    window.refreshSheetBody?.();
  },
  'orphan-refresh': async () => {
    await window.fetchFigs?.(true);
    window.S._orphanScan = window.findOrphanedEntries?.() ?? null;
    window.refreshSheetBody?.();
  },
  'orphan-cancel': () => { window.S._orphanScan = undefined; window.refreshSheetBody?.(); },
  // v7.73: photo-index reconcile (async — the dispatcher fires and the
  // handler refreshes the sheet when the scan settles).
  'photo-scan':   async () => { window.S._photoScan = (await window.reconcilePhotoIndex?.()) ?? null; window.refreshSheetBody?.(); },
  'photo-prune':  async () => {
    const rows = window.S._photoScan || [];
    const n = (await window.pruneDeadPhotos?.(rows)) ?? 0;
    window.toast?.(n ? `✓ Removed ${n} dead photo ${n === 1 ? 'entry' : 'entries'}` : 'Nothing removed');
    window.S._photoScan = (await window.reconcilePhotoIndex?.()) ?? null;
    window.refreshSheetBody?.();
  },
  'photo-scan-cancel': () => { window.S._photoScan = undefined; window.refreshSheetBody?.(); },
  // v7.89: Identify-by-Photo removed (owner request — never worked well).

  // Stats sheet
  'go-to-filtered':    (e, el, d) => window.goToFiltered?.(d.status, d.origin),
  'fetch-all-pricing': () => window.fetchAllOwnedPricing?.(),
  'export-gaps':       () => window.exportGaps?.(),
  'toggle-wave-expand':(e, el, d) => window.toggleWaveExpand?.(d.waveId),
  'toggle-stats-sec':  (e, el, d) => window.toggleStatsSec?.(d.sec),   // v8.42: collapsible Stats sections

  // Share sheet
  'copy-share-url':  () => window.copyShareURL?.(),
  'native-share':    () => window.nativeShare?.(),
  'family-on':       () => window.familyLinkOn?.(),
  'family-off':      () => window.familyLinkOff?.(),
  'family-show':     () => window.familyLinkShow?.(),
  'family-share':    () => window.familyLinkShare?.(),
  'share-trade-list':() => window.shareTradeList?.(),

  // Accessory picker
  'acc-picker-back':        () => { window.S._accPickAdmin = false; window.renderSheetBody?.(); },
  'acc-picker-edit-loadout':() => { window.S._accPickAdmin = true;  window.renderSheetBody?.(); },
  // v8.95 FIX: back to the sheet it was opened from (Edit your copy, Missing Accessories), which Done closed too.
  'acc-picker-done':        () => { window.S._accPickAdmin = false; if (history.state?.under?.length) history.back(); else window.closeSheet?.(); },
  'acc-reset-avail':        (e, el, d) => window.resetAccAvail?.(d.figId),
  'acc-toggle-avail':       (e, el, d) => window.toggleAccAvail?.(d.accName),
  'acc-toggle-in-picker':   (e, el, d) => window.toggleAccessoryInPicker?.(d.accName),
  'acc-picker-add-custom':  () => window.addCustomAccessory?.(),
  'acc-picker-find-toggle': () => window.toggleAccPickerFind?.(),   // v8.38

});

// Keydown — accessory picker custom input: add on Enter
registerAll({
  'acc-picker-add-on-enter': (e, el) => {
    if (e.key === 'Enter') { e.preventDefault(); window.addCustomAccessory?.(); }
  },
}, 'keydown');

// v8.54: closes a figure's More menu and its outside-tap listener together —
// from the button, a tap elsewhere, Escape, or Back. Returns whether it was open.
let _moreClick = null;
window.closeDetailMore = (refocus) => {
  if (_moreClick) { document.removeEventListener('click', _moreClick, true); _moreClick = null; }
  const m = document.getElementById('detailMoreMenu');
  if (!m || m.hidden) return false;
  m.hidden = true;
  const btn = document.querySelector('[data-action="toggle-detail-more"]');
  btn?.setAttribute('aria-expanded', 'false');
  if (refocus) btn?.focus({ preventScroll: true });
  return true;
};

// ── v8.03: Sold sheet ────────────────────────────────────────────────
registerAll({
  'open-sold': () => window.openSheet?.('sold'),
  'sold-restore': (e, el, d) => {
    const idx = parseInt(d.idx, 10);
    if (Number.isFinite(idx)) window.restoreSoldCopy?.(idx);
  },
  'sold-delete': (e, el, d) => {
    const idx = parseInt(d.idx, 10);
    if (!Number.isFinite(idx)) return;
    const gone = window.deleteSale?.(idx);
    window.refreshSheetBody?.();
    if (gone) window.toastAction?.(`✓ Sale of ${gone.name || 'figure'} deleted`, 'Undo', () => {
      window.insertSale?.(idx, gone);
      window.toast?.('↩ Undone');
      window.refreshSheetBody?.();
    });
  },
});
registerAll({
  'sold-price': (e, el, d) => {
    const idx = parseInt(d.idx, 10);
    const price = priceNum(el.value);
    if (!Number.isFinite(idx)) return;
    if (!Number.isFinite(price) || price < 0) {
      window.toast?.('✗ Enter a valid price');
      window.patchSold?.(idx);   // put the saved value back
      return;
    }
    window.updateSale?.(idx, { price: Math.round(price * 100) / 100 });
    window.toast?.('✓ Price updated');
    window.patchSold?.(idx);
  },
  'sold-date': (e, el, d) => {
    const idx = parseInt(d.idx, 10);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(el.value || '');
    if (!Number.isFinite(idx)) return;
    // Noon local time, so the stored ISO date never slips a day across zones.
    const t = m ? new Date(+m[1], +m[2] - 1, +m[3], 12) : null;
    if (!t || isNaN(t) || t.getTime() > Date.now() + 86400000) {
      window.toast?.('✗ Pick a date that isn’t in the future');
      window.patchSold?.(idx);
      return;
    }
    window.updateSale?.(idx, { date: t.toISOString() });
    window.toast?.('✓ Date updated');
    window.patchSold?.(idx);
  },
}, 'change');

// ── v8.04: Offline Images sheet ──────────────────────────────────────
registerAll({
  'offline-scope': (e, el, d) => window.setOfflineScope?.(d.scope),
  'offline-start': () => window.startOfflineSave?.(),
  'offline-stop':  () => window.stopOfflineSave?.(),
});
