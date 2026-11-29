// js/idb-store.js
// ════════════════════════════════════════════════════════════════════
// IndexedDB-backed key/value store with a synchronous in-memory mirror.
//
// WHY: localStorage tops out around ~5 MB per origin, and the catalog cache
// (~1,200 figures) plus a growing collection were the two blobs pushing
// toward that ceiling. IndexedDB's quota is far larger (hundreds of MB to
// GBs). But IndexedDB is *asynchronous*, and the app is built on synchronous
// store.get()/store.set(). Rewriting every call site to be async would be a
// large, risky change to the persistence layer.
//
// HOW: this module keeps the chosen keys in an in-memory Map that is hydrated
// from IndexedDB ONCE at boot (a single awaited step). After that, `get` is a
// synchronous Map read and `set` is a synchronous Map write that *mirrors* to
// IndexedDB in the background. So callers keep their synchronous ergonomics
// while the bytes actually live in IndexedDB.
//
// SAFETY / FALLBACK: if IndexedDB is unavailable (old browser, some private
// modes, blocked), everything transparently falls back to localStorage, so
// behavior is identical to before. Migration from localStorage is one-way and
// only deletes the localStorage copy AFTER a confirmed IndexedDB write, so a
// failed migration never loses data. Values are stored as structured clones
// (no JSON (de)serialization), which is both faster and lossless for the plain
// data this app persists.
//
// This is the foundation for moving the large stores off localStorage. Phase 1
// migrates the disposable catalog cache (zero data-loss risk). The collection
// (irreplaceable, and flushed synchronously on tab-hide) is a separate, more
// careful phase — see the note at the bottom of this file.
// ════════════════════════════════════════════════════════════════════

const DB_NAME = 'motu-vault';
const STORE_NAME = 'kv';
const DB_VERSION = 1;

// ── Low-level IndexedDB open (memoized) ──────────────────────────────
let _dbPromise = null;
// v8.22 (review #3): an open that FAILS is not the same as a browser with no
// IndexedDB. Both used to resolve null, so a one-off open error on a phone
// whose collection lives in IndexedDB fell back to localStorage, found
// nothing there, and the app started with an empty collection it was free to
// save. _openFailed records the failure; hydrate() then treats every key as
// a failed read once this origin is known to keep its data in IndexedDB
// (IDB_OK_KEY, set after the first successful open).
let _openFailed = false;
const IDB_OK_KEY = 'motu-idb-ok';
function _openDB() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    const fail = () => { _openFailed = true; resolve(null); };
    let req;
    try { req = indexedDB.open(DB_NAME, DB_VERSION); }
    catch { fail(); return; }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = fail;
    // Another tab holding an older DB version open blocks the upgrade; rather
    // than hang, give up on IndexedDB for this session (as a failure).
    req.onblocked = fail;
  });
  return _dbPromise;
}

// v8.14: a FAILED read is not the same as an absent key. It used to resolve
// undefined either way, so a one-off IndexedDB error at boot looked like "no
// collection yet"; the app then loaded {} as if it were real, and the next
// tab-hide saved that empty collection over the intact one (pre-launch
// review, blocker). Failures now resolve READ_ERR; hydrate retries once and
// records the key in _readFailed so the app can refuse to save over it.
const READ_ERR = Symbol('idb-read-error');
const _readFailed = new Set();
function _idbGet(db, key) {
  return new Promise((resolve) => {
    let tx;
    try { tx = db.transaction(STORE_NAME, 'readonly'); }
    catch { resolve(READ_ERR); return; }
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve(req.result);     // undefined when the key is absent
    req.onerror = () => resolve(READ_ERR);
  });
}

function _idbSet(db, key, val, seq) {
  return new Promise((resolve) => {
    let tx;
    try { tx = db.transaction(STORE_NAME, 'readwrite'); }
    catch { resolve(false); return; }
    try {
      tx.objectStore(STORE_NAME).put(val, key);
      if (seq) tx.objectStore(STORE_NAME).put(seq, SEQ(key));   // v8.24: same transaction
    }
    catch { resolve(false); return; }
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
    tx.onabort = () => resolve(false);
  });
}

function _idbDelete(db, key) {
  return new Promise((resolve) => {
    let tx;
    try { tx = db.transaction(STORE_NAME, 'readwrite'); }
    catch { resolve(false); return; }
    try { tx.objectStore(STORE_NAME).delete(key); }
    catch { resolve(false); return; }
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
    tx.onabort = () => resolve(false);
  });
}

// ── localStorage helpers (fallback + migration source) ───────────────
// Mirror the JSON semantics of the state.js `store` wrapper exactly.
function _lsGet(k) {
  try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; }
  catch { return null; }
}
function _lsSet(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; }
  catch { return false; }
}
function _lsRemove(k) { try { localStorage.removeItem(k); } catch {} }

// ── v8.24 (review #2/#47): write sequence numbers shared by every context ──
// Each write stamps `<key>#seq` in the same IndexedDB transaction. Numbers
// are clock-based and only ever go up within a context, and a context that
// hears about another's write moves past it, so "highest seq" = "newest" for
// the stored value, a rescue copy and every journal alike. Boot uses that to
// pick the newest copy instead of trusting whichever happens to exist.
const SEQ = k => k + '#seq';
let _lastSeq = 0;
export function nextSeq() { const s = Math.max(Date.now(), _lastSeq + 1); _lastSeq = s; return s; }
function _noteSeq(s) { if (typeof s === 'number' && s > _lastSeq) _lastSeq = s; }
const _seqOf = new Map();   // key → seq of the stored value as last seen here
/** v8.24: the stored value's sequence number (0 = written before v8.24). */
export function seqOf(key) { return _seqOf.get(key) || 0; }

// Tell other tabs / windows (the app, desktop.html) that a key changed.
export const CTX = Math.random().toString(36).slice(2, 10);
const _bc = (typeof BroadcastChannel !== 'undefined') ? new BroadcastChannel('motu-vault') : null;
const _remoteListeners = new Set();
if (_bc) _bc.onmessage = ev => {
  const m = ev && ev.data;
  if (!m || m.ctx === CTX || typeof m.key !== 'string') return;
  _noteSeq(m.seq);
  for (const fn of _remoteListeners) { try { fn(m.key, m.seq); } catch {} }
};
function _announce(key, seq) { try { _bc && _bc.postMessage({ ctx: CTX, key, seq }); } catch {} }
/** v8.24: fn(key, seq) runs when ANOTHER context saved `key`. */
export function onRemoteWrite(fn) { _remoteListeners.add(fn); return () => _remoteListeners.delete(fn); }

// v8.19 (audit A1): rescue-copy bookkeeping. When an IndexedDB write fails,
// bigSet saves the value to localStorage instead. Until v8.19 nothing ever
// read that copy back: the next launch found the OLDER value still in
// IndexedDB and used it, so the change was lost and the copy sat there for
// good. The marker below records WHICH keys hold a rescue copy that is newer
// than IndexedDB. hydrate() trusts a localStorage copy only when the marker
// names it — a bare leftover from an older version has no marker and is
// ignored exactly as before, because a later successful IndexedDB write may
// have made it stale.
const RESCUE_KEY = 'motu-idb-rescue';
let _rescue = null;
function _rescueMap() {
  if (!_rescue) { const m = _lsGet(RESCUE_KEY); _rescue = (m && typeof m === 'object' && !Array.isArray(m)) ? m : {}; }
  return _rescue;
}
function _rescueMark(key, seq) {
  const m = _rescueMap();
  if (m[key] && m[key] >= (seq || 0)) return;
  m[key] = seq || nextSeq();   // v8.24: the marker IS the copy's sequence number (was a timestamp — same scale)
  _lsSet(RESCUE_KEY, m);
}
// v8.22 (review #18): write sequence numbers. bigFlush used to mark a rescue
// copy on failure but never clear it on success, so one failed flush left a
// stale copy marked "newer" for good, and the next launch loaded it over the
// real data. Writes can also finish out of order. Every write now takes a
// number; a confirmed write clears the marker unless a LATER write failed,
// and a failure is ignored once a later write has been confirmed.
const _okSeq = new Map();       // key → highest confirmed write
const _failSeq = new Map();     // key → highest failed write this session
function _writeDone(key, val, s, ok, notify) {
  if (ok) {
    if (s > (_okSeq.get(key) || 0)) _okSeq.set(key, s);
    if (s > (_seqOf.get(key) || 0)) _seqOf.set(key, s);
    if (s >= (_failSeq.get(key) || 0)) _rescueClear(key);
    _announce(key, s);
    return;
  }
  if (s < (_okSeq.get(key) || 0)) return;          // a newer value already landed
  if (s > (_failSeq.get(key) || 0)) _failSeq.set(key, s);
  const saved = _lsSet(key, val);
  if (saved) _rescueMark(key, s);
  if (notify) _notifyFail(saved);
}
function _write(key, val, notify) {
  const s = nextSeq();   // v8.24: shared clock-based sequence (was a per-session counter)
  _openDB().then(db => db ? _idbSet(db, key, val, s) : false)
           .then(ok => _writeDone(key, val, s, ok, notify))
           .catch(() => _writeDone(key, val, s, false, notify));
}
function _rescueClear(key) {
  const m = _rescueMap();
  if (!m[key]) return;
  delete m[key];
  if (Object.keys(m).length) _lsSet(RESCUE_KEY, m); else _lsRemove(RESCUE_KEY);
  _lsRemove(key);
}

// ── Synchronous in-memory mirror ─────────────────────────────────────
const _mem = new Map();
let _useIdb = false;     // resolved at hydrate()
let _hydrated = false;
const _failListeners = new Set();

function _notifyFail(saved) { for (const fn of _failListeners) { try { fn(saved); } catch {} } }

/**
 * Hydrate the given keys from IndexedDB (migrating any that still live only in
 * localStorage) into the in-memory mirror. Must be awaited once, early in boot,
 * BEFORE any get()/set() for these keys. Returns true if IndexedDB is the
 * active backend, false if we fell back to localStorage.
 *
 * @param {string[]} keys
 * @param {object} [opts]
 * @param {boolean} [opts.migrate=true]  copy localStorage→IDB and delete the LS copy
 */
export async function hydrate(keys, opts = {}) {
  const migrate = opts.migrate !== false;
  const db = await _openDB();
  _useIdb = !!db;
  if (db) _lsSet(IDB_OK_KEY, 1);
  // v8.22 (review #3): IndexedDB exists but would not open, and this origin
  // has used it before, so the real values are in there. Every key counts as
  // a failed read (the app refuses to save the collection over it), and a
  // localStorage copy is used only as a read-only stand-in.
  const openFailedHere = !db && _openFailed && !!_lsGet(IDB_OK_KEY);

  for (const key of keys) {
    if (openFailedHere) {
      _readFailed.add(key);
      _mem.set(key, _lsGet(key));
      continue;
    }
    if (_useIdb) {
      let got = await _idbGet(db, key);
      if (got === READ_ERR) got = await _idbGet(db, key);     // v8.14: one retry for a transient error
      if (got === READ_ERR) {
        // v8.14: the read FAILED. Use a localStorage copy if one exists, but
        // never treat this as "absent" and never migrate over it.
        _readFailed.add(key);
        _mem.set(key, _lsGet(key));
        continue;
      }
      const seqGot = await _idbGet(db, SEQ(key));
      const storedSeq = (typeof seqGot === 'number') ? seqGot : 0;
      _seqOf.set(key, storedSeq);
      _noteSeq(storedSeq);
      // v8.19 (audit A1): a marked rescue copy is newer than IndexedDB — use
      // it, write it through, and free it only after a CONFIRMED write.
      // v8.24 (review #47): only when it really is newer. Another tab may have
      // saved after the failed write that made the copy; then it is stale.
      const mark = _rescueMap()[key];
      if (mark && mark > storedSeq) {
        const rescued = _lsGet(key);
        if (rescued !== null) {
          _mem.set(key, rescued);
          const s = nextSeq();
          if (await _idbSet(db, key, rescued, s)) { _rescueClear(key); _seqOf.set(key, s); }
          continue;
        }
        _rescueClear(key);            // marker without a copy: nothing to recover
      } else if (mark) {
        _rescueClear(key);            // older than what is stored: stale
      }
      if (got !== undefined) { _mem.set(key, got); continue; }   // already in IDB
      // Not in IDB yet — migrate from localStorage if present.
      const ls = _lsGet(key);
      if (ls !== null) {
        const wrote = migrate ? await _idbSet(db, key, ls) : false;
        _mem.set(key, ls);
        if (wrote) _lsRemove(key);   // only free localStorage after a CONFIRMED IDB write
        continue;
      }
      _mem.set(key, null);           // absent in both
    } else {
      _mem.set(key, _lsGet(key));    // IDB unavailable: behave exactly like localStorage
    }
  }
  _hydrated = true;
  return _useIdb;
}

/** Synchronous read from the in-memory mirror (falls back to localStorage if
 *  called before hydrate or for an un-hydrated key). */
export function bigGet(key) {
  if (_hydrated && _mem.has(key)) return _mem.get(key);
  return _lsGet(key);
}

/** Synchronous write to the mirror; persists to IndexedDB in the background
 *  (or localStorage when IDB is unavailable). Returns immediately. */
export function bigSet(key, val) {
  _mem.set(key, val);
  if (_useIdb) _write(key, val, true);   // v8.22: sequenced, see _writeDone
  else if (!_readFailed.has(key)) _lsSet(key, val);   // v8.22: never over an unreadable store
  return true;
}

/** Remove a key from the mirror, IndexedDB, and localStorage. */
export function bigRemove(key) {
  _mem.delete(key);
  _rescueClear(key);
  if (_useIdb) _openDB().then(db => { if (db) _idbDelete(db, key); }).catch(() => {});
  _lsRemove(key);
}

/** Best-effort synchronous-ish flush used on tab-hide. Updates the mirror
 *  immediately and starts the IndexedDB write; the write is not guaranteed to
 *  complete if the page is killed, so this is paired with eager bigSet() on
 *  every change (the mirror/IDB are already near-current). Returns nothing. */
export function bigFlush(key, val) {
  _mem.set(key, val);
  // v8.19: same rescue path as bigSet. The tab is being hidden, so the app is
  // not told (no banner to show) — the copy is simply there next launch.
  // v8.22: a confirmed flush now clears the marker too (review #18).
  if (_useIdb) _write(key, val, false);
  else if (!_readFailed.has(key)) _lsSet(key, val);
}

// ── v8.24 (review #2): per-entry writes for map-shaped values (the collection) ──
// Read, patch and write happen in ONE readwrite transaction, so two contexts
// writing at once both land: each only changes its own entries. `changes` is
// {entryId: value | null (delete)}. Resolves the merged object as stored
// (other contexts' entries included), or null when the write failed — the
// patched mirror is then kept as a rescue copy, as bigSet does.
const _patchIssued = new Map();
export function bigPatch(key, changes) {
  const ids = Object.keys(changes || {});
  const apply = base => {
    const out = (base && typeof base === 'object' && !Array.isArray(base)) ? { ...base } : {};
    for (const id of ids) { if (changes[id] == null) delete out[id]; else out[id] = changes[id]; }
    return out;
  };
  const s = nextSeq();
  _patchIssued.set(key, s);
  _mem.set(key, apply(_mem.get(key)));
  if (!ids.length) return Promise.resolve(_mem.get(key));
  if (_readFailed.has(key)) return Promise.resolve(null);
  if (!_useIdb) {
    const out = apply(_lsGet(key));
    if (!_lsSet(key, out)) { _notifyFail(false); return Promise.resolve(null); }
    _mem.set(key, out);
    return Promise.resolve(out);
  }
  return _openDB().then(db => new Promise(resolve => {
    if (!db) { resolve(null); return; }
    let tx, out = null;
    try { tx = db.transaction(STORE_NAME, 'readwrite'); } catch { resolve(null); return; }
    try {
      const st = tx.objectStore(STORE_NAME);
      const g = st.get(key);
      g.onsuccess = () => {
        out = apply(g.result);
        try { st.put(out, key); st.put(s, SEQ(key)); } catch { try { tx.abort(); } catch {} }
      };
    } catch { resolve(null); return; }
    tx.oncomplete = () => resolve(out);
    tx.onerror = tx.onabort = () => resolve(null);
  })).catch(() => null).then(out => {
    if (out) {
      if (_patchIssued.get(key) === s) _mem.set(key, out);   // a later patch is in flight: it will set the mirror
      _writeDone(key, out, s, true);
    } else {
      _writeDone(key, _mem.get(key), s, false, true);
    }
    return out;
  });
}

// ── v8.24 (review #2/#47): per-context crash journals ──
// The journal is written synchronously on hide, for when the page is killed
// before the async IndexedDB write commits. It used to be ONE key holding the
// whole collection: any tab becoming visible deleted another tab's journal,
// and boot restored it over newer data. Now each context writes its own key,
// holding only the entries it changed, stamped with a sequence number.
const JOURNAL_PREFIX = 'motu-c2-journal';
const _ownJournal = JOURNAL_PREFIX + ':' + CTX;
export function journalWrite(changes) {
  if (!changes || !Object.keys(changes).length) return false;
  const rec = { v: 2, ctx: CTX, seq: nextSeq(), changes };
  try { localStorage.setItem(_ownJournal, JSON.stringify(rec)); return true; } catch { return false; }
}
export function journalClearOwn() { _lsRemove(_ownJournal); }
/**
 * Boot: fold journals newer than the stored value into `base`.
 * A pre-v8.24 journal (the bare 'motu-c2-journal' key, a whole collection)
 * still wins when the stored value predates v8.24 — the old rule.
 * Consumed and stale journals are removed when `consume` is true.
 * Returns { coll, changed }.
 */
export function journalRecover(base, baseSeq, consume = true) {
  let coll = base, changed = false;
  const keys = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(JOURNAL_PREFIX)) keys.push(k); } } catch {}
  const v2 = [];
  for (const k of keys) {
    const j = _lsGet(k);
    if (k === JOURNAL_PREFIX) {
      if (!baseSeq && j && typeof j === 'object' && !Array.isArray(j) && Object.keys(j).length) { coll = j; changed = true; }
    } else if (j && j.v === 2 && j.changes && typeof j.changes === 'object' && typeof j.seq === 'number') {
      if (j.seq > (baseSeq || 0)) v2.push(j);
      _noteSeq(j.seq);
    }
  }
  v2.sort((a, b) => a.seq - b.seq);
  for (const j of v2) {
    coll = { ...(coll || {}) };
    for (const [id, e] of Object.entries(j.changes)) {
      if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
      if (e == null) delete coll[id]; else coll[id] = e;
    }
    changed = true;
  }
  if (consume) for (const k of keys) _lsRemove(k);
  return { coll, changed };
}

// ── v8.24 (review #45): photo bytes as IndexedDB Blobs ──
// Where OPFS can't write (Safari before 26), photos used to go into
// localStorage as base64 — ~30–50 photos filled its 5 MB and then the sold
// log, journal and edits could no longer be saved. They now go into the same
// 'kv' store as Blobs under 'photo:<figId>-<n>' (no schema change).
export async function blobPut(key, blob) { const db = await _openDB(); return db ? _idbSet(db, key, blob) : false; }
export async function blobGet(key) {
  const db = await _openDB();
  if (!db) return null;
  const v = await _idbGet(db, key);
  return (v && v !== READ_ERR && typeof v === 'object' && typeof v.size === 'number') ? v : null;
}
export async function blobDelete(key) { const db = await _openDB(); return db ? _idbDelete(db, key) : false; }
export async function blobKeys(prefix) {
  const db = await _openDB();
  if (!db) return [];
  return new Promise(resolve => {
    try {
      const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
      const r = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAllKeys(range);
      r.onsuccess = () => resolve((r.result || []).map(String));
      r.onerror = () => resolve([]);
    } catch { resolve([]); }
  });
}

export function idbAvailable() { return _useIdb; }
/** v8.14: true when hydrate could not READ this key (not merely absent). */
export function readFailed(key) { return _readFailed.has(key); }
/** v8.22: read a key straight from storage, skipping the mirror, so a page
 *  can patch one entry onto what another tab (the app) last saved.
 *  Resolves {ok:true, val} (val null when absent) or {ok:false} on a failed read. */
export async function readFresh(key) {
  if (_readFailed.has(key)) return { ok: false };
  const db = await _openDB();
  if (!db) return { ok: true, val: _lsGet(key) };
  const got = await _idbGet(db, key);
  if (got === READ_ERR) return { ok: false };
  return { ok: true, val: got === undefined ? null : got };
}
/** v8.22: true when IndexedDB exists but would not open this session. */
export function openFailed() { return _openFailed; }
export function isHydrated() { return _hydrated; }
/** Subscribe to "an IndexedDB write failed and we fell back to localStorage".
 *  The listener gets one argument: true when the fallback copy was saved,
 *  false when that failed too. */
export function onPersistFail(fn) { _failListeners.add(fn); return () => _failListeners.delete(fn); }

// ── PHASE 2 (collection) — IMPLEMENTED in v6.96 ──────────────────────
// The collection (motu-c2) is irreplaceable and is flushed *synchronously*
// from data.js on pagehide/visibilitychange. An IndexedDB write started in a
// pagehide handler is not guaranteed to finish before the page is killed, so
// the collection uses bigSet() on every (debounced) change (IDB stays current
// within ~80ms) plus bigFlush() on hide, backed by a small SYNCHRONOUS
// localStorage "journal" written on hide and reconciled on the next boot — so
// the last change can't be lost even if the async IDB write didn't commit. The
// journal is cleared on resume and only written when IndexedDB is the active
// backend (in localStorage-fallback mode the collection is already written
// synchronously, so no journal is needed). See data.js saveColl/flushSaveColl
// and the journal recovery in app.js boot.
