// ── Lazy shims for window-only handlers (resolve at call time) ──
const closeSheet = (...a) => window.closeSheet?.(...a);
const goHome = (...a) => window.goHome?.(...a);
const onSearch = (...a) => window.onSearch?.(...a);

// ════════════════════════════════════════════════════════════════════
// MOTU Vault — handlers.js
// ────────────────────────────────────────────────────────────────────
// Long-press context menu, navigation (pushNav/restoreNav/popstate),
// batch-select mode, and Kids-Core admin save/delete.
// ────────────────────────────────────────────────────────────────────
// All inline-onclick-callable functions in this module are mirrored
// to window so rendered HTML can reach them.
// ════════════════════════════════════════════════════════════════════

import {
  S, store, ICO, icon, IMG, LINES, FACTIONS, KIDS_CORE_KEY, CUSTOM_FIGS_KEY,
  STATUSES, STATUS_LABEL, STATUS_COLOR, STATUS_HEX, SUBLINES, FILTERS, ORIGIN_LINES,
  ln, normalize, esc, _clone, isSelecting, priceNum,
} from './state.js';
import {
  MAX_PHOTOS, photoStore, photoCopyOf, packArtURL,
} from './photos.js';
import {
  figById, figIsHidden, setStatus, saveColl, flushAllPending,
  entryCopyCount, getPrimaryCopy, copyVariant,
  rebuildFigIndex, applyOverrides, fetchFigs, getOrderedSublines, toggleHidden, statusCounts,
  clearOverrides, _derived, getSortedFigs,
  isMigrated, migrateEntry, migrateOrderedToOwned, autofillCopyAccessories,
  recordSale, getSoldLog, nextCopyId, applyStatusChange, saveRecent, _isBareCopy,
} from './data.js';
import { render, toast, haptic, appConfirm, appPromptText, patchFigRow, toastUndo, triggerPulse, renderContent, renderSelectActionbar } from './render.js';
import { checkCompletion } from './eggs.js';

// ── v6.66: in-app variant creation ──────────────────────────────────
// Users can attach their own variants to any catalog figure without the
// standalone editor. The new figure is a local custom record (survives
// AF411 syncs via CUSTOM_FIGS_KEY, same mechanism as v5.04 custom figs)
// carrying variantOf/variantName so it nests under the parent. If invoked
// on a figure that is itself a variant, the new one attaches to the same
// root — no variant-of-variant chains.
// v8.25 (review #73): _refreshFigCache() removed. It rewrote a localStorage
// 'motu-figs-cache' that hasn't been used since the catalog moved to
// IndexedDB (v6.95) — and where a leftover copy existed, it wrote the whole
// ~1 MB catalog into localStorage on every variant add/delete. The boot merge
// in app.js already restores custom figures (v6.75).

window.addVariant = async (parentId) => {
  const parent = figById(parentId);
  if (!parent) return;
  const root = (parent.variantOf && figById(parent.variantOf)) || parent;
  const raw = await appPromptText(`Add a variant of “${root.name}”`, {
    placeholder: 'Variant name — e.g. Dark Face', ok: 'Add variant',
  });
  if (raw == null) return;
  const nm = raw.trim();
  if (!nm) { toast('Variant name is required'); return; }
  const id = 'custom-var-' + Date.now().toString(36);
  const entry = {
    id,
    name: `${root.name} (${nm})`,
    line: root.line,
    ...(root.group ? { group: root.group } : {}),
    ...(root.wave ? { wave: root.wave } : {}),
    ...(root.year ? { year: root.year } : {}),
    ...(root.retail ? { retail: root.retail } : {}),
    ...(root.faction ? { faction: root.faction } : {}),
    variantOf: root.id,
    variantName: nm,
    slug: '',                 // no repo image — user attaches photos
    source: 'custom-local',
  };
  const arr = store.get(CUSTOM_FIGS_KEY) || [];
  arr.push(entry);
  store.set(CUSTOM_FIGS_KEY, arr);
  S.figs.push({ ...entry, image: '' });
  rebuildFigIndex();
  _derived.invalidate();
  haptic && haptic(15);
  toast(`✓ Variant added — “${nm}”`);
  window.openFig?.(id);
};

// v8.68: a variant can show the catalog picture of the figure it's a variant of.
window.useOriginalPhoto = (figId, on) => {
  const f = figById(figId), orig = f?.variantOf ? figById(f.variantOf) : null;
  const arr = store.get(CUSTOM_FIGS_KEY) || [];
  const entry = arr.find(x => x.id === figId || 'custom-' + x.id === figId);
  if (!entry || (on && !orig?.image)) return;
  const art = on && packArtURL(orig.id);   // v8.85: kept by name; its address is new at every launch
  if (on) entry.image = art ? 'packart:' + orig.id : orig.image.split('?')[0]; else delete entry.image;   // v8.92: without its stamp
  store.set(CUSTOM_FIGS_KEY, arr);
  f.image = on ? orig.image : '';
  if (art) f._art = orig.id; else delete f._art;
  render();
  window.toastAction(on ? `✓ Using ${orig.name}’s photo` : '✓ Original’s photo removed', 'Undo', () => window.useOriginalPhoto(figId, !on));
};

// ── v6.67: mark a copy sold ─────────────────────────────────────────
// Completes the for-sale lifecycle: prompts for the sale price (prefilled
// from the copy's asking price), records the transaction in the sold log
// for realized-gain stats, and removes the copy. If it was the last copy,
// the figure leaves the collection entirely (status cleared) — selling out
// is the one case where "owned" should genuinely end.
window.markCopySold = async (figId, copyId) => {
  // v8.14: copy ids are numbers; the button hands over its data-copy-id as a
  // string, so `x.id === copyId` never matched and Mark Sold silently did
  // nothing (pre-launch review). Every sibling copy action already did this.
  copyId = Number(copyId);
  const f = figById(figId);
  const c = S.coll[figId];
  if (!f || !c || !isMigrated(c)) return;
  const cp = c.copies.find(x => x.id === copyId);
  if (!cp) return;
  const raw = await appPromptText(`Sold price for “${f.name}”`, {
    placeholder: 'e.g. 45.00', ok: 'Mark sold', value: cp.asking ? String(cp.asking) : '', mode: 'decimal',
  });
  if (raw == null) return;
  const price = priceNum(raw);
  if (!Number.isFinite(price) || price < 0) { toast('✗ Enter a valid price'); return; }
  const paid = parseFloat(cp.paid);
  // v8.03: snapshot the whole entry first so the sale can be undone, and keep
  // the sold copy itself on the log record so "Return to collection" (Sold
  // sheet) gives back condition, notes, accessories and location too.
  const prevEntry = _clone(c);
  const sale = {
    figId, name: f.name, line: f.line,
    paid: Number.isFinite(paid) ? paid : null,
    price,
    date: new Date().toISOString(),
    variant: cp.variant || f.variantName || '',
    copy: _clone(cp),
  };
  recordSale(sale);
  const newCopies = c.copies.filter(x => x.id !== copyId);
  if (newCopies.length === 0) {
    delete S.coll[figId];
    window.logStatusEvent?.(figId, c.status, null);
  } else {
    S.coll[figId] = { ...c, copies: newCopies };
  }
  saveColl();
  _derived.invalidate();
  haptic && haptic(20);
  const profit = Number.isFinite(paid) ? price - paid : null;
  const profitStr = profit == null ? '' :
    ` · ${profit >= 0 ? '+' : '−'}$${Math.abs(profit).toFixed(2)} ${profit >= 0 ? 'profit' : 'loss'}`;
  window.toastAction(`✓ Sold for $${price.toFixed(2)}${profitStr}${newCopies.length === 0 ? ' · removed from collection' : ''}`, 'Undo', () => {
    // v8.03: Mark Sold was permanent — a mis-tap or a wrong price could not
    // be taken back. Undo restores the entry and removes THIS log record
    // (matched by identity of its timestamp + figure, not by position).
    S.coll[figId] = prevEntry;
    const log = getSoldLog();
    for (let i = log.length - 1; i >= 0; i--) {
      if (log[i].figId === figId && log[i].date === sale.date) { window.deleteSale?.(i); break; }
    }
    saveColl();
    _derived.invalidate();
    toast('↩ Sale undone');
    if (S.screen === 'figure') render(); else if (!patchFigRow(figId)) render();
  });
  if (window.closeEditCopy?.()) return;   // v8.67: sold from its Edit sheet, and closing that redraws
  if (S.screen !== 'figure' || newCopies.length === 0) render();   // v8.77: or from a list
  else window.patchDetailStatus?.();
};

// Delete a user-created variant / custom figure (source 'custom-local' only —
// catalog figures are managed by the repo editor). Removes the record, its
// collection entry, and any custom photos.
// v8.03: Sold sheet → "Return to collection". Puts the sold copy back (the
// full copy when the log record carries it — sales from v8.03 on — else its
// paid price and variant) and removes the log record. Undoable.
window.restoreSoldCopy = idx => {
  const log = getSoldLog();
  const sale = log[idx];
  if (!sale) return;
  const f = figById(sale.figId);
  if (!f) { toast('✗ That figure is no longer in your catalog'); return; }
  const id = sale.figId;
  // v8.95 FIX: the copy went into an entry that only shows its order, the sale was gone, and the order's price was dropped when it arrived.
  if (S.coll[id]?.status === 'ordered') { toast(`✗ ${f.name} is on order now. Mark that one Owned first, then return this copy`); return; }
  const prevEntry = S.coll[id] ? _clone(S.coll[id]) : null;
  let c = S.coll[id];
  c = c ? (isMigrated(c) ? { ...c, copies: c.copies.map(cp => ({ ...cp })) } : migrateEntry(c)) : { copies: [] };
  if (!Array.isArray(c.copies)) c.copies = [];
  // A lone id-only placeholder copy would sit empty beside the returned one.
  if (c.copies.length === 1 && Object.keys(c.copies[0]).every(k => k === 'id')) c.copies = [];
  const back = sale.copy && typeof sale.copy === 'object'
    ? _clone(sale.copy)
    : { ...(sale.paid != null ? { paid: String(sale.paid) } : {}), ...(sale.variant ? { variant: sale.variant } : {}) };
  if (!(back.id > 0) || c.copies.some(cp => cp.id === back.id)) back.id = nextCopyId(c, id);   // v8.95: its own number, so its photos are with it again
  c.copies.push(back);
  const prevStatus = c.status || null;
  if (!prevStatus || prevStatus === 'wishlist') c.status = 'owned';
  S.coll[id] = c;
  window.deleteSale?.(idx);
  if (c.status !== prevStatus) window.logStatusEvent?.(id, prevStatus, c.status);
  saveColl();
  _derived.invalidate();
  haptic && haptic();
  window.toastAction(`✓ ${f.name} is back in your collection`, 'Undo', () => {
    if (prevEntry) S.coll[id] = prevEntry; else delete S.coll[id];
    window.insertSale?.(idx, sale);
    saveColl();
    _derived.invalidate();
    toast('↩ Undone');
    window.refreshSheetBody?.();
  });
  window.refreshSheetBody?.();
};

window.deleteCustomFig = async (figId) => {
  const f = figById(figId);
  if (!f || f.source !== 'custom-local') { toast('Only user-added figures can be deleted here'); return; }
  const ok = await appConfirm(`Delete “${f.name}”? Its photos and collection data are removed too.`, { danger: true, ok: 'Delete' });
  if (!ok) return;
  const arr = (store.get(CUSTOM_FIGS_KEY) || []).filter(x => x.id !== figId && 'custom-' + x.id !== figId);
  store.set(CUSTOM_FIGS_KEY, arr);
  S.figs = S.figs.filter(x => x.id !== figId);
  if (S.coll[figId]) { delete S.coll[figId]; saveColl(); }
  try { await photoStore.delAll(figId); } catch {}
  rebuildFigIndex();
  _derived.invalidate();
  if (S.screen === 'figure' && S.activeFig?.id === figId) window.closeDetail?.();
  toast('✓ Deleted');
  render();
};


// ── Route announcer (a11y SC 4.1.3): emit polite status when tabs change ──
function _announceRoute(text) {
  const el = document.getElementById('routeAnnouncer');
  if (!el) return;
  el.textContent = '';
  // Microtask delay ensures screen readers re-read on identical text
  setTimeout(() => { el.textContent = text; }, 50);
}

// § CONTEXT-MENU ── initLongPress, showContextMenu, openStatusMenu, dismissContextMenu, ctxSetStatus ──
let _lpTimer = null;
let _lpFigId = null;
let _lpMoved = false;
let _lpFired = false;
let _lpStartX = 0;
let _lpStartY = 0;
// v8.08: a long press now belongs to ONE touch, and only while that touch is
// still down on the same, unmoved row. Owner report: after closing the menu
// and scrolling the All tab, a menu popped up for a row the finger had left,
// then jumped to another row. Two holes, both closed here:
//  1. A press timer could outlive its own touch (drag, fling and lift all
//     happened, yet the timer still fired 500 ms after touchdown). Each timer
//     now carries its gesture number and checks at fire time that it is the
//     current gesture, the finger is still down, the list hasn't scrolled
//     since, and the row is still under the finger.
//  2. Touching the list to stop a fling armed a long press — the finger rests
//     while the list brakes. Native Android lists never treat that touch as a
//     long press; now neither does this one (no arming within 150 ms of a scroll).
// Touch long presses also come only from the timer now. Chrome's own
// touch "contextmenu" event could fire on a different row and re-open the menu
// there (the "jump"); it is still blocked, and still opens the menu for a
// mouse right-click.
let _lpGesture = 0;
let _lpDown = false;
let _lpLastScroll = 0;

// v6.73 BUG FIX: the long-press timer is module-global but its cancel
// listeners (touchend/touchcancel) live on the row element. When a tap
// triggers a DOM rebuild mid-gesture — e.g. first status change from
// cleared replaces the quick-own button via patchFigRow/render — the
// original touch target is detached, its touchend never propagates, the
// timer survives the tap, and the context menu pops 500ms later. Fix is
// belt-and-braces: a global cancel hook (called by render/patchFigRow,
// which run synchronously inside the very tap that caused the rebuild)
// plus document-level capture listeners as a final net.
window.cancelLongPress = () => {
  if (_lpTimer) { clearTimeout(_lpTimer); _lpTimer = null; }
  _lpGesture++;   // v8.08: any timer that escaped clearTimeout is now stale too
};
let _lpHeld = false;   // v8.71: the finger that opened the menu is still down
const _lpTouchEnd = e => {
  _lpDown = false; window.cancelLongPress();
  if (_lpHeld) { _lpHeld = false; if (e.type === 'touchend') _ctxUntil = performance.now() + 100; }
};
document.addEventListener('touchend', _lpTouchEnd, { capture: true, passive: true });
document.addEventListener('touchcancel', _lpTouchEnd, { capture: true, passive: true });
// v8.08: scroll events don't bubble, but a capture listener on document sees
// every scrolling element. Any scroll while a press is pending ends it.
document.addEventListener('scroll', () => {
  _lpLastScroll = Date.now();
  if (_lpTimer) window.cancelLongPress();
}, { capture: true, passive: true });

// v8.65: pull down to update the catalog — back by request (removed in v7.89,
// when it went off during ordinary scrolling). It starts only when the list has
// been resting at the very top, needs a clearly downward drag, and does nothing
// until the finger lets go past the mark. Passive listeners and one floating
// disc: the list itself never moves and scrolling never waits for this.
(function initPullToUpdate() {
  const PULL = 110;   // finger travel that arms it, px
  // v8.66 FIX: only the list's own scrolling counts. It waited for the list to
  // scroll back to the top, which a newly drawn list never does, so after a tab
  // switch the pull did nothing.
  let p = null, disc = null, moved = 0;
  document.addEventListener('scroll', e => { if (e.target.id === 'contentArea') moved = Date.now(); }, { capture: true, passive: true });
  const busy = () => S.sheet || S.photoViewer || S.editingOrder || isSelecting();
  const place = (y, turn, live) => {
    if (!disc) {
      disc = document.createElement('div');
      disc.className = 'pull-disc';
      disc.setAttribute('aria-hidden', 'true');
      disc.innerHTML = icon(ICO.sync, 20, 2.4);
      document.body.appendChild(disc);
    }
    disc.style.top = (document.getElementById('topBar')?.offsetHeight || 0) + 'px';
    disc.classList.toggle('live', live);
    disc.style.transform = `translate(-50%, ${y}px)`;
    disc.firstElementChild.style.transform = `rotate(${turn}deg)`;
  };
  const hide = () => { if (disc) { const d = disc; disc = null; d.classList.remove('live', 'armed', 'spin'); d.style.transform = 'translate(-50%, -48px)'; setTimeout(() => d.remove(), 250); } };
  document.addEventListener('touchstart', e => {
    if (p) { p = null; hide(); }
    const ca = e.target.closest?.('#contentArea');
    if (!ca || e.touches.length !== 1 || ca.scrollTop > 0 || S.barsHidden || busy() || Date.now() - moved < 250 || disc) return;
    p = { ca, x: e.touches[0].clientX, y: e.touches[0].clientY, on: false, armed: false };
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!p) return;
    const dx = e.touches[0].clientX - p.x, dy = e.touches[0].clientY - p.y;
    if (!p.on) {
      if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
      if (e.touches.length !== 1 || dy < 12 || Math.abs(dx) > dy * 0.6) { p = null; return; }
      p.on = true;
      window.cancelLongPress?.();
    }
    if (p.ca.scrollTop > 0 || busy()) { p = null; hide(); return; }
    const k = Math.max(0, Math.min(1, dy / PULL)), armed = k >= 1;
    place(-48 + 64 * k, k * 300, true);
    disc.classList.toggle('armed', armed);
    if (armed && !p.armed) haptic(12);
    p.armed = armed;
  }, { passive: true });
  const end = go => {
    const was = p; p = null;
    if (!was?.on) return;
    if (!go || !was.armed) { hide(); return; }
    if (S.isOffline) { hide(); toast('✗ No connection — the catalog can update when you are back online'); return; }
    place(16, 0, false);
    disc.classList.add('spin');
    const mine = disc, t0 = Date.now();
    Promise.resolve(fetchFigs(true)).finally(() => setTimeout(() => { if (disc === mine) hide(); }, Math.max(0, 500 - (Date.now() - t0))));
  };
  document.addEventListener('touchend', () => end(true), { passive: true });
  document.addEventListener('touchcancel', () => end(false), { passive: true });
})();

function initLongPress(el, figId) {
  // Passive touchstart — do NOT preventDefault here or it kills scrolling.
  // We suppress the Android copy/paste callout via contextmenu instead.
  el.addEventListener('touchstart', e => {
    // v8.08: a new touch always replaces any pending press — never orphan it.
    if (_lpTimer) { clearTimeout(_lpTimer); _lpTimer = null; }
    const g = ++_lpGesture;
    _lpDown = true;
    _lpFired = false;   // v8.83 FIX: was below the checks, so a tap on a button after a hold on its row was swallowed
    if (isSelecting()) return;
    // v8.08: this touch is stopping a fling, not pressing a row.
    if (Date.now() - _lpLastScroll < 150) return;
    // v6.74: never arm the long-press timer when the press starts on an
    // interactive control (status dot, buttons, inputs). Pressing the
    // quick-own dot a beat too long was legitimately crossing the 500ms
    // threshold and popping the row menu — long-press belongs to the row
    // surface, not its controls.
    // v8.83 (owner): but holding the status button opens the menu of statuses,
    // also on + Own, where a tap can only mean Owned.
    const pill = e.target.closest?.('.quick-own, .card-status-btn');
    if (!pill && e.target.closest?.('button, input, a')) return;
    _lpMoved = false;
    _lpFigId = figId;
    // v6.10: snapshot coordinates synchronously. Some browsers null out
    // TouchEvent.touches after the handler returns, so reading e.touches[0]
    // inside the setTimeout was sometimes returning undefined and breaking
    // the menu. Capturing primitives here makes the closure stable.
    const lx = e.touches[0].clientX;
    const ly = e.touches[0].clientY;
    _lpStartX = lx;
    _lpStartY = ly;
    // v6.74: capture the exact node touched. If a patch/render swaps it out
    // mid-gesture (rapid status cycling races the click-driven rebuild),
    // its touchend is dispatched on the detached node and never reaches the
    // row OR the document — no cancel path exists. So instead of relying
    // on cancellation, validate at fire time: a node that left the DOM
    // means this was a tap race, never a deliberate hold.
    const touchedNode = e.target;
    _lpTimer = setTimeout(() => {
      _lpTimer = null;
      if (g !== _lpGesture || !_lpDown || _lpMoved) return;   // v8.08
      if (touchedNode && !touchedNode.isConnected) return;
      // v8.08: the row must still be under the finger.
      const hit = document.elementFromPoint?.(lx, ly);
      if (hit && !el.contains(hit)) return;
      _lpFired = _lpHeld = true;
      haptic(25);
      if (pill) window.openStatusMenu(pill.dataset.figId || figId, pill);
      else showContextMenu(figId, lx, ly);
    }, 500);
  }, {passive: true});
  el.addEventListener('touchmove', e => {
    // v6.11: require ≥10px movement before cancelling. Without a threshold,
    // natural finger jitter while holding still registers as touchmove and
    // kills the timer before it can fire — long-press appeared broken on
    // every device. 10px matches typical platform tap-slop.
    if (!e.touches[0]) return;
    const dx = e.touches[0].clientX - _lpStartX;
    const dy = e.touches[0].clientY - _lpStartY;
    if (dx * dx + dy * dy < 100) return;
    _lpMoved = true;
    if (_lpTimer) { clearTimeout(_lpTimer); _lpTimer = null; }
  }, {passive: true});
  // Row-level twins of the document listeners: if this row was detached
  // mid-touch, its touchend never reaches document but still reaches here.
  el.addEventListener('touchend', _lpTouchEnd, {passive: true});
  el.addEventListener('touchcancel', _lpTouchEnd, {passive: true});
  // Block the system context menu (Android copy/paste/select callout) and
  // — v6.26 — also use the contextmenu event to surface the in-app menu on
  // desktop. Previously desktop users had no equivalent of mobile long-press
  // because the touch handlers above never fire; now right-click does it.
  // contextmenu fires once per gesture (not on every touch), so it doesn't
  // interfere with scrolling or tap-to-open.
  el.addEventListener('contextmenu', e => {
    e.preventDefault();  // always block the native callout (incl. on controls)
    if (isSelecting()) return;
    if (_lpDown) return;   // v8.08: a touch is down — the press timer owns touch long presses
    const pill = e.target.closest?.('.quick-own, .card-status-btn');
    if (pill) { window.openStatusMenu(pill.dataset.figId || figId, pill); return; }   // v8.83
    if (e.target.closest?.('button, input, a')) return;  // v6.74
    haptic(15);
    showContextMenu(figId, e.clientX, e.clientY);
  });
  // Prevent tap from firing after long-press
  el.addEventListener('click', e => {
    if (_lpFired) { e.stopPropagation(); e.preventDefault(); _lpFired = false; }
  }, {capture: true});
}

// ── v8.73: rearranging a list by dragging ───────────────────────────
// (Replaces the v7.12 drag.) The lock above Lines, or above a line's sublines,
// gives each row of that very list a handle. The row leaves with the finger, the
// others slide aside to show where it would land, and it settles there when let
// go. The page is never redrawn for it: the row itself moves in the list.
// The old one worked out places from the row height without the gap, scrolled the
// window (the list has its own scroller, so nothing moved), and redrew at the end.
const DRAG_MS = 220, DRAG_EDGE = 72;
const _calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const _rowsOf = list => [...list.querySelectorAll('[data-reorder-item]')];
let _drag = null, _dragClick = 0;

function _saveOrder(list, keys) {
  if (list.dataset.reorderScope === 'lines') {
    S.lineOrder = keys;
    store.set('motu-line-order', keys);
  } else {
    S._localSublineOrder = { ...S._localSublineOrder, [list.dataset.lineId]: keys };
    store.set('motu-subline-order', S._localSublineOrder);
  }
}

document.addEventListener('pointerdown', e => {
  if (e.button > 0 || !e.isPrimary) return;
  const item = e.target.closest?.('.reorder-handle')?.closest('[data-reorder-item]'), list = item?.closest('[data-reorder-scope]');
  if (!list || !S.editingOrder) return;
  _dragDone();   // the last one may still be settling
  const rows = _rowsOf(list), box = rows.map(r => ({ top: r.offsetTop, h: r.offsetHeight })), at = rows.indexOf(item);
  const gap = box.length > 1 ? box[1].top - box[0].top - box[0].h : 0;
  const ca = document.getElementById('contentArea');
  try { e.target.closest('.reorder-handle').setPointerCapture(e.pointerId); } catch {}
  _drag = { id: e.pointerId, list, item, rows, box, at, to: at, step: box[at].h + gap, gap, ca, from: ca.scrollTop, y0: e.clientY, y: e.clientY };
}, { passive: true });

document.addEventListener('pointermove', e => {
  const d = _drag;
  if (!d || d.over || e.pointerId !== d.id) return;
  d.y = e.clientY;
  if (!d.on) {
    if (Math.abs(d.y - d.y0) < 4) return;   // still a tap
    d.on = true;
    d.y0 += Math.sign(d.y - d.y0) * 4;
    d.item.classList.add('dragging');
    d.list.classList.add('rearranging');
    document.querySelector('.toast.through')?.remove();
    haptic(10);
    requestAnimationFrame(t => _dragScroll(d, t));
  }
  _dragPlace(d);
}, { passive: true });

function _dragPlace(d) {
  const { box, at, rows, step } = d, me = box[at], last = box[box.length - 1];
  const dy = Math.max(box[0].top - me.top - 10, Math.min(last.top + last.h - me.top - me.h + 10, d.y - d.y0 + d.ca.scrollTop - d.from));
  d.item.style.transform = `translateY(${dy}px)`;
  // A row gives way once the dragged one covers half of it.
  const top = me.top + dy, bottom = top + me.h;
  let to = at;
  box.forEach((b, i) => { const mid = b.top + b.h / 2; if (i < at && top < mid) to--; else if (i > at && bottom > mid) to++; });
  if (to === d.to) return;
  d.to = to;
  haptic(6);
  rows.forEach((r, i) => { if (i !== at) r.style.transform = i > at && i <= to ? `translateY(${-step}px)` : i < at && i >= to ? `translateY(${step}px)` : ''; });
}

// Near the top or bottom bar the list scrolls along, faster the closer you get.
function _dragScroll(d, t) {
  if (_drag !== d || d.over) return;
  const ms = Math.min(34, t - (d.t || t)); d.t = t;
  const top = document.getElementById('topBar')?.getBoundingClientRect().bottom || 0, bottom = document.getElementById('bottomNav')?.getBoundingClientRect().top || innerHeight;
  const pull = d.y < d.y0 ? Math.min(0, (d.y - top) / DRAG_EDGE - 1) : Math.max(0, 1 - (bottom - d.y) / DRAG_EDGE);
  if (pull) { d.ca.scrollTop += Math.max(-1.4, Math.min(1.4, pull)) * ms; _dragPlace(d); }
  requestAnimationFrame(n => _dragScroll(d, n));
}

function _dragLetGo(e) {
  const d = _drag;
  if (!d || d.over || e.pointerId !== d.id) return;
  if (!d.on) { _drag = null; return; }   // a tap: its click opens the Move menu
  d.over = true;
  _dragClick = performance.now() + 400;
  if (e.type === 'pointercancel') {   // the phone took over: back where it was
    d.to = d.at;
    d.rows.forEach(r => { if (r !== d.item) r.style.transform = ''; });
  }
  const { box, at, to, rows, item } = d, me = box[at];
  if (to !== at) {
    const keys = rows.map(r => r.dataset.key);
    keys.splice(to, 0, ...keys.splice(at, 1));
    _saveOrder(d.list, keys);
    haptic(12);
    _announceRoute(`${item.dataset.name}, ${to + 1} of ${rows.length}`);
  }
  item.classList.add('settling');
  item.style.transform = `translateY(${to > at ? box[to].top + box[to].h - me.top - me.h : box[to].top - me.top}px)`;
  d.timer = setTimeout(_dragDone, _calm() ? 0 : DRAG_MS);
}
document.addEventListener('pointerup', _dragLetGo, { passive: true });
document.addEventListener('pointercancel', _dragLetGo, { passive: true });

// The row is over its new place: put it there for real.
function _dragDone() {
  const d = _drag;
  if (!d) return;
  _drag = null;
  clearTimeout(d.timer);
  d.list.classList.remove('rearranging');
  d.item.classList.remove('dragging', 'settling');
  d.rows.forEach(r => { r.style.transform = ''; });
  if (d.over && d.to !== d.at) d.rows[d.to][d.to > d.at ? 'after' : 'before'](d.item);
  if (d.draw) render();
}
// A redraw asked for meanwhile (figures arriving, a price) waits for the row.
window.holdRender = () => !!(_drag?.on && _drag.list.isConnected && (_drag.draw = true));
// The click that ends a drag isn't a tap on the handle.
document.addEventListener('click', e => {
  if (performance.now() < _dragClick && e.target.closest?.('.reorder-handle')) { e.stopPropagation(); e.preventDefault(); }
}, true);

// Moving without dragging: tap the handle for a menu, or press the arrow keys on it.
let _moveRow = null;
window.openMoveMenu = handle => {
  const item = handle.closest('[data-reorder-item]'), rows = _rowsOf(item.parentElement), at = rows.indexOf(item);
  dismissContextMenu();
  _moveRow = item;
  const { overlay, menu } = _ctxShell(handle, 'Move ' + item.dataset.name);
  const it = (to, label) => `<button role="menuitem" class="ctx-menu-item" data-action="reorder-to" data-to="${to}">${label}</button>`;
  _ctxPlace(overlay, menu, `<div class="ctx-menu-header">${esc(item.dataset.name)}</div>`
    + (at > 0 ? it('first', 'Move to top') + it('up', 'Move up') : '')
    + (at < rows.length - 1 ? it('down', 'Move down') + it('last', 'Move to bottom') : ''), 0, 0, handle);
};
window.reorderTo = to => {
  const item = _moveRow;
  dismissContextMenu();
  if (item?.isConnected) _moveBy(item, to);
};
function _moveBy(item, where) {
  _dragDone();
  const list = item.parentElement, rows = _rowsOf(list), at = rows.indexOf(item), end = rows.length - 1;
  const to = Math.max(0, Math.min(end, { first: 0, up: at - 1, down: at + 1, last: end }[where]));
  if (to === at) return;
  const was = rows.map(r => r.offsetTop);
  rows[to][to > at ? 'after' : 'before'](item);
  _saveOrder(list, _rowsOf(list).map(r => r.dataset.key));
  haptic(10);
  _announceRoute(`${item.dataset.name}, ${to + 1} of ${rows.length}`);
  if (!_calm()) rows.forEach((r, i) => {
    const by = was[i] - r.offsetTop;
    if (by) r.animate([{ transform: `translateY(${by}px)`, zIndex: r === item ? 5 : 1 }, { transform: 'none', zIndex: r === item ? 5 : 1 }], { duration: 280, easing: 'cubic-bezier(.2,0,0,1)' });
  });
  item.scrollIntoView({ block: 'nearest', behavior: _calm() ? 'auto' : 'smooth' });
  item.querySelector('.reorder-handle').focus({ preventScroll: true });
}
document.addEventListener('keydown', e => {
  const item = (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !document.getElementById('ctxOverlay') && e.target.closest?.('.reorder-handle')?.closest('[data-reorder-item]');
  if (item) { e.preventDefault(); _moveBy(item, e.key === 'ArrowUp' ? 'up' : 'down'); }
});

// The eye on a row: hidden rows stay in their place, dimmed, while unlocked.
window.hideRow = (el, key) => {
  toggleHidden(key, true);
  haptic(8);
  const row = el.closest('[data-reorder-item]'), list = row.parentElement, k = row.dataset.key;
  window.redrawRow(row);
  [...list.children].find(r => r.dataset.key === k)?.querySelector('.ro-hide').focus({ preventScroll: true });
};

// ── v7.24: swipe-to-action on figure list rows ───────────────────────
// v7.22 had two auto-committing tiers (light swipe = Owned, more = 
// Wishlist) plus a reveal-only third tier. Removed per feedback — auto-
// commit-on-release was producing false positives (an imprecise swipe
// distance shouldn't silently change someone's collection). Now there's
// exactly one threshold: swipe far enough and release, the row pins open
// showing all five choices (Owned/Wishlist/Ordered/For Sale/Detail) as
// real buttons. Nothing ever commits without an explicit tap.
//
// Touch events (not the Pointer Events the reorder-drag engine above
// uses) — deliberately matching the direction-lock convention the tab-
// swipe code in this same file already established on #contentArea.
// NOTE: tab-swipe is currently hard-disabled (_swipeAllowed() → false,
// v6.36). If it's ever re-enabled, it listens on the same #contentArea
// these rows live inside and the two WILL need to arbitrate — right now
// there's nothing to arbitrate against, so this doesn't attempt to.
const SWIPE_DEAD   = 10;   // px — jitter tolerance before committing to a direction
const SWIPE_REVEAL = 110;  // past this on release, pin the panel open
const SWIPE_MAX_PAD = 20;  // small rubber-band allowance past the panel's own measured width
// v7.31/v7.32: the pinned-open resting position used to be a hardcoded
// 380px (assumed 5 × 76px fixed-width buttons). v7.31 switched to
// measuring panel.scrollWidth instead — which turned out to be an
// incomplete fix on its own, since the buttons still had a fixed CSS
// width; scrollWidth was just re-deriving the same constant 380px on
// every device, not actually adapting to anything. Still reported as
// offset. The real fix is in vault.css (v7.32): .fig-swipe-btn is now
// flex:1 instead of a fixed width, so the panel always exactly fills
// whatever the row's real rendered width is, by construction — and NOW
// panel.scrollWidth genuinely reflects that, on every device.

let _rowSwipe = null;          // active in-progress gesture state, or null
let _rowSwipeOpenId = null;    // figId of the currently pinned-open row, if any

function _closeSwipeRow(figId, animate = true) {
  if (!figId) return;
  const wrap = document.querySelector(`.fig-row-wrap[data-fig-id="${CSS.escape(figId)}"]`);
  const row = wrap?.querySelector('.fig-row');
  if (row) {
    row.style.transition = animate ? 'transform 0.2s ease' : '';
    row.style.transform = '';
    row.classList.remove('swipe-pinned');
  }
  const panel = wrap?.querySelector('.fig-swipe-panel');
  if (panel) panel.style.visibility = '';   // back to the CSS default (hidden)
  if (_rowSwipeOpenId === figId) _rowSwipeOpenId = null;
}

document.addEventListener('touchstart', e => {
  if (e.touches.length !== 1) return;
  let row = e.target.closest('.fig-row');
  let wrap = row?.closest('.fig-row-wrap');
  if (!wrap) {
    // v7.30 fix: once a row is pinned open, .fig-row is translated out of
    // the way — only a thin sliver of it remains on screen. Most of what's
    // actually visible where the row used to be is the revealed panel
    // (.fig-swipe-panel), which the check above never matched, so a swipe
    // starting there (the natural place to put your finger to close it)
    // was silently ignored. Closing only ever worked as a side effect of
    // starting a touch on a DIFFERENT row. This lets a touch starting on
    // the panel of an ALREADY-PINNED row count too — a plain tap on one of
    // its buttons still works normally, since nothing here calls
    // preventDefault() or takes over unless real horizontal drag distance
    // is detected later in touchmove.
    const panel = e.target.closest('.fig-swipe-panel');
    const panelWrap = panel?.closest('.fig-row-wrap');
    const pinnedRow = panelWrap?.querySelector('.fig-row.swipe-pinned');
    if (!pinnedRow) return;
    wrap = panelWrap;
    row = pinnedRow;
  }
  const figId = wrap.dataset.figId;
  // A touch starting on a DIFFERENT row while one is pinned open closes it
  // first — same convention as a swipe-open email row elsewhere closing
  // when you interact with another one.
  if (_rowSwipeOpenId && _rowSwipeOpenId !== figId) _closeSwipeRow(_rowSwipeOpenId);
  row.style.transition = '';
  const panel = wrap.querySelector('.fig-swipe-panel');
  if (panel) {
    panel.style.visibility = 'visible';   // only reveal on a real touch
    // v7.25: panel markup is now built lazily (render.js no longer bakes
    // it into every row upfront — see the note there). First real touch
    // on a given row builds its 5 buttons once; later touches reuse them.
    if (!panel.childElementCount) panel.innerHTML = window.swipePanelButtonsHtml?.(figId) || '';
  }
  // v7.31: measure now that the panel is guaranteed built (fresh or
  // reused) — this is what SWIPE_PIN used to be a fixed guess for.
  const pinWidth = panel ? panel.scrollWidth : 0;
  _rowSwipe = {
    wrap, row, figId, panel, pinWidth,
    startX: e.touches[0].clientX,
    startY: e.touches[0].clientY,
    dirLocked: null,
    crossedReveal: false,
    wasPinned: row.classList.contains('swipe-pinned'),
    baseX: row.classList.contains('swipe-pinned') ? -pinWidth : 0,
  };
  // v8.25 (review #64): the non-passive move listener lives on THIS row only
  // while its touch lasts. It used to sit on the whole document, which told
  // the browser no scroll anywhere could start until the main thread had run
  // it — every list scroll stuttered during heavy work, swipe or not.
  if (_rowSwipeMoveEl) _rowSwipeMoveEl.removeEventListener('touchmove', _rowSwipeMove);
  _rowSwipeMoveEl = wrap;
  wrap.addEventListener('touchmove', _rowSwipeMove, { passive: false });
}, { passive: true });

let _rowSwipeMoveEl = null;
function _rowSwipeMove(e) {
  if (!_rowSwipe || e.touches.length !== 1) return;
  const dx = e.touches[0].clientX - _rowSwipe.startX;
  const dy = e.touches[0].clientY - _rowSwipe.startY;
  if (!_rowSwipe.dirLocked) {
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (ax < SWIPE_DEAD && ay < SWIPE_DEAD) return;
    _rowSwipe.dirLocked = (ax > ay * 1.5) ? 'h' : 'v';
  }
  if (_rowSwipe.dirLocked !== 'h') return;
  e.preventDefault();
  const dragged = Math.max(0, Math.min(_rowSwipe.pinWidth + SWIPE_MAX_PAD, -_rowSwipe.baseX - dx));
  _rowSwipe.row.style.transform = `translateX(${-dragged}px)`;
  _rowSwipe.dragged = dragged;
  // Single haptic tick the moment the reveal threshold is crossed (in
  // either direction), same idea as before but with one threshold instead
  // of three — nothing here commits anything, it's purely a feel cue.
  const crossed = dragged >= SWIPE_REVEAL;
  if (crossed !== _rowSwipe.crossedReveal) {
    haptic(crossed ? 8 : 4);
    _rowSwipe.crossedReveal = crossed;
  }
}

function _rowSwipeEnd() {
  if (_rowSwipeMoveEl) { _rowSwipeMoveEl.removeEventListener('touchmove', _rowSwipeMove); _rowSwipeMoveEl = null; }
  if (!_rowSwipe) return;
  const { row, figId, panel, dirLocked, dragged = 0, wasPinned, pinWidth } = _rowSwipe;
  _rowSwipe = null;
  if (dirLocked !== 'h') return;   // vertical scroll — nothing to settle
  row.style.transition = 'transform 0.2s ease';
  // v7.25 fix: threshold must differ by starting state. A FRESH drag
  // (starting closed) needs SWIPE_REVEAL to pin open — fine. But when
  // RE-dragging an ALREADY-pinned row (closing it), `dragged` measures how
  // much is still revealed, not how much was newly revealed — using the
  // same low SWIPE_REVEAL threshold there meant a normal close-swipe (say,
  // 200px right, leaving dragged=180) stayed above 110 for nearly the
  // entire gesture and just re-pinned instead of closing. Reported: "swipe
  // right to close doesn't work, stays static." Midpoint of the pinned
  // width is the right check for that case instead.
  const threshold = wasPinned ? pinWidth / 2 : SWIPE_REVEAL;
  if (dragged >= threshold) {
    row.style.transform = `translateX(${-pinWidth}px)`;
    row.classList.add('swipe-pinned');
    _rowSwipeOpenId = figId;
  } else {
    row.style.transform = '';
    row.classList.remove('swipe-pinned');
    if (panel) panel.style.visibility = '';
    if (_rowSwipeOpenId === figId) _rowSwipeOpenId = null;
  }
}
document.addEventListener('touchend', _rowSwipeEnd, { passive: true });
document.addEventListener('touchcancel', _rowSwipeEnd, { passive: true });

// A pinned-open row is still tappable on its still-visible sliver (the
// part of .fig-row not covered by the revealed panel) — that should close
// it, not open the detail screen underneath. Capture phase so this runs
// before delegate.js's own click dispatch.
document.addEventListener('click', e => {
  const row = e.target.closest('.fig-row.swipe-pinned');
  if (!row) return;
  const wrap = row.closest('.fig-row-wrap');
  e.preventDefault();
  e.stopPropagation();
  _closeSwipeRow(wrap?.dataset.figId);
}, { capture: true });
window._closeSwipeRow = _closeSwipeRow;

// § DRAWER ── the menu slides in from the left ─────────────────────
// v8.83 (owner, after Relay): drag right anywhere on a list and the menu comes
// in under the finger; drag it left, or tap beside it, and it goes. The button
// in the header opens it too. The listeners are passive, so scrolling never
// waits for them: touch-action (vault.css) leaves sideways drags to the page.
// It becomes an open sheet, with its own Back step, only once let go of.
let _dw = null;
const _menuUp = () => document.querySelector('#sheetOverlay[data-sheet="menu"]');
const _drawerFree = t => S.loaded && S.screen === 'main' && !S.sheet && !S.photoViewer && !S.editingOrder && !isSelecting()
  && !t.closest?.('.fig-row-wrap')?.querySelector('.swipe-pinned') && !document.body.classList.contains('touring') && !document.getElementById('ctxOverlay')
  && t.closest?.('#app') && !t.closest('input, textarea, select');
// On something that scrolls sideways itself?
const _sideways = t => { for (let e = t; e && e.id !== 'contentArea' && e.id !== 'app'; e = e.parentElement) if (e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true; return false; };
const _iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

document.addEventListener('touchstart', e => {
  if (_dw) _drawerLetGo(false);   // a second finger
  if (e.touches.length !== 1) return;
  const t = e.target, up = S.sheet === 'menu' ? _menuUp() : null, c = e.touches[0];
  if (up ? !up.contains(t) : !_drawerFree(t)) return;
  if (!up && _iOS && c.clientX < 24) return;   // the iPhone's own swipe back starts there
  _dw = { t, up, x: c.clientX, y: c.clientY, v: 0, lx: c.clientX, lt: e.timeStamp };
}, { passive: true });

document.addEventListener('touchmove', e => {
  const d = _dw;
  if (!d) return;
  const c = e.touches[0], dx = c.clientX - d.x, dy = c.clientY - d.y;
  if (!d.on) {
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
    if (Math.abs(dx) < Math.abs(dy) * 1.5 || (d.up ? dx > 0 : dx < 0) || (!d.up && (!_drawerFree(d.t) || _sideways(d.t)))) { _dw = null; return; }
    d.on = true;
    d.x += Math.sign(dx) * 12;
    window.cancelLongPress();
    if (!d.up) { S.sheet = 'menu'; try { window.showSheet(); } finally { S.sheet = null; } }
    d.el = _menuUp();
    if (!d.el) { _dw = null; return; }
    d.panel = d.el.querySelector('.sheet-panel');
    d.shade = d.el.querySelector('.sheet-backdrop');
    d.w = d.panel.offsetWidth;
    d.panel.style.transition = d.shade.style.transition = 'none';
  }
  const gone = e.timeStamp - d.lt;
  if (gone > 0) { d.v = .6 * (c.clientX - d.lx) / gone + .4 * d.v; d.lx = c.clientX; d.lt = e.timeStamp; }
  d.p = Math.max(0, Math.min(1, (d.up ? 1 : 0) + (c.clientX - d.x) / d.w));
  d.panel.style.transform = `translateX(${((d.p - 1) * d.w).toFixed(1)}px)`;
  d.shade.style.opacity = d.p.toFixed(3);
}, { passive: true });

// A flick decides by its direction, a slow drag by how far it got.
function _drawerLetGo(lifted, at) {
  const d = _dw;
  _dw = null;
  if (!d?.on || !d.el.isConnected) return;
  const v = lifted && at - d.lt < 80 ? d.v : 0;
  const open = !lifted ? !!d.up : Math.abs(v) > .3 ? v > 0 : d.p > (d.up ? .65 : .35);
  if (!open) { if (d.up) window.closeSheet(); else { const go = window.menuLeaves(); if (go) go(); } return; }
  d.panel.style.transition = d.shade.style.transition = '';
  d.panel.style.transitionDuration = d.shade.style.transitionDuration = Math.round(140 + 160 * (1 - d.p)) + 'ms';
  d.el.classList.add('visible');
  d.panel.style.transform = d.shade.style.opacity = '';
  if (!d.up) window.openSheet('menu', true);
}
document.addEventListener('touchend', e => { if (_dw) _drawerLetGo(true, e.timeStamp); }, { passive: true });
document.addEventListener('touchcancel', () => { if (_dw) _drawerLetGo(false); }, { passive: true });

// The menu goes, from wherever it is now. Called before the screen is redrawn
// or another sheet drawn; what it returns, called after, slides it off on top.
window.menuLeaves = () => {
  const el = S.sheet === 'menu' ? null : _menuUp();
  if (!el) return null;
  const panel = el.querySelector('.sheet-panel'), shade = el.querySelector('.sheet-backdrop'), body = el.querySelector('.sheet-body'), top = body.scrollTop;
  const x = new DOMMatrix(getComputedStyle(panel).transform).m41, dim = getComputedStyle(shade).opacity;
  return () => {
    if (_calm()) { el.remove(); return; }
    el.removeAttribute('id');
    el.querySelector('#sheetTitle')?.removeAttribute('id');
    el.className = 'sheet-overlay leaving';
    el.inert = true;
    document.getElementById('app').append(el);   // last, so anything looking for "the sheet" finds the new one
    body.scrollTop = top;
    const how = { duration: 240, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' };
    shade.animate([{ opacity: dim }, { opacity: 0 }], how);
    const a = panel.animate([{ transform: `translateX(${x}px)` }, { transform: 'translateX(-102%)' }], how);
    a.onfinish = a.oncancel = () => el.remove();
  };
};
// Closed on its own: the list behind it hasn't changed, so it isn't redrawn.
function _dropMenu(was) {
  if (was !== 'menu' || S.screen !== 'main' || !document.getElementById('contentArea')) return false;
  const go = window.menuLeaves();
  if (go) go();
  return !!go;
}

// v8.71: tapping a figure's status button opens this menu with the statuses
// alone, beside the button. It used to step through them all in turn, so an
// order that arrived went to For Sale and was then cleared, losing its price,
// shop and month, before it reached Owned.
window.openStatusMenu = (id, btn) => showContextMenu(id, 0, 0, btn);

function showContextMenu(figId, x, y, btn) {
  // Prevent the regular tap from firing
  const fig = figById(figId);
  if (!fig) return;
  // v6.74: long-press on Android can also start native text selection in
  // the row (user report: words highlighted under the popup). Kill any
  // selection the gesture produced; CSS user-select:none on rows prevents
  // new ones.
  try { window.getSelection()?.removeAllRanges(); } catch {}
  const c = S.coll[figId] || {};
  dismissContextMenu();
  // v4.86: escape figId for innerHTML onclick interpolation. AF411 slugs are
  // alphanumeric+hyphens in practice, but the pattern is unsafe — any future
  // ID source (import, manual edit) could carry a quote and break out.
  const eFigId = esc(figId);
  const { overlay, menu } = _ctxShell(btn, fig.name);

  let items = `<div class="ctx-menu-header">${esc(fig.name)}`;
  // Show copy count alongside the name when there are multiple copies, so the
  // user gets quick visibility into multi-copy state without opening details.
  const copyN = entryCopyCount(c);
  if (copyN > 1) {
    items += ` <span class="ctx-copy-count">×${copyN}</span>`;
  }
  items += `</div>`;
  // v7.09: data-action delegation (was inline onclick="…"). The v7.00 strict
  // CSP (script-src 'self', no 'unsafe-inline') blocks inline handlers, so the
  // entire long-press menu was dead at tap time. eFigId is HTML-escaped; the
  // ctx-* handlers live in delegate-handlers.js.
  STATUSES.forEach(s => {
    const active = c.status === s;
    const dotColor = STATUS_HEX[s];
    const label = btn && s === 'owned' && (c.status === 'ordered' || c.status === 'wishlist') ? 'Got it (Owned)' : STATUS_LABEL[s];
    items += `<button ${btn ? `role="menuitemradio" aria-checked="${active}"` : 'role="menuitem"'} class="ctx-menu-item ${active ? 'active' : ''}" data-action="ctx-set-status" data-fig-id="${eFigId}" data-status="${s}">
      <span class="ctx-dot" style="background:${dotColor}"></span>
      ${active ? '✓ ' : ''}${label}
    </button>`;
  });
  // v8.77: sold, without going through the figure's Edit. With several copies, that's
  // still the way: you pick the one that sold there.
  if ((c.status === 'owned' || c.status === 'for-sale') && c.copies?.length === 1) {
    items += `<button role="menuitem" class="ctx-menu-item" data-action="ctx-sold" data-fig-id="${eFigId}" data-copy-id="${esc(String(c.copies[0].id))}">
      <span class="ctx-dot" style="background:var(--gold)"></span>Sold…
    </button>`;
  }
  if (c.status) {
    items += `<button role="menuitem" class="ctx-menu-item" data-action="ctx-set-status" data-fig-id="${eFigId}" data-status="clear" style="color:var(--t3)">
      <span class="ctx-dot" style="background:var(--bd)"></span>${btn ? 'Remove' : 'Clear status'}
    </button>`;
  }
  if (!btn) {
  items += '<div class="ctx-menu-sep"></div>';
  // Quick "Add copy" shortcut for figures that already have at least one copy.
  // Skips opening the detail screen for power users adding multiples in bulk.
  if (c.status === 'owned' || c.status === 'for-sale') {
    items += `<button role="menuitem" class="ctx-menu-item" data-action="ctx-add-copy" data-fig-id="${eFigId}">
      ${icon(ICO.plus, 16)} Add another copy
    </button>`;
  }
  if (fig.line !== 'kids-core' && fig.line !== 'custom') {
    items += `<button role="menuitem" class="ctx-menu-item" data-action="ctx-af411" data-fig-id="${eFigId}">
      ${icon(ICO.external, 16)} View on AF411
    </button>`;
  }
  items += `<button role="menuitem" class="ctx-menu-item" data-action="ctx-open" data-fig-id="${eFigId}">
    ${icon(ICO.chevR, 16)} ${copyN > 1 ? 'Manage copies' : 'Open details'}
  </button>`;
  // Local edit (override) — for fixing missing/wrong AF411 metadata
  items += `<button role="menuitem" class="ctx-menu-item" data-action="ctx-edit-info" data-fig-id="${eFigId}">
    ${icon(ICO.edit, 16)} Edit info…${fig._overridden ? ' <span style="font-size:var(--fs-badge);color:var(--gold);background:color-mix(in srgb,var(--gold) 18%,transparent);padding:1px 5px;border-radius:5px;margin-left:auto">EDITED</span>' : ''}
  </button>`;
  // v6.66: in-app variant creation from long-press
  items += `<button role="menuitem" class="ctx-menu-item" data-action="ctx-add-variant" data-fig-id="${eFigId}">
    ${icon(ICO.plus, 16)} Add variant…
  </button>`;
  items += `<button role="menuitem" class="ctx-menu-item" data-action="ctx-share" data-fig-id="${eFigId}">
    ${icon(ICO.share, 16)} Share…
  </button>`;
  // v8.95 FIX: not on an opened-out variant: selecting folds those, so it stayed selected out of sight.
  if (!document.querySelector(`.var-row[data-fig-id="${CSS.escape(figId)}"]`)) items += `<button role="menuitem" class="ctx-menu-item" data-action="ctx-select" data-fig-id="${eFigId}">
    ${icon(ICO.check, 16)} Select
  </button>`;
  }
  _ctxPlace(overlay, menu, items, x, y, btn);
}
// v8.73: shared with the Move menu of a list's rows.
function _ctxShell(btn, label) {
  const overlay = document.createElement('div');
  overlay.className = 'ctx-menu-overlay' + (btn ? ' light' : '');
  overlay.id = 'ctxOverlay';
  _ctxUntil = btn ? performance.now() + 280 : 0;
  overlay.addEventListener('click', e => { if (_ctxTooSoon()) { e.stopPropagation(); e.preventDefault(); } }, true);
  overlay.onclick = e => { if (e.target === overlay) dismissContextMenu(); };

  const menu = document.createElement('div');
  menu.className = 'ctx-menu';
  menu.setAttribute('role', 'menu');   // v8.54
  menu.setAttribute('aria-label', label);
  return { overlay, menu };
}
function _ctxPlace(overlay, menu, items, x, y, btn) {
  menu.innerHTML = items;
  // Provisional position — will be corrected after measurement below.
  menu.style.left = '0';
  menu.style.top = '0';
  overlay.appendChild(menu);
  document.body.appendChild(overlay);

  // Measure the menu's actual rendered size. The previous hard-coded 280px
  // height estimate was smaller than reality for figures with AF411 +
  // cleared-status rows, causing the bottom of the menu to get cut off.
  // offsetWidth/Height ignore the slide-in transform, which is what we want.
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  const margin = 12;
  const bn = document.getElementById('bottomNav');
  const bnHidden = !bn || bn.classList.contains('hidden') || bn.classList.contains('immersive-hide');
  const bottomReserve = bnHidden ? 0 : bn.offsetHeight + 8;
  const vpW = window.innerWidth;
  const vpH = window.innerHeight;
  const availBottom = vpH - margin - bottomReserve;

  // Default anchor: slightly up-and-left of the touch point so the finger
  // doesn't cover the top of the menu.
  let left = x - 20;
  let top = y - 20;

  // If the menu doesn't fit below the touch, flip it above.
  if (top + mh > availBottom) top = y - mh + 20;

  // v8.71: the status button's menu lines up with the button, below or above it.
  if (btn) {
    const r = btn.getBoundingClientRect();
    left = r.left + r.right < vpW ? r.left : r.right - mw;   // v8.73: or with its left edge
    top = r.bottom + 6 + mh > availBottom ? r.top - mh - 6 : r.bottom + 6;
  }

  // Final clamp to viewport, reserving space for the bottom nav.
  left = Math.max(margin, Math.min(left, vpW - mw - margin));
  top = Math.max(margin, Math.min(top, availBottom - mh));

  // Pathological case: menu taller than the entire viewport (shouldn't
  // happen with current items, but future-proof it). Cap with scroll.
  if (mh > availBottom - margin) {
    menu.style.maxHeight = (availBottom - margin) + 'px';
    menu.style.overflowY = 'auto';
    top = margin;
  }

  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
  _ctxOpener = document.activeElement;   // v8.56 (audit)
  menu.querySelector('.ctx-menu-item')?.focus({ preventScroll: true });
  // v8.71: Android's Back closes the menu, not the screen behind it. (Browsers
  // without CloseWatcher: see popstate.)
  try {
    if (window.CloseWatcher) { _dropExitWatch(); _ctxWatch = new CloseWatcher(); _ctxWatch.onclose = () => dismissContextMenu(); }
  } catch { _ctxWatch = null; }
}
let _ctxOpener = null, _ctxWatch = null, _ctxUntil = 0;
// Not picks: the second tap of a double tap on the button, and the finger that
// was holding the row being lifted over the menu (_lpTouchEnd).
const _ctxTooSoon = () => performance.now() < _ctxUntil;

function dismissContextMenu() {
  const el = document.getElementById('ctxOverlay');
  if (el) el.remove();
  const watch = _ctxWatch;
  _ctxWatch = null;
  watch?.destroy();
  if (watch) _guardExit();   // v8.99
  // v6.26: clear the long-press fired flag. Without this, if the user opened
  // the context menu via long-press and then dismissed it by tapping the
  // backdrop (rather than choosing an item), the next legitimate tap on
  // any figure row would be swallowed by the click-suppression handler in
  // initLongPress, which only resets _lpFired after it fires.
  _lpFired = false;
}

// v8.75: the count above a list.
window.openCountMenu = btn => {
  dismissContextMenu();
  const n = statusCounts(), cur = S.filterStatus;
  const { overlay, menu } = _ctxShell(btn, 'Show');
  const it = (v, label, count, dot) => `<button role="menuitemradio" aria-checked="${cur === v}" class="ctx-menu-item${cur === v ? ' active' : ''}" data-action="count-pick" data-status="${v}">
      <span class="ctx-dot" style="background:${dot}"></span>${cur === v ? '✓ ' : ''}${label}<span class="ctx-n">${count.toLocaleString()}</span></button>`;
  _ctxPlace(overlay, menu, it('', 'All figures', n.all, 'var(--t3)')
    + [['unowned', 'Unowned', 'var(--bd)'], ...STATUSES.map(s => [s, STATUS_LABEL[s], STATUS_HEX[s]])]
      .filter(([v]) => n[v] || v === cur).map(([v, l, d]) => it(v, l, n[v] || 0, d)).join(''), 0, 0, btn);
};
window.pickCount = status => {
  dismissContextMenu();
  if (S.filterStatus === status) return;
  S.filterStatus = status;
  _derived.invalidate();
  S.savedScroll = 0; S.barsHidden = false;
  haptic();
  render();
  const ca = document.getElementById('contentArea');
  if (ca) ca.scrollTop = 0;
  document.querySelector('.count-btn')?.focus({ preventScroll: true });
};

window.ctxSetStatus = (id, status) => {
  dismissContextMenu();
  if (status === S.coll[id]?.status) return;   // v8.71: the ticked one is a no-op, not a clear
  if (status === 'clear') {
    const prevColl = _clone(S.coll[id] || {});
    // v8.54 (audit): the same clear the status pills use — it also removes the
    // empty copy left behind and records the change for the Activity chart.
    applyStatusChange(id, '');
    saveColl(); haptic();
    saveRecent();
    const fig = figById(id);
    toastUndo(`✗ ${fig ? fig.name : id} cleared`, id, prevColl);
    if (!patchFigRow(id)) render();
  } else {
    setStatus(id, status);
  }
};

// § NAVIGATION ── pushNav, popstate, navTo, goToLine, goHome, openFig, openSheet, closeSheet ──
// Each navigation action pushes a state so Android/browser back button
// walks backward through the app instead of closing it.
let _skipPush = false; // flag to avoid pushing during popstate handling

function navState() {
  // Snapshot of the navigable state (not the full S — just what back needs)
  return {
    screen: S.screen,
    tab: S.tab,
    activeLine: S.activeLine,
    activeSubline: S.activeSubline,
    activeFigId: S.activeFig?.id || null,
    sheet: S.sheet,
    search: S.search,
  };
}

// v8.54: `extra` records how a screen was reached, in its own history entry —
// `under`: the sheets a sheet was opened from (Menu → Stats → Sold), and
// `fromSheet`: the sheet a figure was opened from. Back uses them to return
// there; _navCur is the entry being left (popstate only gets the one arrived at).
let _navCur = null;
function pushNav(extra, swap) {
  if (_skipPush) return;
  S._lastBackAtRoot = 0;   // v8.99
  if (swap) _navSwap = true;
  history[_navSwap ? 'replaceState' : 'pushState']({ ...navState(), ...(extra || {}) }, '');
  _navSwap = false;
  _navCur = history.state;
}
// v8.73: any move to another screen locks the list. The screen being opened takes
// over the history step that unlocking made (swap), so Back never lands on nothing.
let _navSwap = false;
let _endSelect = false;   // v8.96: the Back that's coming is "Done" in select mode
function leaveUnlocked(swap) {
  if (!S.editingOrder) return;
  S.editingOrder = false; S._exitManage = false; S._manageDepth = 0;
  if (swap && !S.sheet) _navSwap = true;
}
window.leaveUnlocked = leaveUnlocked;
// v8.99 (owner): a status picked above a list belongs to that list. Opening
// another one drops it; the step being left remembers it, so Back brings it back.
window.dropStatus = () => {
  if (!_skipPush && !S.sheet && S.filterStatus !== (history.state?.filterStatus || '')) { history.replaceState({ ...history.state, filterStatus: S.filterStatus }, ''); _navCur = history.state; }
  if (S.filterStatus) { S.filterStatus = ''; _derived.invalidate(); }
};
// Back has just moved to another list: the status that one had.
function _backStatus(st) {
  const same = st && !st.sheet && st.tab === S.tab && (st.activeLine || null) === S.activeLine && (st.activeSubline || null) === S.activeSubline;
  const was = same ? st.filterStatus || '' : '';
  if (S.filterStatus !== was) { S.filterStatus = was; _derived.invalidate(); }
}
// The sheet Back just returned to, scrolled to where it was.
function _resumeSheet() {
  const body = document.querySelector('.sheet-body');
  const top = S._sheetTop?.[S.sheet];
  if (body && top) body.scrollTop = top;
  window.gapLineShow?.();
  document.querySelector('#sheetOverlay .sheet-panel')?.focus({ preventScroll: true });
}

function restoreNav(state) {
  if (!state) return;
  S.screen = state.screen || 'main';
  S.tab = state.tab || 'lines';
  S.activeLine = state.activeLine || null;
  S.activeSubline = state.activeSubline || null;
  S.activeFig = state.activeFigId ? figById(state.activeFigId) || null : null;
  S.sheet = state.sheet || null;
  S.search = state.search || '';
}

// v6.07: tiny ring buffer of nav events for debugging when users report
// "back button doesn't work". v8.25 (review #72): kept in memory
// (window.__navlog in the console) — it parsed and rewrote a localStorage
// array twice on every back press, in production.
function _navlog(label) {
  try {
    const arr = window.__navlog || (window.__navlog = []);
    arr.push({
      t: Date.now(),
      label,
      screen: S.screen,
      tab: S.tab,
      activeLine: S.activeLine,
      activeSubline: S.activeSubline,
      sheet: S.sheet,
      photoViewer: !!S.photoViewer,
      selectMode: !!S.selectMode,
      search: !!S.search,
      historyLen: history.length,
    });
    while (arr.length > 30) arr.shift();
  } catch {}
}

// Listen for back button (Android hardware back, browser back, swipe back)
// v6.07: full handler wrapped in try/finally so a thrown render() can NEVER
// leave _skipPush stuck true. A stuck _skipPush would silently break every
// future navigation push — symptoms exactly match the user's "back button
// does nothing then exits app" report.
// v8.99 (owner): Back at the top closed the app without asking. Right after
// opening there is no step behind it, so no popstate ever came; and after the
// question, the second Back landed on a step of ours instead of closing. Android's
// Back goes to a CloseWatcher first: one waits whenever nothing is behind this
// step. The question puts the app on its first step with none waiting, so the next
// Back closes it; 2.5 s later one waits again.
const _canAsk = /Android/i.test(navigator.userAgent) && !!window.CloseWatcher && !!window.navigation?.entries;
let _exitWatch = null, _toFirst = false;
function _firstStep() {
  const all = navigation.entries();
  let i = navigation.currentEntry?.index ?? 0;
  while (i > 0 && all[i - 1]?.sameDocument) i--;
  return i;
}
function _dropExitWatch() { const x = _exitWatch; _exitWatch = null; x?.destroy(); }
function _guardExit() {
  if (!_canAsk) return;
  const want = !_ctxWatch && navigation.currentEntry?.index === _firstStep() && !(Date.now() - (S._lastBackAtRoot || 0) < 2500);
  if (!want) { _dropExitWatch(); return; }
  if (_exitWatch) return;
  try {
    const x = _exitWatch = new CloseWatcher();
    x.onclose = () => {
      if (_exitWatch !== x) return;
      _exitWatch = null;
      if (!window.cancelDialog()) {
        _onBack({ state: history.state });
        history.replaceState(navState(), '');
        _navCur = history.state;
      }
      _guardExit();
    };
  } catch { _exitWatch = null; }
}
function _askExit() {
  S._lastBackAtRoot = Date.now();
  _dropExitWatch();
  const back = navigation.currentEntry.index - _firstStep();
  if (back > 0) { _toFirst = true; history.go(-back); }
  setTimeout(_guardExit, 2550);
  toast('Press back again to exit', { large: true, duration: 2500 });
}
if (_canAsk) navigation.addEventListener('currententrychange', _guardExit);

function _onBack(e) {
  _navlog('popstate-in');
  if (_toFirst) {   // v8.99: only _askExit's own move
    _toFirst = false;
    history.replaceState(navState(), '');
    _navCur = history.state;
    return;
  }
  _skipPush = true;
  const left = _navCur;   // v8.54: the history entry Back is leaving
  const endSelect = _endSelect;
  _endSelect = false;
  _navCur = e.state;
  try {
    // v8.71: Back with a figure's menu open closes the menu and stays put.
    if (document.getElementById('ctxOverlay')) {
      dismissContextMenu();
      history.pushState(left || navState(), '');
      _navCur = history.state;
      return;
    }
    // v8.96 FIX: a question over the page is what Back closes (as Cancel does). The
    // screen under it changed, and the question stayed.
    if (window.cancelDialog()) {
      history.pushState(left || navState(), '');
      _navCur = history.state;
      return;
    }
    // Always restore bars on back navigation.
    // v6.71 BUG FIX: resetting the flags alone isn't enough. The root-level
    // "press back again to exit" path below doesn't call render(), so the
    // topBar kept its `immersive-hide` CSS class while S.barsHidden was
    // already false — and with the flag false, the scroll-up handler's
    // un-hide branch (gated on S.barsHidden) never fired. Result: permanent
    // blank space where the header should be until the next full render.
    // Reconcile the DOM classes here directly so every popstate path —
    // render or not — leaves the bars actually visible.
    // (v8.70: not for the quick details, which leave the list as it was.)
    // (v8.83: nor for the menu, which slides off a list that stays put.)
    if (S.sheet !== 'quick' && S.sheet !== 'menu') {
      S.barsHidden = false;
      S.searchBarHidden = false;
      const tb = document.getElementById('topBar');
      const bn = document.getElementById('bottomNav');
      const sb = document.getElementById('searchBar');
      if (tb) tb.classList.remove('immersive-hide');
      if (bn) bn.classList.remove('immersive-hide');
      if (sb) sb.classList.remove('hidden');
    }

    // v8.57 FIX: a field still being edited saves now. The browser only reported
    // the change after the next screen was drawn, so Stats showed the old total
    // for a price you had just typed.
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) document.activeElement.blur();

    // If photo viewer is open, close it first
    if (S.photoViewer) {
      S.photoViewer = null;
      render();
      return;
    }

    // If a sheet is open, close it — preserve select mode and selection
    if (S.sheet) {
      S._accPickAdmin = false;
      if (S.sheet === 'quick' && e.state?.sheet === 'quick') { window.quickBack(e.state.q); return; }   // v8.70: the question before
      // v8.54 (audit): opened from another sheet? Back returns to that one.
      // (× and the backdrop close them all: closeSheet skips the whole stack.)
      const under = left?.sheet === S.sheet && Array.isArray(left.under) ? left.under : [];
      const prevSheet = under[under.length - 1];
      if (prevSheet && e.state?.sheet === prevSheet) {
        window.dropFill?.();   // v8.72: back in Missing Details
        S.sheet = prevSheet;
        render();
        _resumeSheet();
        return;
      }
      const was = S.sheet, behind = S._behind;   // v8.95: another window changed something under it
      S.sheet = null; S._behind = false;
      if ((!(was === 'quick' && window.dropQuick()) && !window.dropDetailSheet?.(was) && !_dropMenu(was)) || behind) render();   // v8.67; v8.70; v8.83
      // v7.88 A11Y-03: return focus to whatever opened the sheet. Without
      // this, focus fell back to <body> on close and a keyboard user was
      // dumped at the top of the page, losing their place in a long list.
      const sel = S._sheetOpener;
      S._sheetOpener = null;
      if (sel) requestAnimationFrame(() => {
        try { document.querySelector(sel)?.focus({ preventScroll: true }); } catch {}
      });
      return;
    }

    // v8.73: Back locks an unlocked list and stays on it. Sublines opened from
    // the unlocked Lines go back to those first. The lock itself (_exitManage)
    // locks wherever you are, with that screen as its own step.
    if (S.editingOrder) {
      const opened = S._manageDepth > 1;
      if (S._exitManage || !opened) {
        leaveUnlocked();
        if (opened) { history.pushState(navState(), ''); _navCur = history.state; }
        window.syncUnlocked();
      } else {
        S._manageDepth--;
        S.activeLine = null; S.activeSubline = null; S.tab = 'lines';
        render();
      }
      return;
    }

    // v8.96: "Done" ends selecting, whatever was opened since. A search typed
    // meanwhile stays, as the step that's left.
    if (endSelect && isSelecting()) {
      S.selectMode = false;
      S.selected = new Set();
      if (S.search && left?.searchStep) { history.replaceState({ ...navState(), searchStep: true }, ''); _navCur = history.state; }
      render();
      return;
    }

    // v8.96: the search that this step was for; back to where it began.
    if (S.search && left?.searchStep && S.screen === 'main') {
      S.search = '';
      if (!S.activeLine) S.tab = S._searchFromTab || (e.state?.tab && !e.state.activeLine ? e.state.tab : S.tab);
      S._searchFromTab = null;
      S.savedScroll = 0;
      S._justNavigated = true;
      render();
      return;
    }

    // Sheet is gone — now exit select mode if active
    if (isSelecting()) {
      S.selectMode = false;
      S.selected = new Set();
      render();
      return;
    }

    // If on figure detail, go back to list
    if (S.screen === 'figure') {
      const seen = S.activeFig?.id || null;
      S._returningFromDetail = true;
      S.screen = 'main';
      S.activeFig = null;
      window.closeDetailMore?.();
      // v8.54 (audit): opened from a sheet (Price Watch, Locations, a Stats
      // list)? Back returns to it instead of the list behind it.
      const from = left?.screen === 'figure' ? left.fromSheet : null;
      if (from && e.state?.sheet === from && e.state.screen === 'main') S.sheet = from;
      // v8.66 FIX: the list goes to the figure you looked at only when the figure
      // was opened from it. Back to a sheet, the list behind keeps its place.
      S._lastDetailFigId = S.sheet ? null : seen;
      render();
      if (S.sheet) _resumeSheet();
      return;
    }

    // v8.56: a list opened from a sheet (Stats → Owned) → back to the sheet,
    // with the filters as they were before it.
    const lf = left?.listFrom;
    if (lf && e.state?.sheet === lf.sheet) {
      restoreNav(e.state);
      Object.assign(S, lf.filters);
      S.savedScroll = lf.top || 0;   // v8.66 FIX: and the list behind it where it was
      S._justNavigated = true;
      render();
      _resumeSheet();
      return;
    }

    // If viewing a subline, go back to line
    if (S.activeSubline) {
      S.activeSubline = null;
      _backStatus(e.state);
      render();
      return;
    }

    // If viewing a line, go back to lines grid
    if (S.activeLine) {
      S.activeLine = null;
      S.activeSubline = null;
      S.tab = 'lines';
      _backStatus(e.state);
      render();
      return;
    }

    // If searching, clear search
    if (S.search) {
      S.search = '';
      render();
      return;
    }

    // v8.50 (owner: "back usually only exits"): the All, Collection and
    // Wishlist lists aren't the top. Back used to land here from any of them
    // and offer "Press back again to exit". It now returns to the screen you
    // came from — the history entry being popped TO (pushNav records the
    // state after each move) — or, with nothing to return to, to Lines.
    // Only Lines asks before exiting.
    if (S.tab !== 'lines') {
      const st = e.state;
      if (st && st.tab && !st.sheet && (st.tab !== S.tab || st.activeLine || st.search || st.filterStatus)) {
        S.tab = st.tab;
        S.search = st.search || '';   // v8.76: to the results, when a tab was tapped from them
        if (S.filterStatus !== (st.filterStatus || '')) { S.filterStatus = st.filterStatus || ''; _derived.invalidate(); }   // v8.96: and the status picked above them
        S.activeLine = st.activeLine || null;
        S.activeSubline = st.activeLine ? (st.activeSubline || null) : null;
      } else {
        S.tab = 'lines'; S.activeLine = null; S.activeSubline = null;
      }
      S.savedScroll = 0;
      S._justNavigated = true;
      render();
      return;
    }

    // At root — show "tap again to exit" toast on the FIRST root-level back.
    // v6.07: The previous implementation called history.pushState() to absorb
    // the back, which was growing the history stack on every root-level back
    // press. After several taps, the stack had multiple absorber entries that
    // all needed popping before reaching real prior states. Symptom: rapid
    // backs would suddenly close the app once the absorber stack ran out.
    //
    // New approach: on the FIRST back at root, just toast and re-push ONE
    // absorber. On the SECOND back within 2.5s, let the browser actually
    // navigate away (default popstate behavior — we don't intercept).
    if (_canAsk) { _askExit(); return; }   // v8.99; the rest is for other browsers
    const now = Date.now();
    if (S._lastBackAtRoot && now - S._lastBackAtRoot < 2500) {
      // Don't intercept — browser will navigate away from the page,
      // closing the PWA. Clear the flag so we don't loop.
      S._lastBackAtRoot = 0;
      return;
    }
    S._lastBackAtRoot = now;
    // Push exactly one absorber so the next back press fires popstate again.
    history.pushState(navState(), '');
    _navCur = history.state;
    // v6.18: a back press at root strongly signals "I want to navigate" —
    // bars were already force-shown at the top of this handler (v6.71),
    // both flags and CSS classes, so no conditional render is needed here.
    toast('Press back again to exit', { large: true, duration: 2500 });
  } finally {
    _skipPush = false;
    _navlog('popstate-out');
  }
}
window.addEventListener('popstate', _onBack);

// Seed the initial history entry so we always have something to pop
history.replaceState(navState(), '');
_navCur = history.state;
_guardExit();



// ─── Event Handlers ───────────────────────────────────────────────
let _searchTimer = null;
window.onSearch = (val, keepFocus) => {
  const prevSearch = S.search, starts = !!val && !prevSearch;
  S.search = val;
  leaveUnlocked(starts);   // v8.73
  // Keep line scope when searching within a line; go global when at top level.
  if (val && !S.activeLine) {
    // v8.01: remember where this search started (first character only) so clearing it
    // returns there — clearing used to strand you on the All tab.
    if (!prevSearch) S._searchFromTab = S.tab;
    S.tab = 'all';
  }
  // v8.96 FIX: a search is a step of its own. Right after opening the app there was
  // nothing behind it, so Back closed the app instead of the search.
  if (starts) { if (history.state?.searchStep) _navSwap = true; pushNav({ searchStep: true }); }
  // Clearing search — do full render to restore UI (clear button, breadcrumbs, tab state)
  if (!val) {
    if (S._searchFromTab && S.tab === 'all' && !S.activeLine) S.tab = S._searchFromTab;
    S._searchFromTab = null;
    if (history.state?.searchStep) _navSwap = true;
    pushNav({ searchStep: true }); render();
    if (keepFocus) {
      // v8.01: the X (or backspacing to empty) re-renders the bar — put the cursor back
      // in the field so the next entry can start immediately.
      const inp = document.getElementById('searchInput');
      if (inp) { inp.focus(); try { inp.setSelectionRange(0, 0); } catch { /* not a text input */ } }
    }
    return;
  }
  // Debounced content update — 120ms debounce preserves input focus
  if (_searchTimer) clearTimeout(_searchTimer);
  _searchTimer = setTimeout(() => {
    const ca = document.getElementById('contentArea');
    if (ca) {
      ca.innerHTML = '<div id="topSpacer"></div>' + renderContent();
      const tb = document.getElementById('topBar');
      const ts = document.getElementById('topSpacer');
      if (ts && tb) ts.style.height = tb.offsetHeight + 'px';
      // Bind long-press to search results
      ca.querySelectorAll('[data-fig-id]').forEach(el => {
        if (!el._lpBound) { el._lpBound = true; initLongPress(el, el.dataset.figId); }
      });
      window.syncUnlocked();   // v8.73
    }
    // Show clear button if it's not already there
    const wrap = document.querySelector('.search-wrap');
    const inp = document.getElementById('searchInput');
    if (wrap && inp && !wrap.querySelector('.search-clear')) {
      const btn = document.createElement('button');
      btn.className = 'search-clear';
      btn.innerHTML = icon(ICO.x, 14);
      btn.onclick = () => onSearch('', true);
      wrap.appendChild(btn);
    }
    _searchTimer = null;
  }, 120);
};
window.navTo = (key, opts = {}) => {
  leaveUnlocked(true);
  // A tab shows all of itself: v8.75 drops the status picked above the list, v8.76
  // the search too (its results stayed, so tapping a tab seemed to do nothing).
  // Back returns to the results.
  // v8.96 FIX: written when they were cleared, too: Back brought an old one again.
  if (!_skipPush && (S.search !== (history.state?.search || '') || S.filterStatus !== (history.state?.filterStatus || ''))) { history.replaceState({ ...history.state, tab: S.tab, search: S.search, filterStatus: S.filterStatus }, ''); _navCur = history.state; }
  if (S.filterStatus || S.search) { S.filterStatus = ''; S.search = ''; _derived.invalidate(); }
  const labels = { lines: 'Lines', all: 'All Figures', collection: 'My Collection', wishlist: 'Wishlist' };
  if (labels[key]) _announceRoute(labels[key]);
  S._searchFromTab = null;   // v8.01: a deliberate tab change ends "return to where the search began"
  S.tab = key;
  S.searchBarHidden = false;
  S.barsHidden = false;
  // Always reset to the tab's global view, regardless of current line/subline.
  // Previously 'all' preserved activeLine, making the tap appear to do nothing
  // when already viewing a line.
  S.activeLine = null;
  S.activeSubline = null;
  S.savedScroll = 0;
  // v4.91: mark as just-navigated so the scroll-preservation fallback in
  // render() doesn't restore the previous tab's scroll position onto this one.
  // Without this, scrolling halfway down the All tab and tapping Lines would
  // load Lines already scrolled halfway down (since _preservedScroll was
  // captured from the old tab's scroll container).
  // v6.33: opts.suppressStagger=true skips the stagger entrance animation.
  // Used by the tab-swipe handler — items are already on screen via the
  // pre-rendered pane, so animating them in again looks janky.
  S._justNavigated = !opts.suppressStagger;
  pushNav();
  render();
};
window.goToLine = id => {
  // v8.73: with Lines unlocked, a line opens its sublines unlocked too.
  if (S.editingOrder && !S.sheet && getOrderedSublines(id).length > 1) {
    window.dropStatus();   // v8.99
    S.activeLine = id; S.activeSubline = null; S.tab = 'all'; S.savedScroll = 0; S._justNavigated = true;
    S._manageDepth++;
    pushNav(); render();
    return;
  }
  leaveUnlocked(true);
  const from = window.listFrom(); window.dropStatus(); S.sheet = null; S.activeLine = id; S.activeSubline = null; S.tab = 'all'; S.savedScroll = 0; S.searchBarHidden = false; S.barsHidden = false; S._justNavigated = true; pushNav(from); render(); };
window.goBack = () => { history.back(); };
window.goHome = () => { leaveUnlocked(true); window.dropStatus(); S.tab = 'lines'; S.activeLine = null; S.activeSubline = null; S.search = ''; S.savedScroll = 0; S.searchBarHidden = false; S.barsHidden = false; S._justNavigated = true; pushNav(); render(); };
// Home/theme icon tap — always navigates home. Easter eggs are title-tap only.
window.homeIconClick = () => { goHome(); };

// § TAB-SWIPE ── horizontal swipe between top-level tabs ───────────
// v6.33: lets users swipe between Lines / All / Collection seamlessly.
// The destination pane is pre-rendered into a sibling of #contentArea
// so the user actually sees the next tab's content sliding in, not a
// fade-then-load transition.
//
// Constraints (intentional):
//   - Only fires when at top level (no activeLine, no sheet, no
//     photo viewer, no select mode, no editingOrder).
//   - Only fires from horizontal-dominant gestures (>1.5× horizontal
//     vs vertical) so vertical scroll wins ties.
//   - The pre-rendered pane is thrown away after settle; we never
//     accumulate stale DOM.
//   - During transit, the existing scroll handler is suspended so
//     it doesn't get confused by the horizontal motion.
const TAB_ORDER = ['lines', 'all', 'collection'];
let _swipe = null;   // active swipe state — null when not in a swipe

function _swipeAllowed() {
  // v6.36: tab-swipe disabled. Implementation kept intact below in case
  // we revisit; flipping this to an actual condition re-enables it.
  return false;
}
function _swipeAllowed_disabled() {
  return S.tab && TAB_ORDER.includes(S.tab)
    && !S.activeLine && !S.activeSubline
    && !S.sheet && !S.photoViewer
    && !S.selectMode && !S.editingOrder;
}

// v6.33b: cache of pre-rendered neighbor pane HTML, keyed by tab name.
// Built during idle time after each render; consumed at swipe-start so
// touchstart→pane-on-screen is instant rather than waiting on a list
// re-render. Invalidated on any state change that would change a tab's
// content (collection mutation, search change, filter change).
let _neighborCache = { sig: null, html: {} };

function _neighborSig() {
  // Cheap signature that captures everything that would affect what
  // a tab's renderContent returns. Doesn't need to be perfect — a
  // false-cache-miss is harmless (we just re-render at swipe time),
  // a false-cache-hit would show stale content (unacceptable).
  return [
    S.tab,
    S.search || '',
    ...Object.keys(FILTERS).map(k => S[k]),   // v8.64: all of them
    S.searchScope || '',
    S.sortBy || '',
    S.viewMode || '',
    // Collection version bumps on any S.coll mutation via _derived
    // invalidation; reading a fresh sortedFigs would re-derive it. Use
    // length as a coarse proxy — gets us a fresh cache on add/remove.
    Object.keys(S.coll || {}).length,
  ].join('|');
}

function _buildNeighborCache() {
  if (!_swipeAllowed()) {
    _neighborCache = { sig: null, html: {} };
    return;
  }
  const sig = _neighborSig();
  if (sig === _neighborCache.sig) return;   // nothing changed
  const idx = TAB_ORDER.indexOf(S.tab);
  const prevTab = idx > 0 ? TAB_ORDER[idx - 1] : null;
  const nextTab = idx < TAB_ORDER.length - 1 ? TAB_ORDER[idx + 1] : null;
  const out = {};
  if (prevTab) out[prevTab] = _renderTabSnapshot(prevTab);
  if (nextTab) out[nextTab] = _renderTabSnapshot(nextTab);
  _neighborCache = { sig, html: out };
}

// Schedule a neighbor-cache build for the next idle window. Cancels any
// previous pending build so we don't stack work.
let _neighborBuildPending = null;
function _scheduleNeighborBuild() {
  if (_neighborBuildPending) {
    if (typeof cancelIdleCallback === 'function') cancelIdleCallback(_neighborBuildPending);
    else clearTimeout(_neighborBuildPending);
  }
  const run = () => { _neighborBuildPending = null; try { _buildNeighborCache(); } catch {} };
  _neighborBuildPending = (typeof requestIdleCallback === 'function')
    ? requestIdleCallback(run, { timeout: 800 })
    : setTimeout(run, 250);
}

function _renderTabSnapshot(tab) {
  // Render the figure list for `tab` without mutating S permanently.
  // renderContent reads S.tab + S.activeLine; flip just S.tab, render,
  // restore. We never touch activeLine because top-level tabs always
  // mean activeLine is null.
  const prevTab = S.tab;
  S.tab = tab;
  // _derived caches by tab implicitly through getStats / getSortedFigs;
  // we want the destination's filtered list, so invalidate before reading.
  if (typeof window._derivedInvalidate === 'function') window._derivedInvalidate();
  const html = window.renderContent ? window.renderContent() : '';
  S.tab = prevTab;
  if (typeof window._derivedInvalidate === 'function') window._derivedInvalidate();
  return html;
}

function _attachSwipe() {
  const ca = document.getElementById('contentArea');
  if (!ca || ca._tabSwipeAttached) return;
  ca._tabSwipeAttached = true;

  let startX = 0, startY = 0;
  let dirLocked = null;   // 'h' | 'v' | null
  let trackEl = null;     // wrapper holding [prev?, current, next?]
  let paneW = 0;
  let activeNeighbors = null;  // {prev, next} both 'tab'|null
  let baseTranslate = 0;
  let originalScrollY = 0;

  function buildTrack(touchX, touchY) {
    paneW = ca.clientWidth;
    const idx = TAB_ORDER.indexOf(S.tab);
    const prevTab = idx > 0 ? TAB_ORDER[idx - 1] : null;
    const nextTab = idx < TAB_ORDER.length - 1 ? TAB_ORDER[idx + 1] : null;
    activeNeighbors = { prev: prevTab, next: nextTab };
    // v6.33b: prefer the pre-rendered neighbor cache (built during idle
    // time after each render). Falls back to live render if the cache
    // is stale or wasn't built — the live render is what made the
    // first-frame delay noticeable, so we go through the cache when we can.
    const cache = _neighborCache && _neighborCache.sig === _neighborSig() ? _neighborCache.html : null;
    // Wrap the existing children of #contentArea (topSpacer + content) into
    // a fixed-width pane, then add neighbor panes on either side.
    const cur = document.createElement('div');
    cur.className = 'tab-swipe-pane current';
    while (ca.firstChild) cur.appendChild(ca.firstChild);
    trackEl = document.createElement('div');
    trackEl.className = 'tab-swipe-track';
    const spH = document.getElementById('topBar')?.offsetHeight || 0;
    if (prevTab) {
      const p = document.createElement('div');
      p.className = 'tab-swipe-pane';
      p.dataset.tab = prevTab;
      const html = (cache && cache[prevTab]) || _renderTabSnapshot(prevTab);
      p.innerHTML = `<div style="height:${spH}px"></div>` + html;
      trackEl.appendChild(p);
    }
    trackEl.appendChild(cur);
    if (nextTab) {
      const p = document.createElement('div');
      p.className = 'tab-swipe-pane';
      p.dataset.tab = nextTab;
      const html = (cache && cache[nextTab]) || _renderTabSnapshot(nextTab);
      p.innerHTML = `<div style="height:${spH}px"></div>` + html;
      trackEl.appendChild(p);
    }
    ca.appendChild(trackEl);
    baseTranslate = prevTab ? -paneW : 0;
    trackEl.style.transform = `translate3d(${baseTranslate}px,0,0)`;
    // Suspend vertical-scroll bar-toggle during transit so it doesn't
    // fight the gesture. Save/restore current scroll so vertical state
    // is preserved when the gesture is cancelled.
    originalScrollY = ca.scrollTop;
    ca.style.overflow = 'hidden';
  }

  function teardown(commitTab) {
    if (!trackEl) return;
    const ca2 = ca;
    if (commitTab && commitTab !== S.tab && TAB_ORDER.includes(commitTab)) {
      // Commit: swap the destination pane content into #contentArea, then
      // call navTo so state + history update without a render-flash. The
      // committed pane already has the right HTML in the DOM, so we lift
      // it out of the track before nav fires its own render.
      // v6.33b: suppressStagger because the items are already on screen
      // (in the pre-rendered destination pane); replaying the entrance
      // animation after navTo's render() looks like a stutter.
      // v6.34: set the sync-build flag so the next neighbor cache build
      // runs synchronously rather than via idle. The user just used the
      // gesture; another swipe is likely coming and we want it instant.
      _neighborBuildSync = true;
      window.navTo?.(commitTab, { suppressStagger: true });
      // navTo calls render() which rebuilds #contentArea; the track was
      // a child, so it's gone now. Done.
    } else {
      // Cancel: restore the original children to ca, drop the track.
      const cur = trackEl.querySelector('.tab-swipe-pane.current');
      if (cur) {
        while (cur.firstChild) ca2.appendChild(cur.firstChild);
      }
      trackEl.remove();
      ca2.style.overflow = '';
      ca2.scrollTop = originalScrollY;
    }
    trackEl = null;
    activeNeighbors = null;
    dirLocked = null;
  }

  ca.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;
    if (!_swipeAllowed()) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    dirLocked = null;
    _swipe = { active: true };
  }, { passive: true });

  ca.addEventListener('touchmove', e => {
    if (!_swipe?.active || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;
    if (!dirLocked) {
      const ax = Math.abs(dx), ay = Math.abs(dy);
      // Need a few px of motion before we commit a direction. <8px is jitter.
      if (ax < 8 && ay < 8) return;
      // Horizontal commitment: ax must be >1.5× ay for the swipe to take
      // priority over vertical scroll. Otherwise lock to vertical and let
      // the scroll continue uninterrupted for the rest of this gesture.
      if (ax > ay * 1.5) {
        // v6.34: short-circuit when there's no neighbor in the swipe
        // direction. dx > 0 = swiping right (want previous tab); dx < 0 =
        // swiping left (want next tab). Building the track for a no-op
        // swipe means doing the full DOM dance just to rubber-band back —
        // user perceives that as a delay even though nothing should be
        // happening. Better to ignore the gesture entirely and let it
        // pass through (e.g. native pull-to-refresh, Android back gesture).
        const idx = TAB_ORDER.indexOf(S.tab);
        const wantPrev = dx > 0;
        const hasTarget = wantPrev ? (idx > 0) : (idx < TAB_ORDER.length - 1);
        if (!hasTarget) {
          dirLocked = 'v';   // pretend it's vertical so we stop intercepting
          return;
        }
        dirLocked = 'h';
        buildTrack();
      } else {
        dirLocked = 'v';
      }
    }
    if (dirLocked !== 'h' || !trackEl) return;
    // Resist past-edge swipes (rubber-band damping) so the user feels they
    // hit a wall rather than the swipe just snapping back hard.
    let effDx = dx;
    if (!activeNeighbors.prev && dx > 0) effDx = dx * 0.3;
    if (!activeNeighbors.next && dx < 0) effDx = dx * 0.3;
    trackEl.style.transform = `translate3d(${baseTranslate + effDx}px,0,0)`;
    e.preventDefault();
  }, { passive: false });

  function _onEnd() {
    if (!_swipe?.active) return;
    _swipe.active = false;
    if (dirLocked !== 'h' || !trackEl) {
      dirLocked = null;
      return;
    }
    // Read current transform delta from the inline style we set last
    const m = (trackEl.style.transform || '').match(/translate3d\((-?[\d.]+)px/);
    const cur = m ? parseFloat(m[1]) : baseTranslate;
    const dx = cur - baseTranslate;
    const threshold = paneW * 0.30;
    let target = baseTranslate;
    let commit = null;
    if (dx < -threshold && activeNeighbors.next) {
      target = baseTranslate - paneW;
      commit = activeNeighbors.next;
    } else if (dx > threshold && activeNeighbors.prev) {
      target = baseTranslate + paneW;
      commit = activeNeighbors.prev;
    }
    // Animate to target, then teardown.
    trackEl.style.transition = 'transform 0.28s cubic-bezier(0.22, 0.61, 0.36, 1)';
    trackEl.style.transform = `translate3d(${target}px,0,0)`;
    const onDone = () => {
      trackEl?.removeEventListener('transitionend', onDone);
      teardown(commit);
    };
    trackEl.addEventListener('transitionend', onDone);
    // Safety timer in case transitionend doesn't fire (e.g. element
    // detaches before the transition completes).
    setTimeout(onDone, 350);
  }
  ca.addEventListener('touchend', _onEnd, { passive: true });
  ca.addEventListener('touchcancel', _onEnd, { passive: true });
}

// v6.34: when a swipe just committed, the user has clearly demonstrated
// they're using the gesture and another swipe is likely. Build the next
// neighbors synchronously after the render rather than via idle —
// ~30-50ms of extra work that's invisible because we're already mid-
// transition, but it makes the next swipe instant. Tap-driven nav still
// goes through idle so we don't add latency to the tap path.
let _neighborBuildSync = false;

// Re-attach after every render — the previous #contentArea is destroyed
// when render() rewrites innerHTML. Hook into a render-complete signal.
function _reattachSwipeAfterRender() {
  // requestAnimationFrame defers until after the current render's DOM
  // commit, so #contentArea exists. _attachSwipe is idempotent (uses a
  // _tabSwipeAttached flag on the element).
  requestAnimationFrame(() => {
    _attachSwipe();
    // v6.33b: also kick off a neighbor pane pre-render during idle time
    // so the next swipe starts instantly rather than blocking on a fresh
    // render of the destination tab's full list.
    if (_neighborBuildSync) {
      _neighborBuildSync = false;
      try { _buildNeighborCache(); } catch {}
    } else {
      _scheduleNeighborBuild();
    }
  });
}
// The render path doesn't have a hook; observe DOM mutations on #app to
// catch every render. ResizeObserver overkill; MutationObserver on the
// app root is the simplest correct path.
if (typeof MutationObserver !== 'undefined') {
  const _appRoot = document.getElementById('app');
  if (_appRoot) {
    new MutationObserver(_reattachSwipeAfterRender).observe(_appRoot, {
      childList: true, subtree: false,
    });
  }
}
// Initial attach (in case the observer misses the very first render).
_reattachSwipeAfterRender();

// § BATCH-SELECT ── enterSelectMode, toggleSelect, batchSetStatus, batchAddCopy ──
window.enterSelectMode = () => {
  S.selectMode = true;
  S.selected = new Set();
  pushNav();
  haptic && haptic();
  render();
};
window.enterSelectModeWith = id => {
  S.selectMode = true;
  S.selected = new Set([id]);
  pushNav();
  haptic && haptic();
  render();
  // Clear the long-press fired flag so the next tap isn't eaten by the
  // click suppressor — the long-press touch that triggered this is done.
  _lpFired = false;
};
window.exitSelectMode = () => {
  S.confirmClear = false;
  if (isSelecting()) { _endSelect = true; history.back(); }
  else { S.selectMode = false; S.selected = new Set(); render(); }
};
window.toggleSelect = (e, id) => {
  if (e) e.stopPropagation();
  if (S.selected.has(id)) S.selected.delete(id);
  else S.selected.add(id);
  haptic && haptic(8);
  // Surgical DOM patch for row/card
  const isSelected = S.selected.has(id);
  const el = document.querySelector(`.fig-row[data-fig-id="${CSS.escape(id)}"], .fig-card[data-fig-id="${CSS.escape(id)}"]`);
  if (el) {
    el.classList.toggle('selected', isSelected);
    const cb = el.querySelector('.select-checkbox');
    if (cb) cb.classList.toggle('checked', isSelected);
  }
  // Re-render actionbar (buttons enable/disable based on count)
  const bar = document.querySelector('.select-actionbar');
  if (bar) bar.outerHTML = renderSelectActionbar();
};
window.selectAllVisible = () => {
  const figs = getSortedFigs();
  if (S.selected.size === figs.length) {
    S.selected = new Set();
  } else {
    S.selected = new Set(figs.map(f => f.id));
  }
  haptic && haptic();
  render();
};
window.batchSetStatus = status => {
  const ids = Array.from(S.selected);
  if (!ids.length) return;
  // v8.22 (review #62): same status change as a single tap (applyStatusChange
  // in data.js), and one Undo for the whole batch — a batch Clear deletes
  // every Wishlist/Ordered entry it touches, with no way back before.
  const _snap = {};
  ids.forEach(id => { _snap[id] = S.coll[id] ? JSON.parse(JSON.stringify(S.coll[id])) : null; });
  ids.forEach(id => applyStatusChange(id, status || ''));
  const changed = ids.length;
  saveColl();
  saveRecent();
  haptic && haptic(25);
  const label = status ? STATUS_LABEL[status] : 'Cleared';
  window.toastAction(`✓ ${changed} figures → ${label}`, 'Undo', () => _batchUndo(_snap));
  render();
};

// Batch add a copy to each selected figure. Optional `extras` object lets
// the batch editor pass variant/paid/notes/status alongside the condition preset.
window.batchAddCopy = (presetCondition = '', extras = {}) => {
  const ids = Array.from(S.selected);
  if (!ids.length) return;
  // v7.99: '' = keep current (new figures become Owned). v8.58: a copy is
  // something you have, so Wishlist and Ordered aren't choices here.
  const explicit = extras.status === 'owned' || extras.status === 'for-sale' ? extras.status : '';
  // v7.99: one Undo for the whole batch.
  const _snap = {};
  ids.forEach(id => { _snap[id] = S.coll[id] ? JSON.parse(JSON.stringify(S.coll[id])) : null; });
  const d = new Date(), stamp = String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
  let added = 0;
  ids.forEach(id => {
    const was = S.coll[id], had = was?.status === 'owned' || was?.status === 'for-sale';
    const real = !!was && (!isMigrated(was) || was.copies.some(cp => !_isBareCopy(id, cp)));
    // v8.58 FIX: the same status change as a single tap. This had its own, so the
    // change never reached the history and the new copy had no date: figures
    // added in bulk were missing from Stats → Activity.
    if (!had || (explicit && explicit !== was.status)) applyStatusChange(id, explicit || 'owned');
    const cur = isMigrated(S.coll[id]) ? { ...S.coll[id], copies: [...S.coll[id].copies] } : migrateEntry(S.coll[id]);
    if (!cur.copies) cur.copies = [];
    const copy = {};
    if (presetCondition) copy.condition = presetCondition;
    if (extras.variant) copy.variant = extras.variant;
    if (extras.paid) copy.paid = extras.paid;
    if (extras.acquired) copy.acquired = extras.acquired;
    if (extras.location) copy.location = extras.location;
    if (extras.purchasedFrom) copy.purchasedFrom = extras.purchasedFrom;   // v8.74
    if (extras.origin && ORIGIN_LINES.has(figById(id)?.line)) copy.origin = extras.origin;
    if (extras.notes) copy.notes = extras.notes;
    // A figure you didn't have gets its first copy with the status; these fields go on it.
    if (!had && !real && cur.copies.length) cur.copies = [autofillCopyAccessories(id, { ...cur.copies[0], acquired: cur.copies[0].acquired || stamp, ...copy })];
    else cur.copies.push(autofillCopyAccessories(id, { id: nextCopyId(cur, id), acquired: stamp, ...copy }));   // v8.16: same accessory fill as the single-copy field
    S.coll[id] = cur;
    added++;
    S._recentChanges = [id, ...S._recentChanges.filter(x => x !== id)].slice(0, 10);
  });
  saveColl();
  store.set('motu-recent', S._recentChanges);
  haptic && haptic(25);
  const condNote = presetCondition ? ` (${presetCondition})` : '';
  const stNote = explicit ? ` → ${STATUS_LABEL[explicit]}` : '';
  window.toastAction(`✓ ${added} cop${added === 1 ? 'y' : 'ies'} added${condNote}${stNote}`, 'Undo', () => _batchUndo(_snap));
  render();
};

// v7.99: restore the pre-batch snapshot (null = the figure had no entry).
function _batchUndo(snap) {
  for (const [id, prev] of Object.entries(snap)) {
    if (prev) S.coll[id] = prev; else delete S.coll[id];
  }
  saveColl();
  toast('↩ Undone');
  render();
}

// v6.28: bulk-delete user photos for the selected figures. Stock images
// are untouched. Useful when reorganizing — previously the only delete
// path was per-figure on the detail screen.
// v6.102: batch UPDATE — write filled fields onto each selected figure's
// existing (first) copy rather than appending a new one, so bulk-editing a
// selection never creates duplicate copies. Blank fields are left untouched.
// A figure with no copy yet is promoted to Owned so the details can attach
// (unless the user explicitly picked a non-owned status). Status is changed
// only when explicitly chosen.
window.batchUpdateExisting = (presetCondition = '', extras = {}) => {
  const ids = Array.from(S.selected);
  if (!ids.length) return;
  const _todayMMYYYY = () => { const d = new Date(); return String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear(); };
  const stamp = _todayMMYYYY();
  const _snap = {};   // v7.99: one Undo for the whole batch
  ids.forEach(id => { _snap[id] = S.coll[id] ? JSON.parse(JSON.stringify(S.coll[id])) : null; });

  const copyFields = {};
  if (presetCondition) copyFields.condition = presetCondition;
  if (extras.variant)  copyFields.variant  = extras.variant;
  if (extras.paid)     copyFields.paid     = extras.paid;
  if (extras.acquired) copyFields.acquired = extras.acquired;
  if (extras.location) copyFields.location = extras.location;
  if (extras.notes)    copyFields.notes    = extras.notes;
  if (extras.purchasedFrom) copyFields.purchasedFrom = extras.purchasedFrom;   // v8.74
  if (extras.origin)   copyFields.origin   = extras.origin;
  const allFields = copyFields;
  const explicit = extras.status || '';

  let updated = 0, promoted = 0, skipped = 0;
  ids.forEach(id => {
    // v8.74: the country goes only on the lines that record one.
    const copyFields = { ...allFields };
    if (!ORIGIN_LINES.has(figById(id)?.line)) delete copyFields.origin;
    const hasCopyFields = Object.keys(copyFields).length > 0;
    let cur = S.coll[id];
    const wasStatus = cur?.status;
    cur = cur ? (isMigrated(cur) ? { ...cur, copies: [...cur.copies] } : migrateEntry(cur)) : { copies: [] };
    let touched = false;
    const fresh = wasStatus !== 'for-sale' && _isBareCopy(id, cur.copies?.[0]);   // v8.95: as in applyStatusChange

    // 1) Explicit status change (mirrors batchSetStatus semantics).
    if (explicit) {
      cur.status = explicit;
      if ((explicit === 'owned' || explicit === 'for-sale') && (!cur.copies || !cur.copies.length)) cur.copies = [{ id: nextCopyId(null, id) }];
      if (explicit === 'owned' && wasStatus !== 'owned' && fresh && cur.copies?.[0] && !cur.copies[0].acquired && !copyFields.acquired) {
        cur.copies[0] = { ...cur.copies[0], acquired: stamp };
      }
      touched = true;
    }

    // 2) Copy-field updates — meaningful for owned / for-sale figures, and
    //    (v7.78) for 'ordered', which stores its price at entry level as
    //    orderedPaid (see updateOrderedField / the Order Details tab) rather
    //    than on copies[0]. Two bugs were fixed here:
    //      a) status=ordered + paid silently DROPPED the price, because
    //         'ordered' was not ownedish and so no write ever happened.
    //      b) "keep current" + paid silently PROMOTED ordered figures to
    //         owned, because inferring Owned was the only way to make paid
    //         land anywhere. Statuses that can hold the value are now left
    //         alone.
    if (hasCopyFields) {
      // Fields that only exist on a copy — these genuinely imply ownership.
      const { paid: paidVal, purchasedFrom: shopVal, ...copyOnly } = copyFields;   // v8.74: an order has a shop too
      const hasCopyOnly = Object.keys(copyOnly).length > 0;
      let ownedish = cur.status === 'owned' || cur.status === 'for-sale';

      // 'ordered' can hold a price on its own; route it to orderedPaid and do
      // NOT promote. Only applies when nothing copy-only was also requested.
      if (cur.status === 'ordered' && (paidVal || shopVal) && !hasCopyOnly) {
        if (paidVal) cur.orderedPaid = paidVal;
        if (shopVal) cur.orderedFrom = shopVal;
        touched = true;
      } else {
        // No explicit status + not owned yet ⇒ infer Owned so details can attach.
        if (!ownedish && !explicit) {
          cur.status = 'owned';
          ownedish = true;
          promoted++;
          if (!cur.copies || !cur.copies.length) cur.copies = [{ id: nextCopyId(null, id) }];
          if (wasStatus !== 'owned' && fresh && cur.copies[0] && !cur.copies[0].acquired && !copyFields.acquired) {
            cur.copies[0] = { ...cur.copies[0], acquired: stamp };
          }
        }
        if (ownedish) {
          if (!cur.copies || !cur.copies.length) cur.copies = [{ id: nextCopyId(cur, id) }];
          cur.copies[0] = { ...cur.copies[0], ...copyFields };
          // v8.16: setting Loose Complete / Mint in Box here now ticks the
          // accessories too, like the single-copy Condition field does.
          if (copyFields.condition) cur.copies[0] = autofillCopyAccessories(id, cur.copies[0]);
          touched = true;
        } else if (explicit === 'ordered' && paidVal) {
          // Explicitly setting status=ordered with a price: store at entry level.
          cur.orderedPaid = paidVal;
          touched = true;
        }
      }
    }

    if (!touched) { skipped++; return; }
    S.coll[id] = cur;
    if (wasStatus === 'ordered' && (cur.status === 'owned' || cur.status === 'for-sale')) migrateOrderedToOwned(id);   // v8.95 FIX: For Sale too, like a single tap since v8.71
    window.logStatusEvent?.(id, wasStatus, cur.status);   // v8.58: batch edits are history too (a no-op when unchanged)
    S._recentChanges = [id, ...S._recentChanges.filter(x => x !== id)].slice(0, 10);
    updated++;
  });

  saveColl();
  store.set('motu-recent', S._recentChanges);
  haptic && haptic(25);
  let msg = `✓ Updated ${updated} figure${updated === 1 ? '' : 's'}`;
  if (promoted) msg += ` · ${promoted} marked owned`;
  if (skipped)  msg += ` · ${skipped} skipped`;
  window.toastAction(msg, 'Undo', () => _batchUndo(_snap));
  render();
};

// v8.16: batch edit in order mode — writes the Order Details fields (and
// notes) onto each selected figure and marks it Ordered. Never promotes to
// Owned. Blank fields are left as they were. One Undo for the batch.
window.batchUpdateOrders = (f = {}) => {
  const ids = Array.from(S.selected);
  if (!ids.length) return;
  const _snap = {};
  ids.forEach(id => { _snap[id] = S.coll[id] ? JSON.parse(JSON.stringify(S.coll[id])) : null; });
  ids.forEach(id => {
    let cur = S.coll[id];
    cur = cur ? (isMigrated(cur) ? { ...cur, copies: (cur.copies || []).map(cp => ({ ...cp })) } : migrateEntry(cur)) : { copies: [] };
    cur.status = 'ordered';
    if (f.orderedFrom) cur.orderedFrom = f.orderedFrom;
    if (f.orderedDate) cur.orderedDate = f.orderedDate;
    if (f.orderedPaid) cur.orderedPaid = f.orderedPaid;
    if (f.notes) {
      if (cur.copies && cur.copies.length) cur.copies[0] = { ...cur.copies[0], notes: f.notes };
      else cur.entryNotes = f.notes;
    }
    window.logStatusEvent?.(id, S.coll[id]?.status, 'ordered');   // v8.58
    S.coll[id] = cur;
    S._recentChanges = [id, ...S._recentChanges.filter(x => x !== id)].slice(0, 10);
  });
  saveColl();
  store.set('motu-recent', S._recentChanges);
  haptic && haptic(25);
  window.toastAction(`✓ Updated ${ids.length} order${ids.length === 1 ? '' : 's'}`, 'Undo', () => _batchUndo(_snap));
  render();
};

window.batchDeletePhotos = async () => {
  const ids = Array.from(S.selected);
  if (!ids.length) return;
  let withPhotos = 0, totalPhotos = 0;
  for (const id of ids) {
    const arr = S.customPhotos[id] || [];
    if (arr.length) { withPhotos++; totalPhotos += arr.length; }
  }
  if (totalPhotos === 0) {
    toast('✗ Selected figures have no custom photos');
    return;
  }
  const ok = await appConfirm(
    `Delete ${totalPhotos} custom photo${totalPhotos===1?'':'s'} across ${withPhotos} figure${withPhotos===1?'':'s'}?`,
    { danger: true, ok: 'Delete' }
  );
  if (!ok) return;
  for (const id of ids) {
    try { await photoStore.delAll(id); } catch {}
  }
  haptic && haptic(25);
  toast(`✓ Removed ${totalPhotos} photos`);
  render();
};

// § KIDS-CORE-ADMIN ── saveKidsCoreAdminFig, deleteKidsCoreAdminFig ──────────
// Local Kids Core figures stored in localStorage under KIDS_CORE_KEY.
// Merged into S.figs on every load/sync. Survive AF411 syncs.

window.saveKidsCoreAdminFig = () => {
  const form = S._kcForm || {};
  const existing = S._kcEditId ? (store.get(KIDS_CORE_KEY)||[]).find(f => f.id === S._kcEditId) : null;
  const name = (form.name ?? existing?.name ?? '').trim();
  const group = form.group ?? existing?.group ?? '';
  if (!name) { toast('✗ Name is required'); return; }
  if (!group) { toast('✗ Select a group'); return; }

  const local = store.get(KIDS_CORE_KEY) || [];
  if (S._kcEditId) {
    const idx = local.findIndex(f => f.id === S._kcEditId);
    if (idx >= 0) local[idx] = { ...local[idx], ...form, name, group, line: 'kids-core', source: 'kids-core-local' };
  } else {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') + '-kc-' + Date.now().toString(36);
    local.push({
      id: slug, name, group, line: 'kids-core', source: 'kids-core-local',
      year:   form.year   ? Number(form.year)   : undefined,
      wave:   form.wave   || undefined,
      retail: form.retail ? Number(form.retail) : undefined,
      faction:form.faction|| undefined,
    });
  }
  store.set(KIDS_CORE_KEY, local);
  // Re-merge into S.figs immediately without a full network sync
  const remoteIds = new Set(S.figs.filter(f => f.source !== 'kids-core-local').map(f => f.id));
  const merged = local.map(f => ({...f, image: ''})).filter(f => !remoteIds.has(f.id));
  S.figs = [...S.figs.filter(f => f.source !== 'kids-core-local'), ...merged];
  rebuildFigIndex();
  _derived.invalidate();
  const msg = S._kcEditId ? '✓ Figure updated' : '✓ Figure added to Kids Core';
  S._kcEditId = null; S._kcForm = null;
  toast(msg);
  closeSheet();
  render();
};

window.deleteKidsCoreAdminFig = async id => {
  if (!await appConfirm('Delete this figure from Kids Core?', {danger:true, ok:'Delete'})) return;
  const local = (store.get(KIDS_CORE_KEY)||[]).filter(f => f.id !== id);
  store.set(KIDS_CORE_KEY, local);
  S.figs = S.figs.filter(f => f.id !== id);
  delete S.coll[id];
  // v4.94: also clear overrides + photos (orphaned otherwise)
  try { clearOverrides(id); } catch {}
  try { photoStore.delAll && photoStore.delAll(id); } catch {}
  rebuildFigIndex();
  _derived.invalidate();
  S._kcEditId = null; S._kcForm = null;
  saveColl();
  toast('✓ Deleted');
  render();
};

// ── window.* mirrors for inline-onclick handlers ──
window.pushNav = pushNav;
window.dismissContextMenu = dismissContextMenu;

// v6.27: keyboard shortcuts. "/" focuses search from anywhere (unless an input
// already has focus); Escape clears search if active. Doesn't conflict with
// the tour's Escape — that runs in capture phase, only while its card shows.
document.addEventListener('keydown', e => {
  // v8.54 (audit): Escape closes the long-press menu and a figure's More menu.
  if (e.key === 'Escape') {
    if (document.getElementById('ctxOverlay')) {
      e.preventDefault(); dismissContextMenu();
      if (_ctxOpener?.isConnected) _ctxOpener.focus({ preventScroll: true });
      return;
    }
    if (window.closeDetailMore?.(true)) { e.preventDefault(); return; }
  }
  const ctxItems = [...document.querySelectorAll('#ctxOverlay .ctx-menu-item')];   // v8.56
  if (ctxItems.length) {
    const at = ctxItems.indexOf(document.activeElement), n = ctxItems.length;
    const to = e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey) ? (at + 1) % n
      : e.key === 'ArrowUp' || e.key === 'Tab' ? (at <= 0 ? n : at) - 1
      : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (to >= 0) { e.preventDefault(); ctxItems[to].focus(); }
    return;
  }
  // v6.30: Photo viewer keyboard support — Esc closes, arrows navigate.
  // Previously documented as "has its own dismissal flow" but actually had
  // none; desktop users could only click the close button. Single-photo
  // viewers ignore the arrow keys but Esc still works.
  if (S.photoViewer) {
    if (e.key === 'Escape') {
      e.preventDefault();
      window.closePhotoViewer?.();
    } else if (e.key === 'ArrowLeft' && S.photoViewer.photos?.length > 1) {
      e.preventDefault();
      window.photoViewerNav?.(-1);
    } else if (e.key === 'ArrowRight' && S.photoViewer.photos?.length > 1) {
      e.preventDefault();
      window.photoViewerNav?.(1);
    }
    return;
  }
  // v7.88 A11Y-03: sheets used to `return` here outright, on the assumption
  // they had "their own dismissal flow" — but that flow was the close button
  // and a backdrop TAP, so keyboard users had no way out at all. (The photo
  // viewer above carried the same false comment until v6.30.)
  // Escape closes; Tab/Shift+Tab are trapped inside the panel so focus can't
  // escape to the page behind a modal. Everything else is still ignored.
  if (S.sheet) {
    const panel = document.querySelector('#sheetOverlay .sheet-panel');
    if (e.key === 'Escape') {
      e.preventDefault();
      window.closeSheet?.();
    } else if (e.key === 'Tab' && panel) {
      const focusable = [...panel.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
        'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )].filter(n => n.offsetParent !== null || n === document.activeElement);
      if (!focusable.length) { e.preventDefault(); panel.focus(); return; }
      const first = focusable[0], last = focusable[focusable.length - 1];
      const inside = panel.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel || !inside)) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault(); first.focus();
      }
    }
    return;
  }
  const tag = (e.target && e.target.tagName) || '';
  const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' ||
                  (e.target && e.target.isContentEditable);
  if (e.key === '/' && !inField) {
    const inp = document.getElementById('searchInput');
    if (inp) { e.preventDefault(); inp.focus(); inp.select?.(); }
  } else if (e.key === 'Escape' && S.search && !inField) {
    onSearch('');
  }
});

// v6.63: auto-format MM/YYYY date inputs for the Acquired field on figure
// detail. The mobile numeric keyboard doesn't expose the slash, so users
// would type "042026" and get a validation failure. This lifts that pain:
// digits are stripped to MM and YYYY components and reformatted live as
// the user types, with backspace behaving naturally because deleting a
// digit just shifts the partial date one place left.
window.formatAcquired = (el, e) => {
  if (!el) return;
  let oldVal = el.value || '';
  let oldCaret = el.selectionStart ?? oldVal.length;
  // v8.72 FIX (owner): backspace stopped at the slash, because it was put straight
  // back. The date now deletes as one line: the slash goes when it's the last
  // thing left, and otherwise takes the digit next to it along.
  const before = el._acqWas ?? el.defaultValue ?? '';
  const deleting = oldVal.length < before.length;
  if (deleting && before.includes('/') && !oldVal.includes('/') && before.replace(/\D/g, '') === oldVal) {
    const fwd = e?.inputType === 'deleteContentForward', at = before.indexOf('/');
    if (at > 0 && at < oldVal.length) {
      const mm = fwd ? oldVal.slice(0, at) : oldVal.slice(0, at - 1), yy = oldVal.slice(fwd ? at + 1 : at);
      oldVal = mm + '/' + yy;
      oldCaret = fwd ? at + 1 : mm.length;
      el.value = el._acqWas = oldVal;
      try { el.setSelectionRange(oldCaret, oldCaret); } catch {}
      return;
    }
  }
  if (deleting && !oldVal.includes('/') && oldVal.length <= 2) { el._acqWas = oldVal; return; }
  // v6.101: split on the existing slash so editing one segment never cascades
  // into the other. Previously we stripped ALL non-digits and re-split at index
  // 2, so backspacing a month digit ("04/2026" → "0/2026") pulled a year digit
  // into the month ("02/026"); now the two segments stay independent and the
  // slash is only auto-inserted while you're first typing past two month digits.
  const slashIdx = oldVal.indexOf('/');
  const hadSlash = slashIdx >= 0;
  // v8.95 FIX: a month typed in front of a year ("1984" → "041984") scrambled the year.
  const inFront = !hadSlash && /^(19|20)\d{2}$/.test(before) && oldVal.length > 4 && oldVal.endsWith(before);
  let mm, yyyy;
  if (inFront) {
    mm = oldVal.slice(0, -4).replace(/\D/g, '').slice(0, 2);
    yyyy = before;
  } else if (hadSlash) {
    mm   = oldVal.slice(0, slashIdx).replace(/\D/g, '').slice(0, 2);
    yyyy = oldVal.slice(slashIdx + 1).replace(/\D/g, '').slice(0, 4);
  } else {
    const d = oldVal.replace(/\D/g, '').slice(0, 6);
    mm = d.slice(0, 2);
    yyyy = d.slice(2);
  }
  let next;
  if (!hadSlash && /^(19|20)\d{0,2}$/.test(oldVal)) next = oldVal;   // v8.72: just the year
  else if (hadSlash || inFront) next = mm + '/' + yyyy;   // keep both segments as-is
  else if (mm.length < 2) next = mm;                // still entering the month
  else                    next = mm + '/' + yyyy;   // auto-insert slash after 2 digits
  el._acqWas = next;
  if (next === oldVal) return;
  // Keep the caret after the same number of digits the user had before it, so a
  // mid-field edit doesn't jump to the end.
  const digitsBefore = oldVal.slice(0, oldCaret).replace(/\D/g, '').length;
  let pos = 0, seen = 0;
  while (pos < next.length && seen < digitsBefore) {
    const cc = next.charCodeAt(pos);
    if (cc >= 48 && cc <= 57) seen++;
    pos++;
  }
  if (next[pos] === '/' && !(inFront && mm.length < 2)) pos++;   // don't land just before the slash
  el.value = next;
  try { el.setSelectionRange(pos, pos); } catch {}
};

// ── Exports ─────────────────────────────────────────────────
export {
  initLongPress, showContextMenu, dismissContextMenu, navState, pushNav, restoreNav
};
