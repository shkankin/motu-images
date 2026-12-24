// ════════════════════════════════════════════════════════════════════
// MOTU Vault — photos.js
// ────────────────────────────────────────────────────────────────────
// OPFS + localStorage fallback photo system, photo handlers
// (camera/file/clear/zoom/copy-assignment), and JPEG compression.
// ════════════════════════════════════════════════════════════════════

import {
  S, store, ICO, icon, IMG,
  esc, _clone, isSelecting,
} from './state.js';
import { render, toast, haptic, appConfirm, patchDetailStatus, renderDetail } from './render.js';
import { doImport, importJSON, figById } from './data.js';
import { pushNav } from './handlers.js';
import { blobPut, blobGet, blobDelete, blobKeys } from './idb-store.js';
// v8.24 (review #45): where OPFS can't write, photo bytes live in IndexedDB
// as Blobs under 'photo:<figId>-<n>' — never in localStorage, whose 5 MB is
// needed for the sold log, edits and the crash journal. Older base64 copies
// in localStorage are moved over by loadAll().
const _idbPhotoKey = (id, n) => `photo:${id}-${n}`;

// § PHOTO-STORAGE ── OPFS + localStorage fallback, photoStore API ──
// Per figure: up to MAX_PHOTOS photos, each with optional label.
// OPFS filename: photo-{figId}-{n}.jpg  (n = 0..MAX_PHOTOS-1)
// Labels stored separately in localStorage: { [figId]: { [n]: label } }
// Per-copy photo assignment (v4.46+): { [figId]: { [n]: copyId } }
// A photo with no entry here is "shared" — visible from any copy view.
const MAX_PHOTOS = 8;
const PHOTO_LABELS_KEY = 'motu-photo-labels';
const PHOTO_COPY_KEY = 'motu-photo-copy';
const photoURLs = {};   // { "figId-n": objectURL }
let _opfsDir = null;
let _opfsReady = false;
// v8.14: set when this browser can open OPFS but cannot WRITE to it — Safari
// before 26 has getDirectory() but no createWritable(). Photos then go to the
// localStorage fallback instead of failing (pre-launch review, blocker).
let _opfsWriteBroken = false;

// ── v7.87: CSP-independent photo reads ───────────────────────────
// Every read-back path used to be fetch(objectURL) / fetch(dataURL), which
// is governed by CSP connect-src — NOT img-src. That coupling caused the
// v7.84 incident: photos displayed fine while every export returned zero
// and the reconcile scan branded healthy photos "indexed but unreadable",
// arming Prune to delete intact files. The policy fix shipped in the same
// release, but one meta tag is a single point of failure for the user's
// photo library, and it has now failed to reach production once already.
//
// These helpers remove the dependency instead of patching around it:
// OPFS bytes come straight off the FileSystemFileHandle, and data: URLs are
// decoded in-process. Neither touches the network stack, so no CSP
// directive can silently disable photo export again.
function dataUrlToBlob(u) {
  const comma = u.indexOf(',');
  if (comma < 0) throw new Error('not a data URL');
  const head = u.slice(0, comma);
  const body = u.slice(comma + 1);
  const mime = (head.match(/^data:([^;]+)/) || [])[1] || 'image/jpeg';
  if (!/;base64/i.test(head)) return new Blob([decodeURIComponent(body)], { type: mime });
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

// Read one stored photo as a Blob without fetch(). OPFS first (the real
// store), then the localStorage data: URL fallback. Returns null when the
// photo genuinely is not there — callers treat null as "dead", which is
// what makes the reconcile scan trustworthy again.
async function readPhotoBlob(id, n) {
  if (_opfsReady) {
    try {
      const fh = await _opfsDir.getFileHandle(`photo-${id}-${n}.jpg`);
      const file = await fh.getFile();
      if (file && file.size > 0) return file;
      // v8.14: zero bytes — check the localStorage fallback before calling it dead
    } catch { /* fall through to the fallback below */ }
  }
  try { const b = await blobGet(_idbPhotoKey(id, n)); if (b && b.size > 0) return b; } catch {}   // v8.24
  try {
    const ls = localStorage.getItem(`motu-photo-${id}-${n}`);
    if (ls && ls.startsWith('data:')) {
      const b = dataUrlToBlob(ls);
      return b.size > 0 ? b : null;
    }
  } catch {}
  const url = photoURLs[id + '-' + n];
  if (url && url.startsWith('data:')) {
    try { const b = dataUrlToBlob(url); return b.size > 0 ? b : null; } catch {}
  }
  return null;
}

let _photoLabels = {};  // { [figId]: { [n]: label } }
let _photoCopy = {};    // { [figId]: { [n]: copyId } } — n's copy assignment

async function initOPFS() {
  try {
    if (!navigator.storage?.getDirectory) return false;
    _opfsDir = await navigator.storage.getDirectory();
    _opfsReady = true;
    return true;
  } catch { return false; }
}

// v8.24 (review #46): through store, so an unreadable map is quarantined
// rather than silently replaced by an empty one on the next save.
function loadPhotoLabels() { _photoLabels = store.get(PHOTO_LABELS_KEY) || {}; }
function savePhotoLabels() { return store.set(PHOTO_LABELS_KEY, _photoLabels); }
function loadPhotoCopyMap() { _photoCopy = store.get(PHOTO_COPY_KEY) || {}; }
function savePhotoCopyMap() { return store.set(PHOTO_COPY_KEY, _photoCopy); }
// Returns the copyId a photo is assigned to (null/undefined if shared).
function photoCopyOf(figId, n) {
  return _photoCopy[figId]?.[n];
}
// Set or clear a photo's copy assignment.
function setPhotoCopy(figId, n, copyId) {
  if (copyId == null) {
    if (_photoCopy[figId]) {
      delete _photoCopy[figId][n];
      if (!Object.keys(_photoCopy[figId]).length) delete _photoCopy[figId];
    }
  } else {
    if (!_photoCopy[figId]) _photoCopy[figId] = {};
    _photoCopy[figId][n] = copyId;
  }
  savePhotoCopyMap();
}

// v6.26: public accessors for the module-private _photoCopy map.
// Previously data.js (exportJSON / importJSON) reached into _photoCopy directly,
// which silently produced a ReferenceError because _photoCopy is module-scoped
// here and was never imported. Result: backups did not include per-copy photo
// assignments and import failed at the photoCopy step. These accessors keep
// the storage encapsulated while letting the import/export layer do its job.
function getPhotoCopyMap() { return _photoCopy; }
function replacePhotoCopyMap(m) {
  _photoCopy = (m && typeof m === 'object') ? m : {};
  savePhotoCopyMap();
}
function mergePhotoCopyMap(incoming) {
  if (!incoming || typeof incoming !== 'object') return;
  // Skip sentinel keys to avoid prototype manipulation via crafted backup files.
  const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
  for (const figId of Object.keys(incoming)) {
    if (RESERVED.has(figId)) continue;
    _photoCopy[figId] = {...(_photoCopy[figId] || {}), ...incoming[figId]};
  }
  savePhotoCopyMap();
}

const photoStore = {
  // Sync: get primary (first) photo URL for a figure — used in list/grid thumbnails
  // Sync: get primary photo URL for list/grid thumbnails
  // Returns null if default is stock image (n=-1) so renderer falls through to f.image
  get: id => {
    const defN = S.defaultPhoto?.[id];
    if (defN === -1) return null;  // user chose stock as default
    const arr = S.customPhotos[id];
    if (!arr || !arr.length) return null;
    const targetN = defN != null ? defN : arr[0].n;
    return photoURLs[id + '-' + targetN] || photoURLs[id + '-' + arr[0].n] || null;
  },

  // Sync: get all photos for a figure — { url, label, n }[]
  getAll: id => {
    const arr = S.customPhotos[id] || [];
    return arr.map(({n, label}) => ({
      n, label: label || '',
      url: photoURLs[id + '-' + n] || null,
    })).filter(p => p.url);
  },

  // Sync: get photos belonging to a specific copy. Includes shared (unassigned)
  // photos when includeShared is true, so a single-copy figure sees everything.
  getForCopy: (id, copyId, includeShared = true) => {
    const arr = S.customPhotos[id] || [];
    return arr
      .filter(({n}) => {
        const owner = photoCopyOf(id, n);
        if (owner == null) return includeShared;
        // v7.28: owner may already be stored as a string from before the
        // write-side fix in handleCopyPhoto — compare numerically so
        // existing saved assignments keep matching without needing a
        // migration pass over already-persisted localStorage data.
        return Number(owner) === Number(copyId);
      })
      .map(({n, label}) => ({
        n, label: label || '',
        url: photoURLs[id + '-' + n] || null,
        copyId: photoCopyOf(id, n) ?? null,
      }))
      .filter(p => p.url);
  },

  // Async: add a new photo to a figure. Returns index (n) on success, -1 on failure.
  // Optional copyId associates the photo with a specific copy; null/undefined = shared.
  add: async (id, blob, label = '', copyId = null) => {
    try {
      const existing = S.customPhotos[id] || [];
      if (existing.length >= MAX_PHOTOS) return -1;
      // Find first free slot n
      const used = new Set(existing.map(p => p.n));
      let n = 0;
      while (used.has(n) && n < MAX_PHOTOS) n++;
      if (n >= MAX_PHOTOS) return -1;

      if (!(await photoStore._writeAt(id, n, blob))) return -1;

      // Update state
      const arr = [...(S.customPhotos[id] || []), {n, label}];
      S.customPhotos[id] = arr;
      if (label) {
        if (!_photoLabels[id]) _photoLabels[id] = {};
        _photoLabels[id][n] = label;
        savePhotoLabels();
      }
      if (copyId != null) setPhotoCopy(id, n, copyId);
      return n;
    } catch { return -1; }
  },

  // v8.03: the storage write, shared by add() and restore(). Returns true
  // once the bytes are stored and an object/data URL is cached for slot n.
  _writeAt: async (id, n, blob) => {
    if (_opfsReady && !_opfsWriteBroken) {
      const name = `photo-${id}-${n}.jpg`;
      try {
        const fh = await _opfsDir.getFileHandle(name, {create: true});
        if (typeof fh.createWritable !== 'function') { _opfsWriteBroken = true; throw new Error('no createWritable'); }
        const writable = await fh.createWritable();
        await writable.write(blob);
        await writable.close();
        const key = id + '-' + n;
        if (photoURLs[key]) URL.revokeObjectURL(photoURLs[key]);
        photoURLs[key] = URL.createObjectURL(blob);
        return true;
      } catch {
        // v8.14: drop the empty file getFileHandle just created — it would
        // otherwise shadow the fallback copy at the next loadAll.
        try { await _opfsDir.removeEntry(name); } catch {}
      }
    }
    // Fallback: IndexedDB Blob (v8.24, review #45 — was localStorage base64).
    if (!(await blobPut(_idbPhotoKey(id, n), blob))) return false;
    const key = id + '-' + n;
    if (photoURLs[key] && photoURLs[key].startsWith('blob:')) URL.revokeObjectURL(photoURLs[key]);
    photoURLs[key] = URL.createObjectURL(blob);
    return true;
  },

  // v8.03: Undo for a removed photo. snap = {n, idx, label, copyId, blob}
  // captured before remove(). Goes back into its old slot and position when
  // that slot is still free; otherwise the first free slot. Returns n or -1.
  restore: async (id, snap) => {
    try {
      const existing = S.customPhotos[id] || [];
      if (existing.length >= MAX_PHOTOS || !snap?.blob) return -1;
      const used = new Set(existing.map(p => p.n));
      let n = snap.n;
      if (used.has(n)) { n = 0; while (used.has(n) && n < MAX_PHOTOS) n++; }
      if (n >= MAX_PHOTOS) return -1;
      if (!(await photoStore._writeAt(id, n, snap.blob))) return -1;
      const arr = [...(S.customPhotos[id] || [])];
      arr.splice(Math.max(0, Math.min(snap.idx ?? arr.length, arr.length)), 0, { n, label: snap.label || '' });
      S.customPhotos[id] = arr;
      if (snap.label) {
        if (!_photoLabels[id]) _photoLabels[id] = {};
        _photoLabels[id][n] = snap.label;
        savePhotoLabels();
      }
      if (snap.copyId != null) setPhotoCopy(id, n, snap.copyId);
      return n;
    } catch { return -1; }
  },

  // ── v7.73: photo-index reconcile ──────────────────────────────────
  // (user report: export sheet counted 1 photo, "Download Photos as ZIP"
  // said none found). loadAll() derives S.customPhotos from whatever
  // storage artifacts EXIST — but existence isn't readability: a
  // zero-byte OPFS file left by an interrupted write, or an empty /
  // corrupt localStorage fallback value, gets indexed fine yet fails the
  // fetch() every export path uses (each silently skips failures), so
  // the count and the exports disagree. The scan re-runs exactly that
  // fetch per indexed photo; prune re-verifies each row at delete time
  // and routes removal through photoStore.remove() so ALL artifacts
  // (OPFS file, fallback key, metadata, label, copy assignment) go
  // together and the next loadAll() cannot resurrect the row.
  _readable: async (id, n) => {
    // v7.87: reads the bytes directly (see readPhotoBlob) instead of
    // fetch(objectURL). A missing photoURLs entry is no longer treated as
    // death either — the object URL is a session cache, not the store.
    const blob = await readPhotoBlob(id, n);
    return !!blob && blob.size > 0;
  },
  reconcileIndex: async () => {
    const dead = [];
    for (const id of Object.keys(S.customPhotos)) {
      for (const { n, label } of (S.customPhotos[id] || [])) {
        if (!(await photoStore._readable(id, n))) dead.push({ id, n, label: label || '' });
      }
    }
    return dead;
  },
  pruneDeadPhotos: async rows => {
    let removed = 0;
    for (const { id, n } of rows || []) {
      if (!(S.customPhotos[id] || []).some(p => p.n === n)) continue;
      if (await photoStore._readable(id, n)) continue;   // re-verify: never delete a readable photo
      await photoStore.remove(id, n);
      removed++;
    }
    return removed;
  },

  // Async: remove photo at index n for a figure
  remove: async (id, n) => {
    const key = id + '-' + n;
    if (photoURLs[key]) { URL.revokeObjectURL(photoURLs[key]); delete photoURLs[key]; }
    try {
      if (_opfsReady) await _opfsDir.removeEntry(`photo-${id}-${n}.jpg`);
    } catch {}
    try { localStorage.removeItem(`motu-photo-${id}-${n}`); } catch {}
    try { await blobDelete(_idbPhotoKey(id, n)); } catch {}   // v8.24
    // Update state
    const arr = (S.customPhotos[id] || []).filter(p => p.n !== n);
    if (arr.length) S.customPhotos[id] = arr;
    else delete S.customPhotos[id];
    // Clean label
    if (_photoLabels[id]) {
      delete _photoLabels[id][n];
      if (!Object.keys(_photoLabels[id]).length) delete _photoLabels[id];
      savePhotoLabels();
    }
    // Clean copy assignment
    setPhotoCopy(id, n, null);
  },

  // Async: update label for photo n of figure id
  setLabel: async (id, n, label) => {
    if (!_photoLabels[id]) _photoLabels[id] = {};
    if (label) _photoLabels[id][n] = label;
    else delete _photoLabels[id][n];
    if (!Object.keys(_photoLabels[id]).length) delete _photoLabels[id];
    savePhotoLabels();
    const arr = S.customPhotos[id] || [];
    const idx = arr.findIndex(p => p.n === n);
    if (idx >= 0) arr[idx] = {...arr[idx], label};
  },

  // Delete all photos for a figure (used by clearPhoto legacy API)
  delAll: async id => {
    const arr = [...(S.customPhotos[id] || [])];
    for (const p of arr) await photoStore.remove(id, p.n);
  },

  // Load all photos into URL cache (called during init)
  loadAll: async () => {
    loadPhotoLabels();
    loadPhotoCopyMap();

    // Revoke any existing blob URLs before rebuilding to prevent leaks on double-call
    Object.entries(photoURLs).forEach(([, url]) => {
      if (url && url.startsWith('blob:')) URL.revokeObjectURL(url);
    });
    for (const k in photoURLs) delete photoURLs[k];
    S.customPhotos = {};

    // Parse filename: photo-{figId}-{n}.jpg
    // Note: figId itself may contain hyphens, so we must match -{digit}.jpg at the end
    const parsePhotoName = name => {
      if (!name.startsWith('photo-') || !name.endsWith('.jpg')) return null;
      const core = name.slice(6, -4);
      const m = core.match(/^(.+)-(\d+)$/);
      if (!m) return null;
      return {id: m[1], n: parseInt(m[2], 10)};
    };

    const buckets = {};  // { figId: [n, ...] }

    if (_opfsReady) {
      try {
        // v8.25 (review #49): list first, then open every file at once —
        // the files were opened one after another, and the first screen
        // waits for this.
        const found = [];
        for await (const [name, handle] of _opfsDir) {
          if (handle.kind !== 'file') continue;
          const parsed = parsePhotoName(name);
          if (parsed) found.push([parsed, handle]);
        }
        const files = await Promise.all(found.map(([, h]) => h.getFile().catch(() => null)));
        found.forEach(([parsed], i) => {
          const file = files[i];
          if (!file || !file.size) return;   // v8.14: an empty file must not hide a localStorage copy
          photoURLs[parsed.id + '-' + parsed.n] = URL.createObjectURL(file);
          (buckets[parsed.id] = buckets[parsed.id] || []).push(parsed.n);
        });
      } catch(e) { console.error('OPFS loadAll error:', e); }
    }

    // v8.24 (review #45): IndexedDB Blob fallback photos.
    try {
      for (const k of await blobKeys('photo:')) {
        const m = k.slice('photo:'.length).match(/^(.+)-(\d+)$/);
        if (!m) continue;
        const id = m[1], n = parseInt(m[2], 10);
        const cacheKey = id + '-' + n;
        if (photoURLs[cacheKey]) continue;   // OPFS already owns this slot
        const blob = await blobGet(k);
        if (!blob || !blob.size) continue;
        photoURLs[cacheKey] = URL.createObjectURL(blob);
        (buckets[id] = buckets[id] || []).push(n);
      }
    } catch {}

    // Load localStorage fallback photos — guard against overwriting OPFS blob URLs.
    // v8.24 (review #45): each one is MOVED into IndexedDB (the localStorage
    // copy is removed only after a confirmed write), freeing the quota the
    // sold log and journal need. One that can't move is used as before.
    try {
      const keys = Object.keys(localStorage).filter(k => /^motu-photo-.+-\d+$/.test(k));
      for (const k of keys) {
        const core = k.slice('motu-photo-'.length);
        const m = core.match(/^(.+)-(\d+)$/);
        if (!m) continue;
        const id = m[1], n = parseInt(m[2], 10);
        const cacheKey = id + '-' + n;
        if (photoURLs[cacheKey]) continue; // OPFS / IndexedDB already owns this slot
        const dataUrl = localStorage.getItem(k);
        if (!dataUrl) continue;
        let moved = false;
        try {
          const blob = dataUrlToBlob(dataUrl);
          if (blob.size && await blobPut(_idbPhotoKey(id, n), blob)) {
            localStorage.removeItem(k);
            photoURLs[cacheKey] = URL.createObjectURL(blob);
            moved = true;
          }
        } catch {}
        if (!moved) photoURLs[cacheKey] = dataUrl;
        (buckets[id] = buckets[id] || []).push(n);
      }
    } catch {}

    // Populate customPhotos from buckets, sorted by n
    Object.entries(buckets).forEach(([id, ns]) => {
      ns.sort((a, b) => a - b);
      S.customPhotos[id] = ns.map(n => ({n, label: _photoLabels[id]?.[n] || ''}));
    });
  },

  // One-time migration: rename photo-{figId}.jpg → photo-{figId}-0.jpg
  migrateToMulti: async () => {
    if (!_opfsReady) return 0;
    let migrated = 0;
    try {
      const toMigrate = [];
      for await (const [name, handle] of _opfsDir) {
        if (handle.kind !== 'file') continue;
        if (name.startsWith('photo-') && name.endsWith('.jpg')) {
          const core = name.slice(6, -4);
          // If core doesn't end with -digit, it's the old format
          if (!/-\d+$/.test(core)) toMigrate.push({name, id: core});
        }
      }
      for (const {name, id} of toMigrate) {
        try {
          const oldHandle = await _opfsDir.getFileHandle(name);
          const file = await oldHandle.getFile();
          const newHandle = await _opfsDir.getFileHandle(`photo-${id}-0.jpg`, {create: true});
          const writable = await newHandle.createWritable();
          await writable.write(await file.arrayBuffer());
          await writable.close();
          await _opfsDir.removeEntry(name);
          migrated++;
        } catch(e) { console.error('Migration failed for ' + name, e); }
      }
    } catch {}
    return migrated;
  },

  // Legacy migration: localStorage old single-photo format → OPFS multi-photo format
  migrateLegacyLS: async () => {
    if (!_opfsReady) return 0;
    let migrated = 0;
    try {
      // v7.75: self-regenerating phantom fixed (user report: the reconcile
      // scan's "copy · photo #0" entry returned on every app open). This
      // migration's filter — "motu-photo-* without trailing digits" — also
      // matched the RESERVED bookkeeping keys motu-photo-copy (the
      // photo→copy assignment map) and motu-photo-labels: it read the
      // map's JSON as if it were a photo data-URL, fetch()ed it (the
      // browser resolves it as a relative URL → 404 junk), wrote the junk
      // to photo-copy-0.jpg, and DELETED the map. Worse, pruning that
      // phantom calls setPhotoCopy(null) → savePhotoCopyMap(), which
      // rewrites motu-photo-copy and re-arms the migration for the next
      // boot: remove → resurrect, forever. Two guards now: the reserved
      // keys are excluded by name, and only values that actually look
      // like photo payloads (data:) are migrated — anything else is left
      // in place, never consumed or deleted.
      const RESERVED = new Set([PHOTO_COPY_KEY, PHOTO_LABELS_KEY]);
      // One-shot cleanup of artifacts this bug already minted: 'copy' and
      // 'labels' can never be real figure ids (verified against the
      // catalog), so these exact names can only exist as bug output.
      for (const junk of ['photo-copy-0.jpg', 'photo-labels-0.jpg']) {
        try { await _opfsDir.removeEntry(junk); } catch {}
      }
      // Old single-photo format: motu-photo-{figId}  (no trailing -digit)
      const keys = Object.keys(localStorage).filter(k =>
        k.startsWith('motu-photo-') && !/-\d+$/.test(k) && !RESERVED.has(k)
      );
      for (const k of keys) {
        const id = k.slice('motu-photo-'.length);
        const dataUrl = localStorage.getItem(k);
        // v7.75: only migrate values that ARE photos. The old format
        // stored data-URLs; a JSON map or any other string must be left
        // untouched — deleting it here is data loss.
        if (!dataUrl || !dataUrl.startsWith('data:')) continue;
        try {
          const blob = dataUrlToBlob(dataUrl);   // v7.87: no fetch()
          const fh = await _opfsDir.getFileHandle(`photo-${id}-0.jpg`, {create: true});
          const writable = await fh.createWritable();
          await writable.write(blob);
          await writable.close();
          photoURLs[id + '-0'] = URL.createObjectURL(blob);
          localStorage.removeItem(k);
          migrated++;
        } catch(e) { console.error('LS migration failed for ' + id, e); }
      }
    } catch {}
    return migrated;
  },

  // Export all photos for a figure as [{label, dataUrl}, ...] (for JSON backup)
  exportAllAsDataURLs: async id => {
    const arr = S.customPhotos[id] || [];
    const result = [];
    for (const {n, label} of arr) {
      const key = id + '-' + n;
      try {
        // v7.87: read the bytes directly rather than fetch(objectURL). This
        // is the photos-inside-a-JSON-backup path — it produced silently
        // photo-less "complete" backups for as long as connect-src lacked
        // blob:. It no longer depends on photoURLs being populated either.
        const url = photoURLs[key];
        let dataUrl;
        if (url && url.startsWith('data:')) dataUrl = url;
        else {
          const blob = await readPhotoBlob(id, n);
          if (!blob) continue;
          dataUrl = await new Promise((r, rj) => {
            const fr = new FileReader();
            fr.onload = () => r(fr.result);
            fr.onerror = rj;
            fr.readAsDataURL(blob);
          });
        }
        result.push({n, label: label || '', dataUrl});   // v8.24: n, so a restore can remap photo→copy links
      } catch {}
    }
    return result;
  },

  // Get all photos for a figure as raw blobs (for ZIP packaging).
  // Returns [{n, label, blob}, ...]
  getAllAsBlobs: async id => {
    const arr = S.customPhotos[id] || [];
    const result = [];
    for (const {n, label} of arr) {
      // v7.87: direct read, no fetch() and therefore no connect-src
      // dependency. This is the call every photo export funnels through.
      const blob = await readPhotoBlob(id, n);
      if (blob) result.push({n, label: label || '', blob});
    }
    return result;
  },

  // Import photos for a figure from backup
  // v8.24 (review #21/#50): a photo whose bytes this figure already has is
  // not added again (restoring the same backup twice, or merging into the
  // phone it came from, used to double every photo until the 8-photo cap
  // dropped the rest). Returns { count, nMap }: nMap maps the backup's slot
  // number (its `n`; array position for older backups) to the slot it now
  // occupies here, so photo→copy links can be rewritten.
  // v8.94 FIX: a backup from before v8.85 has the pack's pictures among your photos.
  // One this figure already shows as its pack's picture isn't added as yours again,
  // unless you labelled it or it belongs to a copy (`links`). nMap: null, no photo here.
  importPhotos: async (id, photos, links = {}) => {
    let count = 0, firstIsArt = false;
    const nMap = {};
    const hashOf = async blob => {
      try { const d = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()); return Array.from(new Uint8Array(d), b => b.toString(16).padStart(2, '0')).join(''); }
      catch { return null; }
    };
    const have = new Map();   // hash → n
    for (const { n } of (S.customPhotos[id] || [])) {
      const b = await readPhotoBlob(id, n);
      const h = b && await hashOf(b);
      if (h && !have.has(h)) have.set(h, n);
    }
    const art = photos.length ? await packArtBlob(id) : null, artHash = art && await hashOf(art);
    for (let i = 0; i < photos.length; i++) {
      const p = photos[i];
      const oldN = Number.isInteger(p && p.n) ? p.n : i;
      try {
        const blob = dataUrlToBlob(p.dataUrl);   // v7.87: no fetch()
        const h = await hashOf(blob);
        if (h && h === artHash && !p.label && links?.[oldN] == null) { nMap[oldN] = null; if (!i) firstIsArt = true; continue; }
        if (h && have.has(h)) { nMap[oldN] = have.get(h); continue; }
        const n = await photoStore.add(id, blob, p.label || '');
        if (n >= 0) { count++; nMap[oldN] = n; if (h) have.set(h, n); }
      } catch {}
    }
    return { count, nMap, firstIsArt };
  },
};

// § PACK-ART ── pictures that came with a line pack ─────────────────
// v8.85: they are the pack's catalog pictures, not photos you took. They used
// to be saved as your own: a camera badge on every figure, a place in every
// backup, and a newer pack could not replace them. One per figure, a Blob in
// IndexedDB under 'packart:<figId>'; data.js applyPacks() puts its URL in f.image.
const _artKey = id => 'packart:' + id;
const _artURLs = {};   // { figId: objectURL }
const packArtURL = id => _artURLs[id] || '';
const packArtBlob = id => (_artURLs[id] ? blobGet(_artKey(id)) : Promise.resolve(null));
async function loadPackArt() {
  try {
    await Promise.all((await blobKeys('packart:')).map(async k => {
      const b = await blobGet(k);
      if (b?.size) _artURLs[k.slice('packart:'.length)] = URL.createObjectURL(b);
    }));
  } catch {}
}
async function dropPackArt(id) {
  if (!_artURLs[id]) return;
  URL.revokeObjectURL(_artURLs[id]);
  delete _artURLs[id];
  try { await blobDelete(_artKey(id)); } catch {}
}
// Saves a figure's pack picture. A copy of it among your own photos (from a pack
// added before v8.85) goes, unless you gave it a label or tied it to a copy.
// v8.87: a pack's own header art is kept here too, under 'line:<lineId>' (the wide
// picture on the Lines screen) and 'badge:<lineId>' (the square shown when line art is off).
const imageType = b => b?.[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b?.[0] === 0x89 && b[1] === 0x50 ? 'image/png'
  : b?.[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45 ? 'image/webp' : '';   // RIFF….WE(BP)
async function setPackArt(id, bytes, label = '', tidy = true) {
  const blob = new Blob([bytes], { type: imageType(bytes) || 'image/jpeg' });
  if (!(await blobPut(_artKey(id), blob))) return false;
  if (_artURLs[id]) URL.revokeObjectURL(_artURLs[id]);
  _artURLs[id] = URL.createObjectURL(blob);
  const mine = S.customPhotos[id] || [], shown = S.defaultPhoto?.[id] ?? mine[0]?.n;
  for (const p of tidy ? [...mine] : []) {   // v8.94: only for a pack from before v8.85; the same picture among your photos is yours otherwise
    if ((p.label && p.label !== label) || photoCopyOf(id, p.n) != null) continue;
    const b = await readPhotoBlob(id, p.n);
    if (!b || b.size !== bytes.length) continue;
    const a = new Uint8Array(await b.arrayBuffer());
    if (!a.every((x, i) => x === bytes[i])) continue;
    await photoStore.remove(id, p.n);
    if (shown === p.n) {
      if (S.customPhotos[id]) S.defaultPhoto[id] = -1; else delete S.defaultPhoto[id];
      store.set('motu-default-photo', S.defaultPhoto);
    }
  }
  return true;
}

// § PHOTO-HANDLERS ── handlePhoto, removePhoto, openPhotoViewer, setDefaultPhoto, compressPhoto ──
async function compressPhoto(file) {
  const objUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = objUrl;
    });
    const MAX = 800;
    const scale = Math.min(1, MAX / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.75));
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}
window.handlePhoto = (input, figId) => {
  const file = input.files?.[0]; if (!file) return;
  if (file.size > 20000000) { toast('✗ Image too large (max 20MB)'); return; }
  const existing = S.customPhotos[figId] || [];
  if (existing.length >= MAX_PHOTOS) { toast(`✗ Photo limit reached (${MAX_PHOTOS}) — remove one to add another`); input.value = ''; return; }
  compressPhoto(file).then(async blob => {
    if (!blob) { toast('✗ Could not process image'); return; }
    const n = await photoStore.add(figId, blob, '');
    if (n < 0) { toast('✗ Couldn’t save the photo — storage may be full'); return; }
    S.imgErrors[figId] = false;
    input.value = '';
    haptic && haptic();
    renderDetail();
  }).catch(() => { toast('✗ Could not read image file'); input.value = ''; });
};

window.removePhoto = async (id, n) => {
  // v8.03: no confirm — the bytes are read first and an Undo toast can put
  // the photo back (same slot, position, label, copy and default setting).
  // A photo whose bytes can't be read is already lost, so it just goes.
  n = Number(n);
  const arr = S.customPhotos[id] || [];
  const idx = arr.findIndex(p => p.n === n);
  let blob = null;
  try {
    const live = await readPhotoBlob(id, n);
    // Copy the bytes into memory: an OPFS File is only a handle onto the file
    // on disk, and becomes unreadable once remove() deletes it.
    if (live && live.size > 0) blob = new Blob([await live.arrayBuffer()], { type: live.type || 'image/jpeg' });
  } catch {}
  const snap = (blob && blob.size > 0) ? {
    n, idx, blob,
    label: arr[idx]?.label || '',
    copyId: photoCopyOf(id, n) ?? null,
    wasDefault: S.defaultPhoto?.[id] === n,
  } : null;
  await photoStore.remove(id, n);
  haptic && haptic();
  renderDetail();
  if (!snap) { toast('✓ Photo removed'); return; }
  window.toastAction?.('✓ Photo removed', 'Undo', async () => {
    const back = await photoStore.restore(id, snap);
    if (back < 0) { toast('✗ Couldn’t restore the photo'); return; }
    if (snap.wasDefault) {
      S.defaultPhoto[id] = back;
      store.set('motu-default-photo', S.defaultPhoto);
    }
    toast('↩ Photo restored');
    renderDetail();
  });
};

window.handleCopyPhoto = (input, figId, copyId) => {
  // v7.28: same bug class as the copyId fix in data.js (v7.27) — this
  // copyId comes straight from a dataset read (always a string) but is
  // compared elsewhere (getForCopy, below) against cp.id (always a
  // number). Coerce here so nothing string-typed ever gets INTO storage
  // in the first place. Preserve null/undefined/'' as null (shared photo,
  // not assigned to a specific copy) rather than coercing those to NaN.
  copyId = (copyId == null || copyId === '') ? null : Number(copyId);
  const file = input.files?.[0]; if (!file) return;
  if (file.size > 20000000) { toast('✗ Image too large (max 20MB)'); return; }
  const existing = S.customPhotos[figId] || [];
  if (existing.length >= MAX_PHOTOS) { toast(`✗ Photo limit reached (${MAX_PHOTOS}) — remove one to add another`); input.value = ''; return; }
  compressPhoto(file).then(async blob => {
    if (!blob) { toast('✗ Could not process image'); return; }
    const n = await photoStore.add(figId, blob, '', copyId);
    if (n < 0) { toast('✗ Couldn’t save the photo — storage may be full'); return; }
    S.imgErrors[figId] = false;
    input.value = '';
    haptic && haptic();
    patchDetailStatus();
    renderDetail();
  }).catch(() => { toast('✗ Could not read image file'); input.value = ''; });
};

// Unlink a photo from its copy (makes it shared / visible from any copy view).
window.unlinkCopyPhoto = (figId, n) => {
  setPhotoCopy(figId, n, null);
  haptic && haptic();
  patchDetailStatus();
};

// Open a copy photo in the full-screen viewer (reuses existing photoViewer state).
window.openCopyPhoto = (figId, n) => {
  // Find the index in the full carousel for the viewer
  const all = photoStore.getAll(figId);
  const idx = all.findIndex(p => p.n === n);
  if (idx < 0) return;
  // photos[] is required — renderPhotoViewer + photoViewerNav both read from it.
  S.photoViewer = { figId, idx, photos: all };
  pushNav();
  renderDetail();
};

window.clearPhoto = async id => {
  if (!await appConfirm('Remove all photos for this figure?', {danger: true, ok: 'Remove all'})) return;
  await photoStore.delAll(id);
  renderDetail();
};

window.setPhotoLabel = async (id, n, label) => {
  await photoStore.setLabel(id, n, label.trim());
  renderDetail();
};

window.setDefaultPhoto = (id, n) => {
  if (S.defaultPhoto[id] === n) {
    delete S.defaultPhoto[id];
  } else {
    S.defaultPhoto[id] = n;
  }
  store.set('motu-default-photo', S.defaultPhoto);
  haptic && haptic();
  // Preserve carousel scroll position across re-render
  const carousel = document.getElementById('photoCarousel');
  const scrollPos = carousel ? carousel.scrollLeft : 0;
  renderDetail();
  const newCarousel = document.getElementById('photoCarousel');
  if (newCarousel && scrollPos) {
    newCarousel.scrollLeft = scrollPos;
  }
};

// Full-screen photo viewer
window.openPhotoViewer = (id, startN) => {
  const photos = photoStore.getAll(id);
  if (!photos.length) return;
  const startIdx = Math.max(0, photos.findIndex(p => p.n === startN));
  S.photoViewer = { figId: id, photos, idx: startIdx };
  S._heroScroll = document.getElementById('photoCarousel')?.scrollLeft ?? null;   // v7.98
  pushNav();
  haptic && haptic();
  render();
  requestAnimationFrame(initPhotoViewerZoom);
};

// Opens viewer for any slide by carousel index — works for both user photos and stock image.
window.openSlideViewer = (figId, slideIdx) => {
  const fig = figById(figId);
  if (!fig) return;
  const userPhotos = photoStore.getAll(figId);
  const stockImg = (fig.image && !S.imgErrors[fig.image]) ? fig.image : null;  // v7.81: URL-keyed
  const slides = [...userPhotos.map(p => ({...p, stock: false}))];
  if (stockImg) slides.push({n: -1, url: stockImg, label: 'Catalog photo', stock: true});
  if (!slides.length) return;
  const idx = Math.max(0, Math.min(slideIdx, slides.length - 1));
  S.photoViewer = { figId, photos: slides, idx };
  S._heroScroll = document.getElementById('photoCarousel')?.scrollLeft ?? null;   // v7.98
  pushNav();
  haptic && haptic();
  render();
  requestAnimationFrame(initPhotoViewerZoom);
};
window.closePhotoViewer = () => { history.back(); };
window.photoViewerNav = dir => {
  if (!S.photoViewer) return;
  const len = S.photoViewer.photos.length;
  S.photoViewer.idx = (S.photoViewer.idx + dir + len) % len;
  render();
  requestAnimationFrame(initPhotoViewerZoom);
};

// Pinch-to-zoom and pan for photo viewer image.
// Uses CSS transform on the img-wrap element.
function initPhotoViewerZoom() {
  const wrap = document.querySelector('.photo-viewer-img-wrap');
  const img  = wrap?.querySelector('img');
  if (!wrap || !img) return;
  // v7.98: render() already calls this, and the open/nav helpers call it again
  // via rAF — two sets of listeners on the SAME wrap. Since v7.95 a single tap
  // therefore fired history.back() twice (viewer AND detail screen closed) and
  // a swipe fired photoViewerNav twice (skipping a photo). Wire each wrap once.
  if (wrap._zoomInit) return;
  wrap._zoomInit = true;

  let scale = 1, tx = 0, ty = 0;
  let startDist = 0, startScale = 1;
  let startTx = 0, startTy = 0;
  let lastTap = 0;
  let panStart = null;

  const apply = () => {
    img.style.transform = `scale(${scale}) translate(${tx/scale}px,${ty/scale}px)`;
    img.style.transformOrigin = 'center center';
    img.style.cursor = scale > 1 ? 'grab' : 'default';
  };

  const clamp = () => {
    if (scale <= 1) { tx = 0; ty = 0; return; }
    const maxX = (img.offsetWidth  * (scale - 1)) / 2;
    const maxY = (img.offsetHeight * (scale - 1)) / 2;
    tx = Math.max(-maxX, Math.min(maxX, tx));
    ty = Math.max(-maxY, Math.min(maxY, ty));
  };

  // Double-tap to zoom/reset
  // v7.95: single tap closes the viewer (standard photo-viewer behaviour);
  // double tap still toggles zoom. A single tap therefore waits 300ms to be
  // sure it isn't the first half of a double tap. Any pinch, pan or swipe
  // marks the gesture as "moved" so its trailing click can't close the viewer.
  let tapTimer = null, moved = false, tapStart = null;
  wrap.addEventListener('touchstart', e => {
    moved = e.touches.length > 1;
    tapStart = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });
  wrap.addEventListener('touchmove', e => {
    if (e.touches.length > 1) { moved = true; return; }
    if (tapStart && e.touches.length === 1 &&
        Math.hypot(e.touches[0].clientX - tapStart.x, e.touches[0].clientY - tapStart.y) > 10) moved = true;
  }, { passive: true });
  img.addEventListener('click', e => {
    const now = Date.now();
    if (now - lastTap < 300) {
      clearTimeout(tapTimer); tapTimer = null;
      scale = scale > 1 ? 1 : 2.5; tx = 0; ty = 0;
      img.style.transition = 'transform 0.25s ease';
      apply();
      setTimeout(() => img.style.transition = '', 260);
      lastTap = 0;          // a third tap starts fresh, not another double
      return;
    }
    lastTap = now;
    if (moved) { moved = false; return; }
    if (scale > 1) return;   // v7.98: a stray tap while zoomed no longer exits and loses the zoom
    tapTimer = setTimeout(() => { tapTimer = null; window.closePhotoViewer?.(); }, 300);
  });

  // Pinch
  // v6.27: track single-touch start so swipe-left/right (when not zoomed)
  // navigates between photos. Mirrors the chevron buttons on desktop.
  let _swipeStart = null;
  wrap.addEventListener('touchstart', e => {
    if (e.touches.length === 2) {
      startDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      startScale = scale; startTx = tx; startTy = ty;
      _swipeStart = null;
    } else if (e.touches.length === 1 && scale > 1) {
      panStart = {x: e.touches[0].clientX - tx, y: e.touches[0].clientY - ty};
      _swipeStart = null;
    } else if (e.touches.length === 1) {
      _swipeStart = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
    }
  }, {passive: true});

  wrap.addEventListener('touchmove', e => {
    if (e.touches.length === 2) {
      const dist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      scale = Math.max(1, Math.min(5, startScale * (dist / startDist)));
      clamp(); apply();
      e.preventDefault();
    } else if (e.touches.length === 1 && panStart && scale > 1) {
      tx = e.touches[0].clientX - panStart.x;
      ty = e.touches[0].clientY - panStart.y;
      clamp(); apply();
      e.preventDefault();
    }
  }, {passive: false});

  wrap.addEventListener('touchend', e => {
    if (e.touches.length < 2 && scale < 1.05) { scale = 1; tx = 0; ty = 0; apply(); }
    panStart = null;
    // v6.27: detect a swipe — only when not zoomed, the gesture was fast,
    // mostly horizontal, and crossed a sane threshold. Navigates to prev/next.
    if (_swipeStart && scale === 1 && e.changedTouches.length) {
      const dx = e.changedTouches[0].clientX - _swipeStart.x;
      const dy = e.changedTouches[0].clientY - _swipeStart.y;
      const dt = Date.now() - _swipeStart.t;
      if (dt < 500 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        if (typeof window.photoViewerNav === 'function') {
          window.photoViewerNav(dx > 0 ? -1 : 1);
        }
      }
    }
    _swipeStart = null;
  }, {passive: true});
}

window.handleCSV = input => {
  const file = input.files?.[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    const overwrite = !!S.importOverwrite;   // v7.99: state, not DOM class
    const result = doImport(ev.target.result, overwrite);
    const body = document.querySelector('.sheet-body');
    if (body) {
      body.innerHTML = `<div style="text-align:center;padding:20px 0">
        <div style="font-size:48px;margin-bottom:12px">${result.matched>0?'✅':'🤷'}</div>
        <div class="font-display" style="font-size:22px;color:var(--gold);margin-bottom:4px">${result.matched} imported</div>
        ${result.skipped>0 ? `<div class="text-sm text-dim" style="margin-bottom:8px">${result.skipped} already in your collection, left alone</div>` : ''}
        ${result.odd>0 ? `<div class="text-sm" style="margin-bottom:8px">${result.odd} price${result.odd===1?'':'s'} or date${result.odd===1?'':'s'} couldn’t be read and ${result.odd===1?'was':'were'} left out</div>` : ''}
        ${result.unmatched.length>0 ? `<details style="text-align:left;margin-top:16px">
          <summary class="text-sm text-dim" style="cursor:pointer;padding:8px 0">${result.unmatched.length} not found in app</summary>
          <div style="margin-top:8px;max-height:160px;overflow-y:auto;font-size:12px;color:var(--t3);line-height:2">${result.unmatched.map(u=>'<div>'+esc(u)+'</div>').join('')}</div>
        </details>` : ''}
      </div>`;
    }
  };
  reader.readAsText(file);
};

// Drop zone support
document.addEventListener('dragover', e => {
  const dz = document.getElementById('dropZone');
  if (!dz) return;  // Don't interfere with unrelated drag operations
  e.preventDefault();
  dz.classList.add('dragover');
});
document.addEventListener('dragleave', () => {
  const dz = document.getElementById('dropZone');
  if (dz) dz.classList.remove('dragover');
});
document.addEventListener('drop', e => {
  const dz = document.getElementById('dropZone');
  if (!dz) return;
  e.preventDefault();
  dz.classList.remove('dragover');
  const file = e.dataTransfer.files[0];
  if (!file) return;
  if (file.name.endsWith('.json')) {
    importJSON(file);
  } else {
    const r = new FileReader();
    r.onload = ev => {
      const overwrite = !!S.importOverwrite;   // v7.99: state, not DOM class
      const result = doImport(ev.target.result, overwrite);
      const body = document.querySelector('.sheet-body');
      if (body) {
        body.innerHTML = `<div style="text-align:center;padding:20px 0">
          <div style="font-size:48px;margin-bottom:12px">${result.matched>0?'✅':'🤷'}</div>
          <div class="font-display" style="font-size:22px;color:var(--gold);margin-bottom:4px">${result.matched} imported</div>
        </div>`;
      }
    };
    r.readAsText(file);
  }
});

// ── v6.86: Barcode camera scanner ───────────────────────────────
// Android-only by design: uses the native BarcodeDetector API (no library).
// On a successful decode we just feed the digits into the existing search via
// onSearch — the app already matches figure.upc, so a scan jumps to the figure.
// The whole thing is a self-contained DOM overlay with its own teardown; it
// never touches app render state, so it's safe to open from anywhere.
let _scanStream = null;
let _scanRAF = null;

function _teardownScanner() {
  if (_scanRAF) { cancelAnimationFrame(_scanRAF); _scanRAF = null; }
  if (_scanStream) {
    try { _scanStream.getTracks().forEach(t => t.stop()); } catch {}
    _scanStream = null;
  }
  const ov = document.getElementById('barcodeScanner');
  if (ov) ov.remove();
}

window.openBarcodeScanner = async () => {
  // 1. Feature support. BarcodeDetector is Chromium/Android; absent on iOS
  //    Safari and older browsers. Fail with a clear message, not a crash.
  if (!('BarcodeDetector' in window)) {
    window.toast && window.toast('Barcode scanning needs Chrome on Android', { large: true });
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    window.toast && window.toast('Camera not available on this device');
    return;
  }

  // 2. Which formats. UPC-A/E + EAN-13/8 cover retail toy packaging.
  let detector;
  try {
    const supported = await window.BarcodeDetector.getSupportedFormats();
    const want = ['upc_a', 'upc_e', 'ean_13', 'ean_8'].filter(f => supported.includes(f));
    detector = new window.BarcodeDetector({ formats: want.length ? want : undefined });
  } catch {
    detector = new window.BarcodeDetector();
  }

  // 3. Build the overlay UI.
  const ov = document.createElement('div');
  ov.id = 'barcodeScanner';
  ov.className = 'barcode-scanner';
  ov.innerHTML = `
    <video class="barcode-video" playsinline muted></video>
    <div class="barcode-frame"><div class="barcode-laser"></div></div>
    <div class="barcode-hint">Point at a barcode</div>
    <button class="barcode-close" aria-label="Close scanner">${icon(ICO.x, 26)}</button>`;
  document.body.appendChild(ov);
  const video = ov.querySelector('.barcode-video');
  const hint = ov.querySelector('.barcode-hint');
  ov.querySelector('.barcode-close').onclick = _teardownScanner;

  // 4. Camera. Prefer the rear camera; getUserMedia rejects on denied perms.
  try {
    _scanStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } }, audio: false,
    });
  } catch (err) {
    _teardownScanner();
    const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
    // v7.60: actionable recovery text — a browser visitor on the new
    // origin has no camera grant yet, and one mis-tap on "Block" leaves
    // them stuck with no hint (user-reported "permission denied").
    window.toast && window.toast(denied
      ? '⚠ Camera blocked. To allow: tap the lock icon (or ⋮) in the address bar → Permissions → Camera → Allow, then try again.'
      : 'Could not start camera', { large: true });
    return;
  }
  video.srcObject = _scanStream;
  try { await video.play(); } catch {}

  // 5. Scan loop. Throttle to ~every 250ms so we don't pin the CPU. On a hit,
  //    tear down immediately and route the digits to search.
  let last = 0;
  let done = false;
  const tick = async (ts) => {
    if (done) return;
    if (ts - last > 250 && video.readyState >= 2) {
      last = ts;
      try {
        const codes = await detector.detect(video);
        if (codes && codes.length) {
          const raw = (codes[0].rawValue || '').replace(/[^0-9]/g, '');
          if (raw.length >= 6) {
            done = true;
            if (window.haptic) window.haptic();
            _teardownScanner();
            // v7.42: ownership verdict at the shelf. The whole reason a
            // collector scans in a store is "do I already have this?" —
            // the #1 duplicate-purchase pain every competing tracker's
            // marketing leads with. Match the scanned digits against
            // figure.upc (leading zeros stripped on both sides: UPC-A is
            // EAN-13 with a leading 0, and scanners report either) and
            // say the verdict out loud instead of just echoing digits.
            const norm = s => String(s || '').replace(/[^0-9]/g, '').replace(/^0+/, '');
            const scanned = norm(raw);
            const hit = scanned ? S.figs.find(f => f.upc && norm(f.upc) === scanned) : null;
            // v7.57: VERIFY mode — set by the shared want-list view's
            // "Scan to verify" button (S._scanVerifyIds = Set of the
            // shared list's figure ids). The person holding the phone is
            // often buying FOR a collector and can't tell an Origins
            // He-Man from a Masterverse one; the verdict does it for
            // them. One-shot: cleared after each scan, the sheet's
            // button re-arms it. In verify mode we do NOT run onSearch —
            // the person stays on the shared list.
            if (S._scanVerifyIds) {
              const ids = S._scanVerifyIds;
              S._scanVerifyIds = null;
              if (hit && ids.has(hit.id)) {
                window.toast && window.toast(`✓ ON THE LIST — ${hit.name}`, { large: true });
              } else if (hit) {
                window.toast && window.toast(`✗ NOT on the list — this is "${hit.name}" (${hit.line})`, { large: true });
              } else {
                window.toast && window.toast(`✗ No match for ${raw} — can't verify this one by barcode`, { large: true });
              }
              return;
            }
            window.onSearch && window.onSearch(raw);
            if (hit) {
              const c = S.coll[hit.id];
              const st = c?.status;
              const copies = c?.copies?.length || 0;
              if (st === 'owned' || st === 'for-sale') {
                window.toast && window.toast(`⚠ ALREADY IN YOUR COLLECTION — ${hit.name}${copies > 1 ? ` (${copies} copies)` : ''}`, { large: true });
              } else if (st === 'wishlist') {
                window.toast && window.toast(`🎯 On your want list — ${hit.name}`, { large: true });
              } else if (st === 'ordered') {
                window.toast && window.toast(`📦 Already ordered — ${hit.name}`, { large: true });
              } else {
                window.toast && window.toast(`Found: ${hit.name} — not in your collection`);
              }
            } else {
              // No UPC match: onSearch already filtered; the empty-state
              // explains a miss, the toast just confirms the read worked.
              window.toast && window.toast('Scanned ' + raw + ' — no UPC match');
            }
            return;
          }
        }
      } catch { /* transient detect errors are fine; keep scanning */ }
    }
    _scanRAF = requestAnimationFrame(tick);
  };
  _scanRAF = requestAnimationFrame(tick);

  // Safety: if the user navigates back (hardware back), tear down.
  window.addEventListener('popstate', _teardownScanner, { once: true });
};

// ── Exports ─────────────────────────────────────────────────
export {
  MAX_PHOTOS, PHOTO_LABELS_KEY, PHOTO_COPY_KEY, photoURLs, photoStore, _opfsReady, initOPFS, loadPhotoLabels, savePhotoLabels, loadPhotoCopyMap, savePhotoCopyMap, photoCopyOf, setPhotoCopy, getPhotoCopyMap, replacePhotoCopyMap, mergePhotoCopyMap, compressPhoto, initPhotoViewerZoom,
  loadPackArt, packArtURL, packArtBlob, setPackArt, dropPackArt, imageType,
};

// v7.73: maintenance bridges (delegate-handlers call window.*)
window.reconcilePhotoIndex = () => photoStore.reconcileIndex();
window.pruneDeadPhotos = rows => photoStore.pruneDeadPhotos(rows);
