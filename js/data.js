// ── Lazy shims for window-only handlers (resolve at call time) ──
const closeSheet = (...a) => window.closeSheet?.(...a);
const exportPhotosZip = (...a) => window.exportPhotosZip?.(...a);
const exportSettings = (...a) => window.exportSettings?.(...a);
const openSheet = (...a) => window.openSheet?.(...a);

// ════════════════════════════════════════════════════════════════════
// MOTU Vault — data.js
// ────────────────────────────────────────────────────────────────────
// figures.json fetch + CSV parser, schema migrations, collection ops
// (status/copies/overrides/hidden), the derived-stats cache keyed on
// S._collVersion, and CSV/JSON/ZIP import-export.
// ────────────────────────────────────────────────────────────────────
// patchFigRow + updateNavBadge live in render.js (DOM-touching) but
// setStatus calls them via window.* to break the data→render cycle.
// ════════════════════════════════════════════════════════════════════

// v7.51: getCachedAskingPrice was used by buildInsuranceReport (v6.69)
// but NEVER imported — a bare-identifier ReferenceError that made the
// report throw on its first market-value lookup every time. Silent until
// v7.50's try/catch surfaced it in the user's error toast. pricing.js
// imports only state.js + idb-store.js, so no import cycle.
import { getCachedAskingPrice } from './pricing.js';
import {
  S, store, ICO, icon, IMG, figPicURL, FIGS_URL, LOADOUTS_URL, AF411_PATHS_URL, AF411_PATHS_CACHE_KEY, KIDS_CORE_KEY,
  CUSTOM_FIGS_KEY, PACKS_KEY, CACHE_KEY, LOADOUTS_CACHE_KEY, CACHE_TTL,
  LINES, FACTIONS, CONDITIONS, FILTERS, ORIGIN_LINES, ORIGIN_COUNTRIES, ACCESSORIES, OPTIONAL_ACCESSORIES,
  STATUSES, STATUS_LABEL, STATUS_COLOR, STATUS_HEX,
  THEMES, SUBLINES, SERIES_MAP, COND_MAP, GROUP_MAP,
  ln, normalize, esc, jsArg, isSelecting, _clone, priceNum,
  SEALED_CONDITIONS, savedLineOrder,
} from './state.js';
import { bigGet, bigSet, idbAvailable, bigPatch, readFresh, onRemoteWrite, journalWrite, journalClearOwn } from './idb-store.js';
import {
  MAX_PHOTOS, PHOTO_LABELS_KEY, PHOTO_COPY_KEY,
  photoStore, photoURLs, photoCopyOf, setPhotoCopy,
  packArtURL, packArtBlob, setPackArt, dropPackArt, imageType,
  loadPhotoLabels, savePhotoLabels, loadPhotoCopyMap, savePhotoCopyMap,
  getPhotoCopyMap, replacePhotoCopyMap, mergePhotoCopyMap,
} from './photos.js';
import { render, renderBackground, toast, haptic, appConfirm, patchFigRow, patchDetailStatus, triggerPulse, toastUndo } from './render.js';
import { checkCompletion, readCelebrated } from './eggs.js';

// v6.40: merge custom subline arrays into SUBLINES without clobbering existing
// entries. Object.assign would replace a whole line's array (e.g. 'origins')
// if customSublines defines any entries for it — this appends instead, deduped by key.
// v7.41: made this a true sync instead of append-only. Previously, if
// loadouts.json was fixed while a tab was already open, entries merged
// during an earlier load persisted in memory — an emptier customSublines
// has nothing to iterate, so it could never undo a prior merge; only a
// full reload cleared it (confirmed cause of "I fixed the file but the
// dupes are still showing"). Now every merged entry carries a _custom
// marker, and each merge first strips previously-merged entries before
// appending the current set — the in-memory state always mirrors the
// latest JSON. Hardcoded SUBLINES entries never carry _custom, so they
// are never touched.
function _mergeCustomSublines(target, custom) {
  // Strip everything a previous merge added (marked _custom), on every
  // line — not just lines present in the new payload, so an entry removed
  // from the JSON disappears here too.
  for (const lineId of Object.keys(target)) {
    if (target[lineId].some(e => e._custom)) {
      target[lineId] = target[lineId].filter(e => !e._custom);
    }
  }
  for (const [lineId, entries] of Object.entries(custom)) {
    if (!Array.isArray(entries)) continue;
    if (!target[lineId]) { target[lineId] = []; }
    for (const entry of entries) {
      if (!target[lineId].some(e => e.key === entry.key)) {
        target[lineId].push({ ...entry, _custom: true });
      }
    }
  }
}
const mergeCustomSublines = _mergeCustomSublines;

// ─── v7.79: Community Line Packs ────────────────────────────────────
// User-importable JSON packs that add whole lines (line + sublines +
// figures) to the catalog. Stored in IDB under PACKS_KEY (hydrated at
// boot in app.js), shaped { [packId]: pack }. Distribution is a plain
// file (Discord) — no backend, deliberately (see free-forever decision).
//
// INVARIANTS (same physics as everything else here):
//  • Line id is ALWAYS 'pack-' + packId; figure ids ALWAYS
//    'pack-' + packId + '-…'. Enforced on import regardless of what the
//    file declares — collision-proof against figures.json, manual-*,
//    custom-*, kids-core, and every other pack.
//  • Figure ids are load-bearing (collection/copies/photos key on them).
//    Re-importing a newer pack version replaces the stored pack but the
//    per-figure ids come from the file, so authors bump `version` and
//    keep figure ids stable; the merge is replace-in-place, never
//    delete-and-recreate.
//  • applyPacks() is clear-then-merge (the v7.41 subline lesson): pack
//    rows/lines/sublines are stripped by their marker and re-added, so
//    a removed pack disappears without a reload and stale cached rows
//    (CACHE_KEY bakes merged figs) self-heal on the next boot.
const PACK_FORMAT = 'motu-line-pack-v1';
const _PACK_ID_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
const _PACK_RESERVED = new Set(['__proto__', 'constructor', 'prototype']);

function getPacks() {
  const p = bigGet(PACKS_KEY);
  return (p && typeof p === 'object' && !Array.isArray(p)) ? p : {};
}

const _packSlug = (s, max = 60) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '');
// v8.94 FIX: an id that already names its pack stays as it is. It was cut to 60
// characters every time the pack was read, so a figure with a long name got another
// id when a backup was restored, and what you own of it no longer belonged to it.
function _packId(s, lineId) {
  const v = _packSlug(s, 120);
  return !v || v.startsWith(lineId + '-') ? v : lineId + '-' + v.slice(0, 60).replace(/-+$/, '');   // v8.98: a dash left at the cut was dropped at the next reading
}

// Validate + sanitize a raw pack object into the stored shape.
// Returns null when the pack is unusable. Only known fields are copied
// (a crafted file can't smuggle arbitrary keys), ids are re-namespaced,
// and numeric fields are coerced (the v5.05 lesson: strict-equality
// year grouping breaks on strings).
// v8.23 (review #8/#36): everything a file brings in is coerced before it
// reaches S.coll / storage. Entries keep every primitive field (so no real
// data is dropped) but only `copies` and copy `accessories` may nest; status
// must be a known value; copy ids are positive unique integers; year/retail
// are numbers. Render sinks escape as well — this keeps stored data sane.
const VALID_STATUS = new Set(['owned', 'wishlist', 'ordered', 'for-sale']);
const _RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const _strArr = v => Array.isArray(v) ? v.filter(x => typeof x === 'string').map(x => x.slice(0, 200)).slice(0, 300) : undefined;
function _cleanPrims(src, nested = {}) {
  const out = {};
  if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
  for (const [k, v] of Object.entries(src)) {
    if (_RESERVED_KEYS.has(k)) continue;
    if (typeof v === 'string') out[k] = v.slice(0, 4000);
    else if (typeof v === 'number') { if (Number.isFinite(v)) out[k] = v; }
    else if (typeof v === 'boolean') out[k] = v;
    else if (nested[k]) { const r = nested[k](v); if (r !== undefined) out[k] = r; }
  }
  return out;
}
function _numOrDrop(o, k) {
  if (o[k] == null || o[k] === '') { delete o[k]; return; }
  const n = Number(o[k]);
  if (Number.isFinite(n)) o[k] = n; else delete o[k];
}
function sanitizeEntry(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
  const out = _cleanPrims(e, { copies: v => Array.isArray(v) ? v : undefined });
  if (out.status !== undefined && !VALID_STATUS.has(out.status)) delete out.status;
  if (out.copies) {
    const seen = new Set();
    let next = 1;
    out.copies = out.copies.slice(0, 500).map(cp => {
      if (!cp || typeof cp !== 'object' || Array.isArray(cp)) return null;
      const c = _cleanPrims(cp, { accessories: _strArr });
      let id = Math.floor(Number(cp.id));
      if (!(id > 0 && id < 1e6) || seen.has(id)) { while (seen.has(next)) next++; id = next; }
      seen.add(id);
      c.id = id;
      return c;
    }).filter(Boolean);
  }
  return out;
}
function sanitizeFigFields(f) {
  const out = _cleanPrims(f);
  _numOrDrop(out, 'year');
  _numOrDrop(out, 'retail');
  return out;
}

const PACK_IMG_RE = /^https:\/\/raw\.githubusercontent\.com\/[^?#\s]+\.(?:jpe?g|png|webp)$/i;   // v8.27 (#25)
function sanitizePack(raw) {
  if (!raw || typeof raw !== 'object' || raw.format !== PACK_FORMAT) return null;
  const packId = _packSlug(raw.packId);
  if (!_PACK_ID_RE.test(packId) || _PACK_RESERVED.has(packId)) return null;
  if (!Array.isArray(raw.figures) || !raw.figures.length || raw.figures.length > 2000) return null;
  const lineId = 'pack-' + packId;
  const name = String(raw.name || (raw.line && raw.line.name) || packId).slice(0, 60);
  const ln0 = (raw.line && typeof raw.line === 'object') ? raw.line : {};
  const line = {
    id: lineId, name: String(ln0.name || name).slice(0, 60),
    yr: String(ln0.yr || '').slice(0, 20), mfr: String(ln0.mfr || '').slice(0, 40),
    sc: String(ln0.sc || '').slice(0, 20),
  };
  const sublines = [];
  const seenKeys = new Set();
  for (const sb of (Array.isArray(raw.sublines) ? raw.sublines : [])) {
    if (!sb || typeof sb !== 'object') continue;
    const key = _packSlug(sb.key || sb.label);
    if (!key || seenKeys.has(key) || _PACK_RESERVED.has(key)) continue;
    seenKeys.add(key);
    const groups = (Array.isArray(sb.groups) ? sb.groups : [sb.label]).map(g => String(g || '')).filter(Boolean);
    sublines.push({ key, label: String(sb.label || key).slice(0, 60), groups: groups.length ? groups : [key] });
  }
  const figures = [];
  const seenIds = new Set();
  for (const f of raw.figures) {
    if (!f || typeof f !== 'object' || !f.name) continue;
    const fid = _packId(f.id || f.name, lineId);
    if (!fid) continue;
    if (seenIds.has(fid)) continue;   // dupe inside the file — first wins
    seenIds.add(fid);
    const out = { id: fid, name: String(f.name).slice(0, 120), line: lineId };
    if (f.group) out.group = String(f.group).slice(0, 60);
    if (f.wave) out.wave = String(f.wave).slice(0, 40);
    if (f.year) { const y = Number(f.year); if (Number.isFinite(y)) out.year = y; }
    if (f.retail) { const r = Number(f.retail); if (Number.isFinite(r) && r > 0) out.retail = r; }
    if (f.upc) out.upc = String(f.upc).slice(0, 20);
    // v8.27 (review #25): pack art from the image repo's host only. Any other
    // https host would learn the IP address and timing of everyone who opens
    // the pack's figures (the page CSP also blocks it, so it only broke).
    if (f.imageUrl && PACK_IMG_RE.test(String(f.imageUrl))) out.imageUrl = String(f.imageUrl).slice(0, 300);
    // v7.80: repo art for curated packs. A figure may carry a slug; its
    // art then resolves as images/<slug>.jpg from the image repo, same
    // pipeline (and same SW image cache) as official figures. The slug
    // is forced into the pack namespace so a pack can't point at (or
    // spoof) another figure's art. Missing files degrade through the
    // normal img-error fallback — the same state as any catalog figure
    // whose art hasn't been uploaded yet.
    if (f.slug) {
      const sg = _packId(f.slug, lineId);
      if (sg) out.slug = sg;
    }
    // NOTE — no variantOf here, deliberately (v7.80). "Variant" in this
    // app means the COLLECTOR sense: factory errors / unintended /
    // limited runs that only some owners have. Those are personal and
    // attach to a figure on-device via the existing Add-Variant flow
    // (custom-var-*, works on pack figures too). Distinct retail
    // releases — repaints, colorways, deluxe editions — are standalone
    // catalog entries in the pack, never variant links.
    if (f.notes) out.notes = String(f.notes).slice(0, 300);
    if (f.mine === true) out.mine = true;   // v8.94: one you added to the pack yourself
    figures.push(out);
  }
  if (!figures.length) return null;
  const version = Math.max(1, Math.floor(Number(raw.version) || 1));
  return {
    format: PACK_FORMAT, packId, name, version,
    author: String(raw.author || '').slice(0, 60),
    updated: String(raw.updated || '').slice(0, 20),
    notes: String(raw.notes || '').slice(0, 400),
    ...(raw.pics != null && { pics: Math.min(2000, Math.max(0, Math.floor(Number(raw.pics) || 0))) }),   // v8.85: how many figures came with a picture. v8.94: absent = added before v8.85
    line, sublines, figures,
  };
}

// Merge every installed pack into LINES / SUBLINES / S.figs.
// Idempotent and removal-safe: strips its own markers first. Runs at
// boot (app.js, after the cached-rows custom merge), after every fetch
// merge, and after any pack install/remove/backup-restore.
function applyPacks() {
  const packs = getPacks();
  // Lines — injected entries carry _pack.
  for (let i = LINES.length - 1; i >= 0; i--) { if (LINES[i]._pack) LINES.splice(i, 1); }
  // Sublines — injected entries carry _packSrc (NOT _custom: the repo's
  // customSublines merge strips _custom wholesale on every load and
  // would eat pack entries with it).
  for (const k of Object.keys(SUBLINES)) {
    if (SUBLINES[k].some(e => e._packSrc)) SUBLINES[k] = SUBLINES[k].filter(e => !e._packSrc);
    if (!SUBLINES[k].length) delete SUBLINES[k];
  }
  // Figures — pack rows carry source 'pack:<packId>'.
  const kept = S.figs.filter(f => !(typeof f.source === 'string' && f.source.startsWith('pack:')));
  const keptIds = new Set(kept.map(f => f.id));
  const added = [];
  for (const packId of Object.keys(packs)) {
    if (_PACK_RESERVED.has(packId)) continue;
    const pack = packs[packId];
    if (!pack || typeof pack !== 'object' || !pack.line) continue;
    if (!LINES.some(l => l.id === pack.line.id)) LINES.push({ ...pack.line, _pack: true });
    if (Array.isArray(pack.sublines) && pack.sublines.length) {
      if (!SUBLINES[pack.line.id]) SUBLINES[pack.line.id] = [];
      for (const sb of pack.sublines) {
        if (!SUBLINES[pack.line.id].some(e => e.key === sb.key)) {
          SUBLINES[pack.line.id].push({ ...sb, _packSrc: true });
        }
      }
    }
    for (const f of (pack.figures || [])) {
      if (keptIds.has(f.id)) continue;   // repo/custom id wins (shouldn't occur — namespaced)
      keptIds.add(f.id);
      // v7.80: strip variantOf/variantName here too, so packs installed
      // under v7.79 (which accepted the fields) self-heal without a
      // re-import. Art: explicit imageUrl wins, else repo art via slug.
      const { variantOf, variantName, ...pf } = f;
      added.push({ ...pf, source: 'pack:' + packId, slug: pf.slug || '',
                   image: packArtURL(f.id) || (pf.imageUrl && PACK_IMG_RE.test(pf.imageUrl) ? pf.imageUrl : '') || (pf.slug ? `${IMG}/${pf.slug}.jpg` : '') });   // v8.27 (#25): packs installed earlier too
    }
  }
  if (added.length || kept.length !== S.figs.length) {
    S.figs = [...kept, ...added];
    rebuildFigIndex();
    _derived.invalidate();
  }
  // v8.85: a variant of yours that shows a pack figure's picture (handlers.js
  // useOriginalPhoto) remembers whose it is, since its address changes each time.
  for (const f of S.figs) {
    if (f.source !== 'custom-local') continue;
    if (/^packart:/.test(f.image || '')) f._art = f.image.slice('packart:'.length);
    if (f._art) f.image = packArtURL(f._art);
    // v8.92: and one that shows a catalog figure's picture follows it when that is replaced.
    const o = !f._art && f.image && f.variantOf ? figById(f.variantOf) : null;
    if (o?.pic && o.image && f.image.split('?')[0] === o.image.split('?')[0]) f.image = o.image;
  }
}

// v8.92: once a replaced picture is saved on this phone, the one it replaced goes.
async function _tidyOldPics() {
  const now = new Map(S.figs.filter(f => f.pic && f.image?.includes('?v=')).map(f => [f.image.split('?')[0], f.image]));
  if (!now.size || !('caches' in window)) return;
  try {
    const c = await caches.open('motu-vault-images');   // IMG_CACHE in sw.js
    const urls = (await c.keys()).map(r => r.url), have = new Set(urls);
    for (const u of urls) {
      const cur = now.get(u.split('?')[0]);
      if (cur && u !== cur && have.has(cur)) await c.delete(u, { ignoreVary: true });
    }
  } catch {}
}

// ── Installing packs ──
// v8.85: any number at once, with one question for all of them, and pictures go
// in as the pack's catalog pictures (photos.js PACK-ART).
// Reading a file gives { pack, pics, more } or { err }: `pics` holds each figure's
// main picture, `more` any others it came with.
// v8.87: a pack can bring its line's own art, as header.webp (4:1) and badge.webp (square); .jpg and .png work too.
const PACK_ART_RE = /^(header|badge)\.(webp|jpe?g|png)$/i, PACK_ART_MAX = 3 * 1024 * 1024;
function _checkPack(raw, entries) {
  const pack = sanitizePack(raw);
  if (!pack) return { err: 'Not a valid line pack file' };
  let meta = {};
  if (entries?.['photos.json']) try { meta = JSON.parse(new TextDecoder().decode(entries['photos.json'])) || {}; } catch {}
  const ids = new Set(pack.figures.map(f => f.id)), byFig = new Map();
  for (const name of Object.keys(entries || {})) {
    const m = name.match(/^photos\/photo-(.+)-(\d+)\.jpg$/);
    if (!m || !ids.has(m[1])) continue;   // only THIS pack's namespace lands
    const n = parseInt(m[2], 10);
    if (!byFig.has(m[1])) byFig.set(m[1], []);
    byFig.get(m[1]).push({ n, bytes: entries[name], label: String(meta.labels?.[m[1]]?.[n] || '').slice(0, 40) });
  }
  const pics = new Map(), more = new Map();
  for (const [id, list] of byFig) {
    list.sort((a, b) => a.n - b.n);
    const main = list.find(p => p.n === meta.defaults?.[id]) || list[0], rest = list.filter(p => p !== main);
    pics.set(id, main);
    if (rest.length) more.set(id, rest);
  }
  pack.pics = pics.size || pack.pics || 0;
  const art = {};
  for (const name of Object.keys(entries || {})) {
    const k = name.match(PACK_ART_RE)?.[1].toLowerCase(), b = entries[name];
    if (k && !art[k] && b.length <= PACK_ART_MAX && imageType(b)) art[k] = b;
  }
  return { pack, pics, more, art };
}

async function _openPack(buf) {
  let entries;
  try { entries = await parseZip(buf); }
  catch (e) {
    const m = e && e.message;
    return { err: m === 'unsupported zip compression' ? 'Zip was recompressed — share the original bundle'
      : /^Zip /.test(m || '') ? `${m} — not imported` : 'Not a valid pack bundle' };   // v8.23 (#11)
  }
  if (!entries['pack.json']) return { err: 'No pack.json inside the zip' };
  try { return _checkPack(JSON.parse(new TextDecoder().decode(entries['pack.json'])), entries); }
  catch { return { err: 'Not a valid line pack file' }; }
}

const _count = (n, one) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
async function _installPacks(list, ask = true, skipped = []) {
  const packs = getPacks(), was = id => packs[id];
  const figN = list.reduce((s, x) => s + x.pack.figures.length, 0), picN = list.reduce((s, x) => s + (x.pics?.size || 0), 0);
  const heads = list.filter(x => x.art?.header).length, headTxt = !heads ? '' : list.length > 1 ? _count(heads, 'header') : 'a header';
  const parts = [_count(figN, 'figure'), picN && _count(picN, 'picture'), headTxt].filter(Boolean), last = parts.at(-1);
  const adds = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${last}` : last;
  // v8.23 (review #7): a NEW pack is confirmed too. A pack can arrive by the
  // Android share sheet (and so from a page that posts to the share target),
  // and it adds a whole line to the catalog.
  if (ask) {
    const one = list.length === 1 && list[0].pack, old = one && was(one.packId), by = one?.author ? ` by ${one.author}` : '';
    // v8.88: say when a file is the version you already have, or an older one: it was easy to pick last week's download.
    const vs = p => { const o = was(p.packId); return !o ? '' : ` (v${p.version}, ${o.version === p.version ? 'same as you have' : `${o.version > p.version ? 'OLDER, ' : ''}replaces v${o.version}`})`; };
    const msg = old ? (old.version === one.version ? `You already have "${old.name}" v${old.version}. Add it again${by}, with ${adds}? What you own stays as it is.`
      : `"${old.name}" v${old.version} is already installed. Replace it with ${old.version > one.version ? 'the OLDER ' : ''}v${one.version}${by}, with ${adds}? Your collection entries for its figures are kept.`)
      : one ? `Install the pack "${one.name}" v${one.version}${by}? It adds a line with ${adds}. Only install packs from people you trust.`
      : `Install ${list.length} packs? ${list.map(({ pack: p }) => p.name + vs(p)).join(', ')}. That's ${adds}. What you own stays as it is. Only install packs from people you trust.`;
    const skip = !skipped.length ? '' : ` Skipping ${skipped.length > 3 ? `${skipped.length} files that aren't packs` : `${skipped.join(', ')}: not ${skipped.length === 1 ? 'a pack' : 'packs'}`}.`;
    const ok = await (window.appConfirm ? window.appConfirm(msg + skip, { ok: !old ? 'Install' : old.version === one.version ? 'Add again' : 'Replace' }) : Promise.resolve(false));
    if (!ok) return false;
  }
  if (picN > 300) toast('Adding pictures…');
  const updated = list.length === 1 && !!was(list[0].pack.packId);
  let saved = 0, lost = 0;
  for (const { pack, pics, more, art } of list) {
    const ids = new Set(pack.figures.map(f => f.id)), old = was(pack.packId);
    // v8.94 FIX: figures you added to the pack, and any you own or photographed,
    // stay when the file doesn't have them. They went without a word, and what you
    // own of them was left without a figure.
    const stay = (old?.figures || []).filter(f => !ids.has(f.id) && (f.mine || (old._edited && old.version === pack.version) || S.coll[f.id] || S.customPhotos[f.id]?.length));
    if (stay.length) {
      const grp = f => getOverridesFor(f.id)?.group ?? f.group;   // v8.98 FIX: set in Edit Info, too
      const has = new Set(pack.sublines.flatMap(s => s.groups)), keys = new Set(pack.sublines.map(s => s.key));
      pack.sublines = [...pack.sublines, ...(old.sublines || []).filter(s => !keys.has(s.key) && stay.some(f => grp(f) && !has.has(grp(f)) && s.groups.includes(grp(f))))];
      pack.figures = [...pack.figures, ...stay];
      pack._edited = true;
      stay.forEach(f => ids.add(f.id));
    }
    for (const f of old?.figures || []) if (!ids.has(f.id)) await dropPackArt(f.id);
    for (const [id, p] of pics || []) if (await setPackArt(id, p.bytes, p.label, !!old && old.pics === undefined)) saved++;
    // Any further pictures go with your photos, as before: only where you have none.
    for (const [id, rest] of more || []) {
      if (S.customPhotos[id]?.length) continue;
      for (const p of rest.slice(0, MAX_PHOTOS)) await photoStore.add(id, new Blob([p.bytes], { type: 'image/jpeg' }), p.label);
      if (S.customPhotos[id]?.length && S.defaultPhoto[id] == null) { S.defaultPhoto[id] = -1; store.set('motu-default-photo', S.defaultPhoto); }   // the pack's own choice stays the main one
    }
    if (art?.header || art?.badge) for (const [k, b] of [['line:', art.header], ['badge:', art.badge]]) {   // v8.87: new art replaces both
      if (!b) await dropPackArt(k + pack.line.id);
      else if (!(await setPackArt(k + pack.line.id, b))) lost++;
    }
    packs[pack.packId] = pack;
  }
  bigSet(PACKS_KEY, packs);
  applyPacks();
  render();
  const what = [_count(figN, 'figure'), saved && _count(saved, 'picture'), headTxt].filter(Boolean).join(', ');
  lost += picN - saved;
  toast(lost > 0 ? `⚠ Added, but ${_count(lost, 'picture')} couldn't be saved. Your storage may be full.`
    : list.length > 1 ? `✓ Installed ${list.length} packs (${what})` : `✓ ${updated ? 'Updated' : 'Installed'} — "${list[0].pack.name}" (${what})`);
  return true;
}

// Install (or update) a pack from a parsed object. Returns true on success.
async function importPackObject(raw, { confirmReplace = true } = {}) {
  const x = _checkPack(raw);
  if (x.err) { toast(x.err); return false; }
  return _installPacks([x], confirmReplace);
}

// Hidden-file-input handler (Manage Collections → Community Packs).
async function handlePackFile(el) {
  const files = [...(el?.files || [])];
  if (el) el.value = '';   // allow re-selecting the same file
  if (files.length) await importPackFiles(files);
}

// v8.20: one content-sniffing import for every way a pack file arrives
// (file picker, Android share sheet). Detected by content, never by
// extension — a pack shared through the share sheet arrives as .txt.
async function importPackFiles(files) {
  const got = new Map(), bad = [];
  let left = ZIP_MAX_TOTAL;   // v8.85: for the whole selection
  for (const file of files) {
    let x;
    // v8.23 (review #11): the picker read any file whole, however big.
    if (!file || file.size > Math.min(ZIP_MAX_BYTES, left)) x = { err: 'That file is too large to be a pack' };
    else {
      left -= file.size;
      try {   // v8.94 FIX: a file the phone can't read (one that's still in the cloud, say) stopped the others too
        const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
        x = head[0] === 0x50 && head[1] === 0x4b ? await _openPack(await file.arrayBuffer()) : _checkPack(JSON.parse(await file.text()));   // 'PK'
      } catch (e) { x = { err: e instanceof SyntaxError ? 'Not a valid line pack file' : 'That file could not be read' }; }
    }
    if (x.err) { bad.push({ name: String(file?.name || 'A file').slice(0, 60), err: x.err }); continue; }
    const same = got.get(x.pack.packId);   // two versions of one pack: the newer
    if (!same || x.pack.version >= same.pack.version) got.set(x.pack.packId, x);
  }
  if (got.size) return _installPacks([...got.values()], true, bad.map(b => b.name));
  toast(bad.length > 1 ? `None of those ${bad.length} files is a line pack` : bad[0].err);
  return false;
}
const importPackFromFile = file => importPackFiles([file]);

// v8.20: Android "Share → MOTU Collector". sw.js parks the shared file in
// the SHARE_INBOX cache and redirects here with ?action=import-shared.
const SHARE_INBOX = 'motu-share-inbox';
const SHARE_INBOX_KEY = '/__shared-pack';
async function importSharedPack() {
  let blob = null;
  try {
    const c = await caches.open(SHARE_INBOX);
    const res = await c.match(SHARE_INBOX_KEY);
    if (res) { blob = await res.blob(); await c.delete(SHARE_INBOX_KEY); }
  } catch {}
  if (!blob || !blob.size) { toast('No shared pack file was received'); return; }
  await importPackFromFile(blob);
}

// v8.20: send a photo-less pack straight to the share sheet (Discord).
// Chrome only lets a few file types through navigator.share — .json and
// .zip are refused (the v7.38 backup-share failure) — so the pack goes as
// plain text; import reads it by content. Returns true when the share
// sheet took it (or the user closed it), false to fall back to download.
async function _sharePackFile(baked) {
  try {
    const file = new File([JSON.stringify(baked, null, 2)],
      `motu-pack-${baked.packId}-v${baked.version}.json.txt`, { type: 'text/plain' });
    if (!navigator.canShare || !navigator.canShare({ files: [file] })) return false;
    await navigator.share({ files: [file], title: `${baked.name} — MOTU Collector pack` });
    return true;
  } catch (e) {
    return e && e.name === 'AbortError';
  }
}

function exportPack(packId) { return exportPackBundle(packId); }

async function removePack(packId) {
  const packs = getPacks();
  const pack = packs[packId];
  if (!pack) return;
  const prefix = 'pack-' + pack.packId + '-';
  const refs = Object.keys(S.coll).filter(id => id.startsWith(prefix) && S.coll[id] && S.coll[id].status).length;
  const msg = refs
    ? `Remove "${pack.name}"? ${refs} collection ${refs === 1 ? 'entry references' : 'entries reference'} its figures and will become orphaned (Maintenance → orphan scan can clean them, or re-import the pack to restore).`
    : `Remove "${pack.name}"?`;
  const ok = await (window.appConfirm ? window.appConfirm(msg, { danger: true, ok: 'Remove' }) : Promise.resolve(true));
  if (!ok) return;
  delete packs[packId];
  bigSet(PACKS_KEY, packs);
  for (const id of [...pack.figures.map(f => f.id), 'line:' + pack.line.id, 'badge:' + pack.line.id]) await dropPackArt(id);   // v8.85, v8.87
  applyPacks();
  render();
  toast(`✓ Pack removed — "${pack.name}"`);
}

// ── v7.82: pack bundles (json + photos in one zip) + in-app pack editing ──
//
// Reader for the zips WE write (buildZip: stored entries) plus method-8
// (deflate) entries via DecompressionStream when the platform has it —
// covers a bundle that got re-zipped by a desktop tool along the way.
// v8.23 (review #11): limits, so a hostile or broken bundle can't exhaust
// memory (a zip bomb inflates a few KB to gigabytes) or read past the
// buffer. Generous for real bundles: a pack plus a few hundred photos.
const ZIP_MAX_BYTES = 150 * 1024 * 1024;      // the file itself
const ZIP_MAX_ENTRIES = 3000;
const ZIP_MAX_ENTRY = 40 * 1024 * 1024;       // one inflated entry
const ZIP_MAX_TOTAL = 300 * 1024 * 1024;      // all inflated entries
async function _inflateCapped(raw, cap) {
  const ds = new DecompressionStream('deflate-raw');
  const reader = new Blob([raw]).stream().pipeThrough(ds).getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > cap) { try { await reader.cancel(); } catch {} throw new Error('Zip too large'); }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.byteLength; }
  return out;
}
async function parseZip(buf) {
  if (!buf || buf.byteLength > ZIP_MAX_BYTES) throw new Error('Zip too large');
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  // EOCD: scan back for 0x06054b50 (comment can pad the tail)
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65536); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip');
  const count = dv.getUint16(eocd + 10, true);
  if (count > ZIP_MAX_ENTRIES) throw new Error('Zip has too many files');
  let off = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const entries = Object.create(null);
  let total = 0;
  const len = u8.length;
  for (let i = 0; i < count; i++) {
    if (off + 46 > len) throw new Error('not a zip');
    if (dv.getUint32(off, true) !== 0x02014b50) break;
    const method = dv.getUint16(off + 10, true);
    const csize = dv.getUint32(off + 20, true);
    const nameLen = dv.getUint16(off + 28, true);
    const extraLen = dv.getUint16(off + 30, true);
    const cmtLen = dv.getUint16(off + 32, true);
    const lho = dv.getUint32(off + 42, true);
    if (off + 46 + nameLen > len || lho + 30 > len) throw new Error('not a zip');
    const name = dec.decode(u8.subarray(off + 46, off + 46 + nameLen));
    // Local header's own name/extra lengths (may differ from central's)
    const lNameLen = dv.getUint16(lho + 26, true);
    const lExtraLen = dv.getUint16(lho + 28, true);
    const dataStart = lho + 30 + lNameLen + lExtraLen;
    if (dataStart + csize > len) throw new Error('not a zip');
    // v8.23 (#11): only what the pack importer reads — everything else is skipped unread.
    if (!(name === 'pack.json' || name === 'photos.json' || PACK_ART_RE.test(name) || /^photos\/[^/]+\.jpe?g$/i.test(name))) {
      off += 46 + nameLen + extraLen + cmtLen;
      continue;
    }
    const raw = u8.slice(dataStart, dataStart + csize);
    if (method === 0) {
      if (csize > ZIP_MAX_ENTRY) throw new Error('Zip too large');
      total += csize;
      entries[name] = raw;
    } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
      const out = await _inflateCapped(raw, Math.min(ZIP_MAX_ENTRY, ZIP_MAX_TOTAL - total));
      total += out.byteLength;
      entries[name] = out;
    } else {
      throw new Error('unsupported zip compression');
    }
    if (total > ZIP_MAX_TOTAL) throw new Error('Zip too large');
    off += 46 + nameLen + extraLen + cmtLen;
  }
  return entries;
}

// Fields the Edit-Info (overrides) sheet can set that belong IN a shared
// pack. line/faction stay out — those are device-local taste (a user
// re-shelving a figure) rather than pack content.
const PACK_BAKE_FIELDS = ['name', 'group', 'wave', 'year', 'retail', 'notes', 'upc'];

// The pack as it should be SHARED: stored figures with the owner's
// Edit-Info overrides baked in. Editing pack figures therefore happens
// in the editor that already exists; export snapshots it.
function _bakedPack(pack) {
  const figures = (pack.figures || []).map(f => {
    const ov = getOverridesFor(f.id);
    if (!ov || !Object.keys(ov).length) return { ...f };
    const out = { ...f };
    for (const k of PACK_BAKE_FIELDS) {
      if (ov[k] == null || ov[k] === '') continue;
      out[k] = (k === 'year' || k === 'retail') ? Number(ov[k]) : String(ov[k]);
    }
    return out;
  });
  return { ...pack, figures };
}

// v7.82: exportPack ships a BUNDLE zip — pack.json + this device's
// photos for the pack's figures + labels/default assignments — per the
// owner's beta direction: photos travel side by side with the json,
// user-supplied and locally hosted, no repo hosting.
// The stored pack is updated to the baked snapshot first; the version
// auto-bumps only when the content actually changed since last export
// (edits made in the Edit Pack sheet or via Edit-Info overrides), so
// re-sharing an untouched pack keeps its number.
async function exportPackBundle(packId) {
  const packs = getPacks();
  const pack = packs[packId];
  if (!pack) { toast('Pack not found'); return; }
  const baked = _bakedPack(pack);
  const changed = pack._edited || JSON.stringify(baked.figures) !== JSON.stringify(pack.figures);
  if (changed) {
    baked.version = (pack.version || 1) + 1;
    baked.updated = new Date().toISOString().slice(0, 10);
  }
  delete baked._edited;
  packs[packId] = baked;
  bigSet(PACKS_KEY, packs);
  if (changed) applyPacks();
  toast('Packaging…');
  const entries = [{ name: 'pack.json', blob: null }];
  const labels = {}, defaults = {};
  // v7.84: `unreadable` counts photos that ARE indexed but whose bytes we
  // could not read back. Previously this loop just skipped them and the
  // toast cheerfully reported the reduced count, so a total failure looked
  // like "you have no photos" (root cause was the connect-src CSP gap — see
  // motu-vault.html). Silence here is what made that bug invisible.
  let unreadable = 0, withPic = 0;
  for (const f of baked.figures) {
    const indexed = (S.customPhotos?.[f.id] || []).length;
    const shots = await photoStore.getAllAsBlobs(f.id);
    unreadable += Math.max(0, indexed - shots.length);
    for (const sh of shots) {
      entries.push({ name: `photos/photo-${f.id}-${sh.n}.jpg`, blob: sh.blob });
      if (sh.label) (labels[f.id] = labels[f.id] || {})[sh.n] = sh.label;
    }
    // v7.84: only claim a default for a photo we ACTUALLY wrote. This used to
    // be recorded straight off S.defaultPhoto regardless, so a bundle whose
    // photo export failed still shipped a photos.json naming a default that
    // wasn't in the zip — the breadcrumb that exposed the CSP bug.
    const def = S.defaultPhoto?.[f.id];
    if (def != null && shots.some(sh => sh.n === def)) defaults[f.id] = def;
    // v8.85: the pack's own picture goes along, as the main one unless a photo of yours is.
    const art = await packArtBlob(f.id);
    if (art) {
      let n = 0;
      while (shots.some(sh => sh.n === n)) n++;
      entries.push({ name: `photos/photo-${f.id}-${n}.jpg`, blob: art });
      if (shots.length && defaults[f.id] == null) defaults[f.id] = def === -1 ? n : shots[0].n;
    }
    if (art || shots.length) withPic++;
  }
  for (const [k, name] of [['line:', 'header'], ['badge:', 'badge']]) {   // v8.87
    const b = await packArtBlob(k + baked.line.id);
    if (b) entries.push({ name: `${name}.${b.type === 'image/png' ? 'png' : b.type === 'image/jpeg' ? 'jpg' : 'webp'}`, blob: b });
  }
  // `pics` is read again when it's added, or restored without them. v8.94 FIX: in the
  // file only. Sharing a pack whose pictures aren't on this phone took away the hint to import it again.
  const out = { ...baked, pics: withPic || baked.pics || 0, figures: baked.figures.map(({ mine, ...f }) => f) };
  entries[0].blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
  if (Object.keys(labels).length || Object.keys(defaults).length) {
    entries.push({ name: 'photos.json', blob: new Blob([JSON.stringify({ labels, defaults })], { type: 'application/json' }) });
  }
  // v8.20: no photos → offer the share sheet first (Discord); otherwise,
  // or if the device refuses, the bundle downloads as before.
  if (entries.length === 1 && await _sharePackFile(out)) return;
  const zip = await buildZip(entries);
  _downloadBlobSafe(zip, `motu-pack-${baked.packId}-v${baked.version}-bundle.zip`);
  const nPhotos = entries.filter(e => e.name.startsWith('photos/')).length;
  toast(unreadable
    ? `⚠ Bundle exported — pack + ${nPhotos} photo${nPhotos === 1 ? '' : 's'} (${unreadable} could not be read)`
    : `✓ Bundle exported — pack + ${nPhotos} photo${nPhotos === 1 ? '' : 's'}`);
}

async function importPackBundle(buf) {
  const x = await _openPack(buf);
  if (x.err) { toast(x.err); return false; }
  return _installPacks([x]);
}

// ── Pack mutation API (Edit Pack sheet) ──
// Every mutation: write stored pack, mark _edited (drives the version
// bump on next export), clear-then-merge via applyPacks, re-render.
function _savePack(packId, pack, quiet) {
  const packs = getPacks();
  packs[packId] = { ...pack, _edited: true };
  bigSet(PACKS_KEY, packs);
  applyPacks();
  // v8.58 FIX: quiet = no redraw. A text field saves as you leave it, and the
  // redraw took the next field away while it was being tapped.
  if (!quiet) render();
}

function updatePackMeta(packId, field, value) {
  const pack = getPacks()[packId];
  if (!pack) return;
  const v = String(value ?? '').trim();
  if (field === 'name') { if (v) { pack.name = v.slice(0, 60); pack.line.name = pack.name; } }
  else if (field === 'author') pack.author = v.slice(0, 60);
  else if (field === 'notes') pack.notes = v.slice(0, 400);
  else if (field === 'yr') pack.line.yr = v.slice(0, 20);
  else if (field === 'mfr') pack.line.mfr = v.slice(0, 40);
  else if (field === 'sc') pack.line.sc = v.slice(0, 20);
  else return;
  _savePack(packId, pack, true);
}

async function packAddSubline(packId) {
  const pack = getPacks()[packId];
  if (!pack) return;
  const label = await (window.appPromptText ? window.appPromptText('Subline name', { placeholder: 'e.g. Action Figures', ok: 'Add' }) : Promise.resolve(null));
  if (!label || !label.trim()) return;
  const key = _packSlug(label);
  if (!key || (pack.sublines || []).some(sb => sb.key === key)) { toast('That subline already exists'); return; }
  pack.sublines = [...(pack.sublines || []), { key, label: label.trim().slice(0, 60), groups: [label.trim()] }];
  _savePack(packId, pack);
}

function packRemoveSubline(packId, key) {
  const pack = getPacks()[packId];
  if (!pack) return;
  pack.sublines = (pack.sublines || []).filter(sb => sb.key !== key);
  _savePack(packId, pack);
}

async function packAddFigure(packId) {
  const pack = getPacks()[packId];
  if (!pack) return;
  const name = await (window.appPromptText ? window.appPromptText('Figure name', { placeholder: 'e.g. Evil-Bay', ok: 'Add' }) : Promise.resolve(null));
  if (!name || !name.trim()) return;
  const lineId = 'pack-' + pack.packId;
  let base = lineId + '-' + _packSlug(name);
  let fid = base, k = 2;
  const existing = new Set(pack.figures.map(f => f.id));
  while (existing.has(fid) || figById(fid)) fid = base + '-' + (k++);
  pack.figures = [...pack.figures, { id: fid, name: name.trim().slice(0, 120), line: lineId, mine: true }];
  _savePack(packId, pack);
  toast('✓ Added — use Edit Info for year, group, and the rest');
}

async function packRemoveFigure(packId, figId) {
  const pack = getPacks()[packId];
  if (!pack) return;
  const fig = pack.figures.find(f => f.id === figId);
  if (!fig) return;
  const hasEntry = S.coll[figId] && S.coll[figId].status;
  const msg = hasEntry
    ? `Remove "${fig.name}" from the pack? Your collection entry for it will become orphaned (Maintenance → orphan scan can clean it).`
    : `Remove "${fig.name}" from the pack?`;
  const ok = await (window.appConfirm ? window.appConfirm(msg, { danger: true, ok: 'Remove' }) : Promise.resolve(true));
  if (!ok) return;
  pack.figures = pack.figures.filter(f => f.id !== figId);
  await dropPackArt(figId);   // v8.85
  _savePack(packId, pack);
}

function openPackEdit(packId) {
  if (!getPacks()[packId]) return;
  S.editingPackId = packId;
  // v8.58 FIX: through openSheet, so it has its own Back step. Closing it used
  // up the Manage Collections one, and Done there then left the app.
  openSheet('packEdit');
}

window.handlePackFile = handlePackFile;
window.importSharedPack = importSharedPack;
window.exportPack = exportPack;
window.removePack = removePack;
window.openPackEdit = openPackEdit;
window.updatePackMeta = updatePackMeta;
window.packAddSubline = packAddSubline;
window.packRemoveSubline = packRemoveSubline;
window.packAddFigure = packAddFigure;
window.packRemoveFigure = packRemoveFigure;

// v6.28: persist S.newFigIds across reloads. Stored as { figId: timestamp }
// so we can age-out stale entries. Default TTL: 14 days.
const NEW_FIG_IDS_KEY = 'motu-new-figs';
const NEW_BADGE_TTL = 24 * 60 * 60 * 1000; // 24 hours
// v6.82: durable "date added to catalog" timestamps, keyed by figId. Unlike
// motu-new-figs (which ages out after 24h to expire the NEW pill), this map
// is permanent — it backs the "Recently Added" sort so a freshly captured
// figure stays pinned at the top of that sort regardless of its release year.
const FIG_ADDED_KEY = 'motu-fig-added';
let _figAdded = null;
function getFigAdded() {
  if (_figAdded) return _figAdded;
  try { _figAdded = store.get(FIG_ADDED_KEY) || {}; }
  catch { _figAdded = {}; }
  return _figAdded;
}
// Stamp any ids we haven't seen before with the current time. Existing
// stamps are never overwritten, so a figure keeps its original add date.
function recordFigsAdded(ids) {
  const map = getFigAdded();
  const now = Date.now();
  let mutated = false;
  for (const id of ids) {
    if (!map[id]) { map[id] = now; mutated = true; }
  }
  if (mutated) { try { store.set(FIG_ADDED_KEY, map); } catch {} }
}
// Lookup used by the sort. Unknown ids sort last (0) under newest-first.
function figAddedTs(id) { return getFigAdded()[id] || 0; }
function _persistNewFigIds() {
  try {
    const existing = store.get(NEW_FIG_IDS_KEY) || {};
    const now = Date.now();
    // Drop expired
    for (const id of Object.keys(existing)) {
      if (now - existing[id] > NEW_BADGE_TTL) delete existing[id];
    }
    // Add current set members with current timestamp (or keep older if already present)
    for (const id of S.newFigIds) {
      if (!existing[id]) existing[id] = now;
    }
    store.set(NEW_FIG_IDS_KEY, existing);
  } catch {}
}
function loadPersistedNewFigIds() {
  try {
    const map = store.get(NEW_FIG_IDS_KEY) || {};
    const now = Date.now();
    const set = new Set();
    let mutated = false;
    for (const [id, ts] of Object.entries(map)) {
      if (now - ts > NEW_BADGE_TTL) { delete map[id]; mutated = true; }
      else set.add(id);
    }
    if (mutated) store.set(NEW_FIG_IDS_KEY, map);
    S.newFigIds = set;
  } catch { S.newFigIds = new Set(); }
}

// § DATA-FETCH ── parseCSV, fetchFigs, newFigIds detection ─────────
// v6.27: rewrote the CSV parser to handle RFC-4180 quoted newlines correctly.
// Previous version did `text.split('\n')` first, which split mid-field for
// any cell containing a newline (notes columns frequently do). Also caps the
// row count to refuse pathological inputs early.
const _CSV_MAX_BYTES = 10_000_000;   // 10 MB
const _CSV_MAX_ROWS  = 100_000;
function parseCSVRows(text) {
  if (text.length > _CSV_MAX_BYTES) throw new Error('File too large');
  const rows = [];
  let row = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; }   // escaped quote
        else inQ = false;                                // end of quoted field
      } else {
        cur += c;
      }
    } else {
      if (c === '"' && cur === '') inQ = true;          // start of quoted field
      else if (c === ',') { row.push(_csvUncell(cur)); cur = ''; }
      else if (c === '\n') { row.push(_csvUncell(cur)); rows.push(row); row = []; cur = ''; if (rows.length > _CSV_MAX_ROWS) throw new Error('Too many rows (max ' + _CSV_MAX_ROWS + ')'); }
      else if (c === '\r') { /* CRLF — eat the CR, the LF will close the row */ }
      else cur += c;
    }
  }
  // Trailing field / row at EOF
  if (cur.length > 0 || row.length > 0) { row.push(_csvUncell(cur)); rows.push(row); }
  // Drop empty trailing rows (e.g., file ends with \n)
  while (rows.length && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') rows.pop();
  return rows;
}
function parseCSV(text) {
  const rows = parseCSVRows(text);
  if (rows.length === 0) return [];
  const headers = rows[0].map(h => (h || '').trim());
  const idx = h => headers.indexOf(h);
  // v6.39: 'Purchase Date' added. AF411 emits it in 'MM/YYYY' format
  // (e.g. '04/2024'). Keep as-is — that's our storage format too.
  const [iGenre,iSeries,iGroup,iName,iWave,iPaid,iCond,iNote,iWhere,iVariation,iDate] =
    ['Genre','Series','Group','Name','Wave','Purchase Price','Condition','Note','Where Purchased','Variation Name','Purchase Date'].map(idx);
  return rows.slice(1).map(c => {
    const csvGroup = c[iGroup]?.trim() || '';
    return { genre:c[iGenre], series:c[iSeries], name:c[iName]?.trim(),
      group:GROUP_MAP[csvGroup]||csvGroup, wave:c[iWave]?.trim()||'', paid:c[iPaid]?.trim(),
      cond:COND_MAP[c[iCond]?.trim()]||'', note:c[iNote]?.trim(), where:c[iWhere]?.trim(),
      variation:c[iVariation]?.trim()||'',
      acquired:c[iDate]?.trim()||'' };
  }).filter(r => r.genre === 'Masters of the Universe' && SERIES_MAP[r.series]);
}

// ─── Data Fetching ────────────────────────────────────────────────
// Concurrency guard: if a fetch is already in flight, return its promise
// instead of starting a second one. Prevents the 1s init() timer and a
// manual sync tap from racing each other on S.figs = [...].
let _fetchInFlight = null;
async function fetchFigs(manual = false, firstLoad = false) {
  if (_fetchInFlight) return _fetchInFlight;
  _fetchInFlight = (async () => {
    S.syncStatus = 'syncing'; renderBackground();   // v8.22: not under a focused field
    S.fetchError = false;
    // v6.30: bound the catalog fetch with an AbortController. Without this,
    // a slow/stalled connection (2G, captive portal, throttled mobile) leaves
    // the skeleton screen up indefinitely on first load — the worst-possible
    // first-run experience. 15s is generous for a ~200KB JSON file even on
    // bad connections; longer than that and we're better off telling the
    // user something is wrong.
    const ctl = new AbortController();
    const timeoutId = setTimeout(() => ctl.abort(), 15000);
    try {
      // v6.16: kids-core.json is no longer maintained as a separate repo file.
      // Kids Core figures now live in figures.json with `line: 'kids-core'`,
      // managed by sync_af411.py like every other line. KIDS_CORE_KEY (local
      // admin entries) is still honored for back-compat — those merge in below.
      const [res, ldRes, apRes] = await Promise.all([
        fetch(FIGS_URL + '?t=' + Date.now(), { signal: ctl.signal }),
        // Loadouts is optional; let it share the same abort signal so we don't
        // hold the figures fetch waiting on a stuck loadouts call.
        fetch(LOADOUTS_URL + '?t=' + Date.now(), { signal: ctl.signal }).catch(() => null),
        // v7.85: af411-paths.json, same deal — optional, 404 is fine (it does
        // not exist until sync_af411.py has run once). openAF411 degrades to
        // the legacy map and then the landing page without it.
        fetch(AF411_PATHS_URL + '?t=' + Date.now(), { signal: ctl.signal }).catch(() => null),
      ]);
      clearTimeout(timeoutId);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const remote = await res.json();
      if (!Array.isArray(remote) || remote.length < 100) throw new Error('Invalid data');

      // v6.03: Shared loadouts from repo (optional — 404 is fine).
      // Stored in S._repoLoadouts; merged with local override at read-time
      // by getLoadout(figId). Local entry beats repo entry for the same figId.
      // Schema: { version: 1, loadouts: { [figId]: ['Power Sword', ...] } }
      if (apRes && apRes.ok) {
        try {
          const ap = await apRes.json();
          if (ap && ap.paths && typeof ap.paths === 'object') {
            S._af411Paths = ap.paths;
            bigSet(AF411_PATHS_CACHE_KEY, ap.paths);
          }
        } catch {}
      }
      if (ldRes && ldRes.ok) {
        try {
          const ld = await ldRes.json();
          if (ld && ld.loadouts && typeof ld.loadouts === 'object') {
            S._repoLoadouts = ld.loadouts;
          }
          // v6.33: schema v2 carries a customAccessories master list — names
          // the editor admin added that aren't in the canonical ACCESSORIES
          // const. We surface them to the picker as offerable options for
          // any figure (with a per-figure loadout still taking priority).
          if (ld && Array.isArray(ld.customAccessories)) {
            S._repoCustomAccessories = ld.customAccessories.filter(s => typeof s === 'string');
          }
          // v6.39: inject custom sublines defined in loadouts.json into the
          // shared SUBLINES constant so the UI renders them without source edits.
          // Format: { "customSublines": { "my-line": [{ key, label, groups[] }] } }
          // v7.41: the merge now runs unconditionally with a {} fallback.
          // Previously it was gated on the key existing — so deleting the
          // whole customSublines key from loadouts.json (as opposed to
          // emptying it) skipped the merge and re-opened the stale-in-memory
          // trap that clear-then-merge (see _mergeCustomSublines) closes:
          // entries merged during an earlier load in the same tab would
          // survive until a full reload.
          const cs = (ld && ld.customSublines && typeof ld.customSublines === 'object') ? ld.customSublines : {};
          S._repoCustomSublines = cs;
          _mergeCustomSublines(SUBLINES, cs);
          // v6.43: restore user-defined subline display order
          if (ld && ld.sublineOrder && typeof ld.sublineOrder === 'object') {
            S._sublineOrder = ld.sublineOrder;
          }
        } catch {}
      }

      // Detect newly added figures
      const prevIds = new Set(S.figs.map(f => f.id));
      const custom = S.figs.filter(f => f.line === 'custom');
      // v5.04: Local custom figures (added via standalone editor). Same
      // pattern as Kids Core local — kept across syncs, prefixed with
      // 'custom-' to avoid future AF411 ID collisions. Each entry can
      // declare its own `line` (origins, masterverse, etc.) so the figure
      // appears in the right line's list.
      const localCustom = store.get(CUSTOM_FIGS_KEY) || [];
      // Local Kids Core figures (added via admin UI) — kept across syncs
      const localKC = store.get(KIDS_CORE_KEY) || [];
      const remoteIds = new Set(remote.map(f => f.id));
      const localKCFigs = localKC.map(f => ({
        ...f, line: 'kids-core', source: 'kids-core-local',
        image: f.slug ? `${IMG}/${f.slug}.jpg` : (f.image || ''),
      })).filter(f => !remoteIds.has(f.id)); // dedupe against repo
      const localCustomFigs = localCustom.map(f => ({
        ...f, source: 'custom-local',
        // Force ID prefix to prevent collision with future AF411 IDs
        id: f.id && f.id.startsWith('custom-') ? f.id : 'custom-' + f.id,
        // v5.05: coerce year to Number so it sort-merges with AF411 entries.
        // Editor saves as string; sort-by-year groups use strict equality.
        year: f.year ? Number(f.year) : f.year,
        // Coerce retail too for consistency
        retail: f.retail ? Number(f.retail) : f.retail,
        image: f.slug ? `${IMG}/${f.slug}.jpg` : (f.image || ''),
      })).filter(f => !remoteIds.has(f.id));

      const hydrated = remote.map(f => ({...f, image: figPicURL(f)}));   // v8.92
      setTimeout(_tidyOldPics, 15000);
      // Only flag as new if we had a previous catalog loaded (not first boot)
      if (prevIds.size > 100) {
        const freshIds = [];
        hydrated.forEach(f => {
          if (!prevIds.has(f.id)) { S.newFigIds.add(f.id); freshIds.push(f.id); }
        });
        // v6.82: durably stamp the add-date for the "Recently Added" sort.
        if (freshIds.length) recordFigsAdded(freshIds);
      }
      // v6.28: persist newFigIds with timestamps so the NEW pill survives a
      // refresh. Auto-expire entries older than NEW_BADGE_TTL so stale "NEW"
      // badges from an old sync don't linger forever. The Set is rebuilt at
      // load (in app.js) from the persisted timestamp map.
      _persistNewFigIds();
      const kcIds = new Set(localKCFigs.map(f => f.id));
      const customIds = new Set(localCustomFigs.map(f => f.id));
      S.figs = [
        ...hydrated,
        ...localKCFigs,
        ...localCustomFigs,
        ...custom.filter(f => !remoteIds.has(f.id) && !kcIds.has(f.id) && !customIds.has(f.id)),
      ];
      rebuildFigIndex();
      _derived.invalidate();
      // v7.79: re-merge community line packs over the fresh catalog (their
      // rows were just discarded by the S.figs rebuild above). Runs before
      // the cache write so cached cold boots include them too.
      applyPacks();
      S.syncTs = Date.now();
      bigSet(CACHE_KEY, { rows: S.figs.map(rawFig), ts: S.syncTs });   // v8.23 (#9): catalog values, not local edits
      // v6.24: persist loadouts so cached cold-start renders show complete badges
      // v6.33: bundle customAccessories into the same cache entry. Schema-on-demand:
      // {loadouts: {...}, customAccessories: [...]}; legacy plain-object cache
      // (loadouts only) still reads correctly via the migration in app.js boot.
      // Collect custom subline keys that were injected (any key not in the
      // original hardcoded SUBLINES snapshot would be a custom one, but the
      // simplest approach: re-read from the parsed ld object if available).
      if (Object.keys(S._repoLoadouts).length || (S._repoCustomAccessories || []).length) {
        bigSet(LOADOUTS_CACHE_KEY, {
          loadouts: S._repoLoadouts,
          customAccessories: S._repoCustomAccessories || [],
          customSublines: S._repoCustomSublines || {},
          sublineOrder: S._sublineOrder || {},
        });
      }
      S.syncStatus = 'ok';
      S._catalogSyncedAt = Date.now();   // v8.24 (#24): the orphan delete trusts only a catalog fetched this session
      if (firstLoad) { S.loaded = true; }
      const newCount = S.newFigIds.size;
      if (manual || newCount) toast(`✓ Synced ${S.figs.length} figures${newCount ? ` · ${newCount} new` : ''}`);
      renderBackground();   // v8.22
      setTimeout(() => { S.syncStatus = 'idle'; renderBackground(); }, 3000);
    } catch(e) {
      clearTimeout(timeoutId);
      console.error('Fetch failed:', e);
      // v7.20: this used to be `manual ? 'err' : 'idle'` — a background
      // refresh of a STALE cache (the common case: app already has data,
      // just checking for updates) that fails left S.syncStatus at 'idle'
      // and nothing else touched, so the existing sync icon (which already
      // has an 'err' visual state) never showed it. Reported symptom: at a
      // toy store, several figures returned nothing on both barcode scan
      // and name search — not because they weren't in the catalog, but
      // because the last successful sync predated them and this refresh
      // silently failed on weak in-store signal. The cached (stale) data
      // was still shown as if current, with no way to tell "not found" from
      // "couldn't check." Toasts stay manual-only (a silent background
      // retry failing shouldn't interrupt); the small persistent icon
      // shouldn't be silent, since it's the only signal a user has that
      // what they're looking at might not be current.
      S.syncStatus = 'err';
      // v6.30: detect timeout/abort distinctly from generic offline so we
      // can show a more useful message ("slow connection" vs "no connection").
      const isAbort   = e?.name === 'AbortError';
      const isNetwork = !navigator.onLine || /network|failed to fetch/i.test(e.message);
      if (manual) {
        if (isAbort) {
          toast('✗ Connection too slow — try again in a moment');
        } else if (isNetwork) {
          S.isOffline = !navigator.onLine;
          toast('✗ No connection — using cached data');
        } else {
          toast('✗ Sync failed');
        }
      }
      // v7.20: leave the 'err' indicator up rather than auto-clearing after
      // 5s (previously manual-only anyway) — it should persist until a
      // retry actually succeeds, since the underlying problem (stale data)
      // persists too. _retryFetchOnReconnect() below clears it on success.
      if (firstLoad) { S.fetchError = true; render(); }
      else renderBackground();   // v8.22
    } finally {
      _fetchInFlight = null;
    }
  })();
  return _fetchInFlight;
}

// § COLLECTION-OPS ── saveColl, setStatus, patchFigRow, copy ops, overrides, stats, getSortedFigs ──

// v6.31: status-change event log. Persisted to localStorage as a capped
// ring of {t, id, from, to} tuples. Powers the monthly-activity chart on
// the Stats sheet ("when did I add the most things"). Cap at 2000 events
// — keeps localStorage usage to <200KB even for heavy users while giving
// 5+ years of history at typical collection rates.
const EVENTS_KEY  = 'motu-events';
const EVENTS_CAP  = 2000;
let _events = null;
function getEvents() {
  if (_events) return _events;
  try {
    const raw = store.get(EVENTS_KEY);
    _events = Array.isArray(raw) ? raw : [];
  } catch { _events = []; }
  return _events;
}
// v8.22 (review #19): ONE registry for every debounced write. Before, the
// collection, copy fields, entry notes, the event log and backup meta each
// had their own timer, and the unload flush drained only two of them — a
// note typed on the Wishlist tab, or a status change's history event, made
// within ~400 ms of closing the app was lost. flushAllPending() now drains
// everything here (fields first, so their writes land in S.coll, then the
// collection itself).
const _debounced = new Map();   // key → { timer, fn }
function debounceSave(key, fn, ms) {
  const prev = _debounced.get(key);
  if (prev) clearTimeout(prev.timer);
  const job = { fn };
  job.timer = setTimeout(() => { if (_debounced.get(key) === job) _debounced.delete(key); fn(); }, ms);
  _debounced.set(key, job);
}
function cancelDebounced(key) {
  const job = _debounced.get(key);
  if (job) { clearTimeout(job.timer); _debounced.delete(key); }
}
function flushDebounced(match = () => true) {
  // A flushed job can queue another (a field write calls saveColl), so loop.
  for (let pass = 0; pass < 5; pass++) {
    const due = [..._debounced].filter(([k]) => match(k));
    if (!due.length) return;
    for (const [k, job] of due) {
      clearTimeout(job.timer);
      if (_debounced.get(k) === job) _debounced.delete(k);
      try { job.fn(); } catch (err) { console.warn('[flush]', k, err); }
    }
  }
}

function saveRecent() { store.set('motu-recent', S._recentChanges); }

// v8.58: the desktop table logs its changes too. Read the list again after it does.
window.addEventListener('storage', e => { if (e.key === EVENTS_KEY) _events = null; });
function logStatusEvent(id, from, to) {
  // Skip no-ops and identical writes (defensive — setStatus won't call
  // here in those cases, but if a future caller does we don't pollute
  // the log).
  if (from === to) return;
  const arr = getEvents();
  arr.push({ t: Date.now(), id, from: from || null, to: to || null });
  // Trim from the front when over cap
  if (arr.length > EVENTS_CAP) arr.splice(0, arr.length - EVENTS_CAP);
  // Use a debounced write — rapid bulk operations (batch select + status
  // change for 50 figures) shouldn't write to localStorage 50 times.
  debounceSave('events', () => store.set(EVENTS_KEY, arr), 200);   // v8.22: registry
}
// Returns events grouped by YYYY-MM, optionally filtered to a transition.
// e.g. groupEventsByMonth({to: 'owned'}) → {'2026-04': 12, '2026-05': 8, ...}
function groupEventsByMonth(filter = {}) {
  const out = {};
  for (const ev of getEvents()) {
    if (filter.to && ev.to !== filter.to) continue;
    if (filter.from && ev.from !== filter.from) continue;
    const d = new Date(ev.t);
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    out[key] = (out[key] || 0) + 1;
  }
  return out;
}

// v6.31: viewed wishlist history. When a user opens a #wl= share link
// (from a QR scan or pasted URL), the encoded ID list and a snapshot of
// the matched figure names are saved here so they can revisit later.
// Capped at 50 entries — older ones evicted on save. Stored as
// {nums, names, viewedAt, figCount}.
const WISHLIST_HISTORY_KEY = 'motu-wl-history';
const WISHLIST_HISTORY_CAP = 50;
function getWishlistHistory() {
  try {
    const raw = store.get(WISHLIST_HISTORY_KEY);
    return Array.isArray(raw) ? raw : [];
  } catch { return []; }
}
function saveWishlistHistory(arr) {
  store.set(WISHLIST_HISTORY_KEY, arr);
}
// Save (or update timestamp on) an entry. Dedupes by serialized nums list
// so re-opening the same link bumps the timestamp instead of duplicating.
function recordWishlistView(nums, figs) {
  if (!Array.isArray(nums) || !nums.length) return;
  const key = nums.slice().sort().join(',');
  const arr = getWishlistHistory();
  // Drop existing entry with matching nums (we'll re-prepend below)
  const existing = arr.findIndex(e => (e.nums || []).slice().sort().join(',') === key);
  if (existing >= 0) arr.splice(existing, 1);
  // Cap names list at first 5 so localStorage doesn't bloat
  const names = (figs || []).slice(0, 5).map(f => f.name).filter(Boolean);
  arr.unshift({
    nums: [...nums],
    names,
    figCount: (figs || []).length,
    viewedAt: Date.now(),
  });
  if (arr.length > WISHLIST_HISTORY_CAP) arr.length = WISHLIST_HISTORY_CAP;
  saveWishlistHistory(arr);
}
function clearWishlistHistory() {
  store.set(WISHLIST_HISTORY_KEY, []);
}
function deleteWishlistHistoryEntry(idx) {
  const arr = getWishlistHistory();
  if (idx < 0 || idx >= arr.length) return;
  arr.splice(idx, 1);
  saveWishlistHistory(arr);
}

// v6.96: the collection (motu-c2) now persists to IndexedDB (via the in-memory
// mirror) instead of localStorage, to relieve the ~5 MB localStorage ceiling.
// The in-memory S.coll remains the live source of truth; bigSet mirrors it to
// IndexedDB. See flushSaveColl for the tab-hide crash-safety journal.
const COLL_KEY = 'motu-c2';
let _collTouched = false;   // has the user changed the collection this session?

// ── v8.24 (review #2/#47): per-entry saves ─────────────────────────────
// Every context (this app in two tabs, desktop.html) used to write the WHOLE
// collection it had loaded, so the last writer silently erased the others'
// edits. Saves now send only the entries that differ from what this context
// last saved (_baseline: id → JSON), applied inside one IndexedDB transaction
// (bigPatch). Whatever another context saved comes back in the result and is
// adopted for every entry this context hasn't changed.
let _baseline = new Map();
const _inflight = new Map();     // id → entry (null = delete) sent but not yet confirmed
const _ser = e => JSON.stringify(e);
function resetCollBaseline(from = S.coll) {
  _baseline = new Map();
  for (const id in from) _baseline.set(id, _ser(from[id]));
}
function _collDiff() {
  const ch = {};
  for (const id in S.coll) {
    const j = _ser(S.coll[id]);
    if (_baseline.get(id) !== j) ch[id] = JSON.parse(j);
  }
  for (const id of _baseline.keys()) if (!(id in S.coll)) ch[id] = null;
  return ch;
}
function _markSent(ch) {
  for (const id in ch) {
    if (ch[id] == null) _baseline.delete(id); else _baseline.set(id, _ser(ch[id]));
    _inflight.set(id, ch[id]);
  }
}
// Take entries another context saved, except ones changed here and not yet saved.
function adoptStoredColl(stored) {
  if (!stored || typeof stored !== 'object') return false;
  const dirty = _collDiff();
  let changed = false;
  const ids = new Set([...Object.keys(stored), ...Object.keys(S.coll)]);
  for (const id of ids) {
    if (id in dirty || _inflight.has(id)) continue;
    const want = stored[id];
    const wantJ = want === undefined ? undefined : _ser(want);
    if (wantJ === _baseline.get(id) && (id in S.coll) === (want !== undefined)) continue;
    if (want === undefined) { delete S.coll[id]; _baseline.delete(id); }
    else { S.coll[id] = JSON.parse(wantJ); _baseline.set(id, wantJ); }
    changed = true;
  }
  if (changed) {
    S._collVersion++;
    _derived.invalidate();
    // v8.95 FIX: a form that's being typed in is redrawn once you leave the field, and
    // the list under the menu or the questions when they close (S._behind, handlers.js).
    if (S.sheet) {
      S._behind = true;
      const a = document.activeElement;
      if (a?.closest?.('.sheet-panel') && /^(INPUT|TEXTAREA)$/.test(a.tagName)) a.addEventListener('blur', () => setTimeout(() => { if (S.sheet) window.refreshSheetBody?.(); }, 0), { once: true });
      else window.refreshSheetBody?.();
    } else renderBackground();
  }
  return changed;
}
function _sendColl() {
  if (!S._collLoaded) return null;
  const ch = _collDiff();
  if (!Object.keys(ch).length) return null;
  _markSent(ch);
  const p = bigPatch(COLL_KEY, ch).then(stored => {
    for (const id in ch) if (_inflight.get(id) === ch[id]) _inflight.delete(id);
    if (stored) {
      adoptStoredColl(stored);
      if (!_inflight.size && !Object.keys(_collDiff()).length) journalClearOwn();
    }
    return stored;
  });
  return { ch, p };
}
// Another tab/window saved the collection: pull its changes in.
onRemoteWrite(key => {
  if (key !== COLL_KEY || !S._collLoaded) return;
  readFresh(COLL_KEY).then(r => { if (r.ok) adoptStoredColl(r.val); });
});

// v8.16: entryNotes (Wishlist/Ordered notes) only exist while a figure has
// no copy. Copies get created in many places (status taps, the cycle dot,
// batch edit…), so rather than patch each one, every save folds leftover
// entryNotes into copy 1. Cheap: one property check per entry.
function _foldEntryNotes() {
  for (const id in S.coll) {
    const e = S.coll[id];
    if (!e || !e.entryNotes || !Array.isArray(e.copies) || !e.copies.length) continue;
    const cp = e.copies[0];
    if (!(cp.notes || '').includes(e.entryNotes)) cp.notes = cp.notes ? `${cp.notes}\n${e.entryNotes}` : e.entryNotes;
    delete e.entryNotes;
  }
}

function saveColl() {
  _foldEntryNotes();
  // Debounce IndexedDB writes (~80ms) to coalesce rapid taps (batch select,
  // fast status cycling, notes typing). In-memory S.coll is always current.
  // v4.86: bump version counter so _derived cache key invalidates without
  // having to re-hash Object.keys(S.coll) on every render.
  S._collVersion++;
  _collTouched = true;
  _bumpBackupChanges();
  window.familyChanged?.();   // v9.01: the family link follows the wishlist
  debounceSave('coll', () => { _sendColl(); }, 80);   // v8.24: per-entry patch (v8.22: registry)
}

// ── v6.67: backup hygiene ─────────────────────────────────────────
// localStorage + OPFS are evictable on mobile (especially iOS PWAs that go
// unused for a while), and the only safety net is the manual JSON export.
// Track edits since the last backup so the UI can nudge before a loss hurts.
// motu-backup-meta = { changes: n, lastBackupTs: ms|null }
const BACKUP_META_KEY = 'motu-backup-meta';
const BACKUP_NAG_CHANGES = 25;                       // nag after this many edits
const BACKUP_NAG_AGE = 14 * 24 * 60 * 60 * 1000;     // …or 14 days with any edits (v8.28: was 30)
let _backupMeta = null;
function getBackupMeta() {
  if (!_backupMeta) _backupMeta = store.get(BACKUP_META_KEY) || { changes: 0, lastBackupTs: null };
  return _backupMeta;
}
function _bumpBackupChanges() {
  const m = getBackupMeta();
  m.changes++;
  if (!m.firstChangeTs) m.firstChangeTs = Date.now();   // v8.28: age of the oldest unbacked-up change
  // Coalesce persistence — same rationale as the saveColl debounce.
  debounceSave('backup-meta', () => store.set(BACKUP_META_KEY, _backupMeta), 250);   // v8.22: registry
}
function markBackupDone() {
  _backupMeta = { changes: 0, lastBackupTs: Date.now() };
  store.set(BACKUP_META_KEY, _backupMeta);
}
// v8.28 (UI review #10): "due" (red badge, menu dot, reminder) only after
// 25 changes or 14 days. It used to be due after ONE change for anyone who
// had never backed up, so a new user's first tap lit a red "1 UNSAVED" —
// alarming in an app that saves everything on the device anyway. Fewer
// changes show as a neutral count (backupPending).
function backupDue() {
  const m = getBackupMeta();
  if (!m.changes) return false;
  if (m.changes >= BACKUP_NAG_CHANGES) return true;
  const since = m.lastBackupTs || m.firstChangeTs;
  return !!since && (Date.now() - since) > BACKUP_NAG_AGE;
}
function backupPending() { return getBackupMeta().changes || 0; }

// ── v6.67: sold log ───────────────────────────────────────────────
// Completed sales live outside S.coll: the copy is gone from the collection
// but the transaction (paid → sold, when) is kept for realized-gain stats.
// motu-sold-log = [{figId, name, line, paid|null, price, date(ISO), variant}]
const SOLD_LOG_KEY = 'motu-sold-log';
function getSoldLog() { return store.get(SOLD_LOG_KEY) || []; }
function recordSale(sale) {
  const log = getSoldLog();
  log.push(sale);
  // v8.24 (review #45): a sale that didn't save must not vanish silently.
  const ok = store.set(SOLD_LOG_KEY, log);
  if (!ok) toast('✗ This sale could not be saved — storage is full or the sold log is unreadable', { duration: 8000 });
  return ok;
}
function deleteSale(idx) {
  const log = getSoldLog();
  if (idx < 0 || idx >= log.length) return null;
  const [gone] = log.splice(idx, 1);
  store.set(SOLD_LOG_KEY, log);
  return gone;   // v8.03: returned so the caller can offer Undo
}
// v8.03: the sold log becomes a list you can open and correct (Stats → the
// "N sold" line → Sold). Indexes are positions in the stored array; the sheet
// re-renders after every change, so they never go stale on screen.
function updateSale(idx, patch) {
  const log = getSoldLog();
  if (idx < 0 || idx >= log.length) return false;
  log[idx] = { ...log[idx], ...patch };
  store.set(SOLD_LOG_KEY, log);
  return true;
}
function insertSale(idx, sale) {
  const log = getSoldLog();
  log.splice(Math.max(0, Math.min(idx, log.length)), 0, sale);
  store.set(SOLD_LOG_KEY, log);
}
function flushSaveColl() {
  cancelDebounced('coll');
  // v6.72 CRITICAL: never persist before app.js has loaded the stored
  // collection into S.coll. See the _collLoaded comment in app.js — this
  // guard is what prevents a failed boot from wiping motu-c2 on tab-hide.
  if (!S._collLoaded) return;
  // v6.96: best-effort async write to IndexedDB...
  // v8.24: only the changed entries (bigPatch), never the whole collection.
  const sent = _sendColl();
  // ...plus a SYNCHRONOUS localStorage journal as a crash-safety net: an async
  // IndexedDB write started here may not finish before the page is killed.
  // v8.24: this context's own key, holding only what isn't confirmed saved
  // (in flight + just sent), stamped with a sequence number; boot folds in
  // journals newer than the stored collection (idb-store journalRecover).
  // In localStorage-fallback mode the write above was already synchronous.
  if (idbAvailable() && _collTouched) {
    const pending = {};
    for (const [id, e] of _inflight) pending[id] = e;
    if (sent) Object.assign(pending, sent.ch);
    journalWrite(pending);
  }
}
// v6.96: on resume, the killed-while-backgrounded scenario the journal guards
// against did NOT happen, so discard the journal — otherwise it could go stale
// relative to subsequent in-session IDB writes and mislead the next cold boot.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S._collLoaded) {   // v8.22: not while the read failed
    journalClearOwn();   // v8.24: only THIS context's journal — never another tab's
    // v8.24: catch up on anything another context saved while this one was hidden.
    readFresh(COLL_KEY).then(r => { if (r.ok) adoptStoredColl(r.val); });
  }
});
// Unload: apply pending field debounces first, then persist collection.
// Order matters — field flushes write into S.coll, saveColl flushes S.coll to localStorage.
function flushAllPending() {
  // v8.22: every registered debounce, fields first (they write into S.coll).
  flushDebounced(k => k.startsWith('field:'));
  flushDebounced(k => k !== 'coll');
  flushSaveColl();
}
window.addEventListener('pagehide', flushAllPending);
window.addEventListener('beforeunload', flushAllPending);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAllPending(); });
// Release OPFS blob URLs on page unload so the browser doesn't flag unreleased blobs
window.addEventListener('pagehide', () => {
  Object.values(photoURLs).forEach(url => { if (url && url.startsWith('blob:')) URL.revokeObjectURL(url); });
});

// O(1) figure lookup by id — rebuilt whenever S.figs changes.
let _figById = new Map();
let _variantsByParent = new Map(); // v6.65: parentId → [variant figs]
function rebuildFigIndex() {
  // Apply any local field overrides before indexing so figById reflects them.
  applyOverrides();
  _hidCacheKey = null;   // v8.94 FIX: a figure moved to another line kept its old hidden or shown until a restart
  _figById = new Map();
  _variantsByParent = new Map();
  for (const f of S.figs) _figById.set(f.id, f);
  // v6.65: variant index. A figure with `variantOf: <parentId>` is a full
  // figure record (own copies, image, pricing) that nests under its parent
  // in lists and appears in the parent's variant strip on the detail screen.
  for (const f of S.figs) {
    if (!f.variantOf || !_figById.has(f.variantOf)) continue;
    const arr = _variantsByParent.get(f.variantOf) || [];
    arr.push(f);
    _variantsByParent.set(f.variantOf, arr);
  }
  for (const arr of _variantsByParent.values())
    arr.sort((a, b) => (a.variantName || a.name).localeCompare(b.variantName || b.name));
}
function figById(id) { return _figById.get(id); }
// v6.65: variants of a figure (empty array if none). Only returns variants
// whose parent actually exists — a dangling variantOf renders standalone.
function figVariants(id) { return _variantsByParent.get(id) || []; }

// ─── Figure Overrides (v4.47) ────────────────────────────────────
// Local patches on top of figures.json — fixes incomplete entries (e.g. a
// figure that's only tagged with a line and missing faction/group/year).
// Storage: localStorage 'motu-overrides' = {figId: {fields: {...}}}
// Survives AF411 sync, restored on every load.
const OVERRIDES_KEY = 'motu-overrides';
let _overrides = {};
function loadOverrides() {
  _overrides = store.get(OVERRIDES_KEY) || {};   // v8.24 (#46): unreadable → quarantined, not overwritten
}
function saveOverrides() {
  return store.set(OVERRIDES_KEY, _overrides);
}
// Walk S.figs once and merge any override fields. Idempotent.
// v8.23 (review #9): each overridden figure remembers the catalog values it
// replaced (_ovOrig). Before, the override was simply assigned over the
// figure, and the catalog cache was written FROM those figures — so
// clearing an edit (one field, or "Revert to original") kept showing the
// edited value until the next full sync. Now every pass first puts the
// remembered values back, then applies whatever overrides exist now;
// rawFig() gives the catalog row for the cache.
function _restoreOrig(f) {
  if (!f._ovOrig) return f;
  const out = { ...f };
  for (const [k, o] of Object.entries(f._ovOrig)) { if (o.had) out[k] = o.v; else delete out[k]; }
  delete out._ovOrig; delete out._overridden;
  return out;
}
function rawFig(f) { return f && f._ovOrig ? _restoreOrig(f) : f; }
function applyOverrides() {
  const any = _overrides && Object.keys(_overrides).length;
  for (let i = 0; i < S.figs.length; i++) {
    let f = S.figs[i];
    const ov = any ? _overrides[f.id] : null;
    if (!f._ovOrig && !(ov && ov.fields)) continue;
    f = _restoreOrig(f);
    if (ov && ov.fields && Object.keys(ov.fields).length) {
      // v6.82: coerce numeric fields so an override that persisted year/retail
      // as a STRING (older edit paths, imported data) doesn't reintroduce the
      // type mismatch that split the year-grouped list into duplicate headers.
      const fields = { ...ov.fields };
      if (fields.year != null && fields.year !== '') fields.year = Number(fields.year);
      if (fields.retail != null && fields.retail !== '') fields.retail = Number(fields.retail);
      const orig = {};
      for (const k of Object.keys(fields)) orig[k] = { had: Object.prototype.hasOwnProperty.call(f, k), v: f[k] };
      // Mark with _overridden so the UI can show "this entry has local edits"
      f = { ...f, ...fields, _overridden: true, _ovOrig: orig };
    }
    S.figs[i] = f;
  }
}
// Get a single field's override value (or undefined).
function getOverrideField(figId, key) {
  return _overrides[figId]?.fields?.[key];
}
// v6.10: Get the full {fields} object for a figure, or empty {}.
// Exported so ui-sheets can render the edit sheet without reaching into
// the module-private _overrides directly (which caused a ReferenceError).
function getOverridesFor(figId) {
  return _overrides[figId]?.fields || {};
}
// Set/clear a single field. Empty string = clear that field's override.
function setOverrideField(figId, key, val) {
  if (!_overrides[figId]) _overrides[figId] = { fields: {} };
  if (val === '' || val == null) {
    delete _overrides[figId].fields[key];
    if (!Object.keys(_overrides[figId].fields).length) delete _overrides[figId];
  } else {
    _overrides[figId].fields[key] = val;
    // When reassigning to a new line, clear any group override so the figure
    // isn't orphaned in a group that doesn't exist in the new line.
    if (key === 'line') delete _overrides[figId].fields.group;
  }
  saveOverrides();
  // Re-apply so figById reflects the change immediately
  rebuildFigIndex();
  _derived.invalidate();   // v8.23 (#9): sorted lists / stats depend on year, line, group…
}
// Clear all overrides for a figure (revert to AF411 source data).
function clearOverrides(figId) {
  delete _overrides[figId];
  saveOverrides();
  // v8.23 (#9): applyOverrides restores the remembered catalog values. The
  // old reload-from-cache didn't revert anything once a sync had cached
  // the edited rows, and dropped figures added since the cache was written.
  rebuildFigIndex();
  _derived.invalidate();
}
window.setOverrideField = setOverrideField;
window.clearOverrides = clearOverrides;

// ─── Multi-Copy Schema (v4.42+) ─────────────────────────────────
// Each collection entry can hold multiple physical copies. Schema:
//   c = {
//     status: 'owned' | 'wishlist' | 'ordered' | 'for-sale',
//     copies: [{ id, condition?, paid?, notes?, variant? }, ...]
//   }
// Legacy entries (status + flat condition/paid/notes/variants) are
// migrated on load via migrateColl(). Reads go through getPrimaryCopy()
// which gracefully handles both shapes.

function isMigrated(c) { return c && Array.isArray(c.copies); }

function migrateEntry(c) {
  if (!c) return c;
  if (isMigrated(c)) return c;
  const out = {};
  if (c.status) out.status = c.status;
  out.copies = [];
  const hasPerCopyData = !!(c.condition || c.paid || c.notes || c.variants);
  const ownsPhysical = c.status === 'owned' || c.status === 'for-sale';
  if (hasPerCopyData || ownsPhysical) {
    const copy = { id: 1 };
    if (c.condition) copy.condition = c.condition;
    if (c.paid) copy.paid = c.paid;
    if (c.notes) copy.notes = c.notes;
    if (c.variants) copy.variant = c.variants;  // singular in new schema
    out.copies.push(copy);
  }
  // v8.04: entry-level fields survive the upgrade too — an old backup that
  // carried Order Details or a wishlist target price lost them here.
  for (const k of ['orderedFrom', 'orderedDate', 'orderedPaid', 'targetPrice', 'entryNotes']) {
    if (c[k] != null && c[k] !== '') out[k] = c[k];
  }
  return out;
}

// v7.41: figure-id aliases — old id → canonical id. Used when a duplicate
// catalog entry is merged away. First case: AF411 edited record #13924 in
// place, renaming "Battle for Eternia" to "Grayskull and Snake Mountain
// Strongholds"; sync_af411 (pre-v1.8) matched by full slug-id, saw a "new"
// figure, and appended a duplicate. The duplicate entry was removed from
// figures.json (the original id keeps the user-stable key and its already-
// downloaded image; the record itself now carries AF411's updated name and
// retail). Any user data saved against the duplicate id is remapped here on
// load. Photos are keyed separately and are not remapped — acceptable: the
// duplicate existed briefly and only a wishlisted (unowned) figure was
// plausible under it.
const FIG_ID_ALIASES = {
  'grayskull-and-snake-mountain-strongholds-13924': 'battle-for-eternia-13924',
};

function migrateColl(coll, info) {   // v8.25: info.changed = true when anything was rewritten
  const out = {};
  // Two passes so canonical entries always win scalar fields regardless of
  // key order in the stored object: non-aliased ids first, aliased second.
  const entries = Object.entries(coll || {});
  for (const aliasPass of [false, true]) {
    for (const [id, entry] of entries) {
      const isAlias = Object.prototype.hasOwnProperty.call(FIG_ID_ALIASES, id);
      if (isAlias !== aliasPass) continue;
      const canonical = isAlias ? FIG_ID_ALIASES[id] : id;
      const migrated = migrateEntry(entry);
      if (info && (isAlias || migrated !== entry)) info.changed = true;
      if (!out[canonical]) { out[canonical] = migrated; continue; }
      // Data under both the alias and the canonical id (rare): keep the
      // canonical entry's scalar fields, append the alias's copies with
      // re-issued ids so none collide.
      const base = out[canonical];
      let nextId = base.copies.reduce((m, c) => Math.max(m, Number(c.id) || 0), 0) + 1;
      for (const c of (migrated.copies || [])) base.copies.push({ ...c, id: nextId++ });
    }
  }
  return out;
}

// Returns the primary (first) copy with all its fields, or null if there
// are no copies. Falls back to flat-shape read for safety on un-migrated
// entries (defensive — should never happen post-init).
function getPrimaryCopy(c) {
  if (!c) return null;
  if (isMigrated(c)) return c.copies[0] || null;
  if (!c.condition && !c.paid && !c.notes && !c.variants) return null;
  return { id: 1, condition: c.condition, paid: c.paid, notes: c.notes, variant: c.variants };
}

// Convenience getters that read either schema. Safe to use anywhere a
// "what is the user's primary copy data?" question is being asked.
function copyCondition(c) { const p = getPrimaryCopy(c); return p ? p.condition : undefined; }
function copyPaid(c)      { const p = getPrimaryCopy(c); return p ? p.paid : undefined; }
function copyNotes(c)     { const p = getPrimaryCopy(c); return p ? p.notes : undefined; }
function copyVariant(c)   {
  const p = getPrimaryCopy(c);
  if (p && p.variant) return p.variant;
  // legacy plural fallback
  return c && c.variants;
}


// Number of copies for a single entry (0 for wishlist, 1+ for owned/for-sale).
function entryCopyCount(c) {
  if (!c) return 0;
  if (isMigrated(c)) return c.copies.length;
  if (c.status === 'owned' || c.status === 'for-sale') return 1;
  return 0;
}

function toggleHidden(key, quiet) {   // quiet: the caller redraws what changed
  const i = S.hiddenItems.indexOf(key);
  if (i >= 0) S.hiddenItems.splice(i, 1);
  else S.hiddenItems.push(key);
  S._hiddenKey = null;      // invalidate figIsHidden key cache
  _derived.invalidate();    // invalidate getStats/getSortedFigs cache
  store.set('motu-hidden', S.hiddenItems);
  if (!quiet) render();
}
function isLineFullyHidden(lineId) {
  // A line is fully hidden if the line itself is hidden
  return S.hiddenItems.includes(lineId);
}
function isSublineHidden(lineId, subKey) {
  return S.hiddenItems.includes(lineId + ':' + subKey);
}

// v6.43: return sublines for a line in user-defined order, hidden ones last.
// Falls back to SUBLINES declaration order for any keys not in the saved order.
// v8.73: inPlace keeps hidden ones where they are in the order (the unlocked list).
function getOrderedSublines(lineId, inPlace) {
  const subs = SUBLINES[lineId] || [];
  if (!subs.length) return subs;
  // v7.12: a per-device order (set via drag-and-drop in-app) takes
  // precedence over the canonical/admin order from loadouts.json when
  // present — it reflects the user's explicit intent on this device.
  const localOrder = S._localSublineOrder[lineId];
  const savedOrder = (localOrder && localOrder.length) ? localOrder : S._sublineOrder[lineId];
  if (!savedOrder || !savedOrder.length) {
    if (inPlace) return subs;
    // No saved order — still enforce hidden-last
    const vis = subs.filter(s => !isSublineHidden(lineId, s.key));
    const hid = subs.filter(s =>  isSublineHidden(lineId, s.key));
    return [...vis, ...hid];
  }
  // Build ordered list: saved keys first (in order), then any new keys not yet ordered
  const keyMap = new Map(subs.map(s => [s.key, s]));
  const ordered = savedOrder.map(k => keyMap.get(k)).filter(Boolean);
  const remaining = subs.filter(s => !savedOrder.includes(s.key));
  const all = [...ordered, ...remaining];
  if (inPlace) return all;
  // Hidden always at tail regardless of saved position
  const vis = all.filter(s => !isSublineHidden(lineId, s.key));
  const hid = all.filter(s =>  isSublineHidden(lineId, s.key));
  return [...vis, ...hid];
}
// Memoized: cache keyed on current hiddenItems signature. Reset whenever
// hiddenItems changes (via toggleHidden) or S.figs size changes.
// _hiddenKey is pre-computed and nulled on change, so the join only
// runs once per render cycle rather than once per figure.
let _hidCache = new Map();
let _hidCacheKey = '';
function figIsHidden(f) {
  // Cache key includes activeSubline so navigating into/out of a hidden subline busts it
  if (S._hiddenKey == null) S._hiddenKey = S.hiddenItems.length ? S.hiddenItems.join('|') : '';
  const cacheKey = S._hiddenKey + '\x00' + (S.activeSubline || '');
  if (_hidCacheKey !== cacheKey) { _hidCache = new Map(); _hidCacheKey = cacheKey; }
  const cached = _hidCache.get(f.id);
  if (cached !== undefined) return cached;
  let hidden = false;
  if (isLineFullyHidden(f.line)) hidden = true;
  else {
    const subs = SUBLINES[f.line];
    if (subs) {
      for (const sl of subs) {
        // Don't treat figures as hidden if we're actively browsing inside that subline
        if (sl.groups.includes(f.group) && isSublineHidden(f.line, sl.key)) {
          if (S.activeSubline === sl.key) { hidden = false; break; }
          hidden = true; break;
        }
      }
    }
  }
  _hidCache.set(f.id, hidden);
  return hidden;
}

// v4.87: migrate ordered-status fields into the first copy when a figure
// transitions from 'ordered' → 'owned'. Called from both setStatus() and
// cycleStatus() — previously only setStatus had this logic, so quick-cycling
// the status dot in list/grid view silently dropped orderedFrom/orderedPaid.
// Caller is responsible for having already flipped S.coll[id].status to 'owned'.
// v8.04: Order Details has had an Expected Date (YYYY-MM, entry.orderedDate)
// since v6.x, but nothing ever read it back. orderDue() turns it into what a
// collector checks: "Due Nov 2026", or overdue once that month has passed.
// Returns null when the entry isn't Ordered or has no usable date.
const _MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function orderDue(c) {
  if (!c || c.status !== 'ordered') return null;
  const m = /^(\d{4})-(\d{2})$/.exec(String(c.orderedDate || ''));
  if (!m) return null;
  const y = +m[1], mo = +m[2];
  if (mo < 1 || mo > 12) return null;
  const now = new Date();
  const overdue = y < now.getFullYear() || (y === now.getFullYear() && mo < now.getMonth() + 1);
  return { ym: m[1] + '-' + m[2], label: `${_MON[mo - 1]} ${y}`, overdue };
}

function migrateOrderedToOwned(id) {
  const entry = S.coll[id];
  if (!entry) return;
  if (!isMigrated(entry)) S.coll[id] = migrateEntry(entry);
  const e = S.coll[id];
  if (!e.copies || !e.copies.length) e.copies = [{id: 1}];
  const copy = e.copies[0];
  // v8.16: the order details now STAY on the entry. They used to be deleted
  // here, so tapping Owned and then back to Ordered (a mis-tap, or "not
  // arrived after all") showed an empty Order Details box. They're harmless
  // while Owned (only the Ordered tab shows them), and orderedFrom also feeds
  // Stats → By shop. The price copy is added once, never twice.
  // v8.50 (owner: notes are personal): the shop goes ONLY to Where Purchased.
  // It was also written into the copy's notes as "Ordered from: X" (v8.16,
  // before Where Purchased existed in v8.39). v8.51: moveOrderedFromNotes
  // moves those old lines into Where Purchased on load.
  if (e.orderedFrom && !copy.purchasedFrom) copy.purchasedFrom = e.orderedFrom;   // v8.39
  if (e.orderedPaid != null && e.orderedPaid !== '' && !copy.paid) copy.paid = String(e.orderedPaid);
}

// v8.16: shops for "Ordered From" — offered as suggestions, anything can be
// typed. getVendorOf also reads pre-v8.16 received orders, whose shop was
// moved into the copy's notes as "Ordered from: X".
const VENDOR_PRESETS = ['BBTS', 'Entertainment Earth', 'Walmart', 'Target', 'Amazon', 'eBay', 'Mercari',
  'Mattel Creations', 'Super7', 'GameStop', 'Toy Habits', 'Comic Shop', 'Convention', 'Local Store'];
function getVendorOf(c) {
  if (!c) return '';
  // v8.39: a copy's own "Where Purchased" wins once the figure is in hand.
  const pf = c.status !== 'ordered' && isMigrated(c) ? c.copies?.[0]?.purchasedFrom : '';
  if (pf && String(pf).trim()) return String(pf).trim();
  if (c.orderedFrom && String(c.orderedFrom).trim()) return String(c.orderedFrom).trim();
  const n = isMigrated(c) ? c.copies?.[0]?.notes : '';
  const m = n ? /^Ordered from: (.+)$/m.exec(n) : null;
  return m ? m[1].trim() : '';
}
// v8.51 (owner: "clean up the old Ordered from notes but populate the
// actual field"): v8.16–v8.49 wrote a received order's shop into the copy's
// notes as a line "Ordered from: X". Each such line now moves to that copy's
// Where Purchased — when it's blank, or already names the same shop — and
// leaves the notes. A line naming a different shop than Where Purchased
// stays, so nothing is lost. Runs on every load (nothing to do once clean;
// it also tidies an old backup restored later). The lines it removes are
// kept in localStorage motu-ordered-notes-moved, should one need restoring.
const _ORDERED_LINE = /^\s*Ordered from: (.+?)\s*$/;
// v8.59: the ActionFigure411 import wrote the shop into the notes as well, as
// "From: X" or "your note | From: X", and v8.51 didn't look for that. Those move
// only when `imported` is set: once per device, and for backups made before it.
// After that a "From: …" in the notes is the owner's own text and stays.
const _FROM_LINE = /^(?:(.*\S)\s*\|\s*)?From: (.+?)\s*$/;
const _AF411_SHOPS = new Map([['ee', 'Entertainment Earth'], ['mattel', 'Mattel Creations']]);   // its short names → this app's
const _shopName = s => { s = String(s || '').trim(); return _AF411_SHOPS.get(s.toLowerCase()) || s; };
function moveOrderedFromNotes(coll, imported = false) {
  const has = cp => cp && typeof cp.notes === 'string' && (cp.notes.includes('Ordered from: ') || (imported && cp.notes.includes('From: ')));
  let moved = 0, kept = 0;
  const log = [];
  for (const id in coll) {
    const e = coll[id];
    if (!isMigrated(e) || !e.copies.some(has)) continue;
    // New objects, never edits in place: at boot these entries are also the
    // stored copy the save baseline is taken from, and an in-place edit made
    // the cleanup look already saved — it was never written.
    const copies = e.copies.map(cp => {
      if (!has(cp)) return cp;
      const out = { ...cp }, before = moved;
      const lines = cp.notes.split('\n');
      const keep = [];
      for (const line of lines) {
        const m = _ORDERED_LINE.exec(line), from = !m && imported ? _FROM_LINE.exec(line) : null;
        if (!m && !from) { keep.push(line); continue; }
        const shop = m ? m[1] : _shopName(from[2]);
        const pf = String(out.purchasedFrom || '').trim();
        if (pf && _shopName(pf).toLowerCase() !== shop.toLowerCase()) { keep.push(line); kept++; continue; }
        if (!pf || from) out.purchasedFrom = shop;
        if (from?.[1]) keep.push(from[1]);   // the owner's own note before the " | "
        log.push({ id, copy: cp.id, line: line.trim() });
        moved++;
      }
      if (moved === before) return cp;
      const rest = keep.join('\n').replace(/^\n+/, '');   // the line was put first, above the owner's own notes
      if (rest.trim()) out.notes = rest; else delete out.notes;
      return out;
    });
    if (copies.some((cp, i) => cp !== e.copies[i])) coll[id] = { ...e, copies };
  }
  if (log.length) {
    try {
      const old = store.get('motu-ordered-notes-moved');
      store.set('motu-ordered-notes-moved', [...(Array.isArray(old) ? old : []), ...log].slice(-2000));
    } catch {}
  }
  return { moved, kept };
}
function getAllVendors() {
  const seen = new Map(VENDOR_PRESETS.map(v => [v.toLowerCase(), v]));
  const extra = [];
  const add = v => { v = String(v || '').trim(); if (v && !seen.has(v.toLowerCase())) { seen.set(v.toLowerCase(), v); extra.push(v); } };
  for (const id in S.coll) {
    const c = S.coll[id];
    add(getVendorOf(c));
    if (isMigrated(c)) (c.copies || []).forEach(cp => add(cp.purchasedFrom));   // v8.39
  }
  return [...VENDOR_PRESETS, ...extra.sort((a, b) => a.localeCompare(b))];
}

// v8.16: batch edit used to set "Loose Complete" / "Mint in Box" etc. without
// ticking the accessories the way the single-copy field does (updateCopy), so
// batch-edited figures still showed as missing accessories. Same rule, shared.
function autofillCopyAccessories(id, cp) {
  if (!cp || !AUTOFILL_CONDITIONS.has(cp.condition)) return cp;
  const loadout = getLoadout(id);
  if (!loadout || !loadout.length) return cp;
  const have = new Set(Array.isArray(cp.accessories) ? cp.accessories : []);
  let added = 0;
  for (const name of loadout) if (!have.has(name)) { have.add(name); added++; }
  return added ? { ...cp, accessories: [...have] } : cp;
}

// v8.19 (audit C1): a copy that holds nothing but its id and the auto-stamped
// acquired date is a placeholder, not a record. Un-owning a figure used to
// leave that placeholder behind, so the entry never went away and — because
// the date is only stamped when empty — owning the figure again months later
// kept the OLD date. A copy with any real detail, or a photo linked to it,
// is kept.
function _isBareCopy(id, cp) {
  if (!cp || typeof cp !== 'object') return true;
  for (const k in cp) {
    if (k === 'id' || k === 'acquired') continue;
    const v = cp[k];
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
    return false;
  }
  const links = getPhotoCopyMap()?.[id];
  if (links) for (const n in links) if (Number(links[n]) === Number(cp.id)) return false;
  return true;
}
function _dropBareCopies(id) {
  const e = S.coll[id];
  if (!e || !Array.isArray(e.copies) || !e.copies.length) return;
  const kept = e.copies.filter(cp => !_isBareCopy(id, cp));
  if (kept.length !== e.copies.length) S.coll[id] = { ...e, copies: kept };
}

// v8.22 (review #62): ONE status change for every path — the detail pills
// (setStatus), the row menu (ctxSetStatus) and batch select (batchSetStatus).
// The dot and batch kept their own copies of this logic; the dot's "clear"
// left placeholder copies behind and logged no history event, so Stats →
// activity missed it and re-owning kept a months-old acquired date.
// status '' / null clears. Mutates S.coll, logs the event and the recents
// list in memory; the caller saves, persists recents and handles the UI.
function _todayMMYYYY() {
  const d = new Date();
  return String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
}
function applyStatusChange(id, status) {
  const wasStatus = S.coll[id]?.status;
  if (!status) {
    if (S.coll[id]) {
      if (!isMigrated(S.coll[id])) S.coll[id] = migrateEntry(S.coll[id]);
      const e = { ...S.coll[id] };
      delete e.status;
      S.coll[id] = e;
      _dropBareCopies(id);   // v8.19: see _isBareCopy
      // No remaining ownership signal (no status, no copies) → drop the entry.
      if (!S.coll[id].copies || S.coll[id].copies.length === 0) delete S.coll[id];
    }
  } else {
    if (!S.coll[id]) S.coll[id] = {};
    if (!isMigrated(S.coll[id])) S.coll[id] = migrateEntry(S.coll[id]);
    if (!S.coll[id].copies) S.coll[id].copies = [];
    // v8.19: an entry with no status can still carry a placeholder copy left
    // by an older version's un-own. Drop it so the date below is stamped fresh
    // and a Wishlist/Ordered entry doesn't start life with a copy.
    if (!wasStatus) _dropBareCopies(id);
    S.coll[id] = { ...S.coll[id], status };
    // v4.90: owned/for-sale always has at least one copy slot.
    // v8.95 FIX: is it here since today? Not when it was For Sale, nor when there
    // was a copy with details already (Owned, tapped away and back): the date was
    // left blank on purpose, and got this month.
    const fresh = wasStatus !== 'for-sale' && _isBareCopy(id, S.coll[id].copies?.[0]);
    if ((status === 'owned' || status === 'for-sale') &&
        (!S.coll[id].copies || S.coll[id].copies.length === 0)) {
      S.coll[id] = { ...S.coll[id], copies: [{ id: nextCopyId(null, id) }] };
    }
    // Ordered → owned carries the order details into the copy.
    // (v8.71: and straight to For Sale, which also means it's here.)
    if (wasStatus === 'ordered' && (status === 'owned' || status === 'for-sale')) migrateOrderedToOwned(id);
    // v6.39: auto-stamp 'acquired' (MM/YYYY) on copy 1 when the figure first
    // becomes owned. Never overwrites an existing date.
    if (status === 'owned' && wasStatus !== 'owned' && fresh) {
      const cps = S.coll[id]?.copies || [];
      if (cps.length > 0 && !cps[0].acquired) {
        cps[0] = { ...cps[0], acquired: _todayMMYYYY() };
        S.coll[id] = { ...S.coll[id], copies: [...cps] };
      }
    }
  }
  const newStatus = S.coll[id]?.status;
  logStatusEvent(id, wasStatus, newStatus);   // v6.31: stat-history chart
  S._recentChanges = [id, ...S._recentChanges.filter(x => x !== id)].slice(0, 10);
  return { wasStatus, newStatus };
}

function setStatus(id, status, plus) {   // `plus`: from a list's + Own button (v8.71)
  const prevColl = _clone(S.coll[id] || {}), was = S.coll[id]?.status;
  // Tapping the active status toggles it off.
  applyStatusChange(id, S.coll[id]?.status === status ? '' : status);
  saveColl(); haptic();
  saveRecent();
  const fig = figById(id);
  const name = fig ? fig.name : id;
  const newStatus = S.coll[id]?.status;
  // On the detail screen, the user sees the status change immediately in-place —
  // no toast needed, and we don't want a full main-screen render (which causes
  // the detail screen to scroll back to top when renderDetail re-fires).
  const onDetail = S.screen === 'figure' && S.activeFig && S.activeFig.id === id;
  // v8.70: first Owned or Ordered → ask for the details. The guide shows the
  // Undo message itself, once it closes.
  const asks = window.quickWants?.(id, was);
  if (!onDetail) {
    if (asks || (newStatus && window.tourOwns?.(id))) { /* see above; the tour says it, and offers to remove it (v8.95: that one figure, no other) */ }
    else if (newStatus) toastUndo(`✓ ${name} → ${STATUS_LABEL[newStatus]}`, id, prevColl);
    else toastUndo(`✗ ${name} cleared`, id, prevColl);
    triggerPulse(id, newStatus);
    if (!patchFigRow(id)) render();
  } else if (!newStatus) {
    // v7.97: tapping the ACTIVE status pill on the detail screen clears it —
    // for Wishlist/Ordered (no copies) that deletes the whole entry (target
    // price, order details). The list rows always offered Undo; the detail
    // path had none. Offer it only when the status was cleared, so ordinary
    // status changes on the detail screen stay toast-free.
    toastUndo(`✗ ${name} cleared`, id, prevColl);
  }
  // Check completion celebrations (kept on detail too — confetti is the reward)
  // v8.95 FIX: not before "Not yours yet?" (dropQuick does it): the last one of a line was celebrated, then turned out to be Ordered.
  if (newStatus === 'owned' && fig && !(asks && plus && !was)) checkCompletion(fig);
  if (asks) window.openQuick(id, was, prevColl, plus);
}

// v7.28: removed updateColl() + updateCollDebounced() + their half of
// flushFieldDebounces() — confirmed dead. The multi-copy migration made
// every actual field write go through updateCopy()/updateCopyDebounced()
// instead (copy-level, not collection-level); nothing outside this file
// called either of these, and nothing inside it did either once you
// exclude their own now-removed debounce/flush plumbing.
// v7.41: PER_COPY_FIELDS removed too — its only real consumer was the
// updateColl() removed above; it then sat exported-but-unused (and
// imported-but-unused in render.js) for thirteen versions. Confirmed no
// consumer anywhere (js/, html tools, scripts) before deletion.

// v6.23: conditions that imply the copy contains all loadout accessories.
// MIB/MOC/New-Sealed are packaged; Loose Complete is a user assertion.
// Used by updateCopy to auto-fill cp.accessories with the full loadout.
const AUTOFILL_CONDITIONS = new Set([
  'Mint in Box', 'Mint on Card', 'New/Sealed', 'Loose Complete',
]);

// ─── Multi-Copy Operations (v4.43) ───────────────────────────────
// addCopy / removeCopy / updateCopy work directly on the copies array
// by stable copy id (cp.id), not array index — so DOM and array stay
// in sync even after reorders/deletions.

// v8.95 FIX: never a number that a sold or removed copy's photos, or its "not sure"
// answers, still go by: the next copy came with the sold one's photos.
function nextCopyId(c, id) {
  const skips = Object.keys(fillSkips()).filter(k => k.startsWith(id + '|')).map(k => k.slice(k.lastIndexOf('|') + 1));
  const used = [...(isMigrated(c) ? c.copies.map(cp => cp.id) : []), ...Object.values(getPhotoCopyMap()?.[id] || {}), ...skips];
  return used.reduce((m, n) => Math.max(m, Number(n) || 0), 0) + 1;
}

window.addCopy = id => {
  let c = S.coll[id];
  if (!c) {
    // Tapping "add copy" on an entry with no status yet — assume owned.
    c = { status: 'owned', copies: [] };
  } else if (!isMigrated(c)) {
    c = migrateEntry(c);
  } else {
    c = {...c, copies: [...c.copies]};
  }
  // v6.39: stamp acquired with current MM/YYYY for the new copy.
  const d = new Date();
  const stamp = String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
  const newId = nextCopyId(c, id);
  c.copies.push({ id: newId, acquired: stamp });
  S.coll[id] = c;
  saveColl();
  haptic();
  // Re-render just the status block so the new copy card appears
  // without scrolling the detail screen back to top.
  patchDetailStatus();
  // v8.67: straight to its form. v8.95 FIX: which belongs to the figure's page; from a list's menu it opened empty.
  if (S.screen === 'figure' && S.activeFig?.id === id) window.openEditCopy?.(id, newId);
  else if (!patchFigRow(id)) render();
};

window.removeCopy = async (id, copyId) => {
  // v7.27: see the matching comment in updateCopy — copyId from a DOM
  // dataset read is always a string, cp.id is always a number.
  copyId = Number(copyId);
  const c = S.coll[id];
  if (!c || !isMigrated(c)) return;
  const cp = c.copies.find(x => x.id === copyId);
  if (!cp) return;
  // v8.03: no confirm dialog — the removal happens and an Undo toast can put
  // the copy back with all its data (empty copies still go silently).
  const hasData = cp.condition || cp.paid || cp.notes || cp.variant || cp.location || cp.purchasedFrom || cp.origin || cp.acquired   // v8.48: + Where Purchased, Country of Origin, Acquired
    || (Array.isArray(cp.accessories) && cp.accessories.length);
  const prevEntry = _clone(c);
  const newCopies = c.copies.filter(x => x.id !== copyId);
  // If this was the last copy and the figure is owned, leave a single
  // empty copy so the form is still editable. The user can change status
  // to wishlist if they no longer own one.
  if (newCopies.length === 0 && (c.status === 'owned' || c.status === 'for-sale')) {
    newCopies.push({ id: nextCopyId(c, id) });   // v8.98: not the removed one's photos
  }
  S.coll[id] = {...c, copies: newCopies};
  saveColl();
  haptic();
  patchDetailStatus();
  if (hasData) toastUndo('✓ Copy removed', id, prevEntry);
};

// v7.90: acquired dates are MM/YYYY and must not be in the future. A typo
// (2056 for 2026) sailed straight into Stats → Spend by Year with no way to
// trace it. Empty is valid — the field is optional.
function acquiredIsValid(v) {
  if (!v) return true;
  if (/^\d{4}$/.test(v)) return +v >= 1950 && +v <= new Date().getFullYear();   // v8.72: just the year
  const m = String(v).match(/^(\d{1,2})\/(\d{4})$/);
  if (!m) return false;
  const mo = +m[1], y = +m[2], now = new Date();
  if (mo < 1 || mo > 12 || y < 1950) return false;
  return y < now.getFullYear() || (y === now.getFullYear() && mo <= now.getMonth() + 1);
}
window.acquiredIsValid = acquiredIsValid;

window.updateCopy = (id, copyId, key, val, opts) => {
  // v7.27: copyId arrives as a string from every real call site — it's
  // read from a DOM data-* attribute (dataset.* is always a DOMStringMap,
  // strings only) — but cp.id is a number (nextCopyId() does arithmetic).
  // `x.id === copyId` below is strict equality, so 1 === '1' is false and
  // the lookup silently failed for every copy-field edit. Reported as
  // "price paid and condition not saving" — those are the two fields most
  // people touch right after marking something owned, but this same
  // mismatch affects every function that looks a copy up by id (see the
  // matching fix in removeCopy/addAccessory/removeAccessory/
  // openAccessoryPicker below). Coercing here also fixes the debounced
  // path for free — updateCopyDebounced stores and replays whatever type
  // it was given, so fixing only the call sites wouldn't have caught it.
  copyId = Number(copyId);
  const c = S.coll[id];
  if (!c) return;
  // Auto-migrate (defensive — shouldn't happen post-v4.42 init).
  let next = isMigrated(c) ? {...c, copies: c.copies.map(cp => ({...cp}))} : migrateEntry(c);
  if (!next.copies) next.copies = [];
  let cp = next.copies.find(x => x.id === copyId);
  if (!cp) {
    // Copy id no longer exists (race with removeCopy?). Bail.
    return;
  }
  if (val === '' || val == null) delete cp[key];
  else {
    // v6.39: validate 'acquired' as MM/YYYY (or empty). Reject obviously
    // malformed input — we use this for date-bucketing in the Stats
    // chart, so 'maybe-a-date' strings would silently produce 'NaN/NaN'
    // bars. Toast on invalid so the user knows we ignored it.
    if (key === 'acquired' && /^\d{4}$/.test(val) && acquiredIsValid(val)) cp[key] = val;   // v8.72: just the year
    else if (key === 'acquired') {
      const m = String(val).trim().match(/^(\d{1,2})\/(\d{4})$/);
      if (!m) {
        toast?.('✗ Date must be MM/YYYY or just the year (e.g. 04/2024 or 2024)');
        return;
      }
      const mm = parseInt(m[1], 10);
      const yy = parseInt(m[2], 10);
      if (mm < 1 || mm > 12 || yy < 1900 || yy > 2100) {
        toast?.('✗ Invalid date');
        return;
      }
      cp[key] = String(mm).padStart(2, '0') + '/' + yy;
    } else {
      cp[key] = val;
    }
  }

  // v6.23: auto-fill accessories when the condition is set to a value that
  // implies a complete copy. MIB/MOC/New-Sealed = sealed in packaging,
  // assumed to contain everything. Loose Complete = user is asserting all
  // accessories are present. We populate cp.accessories with the full
  // loadout (including paper goods, since the user may want to start
  // "all marked" and uncheck specific items).
  //
  // We DON'T overwrite an existing accessories list — only add missing
  // items. This avoids destroying data the user explicitly tracked.
  //
  // Skipped when opts.skipAutofill is true — used by maybeSuggestConditionForCopy
  // which auto-flips condition based on accessories already being complete.
  // Without the skip, the user would see two toasts in a row ("Marked Loose
  // Complete" + "Marked N accessories") and we'd add paper goods they may
  // not actually have.
  const skipAutofill = !!(opts && opts.skipAutofill);
  if (key === 'condition' && AUTOFILL_CONDITIONS.has(val) && !skipAutofill) {
    const loadout = getLoadout(id);
    if (loadout && loadout.length) {
      const existing = new Set(Array.isArray(cp.accessories) ? cp.accessories : []);
      let added = 0;
      for (const name of loadout) {
        if (!existing.has(name)) { existing.add(name); added++; }
      }
      if (added > 0) {
        cp.accessories = [...existing];
        // Informational toast — non-blocking, surfaces what changed.
        if (!opts?.quiet) try { toast(`✓ Marked ${added} accessor${added === 1 ? 'y' : 'ies'} present`); } catch {}
      }
    }
  }

  S.coll[id] = next;
  saveColl();
  // v4.91: if the key is 'location', refresh the datalist so the value is
  // immediately available as a suggestion in other copies' location inputs
  // within the same detail view.
  if (key === 'location') {
    const dl = document.getElementById('locationSuggestions');
    if (dl) {
      dl.innerHTML = getAllLocations().map(l => `<option value="${esc(l)}"></option>`).join('');
    }
  }
  // v6.23: if condition just changed to an autofill condition and we
  // populated accessories, the detail screen needs to re-render so the
  // newly-checked accessory chips appear. patchDetailStatus is the
  // lightweight refresh path used elsewhere in this module.
  if (key === 'condition' && AUTOFILL_CONDITIONS.has(val) && !skipAutofill) {
    patchDetailStatus();
  }
};

// Copy-field debounce. See flushFieldDebounces().
window.updateCopyDebounced = (id, copyId, key, val) => {
  debounceSave('field:copy:' + id + ':' + copyId + ':' + key, () => window.updateCopy(id, copyId, key, val), 400);   // v8.22: registry
};

// Update ordered-status fields (orderedFrom, orderedDate, orderedPaid).
// These live on the collection entry directly, not on a copy.
window.updateOrderedField = (id, key, val) => {
  const c = S.coll[id];
  if (!c) return;
  const next = {...c};
  if (val === '' || val == null) delete next[key];
  else next[key] = val;
  S.coll[id] = next;
  saveColl();
};

// v8.16: notes on the Wishlist / Ordered tabs. Before a figure has ever had a
// copy they live on the entry (entryNotes, carried into copy 1 when it
// becomes Owned); once a copy exists they ARE copy 1's notes, so every tab
// shows and edits the same text.
window.updateEntryNotes = (id, val) => {
  cancelDebounced('field:entry:' + id);
  const c = S.coll[id];
  if (!c) return;
  const cp0 = isMigrated(c) && c.copies && c.copies[0];
  if (cp0) window.updateCopy(id, cp0.id, 'notes', val);
  else window.updateOrderedField(id, 'entryNotes', String(val || '').trim() ? val : '');
};
window.updateEntryNotesDebounced = (id, val) => {
  debounceSave('field:entry:' + id, () => window.updateEntryNotes(id, val), 400);   // v8.22: registry (was not flushed on close)
};

// ─── Accessories + Location (v4.87) ──────────────────────────────
// Per-copy accessories array and free-text location field. Stored as
// cp.accessories = ['Power Sword', 'Cape', ...] and cp.location = 'Shelf A'.
// updateCopy already supports arbitrary keys, so add/remove just mutate
// the array and re-save.

// Collect all distinct location strings in use across the entire collection,
// sorted alphabetically. Used to populate the <datalist> for autocomplete.
function getAllLocations() {
  const set = new Set();
  for (const id in S.coll) {
    const e = S.coll[id];
    if (!e || !e.copies) continue;
    for (const cp of e.copies) {
      if (cp && cp.location) set.add(cp.location);
    }
  }
  return [...set].sort((a,b) => a.localeCompare(b));
}

// v6.03 / v6.04: After an accessory add/remove, if the copy crossed the
// "all loadout items present" threshold in either direction, automatically
// flip the condition to match and show an informational toast.
//
// v6.03 originally surfaced this as an action toast ("Mark Loose Complete?")
// requiring a tap. v6.04 changes to auto-apply: the toast disappeared too
// fast in the original implementation, and the action is small enough that
// a confirm step adds friction without protecting the user (the change is
// trivially reversible by editing the condition dropdown). The informational
// toast still surfaces what happened so the user can correct it if undesired.
//
// Skipped entirely when:
//   - no loadout exists for this figure (nothing to be complete against)
//   - condition is sealed/mint (those track packaging, not loose contents)
//   - the new condition would equal the current condition (no-op)
//
// `prevComplete` is the completeness state captured BEFORE the accessory
// list was mutated. `nextCp` is the migrated copy after the mutation.
function maybeSuggestConditionForCopy(figId, copyId, nextCp, prevComplete) {
  if (!nextCp) return;
  const cond = nextCp.condition || '';
  if (SEALED_CONDITIONS.has(cond)) return;
  const after = getCopyCompleteness(figId, nextCp);
  if (!after) return; // no loadout
  // Only act on transitions: incomplete → complete, or complete → incomplete.
  // v6.23: pass skipAutofill so updateCopy doesn't try to auto-add paper
  // goods on top of the user's just-completed required items (would chain
  // a second "Marked N accessories" toast and add items the user may not
  // actually have).
  if (after.complete && !prevComplete && cond !== 'Loose Complete') {
    window.updateCopy(figId, copyId, 'condition', 'Loose Complete', { skipAutofill: true });
    toast('✓ Marked Loose Complete');
  } else if (!after.complete && prevComplete && cond === 'Loose Complete') {
    window.updateCopy(figId, copyId, 'condition', 'Loose Incomplete', { skipAutofill: true });
    toast('✓ Marked Loose Incomplete');
  }
}

window.addAccessory = (figId, copyId, name) => {
  if (!name) return;
  // v7.27: see the matching comment in updateCopy.
  copyId = Number(copyId);
  const c = S.coll[figId];
  if (!c || !isMigrated(c)) return;
  // Capture completeness BEFORE the mutation so the suggestion logic can
  // detect the threshold-crossing accurately.
  const prevCp = c.copies.find(x => x.id === copyId);
  const prevState = prevCp ? getCopyCompleteness(figId, prevCp) : null;
  const prevComplete = !!(prevState && prevState.complete);
  const next = {...c, copies: c.copies.map(cp => ({...cp}))};
  const cp = next.copies.find(x => x.id === copyId);
  if (!cp) return;
  const list = Array.isArray(cp.accessories) ? [...cp.accessories] : [];
  if (!list.includes(name)) list.push(name);
  cp.accessories = list;
  S.coll[figId] = next;
  saveColl();
  maybeSuggestConditionForCopy(figId, copyId, cp, prevComplete);
  // Picker is open — re-render it so the checkmark appears. If we're not
  // in the picker (e.g. custom-add flow), fall back to detail re-render.
  if (S.sheet === 'accessoryPicker') renderSheetBody();
  else if (S.sheet === 'missingAcc') { window.refreshSheetBody?.(); patchFigRow(figId); }   // v8.65
  else patchDetailStatus();
};

window.removeAccessory = (figId, copyId, idx) => {
  // v7.27: see the matching comment in updateCopy.
  copyId = Number(copyId);
  const c = S.coll[figId];
  if (!c || !isMigrated(c)) return;
  const prevCp = c.copies.find(x => x.id === copyId);
  const prevState = prevCp ? getCopyCompleteness(figId, prevCp) : null;
  const prevComplete = !!(prevState && prevState.complete);
  const next = {...c, copies: c.copies.map(cp => ({...cp}))};
  const cp = next.copies.find(x => x.id === copyId);
  if (!cp || !Array.isArray(cp.accessories)) return;
  const list = [...cp.accessories];
  list.splice(idx, 1);
  if (list.length) cp.accessories = list;
  else delete cp.accessories;  // keep entries clean — no empty arrays
  S.coll[figId] = next;
  saveColl();
  haptic();
  maybeSuggestConditionForCopy(figId, copyId, cp, prevComplete);
  // v4.91: if the accessory picker is open, re-render the picker body so the
  // tapped item's checkmark disappears immediately. Previously only addAccessory
  // did this, which meant tapping to REMOVE appeared to do nothing until a
  // subsequent tap on another item triggered the refresh.
  if (S.sheet === 'accessoryPicker') renderSheetBody();
  else if (S.sheet === 'missingAcc') { window.refreshSheetBody?.(); patchFigRow(figId); }   // v8.65
  else patchDetailStatus();
};

// Called from the picker sheet when the user taps one of the canonical
// accessories. Toggles membership: adds if missing, removes if present.
window.toggleAccessoryInPicker = name => {
  const figId = S._accPickFigId, copyId = S._accPickCopyId;
  if (!figId || copyId == null) return;
  const c = S.coll[figId];
  if (!c || !isMigrated(c)) return;
  const cp = c.copies.find(x => x.id === copyId);
  if (!cp) return;
  const list = Array.isArray(cp.accessories) ? cp.accessories : [];
  const idx = list.indexOf(name);
  if (idx >= 0) window.removeAccessory(figId, copyId, idx);
  else window.addAccessory(figId, copyId, name);
  haptic();
};

// v8.38: picker Find box.
window.toggleAccPickerFind = () => {
  S._accPickQ = S._accPickQ == null ? '' : null;
  renderSheetBody();
  if (S._accPickQ != null) document.getElementById('accPickerFind')?.focus();
};
window.filterAccPicker = q => {
  S._accPickQ = q;
  const needle = String(q || '').trim().toLowerCase();
  let shown = 0;
  document.querySelectorAll('.sheet-body .acc-picker-item').forEach(b => {
    const hit = !needle || String(b.dataset.accName || '').toLowerCase().includes(needle);
    b.hidden = !hit;
    if (hit) shown++;
  });
  const none = document.querySelector('.sheet-body .acc-find-none');
  if (none) none.hidden = !(needle && !shown);
};

window.addCustomAccessory = () => {
  const input = document.getElementById('accPickerCustomInput');
  if (!input) return;
  const val = input.value.trim();
  if (!val) return;
  window.addAccessory(S._accPickFigId, S._accPickCopyId, val);
  input.value = '';
  haptic();
};

window.openAccessoryPicker = (figId, copyId) => {
  // v7.27: see the matching comment in updateCopy. This is the source of
  // S._accPickCopyId, which toggleAccessoryInPicker() and
  // renderAccessoryPickerSheet() both read back out later — fixing the
  // type here covers both of those transitively.
  S._accPickFigId = figId;
  S._accPickCopyId = Number(copyId);
  S._accPickQ = null;   // v8.38: Find box starts closed
  openSheet('accessoryPicker');
};

// Lightweight re-render of just the sheet body — used by the picker so
// toggling an accessory updates the checkmarks without rebuilding the
// whole app. Falls back to full render() if the body element is missing.
function renderSheetBody() {
  const body = document.querySelector('.sheet-body');
  if (!body || S.sheet !== 'accessoryPicker') { render(); return; }
  body.innerHTML = renderAccessoryPickerSheet();
}

function renderAccessoryPickerSheet() {
  const figId = S._accPickFigId, copyId = S._accPickCopyId;
  const c = figId ? S.coll[figId] : null;
  const cp = (c && isMigrated(c)) ? c.copies.find(x => x.id === copyId) : null;
  const current = (cp && Array.isArray(cp.accessories)) ? cp.accessories : [];
  const currentSet = new Set(current);
  // v5.03: per-figure accessory availability list. If set for this figId,
  // the picker only offers those (plus anything already on the copy or
  // custom-added). Useful for "Battle Armor He-Man only came with Sword,
  // Battle Axe, and mini comic" — limit the picker to those three.
  // v5.03 / v6.03: per-figure loadout. Source priority is local override
  // (motu-acc-avail) > repo loadouts.json. The picker's *normal* mode reads
  // the merged loadout via getLoadout() so users see the same offer list
  // whether the loadout came from their device or from the repo. Admin mode
  // edits the local override only — the repo file is read-only and shipped
  // via the loadout-editor tool.
  const localAvail = getAccAvail();
  const figAvailLocal = localAvail[figId];   // local override only (admin edits this)
  const figLoadout = getLoadout(figId);      // merged: local || repo (normal mode reads this)
  const adminMode = !!S._accPickAdmin;
  // v7.69: the picker sorts alphabetically at DISPLAY time (user request —
  // the thematic order made items hard to find in a long flat list).
  // ACCESSORIES itself keeps its thematic order (it doubles as the
  // canonical/docs order and other consumers read it); 'Other' pins last
  // regardless. slice() before sort everywhere — getLoadout() can return
  // the stored loadout array by reference and display order must never
  // mutate stored data.
  const accSort = (a, b) => a === 'Other' ? 1 : b === 'Other' ? -1 : a.localeCompare(b);
  // In admin mode, ALL global accessories are listed with the figure's
  // available subset checked. Tapping toggles inclusion in the available
  // list (does NOT touch what's on the copy).
  let h = '';
  if (!cp) {
    return '<div class="text-dim text-sm" style="padding:20px;text-align:center">Copy no longer exists.</div>';
  }
  // v6.26: jsArg now imported from state.js — local declaration removed.

  // Header / mode toggle
  if (adminMode) {
    h += `<div class="text-dim text-sm" style="margin-bottom:8px;line-height:1.5">
      Editing the shipped-with loadout for this figure. Selected items are tracked for completeness on every copy and limit what's offered when checking off accessories. Leave all unchecked to allow everything (no completeness tracking).
    </div>
    <div style="display:flex;gap:6px;margin-bottom:10px">
      <button data-action="acc-picker-back" style="padding:7px 12px;border-radius:8px;border:1px solid var(--bd);background:var(--bg3);color:var(--t1);font-size:12px">‹ Back to Picker</button>
      <button data-action="acc-reset-avail" data-fig-id="${esc(figId)}" style="padding:7px 12px;border-radius:8px;border:1px solid var(--bd);background:var(--bg3);color:var(--t3);font-size:12px">Reset to All</button>
    </div>`;
  } else {
    h += `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
      <div class="text-dim text-sm">Tap to toggle. ${figLoadout ? '<span style="color:var(--acc)">Loadout active — completeness tracked.</span>' : 'Added items apply to this copy only.'}</div>
      <button data-action="acc-picker-edit-loadout" title="Edit shipped-with loadout" style="padding:5px 10px;border-radius:8px;border:1px solid var(--bd);background:var(--bg3);color:var(--t3);font-size:11px;font-weight:600">⚙ Edit Loadout</button>
    </div>`;
  }

  // v8.38: 🔍 Find toggle — the list is long. S._accPickQ is the query while
  // the box is open (null = closed). Items are hidden, never removed, so
  // ticks are unaffected; filterAccPicker() re-applies it live as you type
  // without rebuilding the sheet (which would drop the keyboard).
  const findOpen = S._accPickQ != null;
  h += `<div class="acc-find-row">
    <button class="acc-find-btn${findOpen ? ' on' : ''}" data-action="acc-picker-find-toggle" aria-pressed="${findOpen}" title="Find an accessory">🔍 Find</button>
    <input type="search" class="acc-find-input" id="accPickerFind" placeholder="Find accessory…" aria-label="Find accessory" autocomplete="off"
           value="${esc(S._accPickQ || '')}" data-input-action="acc-picker-find"${findOpen ? '' : ' hidden'}>
  </div>`;
  const findQ = findOpen ? S._accPickQ.trim().toLowerCase() : '';
  let findShown = 0;
  const findHide = name => {
    if (findQ && !String(name).toLowerCase().includes(findQ)) return ' hidden';
    findShown++;
    return '';
  };
  h += `<div class="acc-picker-list">`;
  if (adminMode) {
    const figAvailSet = new Set(figAvailLocal || []);
    ACCESSORIES.slice().sort(accSort).forEach(name => {
      const on = figAvailSet.has(name);
      h += `<button class="acc-picker-item${on ? ' selected' : ''}" data-action="acc-toggle-avail" data-acc-name="${esc(name)}"${findHide(name)}>
        <span>${esc(name)}</span>
        ${on ? '<span class="acc-picker-check">✓</span>' : ''}
      </button>`;
    });
  } else {
    const customSelected = current.filter(a => !ACCESSORIES.includes(a) && !(S._repoCustomAccessories || []).includes(a));
    customSelected.sort(accSort);  // fresh array from filter() — safe to sort in place
    customSelected.forEach(name => {
      h += `<button class="acc-picker-item selected" data-action="acc-toggle-in-picker" data-acc-name="${esc(name)}"${findHide(name)}>
        <span>${esc(name)}</span>
        <span class="acc-picker-check">✓</span>
      </button>`;
    });
    let offerList;
    if (figLoadout && figLoadout.length) {
      offerList = figLoadout;
    } else {
      const repoCust = (S._repoCustomAccessories || []).filter(n => !ACCESSORIES.includes(n));
      offerList = [...ACCESSORIES, ...repoCust];
    }
    offerList.slice().sort(accSort).forEach(name => {
      const on = currentSet.has(name);
      h += `<button class="acc-picker-item${on ? ' selected' : ''}" data-action="acc-toggle-in-picker" data-acc-name="${esc(name)}"${findHide(name)}>
        <span>${esc(name)}</span>
        ${on ? '<span class="acc-picker-check">✓</span>' : ''}
      </button>`;
    });
  }
  h += `</div>`;
  h += `<div class="acc-find-none text-dim text-sm"${findQ && !findShown ? '' : ' hidden'}>No match.${adminMode ? '' : ' Type it below to add it.'}</div>`;
  if (!adminMode) {
    h += `<div class="acc-picker-custom">
      <input type="text" id="accPickerCustomInput" placeholder="Custom accessory…" maxlength="60"
             data-keydown-action="acc-picker-add-on-enter">
      <button data-action="acc-picker-add-custom">Add</button>
    </div>`;
  }
  h += `<div style="margin-top:14px;display:flex;justify-content:flex-end">
    <button data-action="acc-picker-done" style="padding:10px 18px;border-radius:10px;background:var(--bg3);border:1px solid var(--bd);color:var(--t1);font-size:13px;font-weight:600">Done</button>
  </div>`;
  return h;
}

// v5.03: per-figure accessory availability
const ACC_AVAIL_KEY = 'motu-acc-avail';
// v8.25 (review #15): kept in memory. Every owned row asked for it at least
// twice per render (getLoadout → getCopyCompleteness), each time a
// localStorage read + JSON.parse — over 1,200 per render on a big Collection
// tab. Loaded once; saveAccAvail and backup restore keep it current.
let _accAvail = null;
function getAccAvail() {
  if (!_accAvail) _accAvail = store.get(ACC_AVAIL_KEY) || {};   // v8.24 (#46)
  return _accAvail;
}
function saveAccAvail(map) {
  _accAvail = map;
  return store.set(ACC_AVAIL_KEY, map);
}
window.toggleAccAvail = name => {
  const figId = S._accPickFigId; if (!figId) return;
  const all = getAccAvail();
  const list = new Set(all[figId] || []);
  if (list.has(name)) list.delete(name); else list.add(name);
  if (list.size === 0) delete all[figId];
  else all[figId] = [...list];
  saveAccAvail(all);
  renderSheetBody();
};
window.resetAccAvail = figId => {
  const all = getAccAvail();
  delete all[figId];
  saveAccAvail(all);
  renderSheetBody();
};

// ─── Loadouts + Completeness (v6.03) ─────────────────────────────
// "Loadout" = the canonical list of accessories a figure shipped with.
// Source priority: local override (motu-acc-avail) > repo (loadouts.json).
// String entries today (v6.03). v6.04 may extend to {name, required} objects;
// getLoadout will normalize both shapes.
//
// Returns null when no loadout is known for this figId. Callers MUST handle
// null — UI features (completeness badge, missing row, condition suggestion)
// stay silent when no loadout exists, preserving v6.02 behavior.
function getLoadout(figId) {
  if (!figId) return null;
  const local = getAccAvail()[figId];
  const repo = (S._repoLoadouts || {})[figId];
  const base = (Array.isArray(local) && local.length) ? local.slice()
    : (Array.isArray(repo) && repo.length) ? repo.slice() : null;
  // v8.35: a part figure's BAF piece is one of its accessories — shown with
  // them, ticked per copy, and counted toward completeness. Not stored in
  // the loadout itself, so editing the loadout never duplicates it.
  const piece = bafPieceName(figById(figId));
  if (!piece) return base;
  const out = base || [];
  if (!out.includes(piece)) out.push(piece);
  return out;
}

// Computes how complete a copy is against its figure's loadout.
// Returns null when no loadout exists (caller renders nothing).
// Otherwise returns {have, total, pct, missing[], complete} where:
//   have     = how many loadout items are present on this copy
//   total    = loadout length
//   pct      = Math.round(have/total * 100)
//   missing  = loadout items NOT on this copy (for the "Missing:" row)
//   complete = have === total
// Custom (non-loadout) accessories on the copy do NOT count toward have/total.
// They're still shown in the chip row above the badge — they're extras, not gaps.
//
// v6.23: paper goods (Comic, Minicomic, Info Card, Accessory Card, Instructions)
// are treated as optional. Their absence does not block ✓ Complete or the
// auto-flip to Loose Complete — many collectors don't keep paper goods, and
// requiring them would mean the badge essentially never lights up. They still
// appear in the missing-pills row so users can add them if they want.
function getCopyCompleteness(figId, cp) {
  const loadout = getLoadout(figId);
  if (!loadout) return null;
  const have = Array.isArray(cp && cp.accessories) ? cp.accessories : [];
  const haveSet = new Set(have);
  // Split loadout into required (counts toward complete) and optional
  // (paper goods — informational only).
  const required = loadout.filter(name => !OPTIONAL_ACCESSORIES.has(name));
  const presentRequired = required.filter(name => haveSet.has(name));
  // missing list still includes optional missing items so the pills row
  // can still suggest adding them.
  const missing = loadout.filter(name => !haveSet.has(name));
  const missingRequired = required.filter(name => !haveSet.has(name));
  const total = required.length;
  const ct = presentRequired.length;
  return {
    have: ct,
    total,
    pct: total ? Math.round((ct / total) * 100) : 0,
    missing,
    missingRequired,
    // Complete = all REQUIRED items present. Paper-good absence is OK.
    // Edge case: a figure whose loadout is *entirely* paper goods (rare —
    // shouldn't happen in practice) would have total=0 and never be complete;
    // we treat that as "no meaningful loadout" and return complete=false to
    // match the prior contract.
    complete: total > 0 && ct === total,
  };
}

// Synchronously apply any pending field debounces. Called from unload
// handlers so note edits typed within 400ms of backgrounding aren't lost.
// Must run BEFORE flushSaveColl so the writes land in S.coll, then get
// persisted by the collection flush.
function flushFieldDebounces() {
  flushDebounced(k => k.startsWith('field:'));   // v8.22: registry
}

// § Derived-state cache — invalidates when inputs change, saves re-computing
// getStats() and getSortedFigs() on every render() call.
// Key covers all state that affects either result.
const _derived = {
  _statsKey: null, _sortedKey: null, _sorted: null, _stats: null,
  _makeKey() {
    // v4.86: reuse S._hiddenKey (already maintained by figIsHidden / toggleHidden)
    // instead of re-joining hiddenItems on every render. Also use S._collVersion
    // (bumped by saveColl) instead of Object.keys(S.coll).length, which allocated
    // an array of ~600 keys on every key check.
    if (S._hiddenKey == null) S._hiddenKey = S.hiddenItems.length ? S.hiddenItems.join('|') : '';
    return [
      S.tab, S.activeLine, S.activeSubline, S.search,
      S.sortBy, ...Object.keys(FILTERS).map(k => S[k]),
      // v8.64: photos load after the list and don't bump _collVersion.
      S.filterHas.includes('photo') ? Object.keys(S.customPhotos).join('|') : '',
      S.searchScope || '',
      S.figs.length, S._hiddenKey,
      S._collVersion,
    ].join('\x00');
  },
  invalidate() { this._statsKey = null; this._sortedKey = null; this._sorted = null; this._stats = null; },
};

function getStats() {
  const k = _derived._makeKey();
  if (_derived._statsKey === k && _derived._stats) return _derived._stats;
  _derived._statsKey = k;
  _derived._stats = _computeStats();
  return _derived._stats;
}

function getSortedFigs() {
  const k = _derived._makeKey();
  if (_derived._sortedKey === k && _derived._sorted) return _derived._sorted;
  _derived._sortedKey = k;
  _derived._sorted = _computeSortedFigs();
  return _derived._sorted;
}

function _computeStats() {
  let total = 0, owned = 0, wish = 0, ord = 0, sale = 0;
  for (const f of S.figs) {
    if (figIsHidden(f)) continue;
    total++;
    const s = S.coll[f.id]?.status;
    if (s === 'owned') owned++;
    else if (s === 'wishlist') wish++;
    else if (s === 'ordered') ord++;
    else if (s === 'for-sale') sale++;
  }
  return { total, owned, wish, ord, sale };
}

function _computeSortedFigs() {
  let list = S.figs.filter(f => !figIsHidden(f));
  const isSearch = S.search.length > 0;
  if (S.activeLine) list = list.filter(f => f.line === S.activeLine);
  if (!isSearch && S.activeSubline && S.activeSubline !== '__all__') {
    const subs = SUBLINES[S.activeLine] || [];
    const sl = subs.find(s => s.key === S.activeSubline);
    if (sl) list = list.filter(f => sl.groups.includes(f.group));
  }
  // v7.46: the Collection tab now means "figures in (or on the way into)
  // your possession": owned, for-sale, and ordered. Wishlist entries are
  // no longer part of the DEFAULT collection view — a want list is a
  // shopping list, not a collection (user feedback; ordered stays because
  // it's paid-for and incoming). Wishlist remains one tap away via the
  // status chips on the tab (and the filter sheet): when ANY explicit
  // status filter is active, the base membership admits every statused
  // figure and the filterStatus pass below does the narrowing.
  // v8.29 (UI review #12): the Wishlist tab — figures you want, one tap away.
  if (!isSearch && S.tab === 'wishlist') list = list.filter(f => S.coll[f.id]?.status === 'wishlist');
  if (!isSearch && S.tab === 'collection') list = list.filter(f => {
    const st = S.coll[f.id]?.status;
    return !!st && (S.filterStatus ? true : st !== 'wishlist');
  });
  if (S.filterLine) list = list.filter(f => f.line === S.filterLine);
  if (S.filterFaction) list = list.filter(f => f.faction === S.filterFaction);
  if (S.filterStatus === 'unowned') list = list.filter(f => !S.coll[f.id]?.status);
  else if (S.filterStatus) list = list.filter(f => S.coll[f.id]?.status === S.filterStatus);
  if (S.filterHas) {
    const on = S.filterHas.split(',');
    const tests = HAS_FILTERS.filter(h => on.includes(h.key));
    list = list.filter(f => tests.every(h => h.test(f)));
  }
  if (S.filterOrigin) {
    const want = S.filterOrigin === 'none' ? '' : S.filterOrigin;
    list = list.filter(f => copyOrigins(f).includes(want));
  }
  // v6.37: loadout completeness filter. Implicit-owned and implicit-
  // has-loadout — figures without either silently drop out, since the
  // filter is meaningless for them.
  if (S.filterLoadout === 'complete' || S.filterLoadout === 'incomplete') {
    list = list.filter(f => {
      const c = S.coll[f.id];
      if (!c || c.status !== 'owned' || !isMigrated(c) || !c.copies?.length) return false;
      const loadout = getLoadout(f.id);
      if (!loadout || !loadout.length) return false;
      // "Incomplete" = at least one copy has missing required items.
      // "Complete" = every copy is fully complete. Mirrors the row-tick.
      const allComplete = c.copies.every(cp => {
        const comp = getCopyCompleteness(f.id, cp);
        return comp && comp.complete;
      });
      return S.filterLoadout === 'complete' ? allComplete : !allComplete;
    });
  }
  if (S.search) list = _searchFilter(list, S.search, S.searchScope || 'all');
  const sb = S.sortBy;
  return _sortFigs(list, sb);
}
// v8.75: how many of the figures listed now, status filter aside, have each status.
// v8.97 FIX: each number is the length of the list you get by picking it. They were
// counted off the whole list, where a variant is folded into its original: "Owned 5"
// opened a list of 6.
function statusCounts() {
  const was = S.filterStatus, n = {}, len = s => { S.filterStatus = s; return _computeSortedFigs(); };
  const all = len('');
  n.all = all.length;
  for (const s of new Set(withFolded(all).map(f => S.coll[f.id]?.status || 'unowned'))) n[s] = len(s).length;
  S.filterStatus = was;
  return n;
}
// v8.97: a list with the variants that are folded into their originals. For what is
// added up or printed: those were left out.
function withFolded(list) {
  return list._folded ? list.flatMap(f => [f, ...(list._folded.get(f.id) || [])]) : list;
}
// v8.64: the copies behind an Owned or For Sale figure. Other statuses can
// still hold copies from before, but the app doesn't show those.
function _heldCopies(f) {
  const c = S.coll[f.id];
  if (c?.status !== 'owned' && c?.status !== 'for-sale') return [];
  return isMigrated(c) && c.copies.length ? c.copies : [c];
}
// v8.66: moved from render.js, so the note icon and the Has: Notes filter agree.
// The filter used to miss the notes of Wishlist and Ordered figures.
function figHasNote(c) {
  if (String(c?.entryNotes || '').trim()) return true;
  return Array.isArray(c?.copies) && c.copies.some(cp => String(cp?.notes || '').trim());
}
// v8.64 (owner): the "Has" filters. Adding one here adds its chip.
const HAS_FILTERS = [
  { key: 'notes', label: 'Notes', test: f => figHasNote(S.coll[f.id]) },
  { key: 'photo', label: 'Custom photo', test: f => !!S.customPhotos[f.id]?.length },
  { key: 'copies', label: '2+ copies', test: f => _heldCopies(f).length > 1 },
  // The build-a-figure itself, or a figure that comes with a piece of one.
  { key: 'baf', label: 'Build-a-figure (BAF)', test: f => !!bafEntryOf(f) || bafPartsOf(f).length > 0 || /\(BAF\)/i.test(f.name) },
  // v6.70: the structured model — figure is part of a variant family (has
  // variants, or is one). Legacy copy-level free-text variant values still
  // count so old data remains findable.
  { key: 'variants', label: 'Variants', test: f => !!f.variantOf || figVariants(f.id).length > 0 || /\w/.test(copyVariant(S.coll[f.id]) || '') },
];
// v8.64: Country of Origin, one entry per copy you have; '' = not set, only on
// the lines that ask for it. An imported "taiwan" counts as Taiwan.
function copyOrigins(f) {
  const ask = ORIGIN_LINES.has(f.line);
  return _heldCopies(f).map(cp => {
    const o = String(cp.origin || '').trim();
    return ORIGIN_COUNTRIES.find(x => x.toLowerCase() === o.toLowerCase()) || o;
  }).filter(o => o || ask);
}
// [{ origin, figs: Map(figure → copies), n: copies }], most copies first and
// '' (not set) last.
function originGroups() {
  const by = new Map();
  for (const f of S.figs) {
    if (figIsHidden(f)) continue;
    for (const o of copyOrigins(f)) {
      if (!by.has(o)) by.set(o, { origin: o, figs: new Map(), n: 0 });
      const g = by.get(o);
      g.figs.set(f, (g.figs.get(f) || 0) + 1);
      g.n++;
    }
  }
  return [...by.values()].sort((a, b) => !a.origin - !b.origin || b.n - a.n || a.origin.localeCompare(b.origin));
}
// The heading a figure goes under when the list is sorted by country. The
// number puts figures with no country after the ones that have one.
function _originRank(f) {
  const all = copyOrigins(f), set = [...new Set(all.filter(Boolean))].sort();
  return set.length ? [0, set.join(' · ')] : all.length ? [1, 'Country not set'] : [2, 'Other figures'];
}
const originHeading = f => _originRank(f)[1];

// v8.28: the search matcher on its own, so the "did you mean" suggestion can
// count results for a corrected query with exactly the same rules.
function _searchFilter(list, query, scope) {
  {
    // v8.03: word-based, punctuation-blind matching. The v6.27 fold stripped
    // only hyphens/apostrophes and needed the WHOLE query as one substring of
    // ONE field, so "he man" found 0 of 133 He-Man figures, "man at arms" 1 of
    // 36, "hollywood hulk" 0 (curly double quotes), "skeletor origins" 0 (two
    // fields). Now: (1) the query with all spaces/punctuation removed is
    // matched against the name the same way ("he man" = "He-Man"); else (2)
    // every word of the query must appear somewhere in name / line / group /
    // year (scope 'name' = the name only). Words of 1–2 letters must start a
    // word ("he" hits He-Man, not "the"); longer ones match anywhere.
    const fold = str => String(str ?? '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')   // strip combining marks
      .toLowerCase();
    const compact = str => fold(str).replace(/[^a-z0-9]/g, '');
    const words = str => fold(str).split(/[^a-z0-9]+/).filter(Boolean);
    const qCompact = compact(query);
    const qWords = words(query);
    // v6.83: barcode search. When the query is all digits (e.g. typed or
    // scanned from a UPC), match it against the figure's upc as a substring.
    // This works regardless of scope — a scanned barcode is an unambiguous
    // lookup, so we don't want the name-only scope to suppress it.
    const digitQuery = /^\d{3,}$/.test(String(query).trim()) ? String(query).trim() : null;
    const tokenHit = (tok, hayWords, hayCompact) => tok.length < 3
      ? hayWords.some(w => w.startsWith(tok))
      : hayCompact.includes(tok);
    list = list.filter(f => {
      if (digitQuery && f.upc && String(f.upc).includes(digitQuery)) return true;
      if (!qCompact) return true;   // query was only punctuation
      if (compact(f.name).includes(qCompact)) return true;
      // v8.35: a part figure also answers to its build-a-figure's name.
      const baf = scope === 'name' ? null : bafEntryOf(f);
      const hay = scope === 'name'
        ? f.name
        : `${f.name} ${ln(f.line)} ${f.group || ''} ${f.year || ''}${baf ? ' ' + baf.name : ''}`;
      const hayWords = words(hay);
      const hayCompact = hayWords.join('');
      return qWords.every(t => tokenHit(t, hayWords, hayCompact));
    });
  }
  return list;
}

// v8.28 (UI review #2): one typo used to lose almost every result silently
// ("skeletorr" → 2 of 125, no hint). When a word of the query is one or two
// letters away from a catalog word and the corrected query finds far more,
// the list offers it: "did you mean skeletor (125)?".
let _vocab = null, _vocabKey = '';
function _catalogWords() {
  const key = S.figs.length + '|' + (S.figs[0]?.id || '');
  if (_vocab && _vocabKey === key) return _vocab;
  const set = new Set();
  for (const f of S.figs) for (const w of String(f.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/)) if (w.length >= 3) set.add(w);
  _vocab = [...set]; _vocabKey = key;
  return _vocab;
}
function _editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);   // swapped letters
      cur.push(v); if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[b.length];
}
function searchSuggestion(currentCount) {
  const q = String(S.search || '').trim();
  if (q.length < 4 || /^\d+$/.test(q)) return null;
  // Count with EXACTLY the list's own filters (line, tab, status…), so the
  // number offered is the number the user gets.
  const countFor = cand => { const saved = S.search; try { S.search = cand; return _computeSortedFigs().length; } finally { S.search = saved; } };
  const qWords = q.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const vocab = _catalogWords();
  let best = null;
  qWords.forEach((w, i) => {
    if (w.length < 4 || vocab.includes(w)) return;
    const max = w.length >= 7 ? 2 : 1;
    for (const v of vocab) {
      if (v === w || _editDistance(w, v, max) > max) continue;
      const cand = qWords.map((x, k) => k === i ? v : x).join(' ');
      const n = countFor(cand);
      if (n >= Math.max(5, currentCount * 3) && (!best || n > best.count)) best = { query: cand, count: n };
    }
  });
  return best;
}

function _sortFigs(list, sb) {
  if (sb === 'name') list.sort((a,b) => a.name.localeCompare(b.name));
  else if (sb === 'name-desc') list.sort((a,b) => b.name.localeCompare(a.name));
  // v8.31 (UI review #17): inside a year, figures run in wave order, then by
  // name ("2020: W1, W1, W1, W4, W1, W2" read as broken). Waves that aren't
  // numbers (e.g. "MC") follow the numbered ones.
  else if (sb === 'year' || sb === 'year-desc') {
    const wv = f => { const n = parseFloat(f.wave || ''); return isNaN(n) ? 999 : n; };
    const dir = sb === 'year' ? 1 : -1;
    list.sort((a, b) => ((a.year || (dir > 0 ? 9999 : 0)) - (b.year || (dir > 0 ? 9999 : 0))) * dir
      || wv(a) - wv(b) || String(a.wave || '').localeCompare(String(b.wave || '')) || a.name.localeCompare(b.name));
  }
  else if (sb === 'wave') list.sort((a,b) => { const na=parseFloat(a.wave||''),nb=parseFloat(b.wave||''); return (isNaN(na)?99:na)-(isNaN(nb)?99:nb); });
  else if (sb === 'retail') list.sort((a,b) => (a.retail||Infinity) === (b.retail||Infinity) ? 0 : (a.retail||Infinity)-(b.retail||Infinity));   // v8.58: no known price → last, not first
  else if (sb === 'retail-desc') list.sort((a,b) => (b.retail||0)-(a.retail||0));
  // v6.82: "Recently Added" — sort by durable catalog-add timestamp, newest
  // first. Figures with no recorded add-date (the entire pre-v6.82 catalog)
  // share ts 0 and fall to the bottom in stable order, so only genuinely
  // newly-captured figures rise to the top. Ties broken by year-desc so the
  // tail stays sensibly ordered.
  // v8.04: "Expected date" — Ordered figures with an expected month first
  // (soonest / most overdue at the top), then undated orders, then the rest
  // by year.
  else if (sb === 'expected') {
    const rank = f => { const c = S.coll[f.id]; const d = orderDue(c); return d ? 0 : c?.status === 'ordered' ? 1 : 2; };
    list.sort((a,b) => {
      const ra = rank(a), rb = rank(b);
      if (ra !== rb) return ra - rb;
      if (ra === 0) { const k = orderDue(S.coll[a.id]).ym.localeCompare(orderDue(S.coll[b.id]).ym); if (k) return k; }
      return (a.year||9999)-(b.year||9999);
    });
  }
  // v8.64 (owner): by country, then oldest first.
  else if (sb === 'origin') {
    const rank = new Map(list.map(f => [f, _originRank(f)]));
    list.sort((a, b) => {
      const ra = rank.get(a), rb = rank.get(b);
      return ra[0] - rb[0] || ra[1].localeCompare(rb[1]) || (a.year || 9999) - (b.year || 9999) || a.name.localeCompare(b.name);
    });
  }
  else if (sb === 'added-desc') list.sort((a,b) => {
    const d = figAddedTs(b.id) - figAddedTs(a.id);
    return d !== 0 ? d : (b.year||0)-(a.year||0);
  });
  // v6.65: variant nesting. Variants whose parent is also visible are pulled
  // out of sort order and re-emitted immediately after their parent, so the
  // pair always travels together regardless of sort. A variant whose parent
  // is filtered out (or hidden) stays in place and renders standalone —
  // filters and search apply to variants as individual figures.
  if (_variantsByParent.size) {
    const idsIn = new Set(list.map(f => f.id)), folded = new Map();
    const out = [];
    for (const f of list) {
      // v6.75: variants whose parent is visible are NO LONGER emitted as
      // their own rows — the parent row renders them as inline chips. A
      // variant only appears standalone when its parent is filtered out of
      // the current view (so it isn't silently hidden). Stats still count
      // variants individually because getStats walks S.coll, not this list.
      if (f.variantOf && idsIn.has(f.variantOf)) { (folded.get(f.variantOf) || folded.set(f.variantOf, []).get(f.variantOf)).push(f); continue; }
      out.push(f);
    }
    list = out;
    list._folded = folded;   // v8.97: see withFolded
  }
  return list;
}

// v4.86: restored missing `function getLineStats() {` declaration. The body
// existed as orphan code (causing `Unexpected token '}'` at the trailing
// brace and `Illegal return` at line 3697 in classic-script parsers).
// getLineStats is called twice in renderLinesGrid / renderLinesGridContent.
// v8.57: 100% only when complete, 0% only when there are none. Rounding showed
// 359 of 360 as a green 100%, and 1 of 229 as 0%.
function ownedPct(have, total) {
  return !total || !have ? 0 : have >= total ? 100 : Math.min(99, Math.max(1, Math.round(have / total * 100)));
}
function getLineStats() {
  const agg = {}; // lineId -> {total, owned, sale}
  for (const f of S.figs) {
    if (figIsHidden(f)) continue;
    const a = agg[f.line] || (agg[f.line] = {total: 0, owned: 0, sale: 0});
    a.total++;
    const st = S.coll[f.id]?.status;
    if (st === 'owned') a.owned++;
    else if (st === 'for-sale') a.sale++;
  }
  return LINES.map(l => {
    const a = agg[l.id] || {total: 0, owned: 0, sale: 0};
    return {...l, total: a.total, owned: a.owned, sale: a.sale, pct: ownedPct(a.owned, a.total)};
  });
}

// A filter is set. hasFilters() counts a search too.
function filtersSet() { return Object.keys(FILTERS).some(k => S[k]); }
function hasFilters() { return S.search || filtersSet(); }

function progressRing(pct, size=48, color='var(--acc)') {
  const r = (size/2)-4, circ = 2*Math.PI*r;
  const complete = pct === 100;
  const c = complete ? 'var(--gn)' : color;
  return `<svg width="${size}" height="${size}"><circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="var(--bd)" stroke-width="3"/>` +
    `<circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="${c}" stroke-width="3" ` +
    `stroke-dasharray="${circ}" stroke-dashoffset="${circ*(1-pct/100)}" stroke-linecap="round" transform="rotate(-90 ${size/2} ${size/2})" style="transition:stroke-dashoffset .4s"/>` +
    `<text x="${size/2}" y="${size/2+4}" text-anchor="middle" fill="${c}" font-size="11" font-weight="700" font-family="'Outfit',sans-serif">${pct}%</text></svg>`;
}

// § IMPORT-EXPORT ── exportCSV, exportJSON, importJSON, doImport*, ZIP encoder ──
// v4.86: restored missing `function exportCSV(filter) {` declaration. The
// body remained as orphan code in v4.77 (never shipped) — header was lost
// in a refactor. Matches the v4.73 production signature.
// v8.23 (review #32): a cell starting with = + - @ (or tab/CR) is run as a
// formula by Excel/Sheets — a figure name or note from a pack could carry
// one. Such text cells get a leading apostrophe (numbers like -5 stay).
// The CSV import strips that apostrophe again, so round-trips are lossless.
function _csvCell(v) {
  let t = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(t) && !/^[-+]?\d+(\.\d+)?$/.test(t)) t = "'" + t;
  return `"${t.replace(/"/g, '""')}"`;
}
function _csvUncell(t) { return /^'[=+\-@\t\r]/.test(t) ? t.slice(1) : t; }

function exportCSV(filter) {
  // v7.90: 'Acquired' added — the main export omitted the one date field
  // collectors actually record. Import maps columns BY NAME (col('Acquired')
  // already existed for the gaps CSV), so older exports without it still import.
  const h = ['Name','Line','Group','Wave','Year','Retail','Faction','Status','Copy #','Condition','Paid','Acquired','Variant','Accessories','Location','Where Purchased','Country of Origin','Notes','Asking Price','Expected Date','Target Price'];   // v8.42: Country of Origin; v8.58: the last three
  let list = S.figs;
  if (filter === 'owned') list = list.filter(f => S.coll[f.id]?.status === 'owned');
  else if (filter === 'wishlist') list = list.filter(f => S.coll[f.id]?.status === 'wishlist');
  else if (filter === 'ordered') list = list.filter(f => S.coll[f.id]?.status === 'ordered');
  else if (filter === 'for-sale') list = list.filter(f => S.coll[f.id]?.status === 'for-sale');
  else if (filter === 'unowned') list = list.filter(f => !S.coll[f.id]?.status);
  else if (filter === 'any-status') list = list.filter(f => S.coll[f.id]?.status);
  const rows = [];
  let totalRowCount = 0;
  for (const f of list) {
    const c = S.coll[f.id] || {};
    const base = [f.name, ln(f.line), f.group, f.wave, f.year, f.retail, f.faction, c.status || ''];
    if (isMigrated(c) && c.copies.length > 0) {
      // One row per copy.
      c.copies.forEach((cp, i) => {
        const acc = Array.isArray(cp.accessories) ? cp.accessories.join('; ') : '';
        // v8.23 (#4): Copy # is the copy id, so a gap-fill re-import patches the right copy.
        rows.push([...base, cp.id || i + 1, cp.condition || '', cp.paid || '', cp.acquired || '', cp.variant || '', acc, cp.location || '', cp.purchasedFrom || '', cp.origin || '', cp.notes || '', cp.asking || '', c.status === 'ordered' ? c.orderedDate || '' : '', i ? '' : c.targetPrice || '']);
        totalRowCount++;
      });
    } else if (!isMigrated(c) && (c.condition || c.paid || c.notes || c.variants)) {
      // Defensive: legacy entry that somehow escaped migration
      rows.push([...base, 1, c.condition || '', c.paid || '', '', c.variants || '', '', '', '', '', c.notes || '', '', '', '']);
      totalRowCount++;
    } else {
      // No copies (wishlist / ordered / unowned with status only)
      // v8.58 FIX: with the order details, notes and target price. An Ordered
      // export listed the figures without the shop, the price or the date.
      const o = c.status === 'ordered';
      rows.push([...base, '', '', o ? c.orderedPaid || '' : '', '', '', '', '', o ? c.orderedFrom || '' : '', '', c.entryNotes || '', '', o ? c.orderedDate || '' : '', c.targetPrice || '']);
      totalRowCount++;
    }
  }
  const csv = [h, ...rows].map(r => r.map(v => _csvCell(v || '')).join(',')).join('\n');   // v8.23 (#32)
  const suffix = filter ? '-' + filter : '';
  _downloadBlobSafe(new Blob([csv],{type:'text/csv'}), 'motu-collector' + suffix + '.csv');   // v7.50: delayed revoke
  const summary = totalRowCount === list.length
    ? `✓ Exported ${list.length} figures`
    : `✓ Exported ${list.length} figures · ${totalRowCount} rows`;
  toast(summary);
}

// v6.83: "Fill Missing Data" round-trip export. Emits ONLY owned figures
// (one row per copy) that are missing at least one priority field, with a
// stable ID column for lossless re-import, an Acquired (MM/YYYY) column, and
// a Missing helper column so the spreadsheet shows what each row needs.
// Re-importing through doImportVault patches the blanks back in by ID.
// v8.72: where it came from too, and the country for the lines that ask for it.
// Location only once you've used it: it was blank on every copy, so every copy
// was "missing data". Name → how the CSV's Missing column says it.
const GAP_FIELDS = { condition: 'condition', paid: 'paid', purchasedFrom: 'where purchased', acquired: 'acquired', origin: 'country of origin', location: 'location' };
// Every copy you have (v8.58: For Sale too, not the lines you've hidden) with
// something blank: [{ f, c, cp, i, gaps }]. `rows` = how many copies were looked at.
function gapCopies() {
  const keys = Object.keys(GAP_FIELDS).filter(k => k !== 'location' || getAllLocations().length), out = [];
  out.rows = 0;
  for (const f of S.figs) {
    const c = S.coll[f.id];
    if (!c || (c.status !== 'owned' && c.status !== 'for-sale') || figIsHidden(f)) continue;
    (isMigrated(c) && c.copies.length ? c.copies : [getPrimaryCopy(c) || {}]).forEach((cp, i) => {
      out.rows++;
      const gaps = keys.filter(k => (k !== 'origin' || ORIGIN_LINES.has(f.line)) && !String(cp[k] ?? '').trim());
      if (gaps.length) out.push({ f, c, cp, i, gaps });
    });
  }
  return out;
}
// v8.72: what "Fill in the blanks" asks, copy after copy. Price is last, so
// "Same as last time" can answer everything before it. Kept per copy: what you
// weren't sure of or skipped, so it isn't asked again until you say so.
const FILL_KEYS = ['condition', 'purchasedFrom', 'acquired', 'origin', 'paid'];
const FILL_SKIP_KEY = 'motu-fill-skip';
const fillSkips = () => store.get(FILL_SKIP_KEY) || {};
function setFillSkip(id, copyId, key, on) {
  const all = fillSkips(), k = id + '|' + copyId, was = all[k] || [];
  if (was.includes(key) === !!on) return;
  const now = on ? [...was, key] : was.filter(x => x !== key);
  if (now.length) all[k] = now; else delete all[k];
  store.set(FILL_SKIP_KEY, all);
}
// { items: [{ id, copyId, keys }], skipped } for one line and/or one field.
// Alike figures come together, so more of them are "the same as last time".
function fillQueue(line, field) {
  const skips = fillSkips(), items = [];
  let skipped = 0;
  for (const { f, cp, i, gaps } of gapCopies()) {
    if (cp.id == null || (line && f.line !== line)) continue;
    const blank = FILL_KEYS.filter(k => gaps.includes(k) && (!field || k === field));
    const keys = blank.filter(k => !skips[f.id + '|' + cp.id]?.includes(k));
    skipped += blank.length - keys.length;
    const sub = (SUBLINES[f.line] || []).findIndex(s => s.groups?.includes(f.group));
    if (keys.length) items.push({ id: f.id, copyId: cp.id, keys, at: [LINES.findIndex(l => l.id === f.line) >>> 0, sub >>> 0, f.name.toLowerCase(), +f.year || 0, i] });
  }
  items.sort((a, b) => { for (let n = 0; n < a.at.length; n++) if (a.at[n] !== b.at[n]) return a.at[n] < b.at[n] ? -1 : 1; return 0; });
  return { items, skipped };
}
function fillAskAgain(line) {
  const all = fillSkips();
  for (const k in all) if (!line || figById(k.slice(0, k.lastIndexOf('|')))?.line === line) delete all[k];
  store.set(FILL_SKIP_KEY, all);
}
function exportGaps() {
  const h = ['ID','Name','Line','Group','Wave','Status','Copy #','Condition','Acquired','Paid','Location','Where Purchased','Country of Origin','Variant','Accessories','Notes','Missing'];
  const list = gapCopies();
  if (!list.length) { toast('✓ No gaps — every owned figure has its data'); return; }
  const rows = list.map(({ f, c, cp, i, gaps }) => [
    f.id, f.name, ln(f.line), f.group || '', f.wave || '', c.status, cp.id || i + 1,   // v8.23 (#4): copy id
    cp.condition || '', cp.acquired || '', cp.paid || '', cp.location || '', cp.purchasedFrom || '', cp.origin || '',
    cp.variant || '', Array.isArray(cp.accessories) ? cp.accessories.join('; ') : '', cp.notes || '', gaps.map(g => GAP_FIELDS[g]).join(', '),
  ]);
  const csv = [h, ...rows].map(r => r.map(v => _csvCell(v || '')).join(',')).join('\n');   // v8.23 (#32)
  _downloadBlobSafe(new Blob([csv],{type:'text/csv'}), 'motu-gaps.csv');   // v7.50: delayed revoke, see helper
  toast(`✓ Exported ${rows.length} rows · ${new Set(list.map(x => x.f.id)).size} figures need data`);
}
window.exportGaps = exportGaps;
// Produces a valid uncompressed .zip file. Photos are already JPEG, so
// compression wouldn't help much anyway. Pure-JS, no dependencies.
// Spec: PKWARE APPNOTE.TXT (only the bits we actually need).
const _crc32Table = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = _crc32Table[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function _u16le(n) { return [n & 0xFF, (n >>> 8) & 0xFF]; }
function _u32le(n) { return [n & 0xFF, (n >>> 8) & 0xFF, (n >>> 16) & 0xFF, (n >>> 24) & 0xFF]; }
async function buildZip(entries) {
  // entries: [{name: string, blob: Blob}, ...]
  // Yields to the event loop every 5 entries so the "Packaging…" toast
  // actually renders and the UI doesn't freeze on large photo sets.
  const enc = new TextEncoder();
  const localChunks = [];
  const centralDirChunks = [];
  let offset = 0;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const nameBytes = enc.encode(entry.name);
    const data = new Uint8Array(await entry.blob.arrayBuffer());
    const crc = crc32(data);
    // Local file header
    const lfh = [
      ..._u32le(0x04034b50), ..._u16le(20), ..._u16le(0),
      ..._u16le(0), ..._u16le(0), ..._u16le(0),
      ..._u32le(crc), ..._u32le(data.length), ..._u32le(data.length),
      ..._u16le(nameBytes.length), ..._u16le(0),
    ];
    localChunks.push(new Uint8Array(lfh), nameBytes, data);
    // Central directory header
    const cdh = [
      ..._u32le(0x02014b50), ..._u16le(20), ..._u16le(20), ..._u16le(0),
      ..._u16le(0), ..._u16le(0), ..._u16le(0),
      ..._u32le(crc), ..._u32le(data.length), ..._u32le(data.length),
      ..._u16le(nameBytes.length), ..._u16le(0), ..._u16le(0),
      ..._u16le(0), ..._u16le(0), ..._u32le(0), ..._u32le(offset),
    ];
    centralDirChunks.push(new Uint8Array(cdh), nameBytes);
    offset += lfh.length + nameBytes.length + data.length;
    // Yield every 5 entries so the UI can breathe
    if (i % 5 === 4 && i < entries.length - 1) {
      await new Promise(r => requestAnimationFrame(r));
    }
  }
  const cdSize = centralDirChunks.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array([
    ..._u32le(0x06054b50), ..._u16le(0), ..._u16le(0),
    ..._u16le(entries.length), ..._u16le(entries.length),
    ..._u32le(cdSize), ..._u32le(offset), ..._u16le(0),
  ]);
  return new Blob([...localChunks, ...centralDirChunks, eocd], { type: 'application/zip' });
}

// Sanitize a string for use in a ZIP filename (replaces problematic chars).
function _zipSafeName(s) {
  return String(s || '').replace(/[\/\\?%*:|"<>\x00-\x1f]/g, '_').slice(0, 80);
}

window.exportPhotosZip = async () => {
  const ids = Object.keys(S.customPhotos).filter(id => (S.customPhotos[id] || []).length > 0);
  if (ids.length === 0) { toast('✗ No custom photos to export'); return; }
  toast('Packaging photos…');
  const entries = [];
  let total = 0;
  for (const figId of ids) {
    const fig = figById(figId);
    const figName = fig ? _zipSafeName(fig.name) : figId;
    const blobs = await photoStore.getAllAsBlobs(figId);
    blobs.forEach(({n, label, blob}) => {
      // Folder structure: <figure-name>__<figId>/<n>-<label>.jpg
      // The figId is included so duplicates of the same name don't collide.
      const labelPart = label ? '-' + _zipSafeName(label) : '';
      const fileName = `${figName}__${figId}/${String(n).padStart(2,'0')}${labelPart}.jpg`;
      entries.push({ name: fileName, blob });
      total++;
    });
  }
  if (entries.length === 0) { toast('✗ No photos found'); return; }
  // Manifest file inside the zip mapping figId → figure name + photo list
  const manifest = ids.map(figId => {
    const fig = figById(figId);
    return {
      figId,
      name: fig ? fig.name : figId,
      line: fig ? fig.line : null,
      photos: (S.customPhotos[figId] || []).map(p => ({ n: p.n, label: p.label || '' })),
    };
  });
  entries.push({
    name: 'manifest.json',
    blob: new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }),
  });
  const zip = await buildZip(entries);
  const ts = new Date().toISOString().slice(0, 10);
  _downloadBlobSafe(zip, `motu-collector-photos-${ts}.zip`);   // v7.50: delayed revoke
  toast(`✓ Exported ${total} photos`);
};

// ── v6.69: insurance report ──────────────────────────────────────────
// Standalone, printable HTML inventory of owned + for-sale figures:
// per-copy condition, paid, acquired, location, plus cached market value
// per figure and grand totals. Photos optional (first photo per figure,
// embedded as data URLs — adds size but insurers want them). Print via the
// browser's Share/Print → Save as PDF.
// v7.50: blob download with DELAYED revoke. The report (and other
// exports) revoked the object URL synchronously after a.click() — but the
// click only QUEUES the download; Android's download manager fetches the
// blob URL out-of-process afterwards, and an already-revoked URL fails
// the download instantly ("Download failed" notification — the
// user-reported "fails immediately"). Small files sometimes win that
// race, which is why JSON backups appeared fine while the larger HTML
// report did not. 60s keeps the URL alive far past any queue delay; the
// blob itself is freed on revoke or page close.
function _downloadBlobSafe(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// v7.50: downscale a photo data URL for report embedding. Full-size photo
// data URLs made the with-photos report a multi-hundred-MB string build —
// the tab silently ground away for minutes (user-reported "does nothing")
// or died. 320px JPEG ≈ 20–40KB each: hundreds of photos come to a few MB,
// and 320px prints perfectly well at the report's 64px display size.
function _shrinkForReport(dataUrl, max = 320, quality = 0.72) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        if (scale === 1 && dataUrl.length < 80000) return resolve(dataUrl);
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.width * scale));
        cv.height = Math.max(1, Math.round(img.height * scale));
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        resolve(cv.toDataURL('image/jpeg', quality));
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

window.buildInsuranceReport = async () => {
  const withPhotos = await (window.appConfirm
    ? window.appConfirm('Include photos in the report? (Bigger file, better documentation.)', { ok: 'With photos', cancel: 'Without' })
    : Promise.resolve(false));
  // v7.50: the whole build is try/caught — it previously had NO handler,
  // so any failure was an unhandled rejection with zero user feedback.
  try {
  toast('Building report…', { duration: 8000 });
  const escH = str => String(str ?? '').replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
  const figs = S.figs
    .filter(f => { const st = S.coll[f.id]?.status; return st === 'owned' || st === 'for-sale'; })
    .sort((a, b) => (ln(a.line) || '').localeCompare(ln(b.line) || '') || a.name.localeCompare(b.name));
  const rowParts = [];   // v7.50: array-join instead of quadratic += concat
  let totalPaid = 0, totalMarket = 0, copyCount = 0, pricedFigs = 0, photoN = 0;
  for (let fi = 0; fi < figs.length; fi++) {
    const f = figs[fi];
    const c = S.coll[f.id];
    const copies = (isMigrated(c) && c.copies?.length) ? c.copies : [{ id: 1 }];
    const market = getCachedAskingPrice(f);
    if (market != null) { totalMarket += market * copies.length; pricedFigs++; }
    let img = '';
    if (withPhotos) {
      try {
        const photos = await photoStore.exportAllAsDataURLs(f.id);
        if (photos.length) {
          const small = await _shrinkForReport(photos[0].dataUrl);   // v7.50
          if (small) { img = small; photoN++; }
        }
      } catch {}
      if (fi % 20 === 0) await new Promise(r => setTimeout(r, 0));
      if (fi > 0 && fi % 100 === 0) toast(`Building report… ${fi}/${figs.length}`, { duration: 3000 });
    }
    const copyRows = copies.map((cp, i) => {
      const paid = parseFloat(cp.paid);
      if (Number.isFinite(paid)) totalPaid += paid;
      copyCount++;
      return `<tr>
        <td>${copies.length > 1 ? `#${i + 1}` : ''}</td>
        <td>${escH(cp.condition || '—')}</td>
        <td>${Number.isFinite(paid) ? '$' + paid.toFixed(2) : '—'}</td>
        <td>${escH(cp.acquired || '—')}</td>
        <td>${escH(cp.location || '—')}</td>
        <td>${escH(cp.variant || '')}</td>
      </tr>`;
    }).join('');
    rowParts.push(`<div class="fig">
      <div class="fig-head">
        ${img ? `<img src="${escH(img)}" alt="">` : ''}
        <div>
          <div class="fig-name">${escH(f.name)}</div>
          <div class="fig-meta">${escH(ln(f.line))}${f.wave ? ` · Wave ${escH(f.wave)}` : ''}${f.year ? ` · ${escH(f.year)}` : ''}${c.status === 'for-sale' ? ' · FOR SALE' : ''}</div>
          <div class="fig-val">${market != null ? `Market: $${market.toFixed(2)}${copies.length > 1 ? ` × ${copies.length} = $${(market * copies.length).toFixed(2)}` : ''}` : 'Market: not priced'}${f.retail ? ` · Retail: $${(+f.retail).toFixed(2)}` : ''}</div>
        </div>
      </div>
      <table><thead><tr><th></th><th>Condition</th><th>Paid</th><th>Acquired</th><th>Location</th><th>Variant/Notes</th></tr></thead><tbody>${copyRows}</tbody></table>
    </div>`);
  }
  const now = new Date();
  const doc = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Collection Inventory — ${now.toLocaleDateString()}</title>
<style>
  body{font-family:Georgia,serif;max-width:800px;margin:24px auto;padding:0 16px;color:#222}
  h1{font-size:22px;margin-bottom:2px} .sub{color:#666;font-size:13px;margin-bottom:18px}
  .totals{border:2px solid #222;padding:12px 16px;margin-bottom:22px;font-size:14px;line-height:1.7}
  .fig{break-inside:avoid;border-bottom:1px solid #ccc;padding:12px 0}
  .fig-head{display:flex;gap:12px;align-items:flex-start;margin-bottom:6px}
  .fig-head img{width:64px;height:64px;object-fit:cover;border:1px solid #999;border-radius:4px}
  .fig-name{font-weight:bold;font-size:15px} .fig-meta{font-size:12px;color:#555}
  .fig-val{font-size:12px;color:#333;margin-top:2px}
  table{width:100%;border-collapse:collapse;font-size:12px}
  th{text-align:left;color:#777;font-weight:normal;border-bottom:1px solid #ddd;padding:3px 6px}
  td{padding:3px 6px;border-bottom:1px dotted #eee}
  @media print{.fig{page-break-inside:avoid}}
</style></head><body>
<h1>Collection Inventory</h1>
<div class="sub">Generated ${now.toLocaleString()} · MOTU Collector · For insurance/documentation purposes</div>
<div class="totals">
  <strong>${figs.length}</strong> figures · <strong>${copyCount}</strong> copies${photoN ? ` · ${photoN} photographed` : ''}<br>
  Total paid (where recorded): <strong>$${totalPaid.toFixed(2)}</strong><br>
  Estimated market value (${pricedFigs} of ${figs.length} priced, eBay BIN medians): <strong>$${totalMarket.toFixed(2)}</strong>
</div>
`;
  const parts = [doc, ...rowParts, '</body></html>'];
  const blob = new Blob(parts, { type: 'text/html' });
  _downloadBlobSafe(blob, `motu-collector-inventory-${now.toISOString().slice(0, 10)}.html`);
  toast(`✓ Report saved · ${figs.length} figures${photoN ? ` · ${photoN} photos` : ''} · ${(blob.size / 1048576).toFixed(1)}MB`);
  } catch (e) {
    console.error('Report failed:', e);
    toast('✗ Report failed: ' + (e?.message || 'unknown error').slice(0, 60));
  }
};

// v7.38: backup-blob building split out of exportJSON as its own helper.
// (Originally so a since-removed shareBackup() could reuse the same data
// assembly — see the v7.40 note below. Left split out since it's clean
// either way and there's no reason to re-merge working code.)
// v8.24 (review #10): "full backup" now really is full. Everything the user
// made or chose that lives outside the collection rides along in `prefs`
// (format v7; v1–v6 files still restore). Deliberately NOT included:
// anything that can be re-downloaded (catalog, loadouts, AF411 paths, image
// and price caches), the pricing backend URL/key and the GitHub tokens
// (secrets), and per-device bookkeeping (journals, rescue markers, nag
// timers). Unreadable values (#46, '<key>.corrupt') go in `corrupt` as text.
const BACKUP_PREF_KEYS = [
  // data the user built up
  'motu-events', 'motu-value-history', 'motu-wl-history', 'motu-shared-found', 'motu-kids-core',
  'motu-acc-avail', 'motu-default-photo', 'motu-hidden', 'motu-line-order', 'motu-subline-order', 'motu-recent',
  // preferences
  'motu-theme', 'motu-sort', 'motu-view', 'motu-lines-view', 'motu-line-h', 'motu-line-art', 'motu-art-scrim',
  'motu-search-scope', 'motu-share-extras', 'motu-onboarded', 'motu-celebrated', 'motu-tutorial-seen',
  'motu-quick-details', 'motu-fill-skip',   // v8.94: left out until now
];
async function _buildBackupBlob() {
  const prefs = {};
  for (const k of BACKUP_PREF_KEYS) { const v = store.get(k); if (v != null) prefs[k] = v; }
  const corrupt = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('motu-') && k.endsWith('.corrupt')) corrupt[k] = localStorage.getItem(k);
    }
  } catch {}
  const backup = {
    version: 'motu-vault-backup-v7',  // v7: + prefs, corrupt · v6: + linePacks (community line packs) · v5: + soldLog + customFigs
    prefs,
    corrupt,
    exported: new Date().toISOString(),
    fromNotesMoved: !!store.get('motu-from-notes-moved'),   // v8.59: see moveOrderedFromNotes
    collection: S.coll,
    photos: {},
    photoCopy: getPhotoCopyMap(),  // {figId: {n: copyId}} — which copy each photo belongs to
    overrides: _overrides,  // {figId: {fields: {...}}} — local field patches
    soldLog: getSoldLog(),  // v6.68: completed sales for realized-gain stats
    customFigs: store.get(CUSTOM_FIGS_KEY) || [],  // v6.68: in-app variants & customs
    linePacks: getPacks(),  // v7.79: installed community line packs
    figAdded: getFigAdded(),  // v6.82: durable catalog-add timestamps (Recently Added sort)
  };
  // Include custom photos as arrays of {label, dataUrl}.
  // Yield to the event loop every 25 figures so the UI can update — without
  // this, a 500-photo backup blocks the main thread for several seconds and
  // the toast above never paints.
  let totalPhotos = 0;
  const ids = Object.keys(S.customPhotos);
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const photos = await photoStore.exportAllAsDataURLs(id);
    if (photos.length) {
      backup.photos[id] = photos;
      totalPhotos += photos.length;
    }
    if (i % 25 === 0) await new Promise(r => setTimeout(r, 0));
  }
  // No pretty-printing — saves ~15% size for backups (which can be
  // significant when photos push the file into the tens of MB range)
  // and one less full copy of the data resident during stringify.
  const json = JSON.stringify(backup);
  const blob = new Blob([json], {type: 'application/json'});
  return { blob, totalPhotos };
}

async function exportJSON() {
  // v6.30: large backups (hundreds of photos as base64 data URLs) used to
  // build the entire string in memory at once, then JSON.stringify it with
  // null,2 pretty-printing — three full copies of the data resident at
  // peak. Mobile tabs were crashing on collections > ~200 photos. Now:
  //   - drop pretty-printing (backups are not human-read)
  //   - show a syncing toast so the user knows we're working on it
  //   - wrap the whole thing in try/catch so failure surfaces to the user
  //     instead of silently producing nothing
  // For extremely large collections (1000+ photos) this still won't be
  // bullet-proof — true streaming would require the File System Access API
  // which isn't broadly mobile-supported. This is the practical fix.
  let pendingToast = false;
  try {
    pendingToast = true;
    toast('Building backup…', { duration: 8000 });
    const { blob, totalPhotos } = await _buildBackupBlob();
    _downloadBlobSafe(blob, 'motu-collector-backup.json');   // v7.50: delayed revoke, see helper
    toast(`✓ Backup saved · ${totalPhotos} photo${totalPhotos===1?'':'s'}`);
    markBackupDone();
  } catch (e) {
    console.error('Backup failed:', e);
    // Disambiguate the common failure mode: device ran out of memory
    // (manifests as a generic Error or tab crash recovery).
    const oom = /out of memory|allocation/i.test(e?.message || '');
    toast(oom
      ? '✗ Backup too large for this device — try exporting fewer photos'
      : '✗ Backup failed: ' + (e?.message || 'unknown error').slice(0, 60));
  }
}

// v6.27: split into apply-from-parsed-object + file wrapper. handleImportFile
// can now read the file once and pass the parsed object directly.
async function applyImportedBackup(backup) {
  // v6.26: sentinel keys to skip when iterating user-supplied JSON. Prevents
  // a crafted backup from manipulating S.coll's prototype via bracket-assignment.
  const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  try {
    const knownVersions = ['motu-vault-backup-v1', 'motu-vault-backup-v2', 'motu-vault-backup-v3', 'motu-vault-backup-v4', 'motu-vault-backup-v5', 'motu-vault-backup-v6', 'motu-vault-backup-v7'];
    if (!backup || !knownVersions.includes(backup.version)) throw new Error('Unknown format');
    if (!backup.collection || typeof backup.collection !== 'object') throw new Error('Invalid collection data');
    const overwrite = !!S.importOverwrite;
    S.importOverwrite = false;   // never leave a destructive mode armed for the next import
    if (overwrite) {
      // v7.99: Replace mode overwrites matching entries AND replaces local figure
      // edits and the sold log. It used to run with no confirmation at all.
      const n = Object.keys(backup.collection).length;
      const ok = await appConfirm(`Replace your data with this backup? The ${n} entries in the file overwrite matching entries, and your local figure edits and sold log are replaced by the backup's. This can't be undone — back up first if unsure.`, { danger: true, ok: 'Replace' });
      if (!ok) { toast('Restore cancelled'); window.refreshSheetBody?.(); return; }
    }
    let imported = 0, skipped = 0, photos = 0;
    const copyIdMaps = {};   // v8.24 (#21): figId → {backup copy id: copy id here}
    const photoNMaps = {};   // v8.24 (#50): figId → {backup photo slot: slot here}
    const hadPhotos = new Set(Object.keys(S.customPhotos).filter(id => S.customPhotos[id]?.length)), firstIsArt = new Set();   // v8.98
    // v1/v2 backups have flat-shape entries; v3 has copies[]. migrateEntry
    // is idempotent so it's safe to run on either.
    // v8.59: an old backup's shop notes are moved BEFORE the merge compares copies.
    // Moved after it (v8.51), a copy tidied here no longer matched itself in the
    // backup, and its photo link was dropped.
    const incomingAll = {};
    for (const [id, entry] of Object.entries(backup.collection)) {
      if (RESERVED_KEYS.has(id)) continue;
      if (typeof id !== 'string' || !id || id.length > 200) continue;   // v8.23 (#36)
      const clean = sanitizeEntry(entry);                               // v8.23 (#36)
      if (clean) incomingAll[id] = migrateEntry(clean);
    }
    moveOrderedFromNotes(incomingAll, !backup.fromNotesMoved);
    Object.entries(incomingAll).forEach(([id, incoming]) => {
      if (!overwrite && S.coll[id]?.status) {
        // v8.24 (review #21): this entry is kept as it is here, so the
        // backup's copy ids mean nothing for it. Its photo links follow a
        // local copy with the same details, or become shared (null) — never
        // the local copy that merely has the same number.
        const sig = c => [c.condition||'', c.paid||'', c.variant||'', (c.notes||'').slice(0,40)].join('|');
        const local = new Map((S.coll[id].copies || []).map(c => [sig(c), c.id]));
        const idMap = copyIdMaps[id] = {};
        for (const cp of (incoming.copies || [])) idMap[cp.id] = local.has(sig(cp)) ? local.get(sig(cp)) : null;
        skipped++; return;
      }
      if (overwrite) {
        S.coll[id] = incoming;
      } else {
        // Merge: keep existing copies, append incoming copies as additional
        // ones (avoiding obvious dupes by paid+condition+notes signature).
        const existing = S.coll[id];
        if (!existing) {
          S.coll[id] = incoming;
        } else {
          const merged = isMigrated(existing) ? {...existing, copies: [...existing.copies]} : migrateEntry(existing);
          if (incoming.status && !merged.status) merged.status = incoming.status;
          if (incoming.copies) {
            const sig = c => [c.condition||'', c.paid||'', c.variant||'', (c.notes||'').slice(0,40)].join('|');
            const have = new Map((merged.copies||[]).map(c => [sig(c), c.id]));
            let nextId = (merged.copies||[]).reduce((m,c) => Math.max(m, c.id||0), 0) + 1;
            const idMap = copyIdMaps[id] = {};   // v8.24 (#21): backup copy id → copy id here
            for (const cp of incoming.copies) {
              if (!have.has(sig(cp))) {
                idMap[cp.id] = nextId;
                merged.copies.push({...cp, id: nextId++});
              } else idMap[cp.id] = have.get(sig(cp));
            }
          }
          S.coll[id] = merged;
        }
      }
      imported++;
    });
    saveColl();
    // Restore photos (handle both v1 single-photo and v2/v3/v4 multi-photo formats)
    if (backup.photos) {
      for (const [id, val] of Object.entries(backup.photos)) {
        if (RESERVED_KEYS.has(id)) continue;
        // v1 format: photos[id] is a single dataUrl string
        // v2+ format: photos[id] is an array of {label, dataUrl}
        const photoArr = typeof val === 'string'
          ? [{label: '', dataUrl: val}]
          : (Array.isArray(val) ? val : []);
        const res = await photoStore.importPhotos(id, photoArr, backup.photoCopy?.[id]);
        photos += res.count;
        photoNMaps[id] = res.nMap;
        if (res.firstIsArt) firstIsArt.add(id);
      }
    }
    // v4: restore per-copy photo assignments
    // v8.24 (review #21/#50): the backup's links name ITS photo slots and copy
    // ids. Photos land in whatever slot is free here and merged copies are
    // renumbered, so the links used to point at the wrong photo or copy.
    // Each link is now rewritten through both maps; a figure whose photos
    // weren't in the file keeps the slot numbers as written. Links of photos
    // not in this file are left alone (Replace used to wipe them all).
    if (backup.photoCopy && typeof backup.photoCopy === 'object') {
      for (const [figId, links] of Object.entries(backup.photoCopy)) {
        if (RESERVED_KEYS.has(figId) || !links || typeof links !== 'object') continue;
        const nMap = photoNMaps[figId];
        for (const [oldN, oldCopy] of Object.entries(links)) {
          const n = nMap ? nMap[oldN] : Number(oldN);
          if (n == null || !Number.isInteger(Number(n))) continue;
          const m = copyIdMaps[figId];
          const cid = (m && oldCopy in m) ? m[oldCopy] : oldCopy;
          setPhotoCopy(figId, Number(n), cid == null ? null : Number(cid));
        }
      }
    }
    // v4 (added later): restore figure field overrides
    if (backup.overrides && typeof backup.overrides === 'object') {
      if (overwrite) {
        _overrides = {};
        for (const [figId, m] of Object.entries(backup.overrides)) {
          if (RESERVED_KEYS.has(figId)) continue;
          _overrides[figId] = { fields: sanitizeFigFields(m?.fields) };   // v8.23 (#36)
        }
      } else {
        for (const [figId, m] of Object.entries(backup.overrides)) {
          if (RESERVED_KEYS.has(figId)) continue;
          const incoming = sanitizeFigFields(m?.fields);   // v8.23 (#36)
          const existing = _overrides[figId]?.fields || {};
          _overrides[figId] = { fields: { ...existing, ...incoming } };
        }
      }
      saveOverrides();
      // Re-apply against current S.figs so the view updates without a reload
      rebuildFigIndex();
      _derived.invalidate();   // v8.23 (#9)
    }
    // v5 (v6.68): restore sold log + user-added custom figures/variants.
    let salesRestored = 0, customsRestored = 0;
    if (Array.isArray(backup.soldLog)) {
      const clean = backup.soldLog.filter(x => x && typeof x === 'object' && Number.isFinite(+x.price))
        .map(x => { const o = _cleanPrims(x, { copy: v => (v && typeof v === 'object' && !Array.isArray(v)) ? _cleanPrims(v, { accessories: _strArr }) : undefined }); o.price = +x.price; _numOrDrop(o, 'paid'); return o; });   // v8.23 (#36)
      if (overwrite) {
        store.set(SOLD_LOG_KEY, clean);
        salesRestored = clean.length;
      } else {
        // Merge-append, deduped by figId+date+price signature.
        const log = getSoldLog();
        const seen = new Set(log.map(x => `${x.figId}\x00${x.date}\x00${x.price}`));
        for (const x of clean) {
          const sig = `${x.figId}\x00${x.date}\x00${x.price}`;
          if (seen.has(sig)) continue;
          seen.add(sig);
          log.push(x);
          salesRestored++;
        }
        store.set(SOLD_LOG_KEY, log);
      }
    }
    if (Array.isArray(backup.customFigs)) {
      const existing = store.get(CUSTOM_FIGS_KEY) || [];
      const ids = new Set(existing.map(x => x.id));
      const inFigs = new Set(S.figs.map(f => f.id));
      for (const cf0 of backup.customFigs) {
        const cf = sanitizeFigFields(cf0);   // v8.23 (#36)
        if (!cf.id || !cf.name || typeof cf.id !== 'string') continue;
        if (RESERVED_KEYS.has(cf.id) || ids.has(cf.id)) continue;
        existing.push(cf);
        ids.add(cf.id);
        customsRestored++;
        // Surface immediately without waiting for the next sync merge.
        if (!inFigs.has(cf.id)) {
          S.figs.push({ ...cf, source: 'custom-local', image: cf.slug ? `${IMG}/${cf.slug}.jpg` : (cf.image || '') });
        }
      }
      if (customsRestored) {
        store.set(CUSTOM_FIGS_KEY, existing);
        rebuildFigIndex();
        _derived.invalidate();
      }
    }
    // v7.79: restore community line packs (v6 backups). Installed packs
    // win over the backup's copy (same non-clobber stance as customs) —
    // packs are re-importable files, never irreplaceable data. Every
    // candidate goes through sanitizePack, so a crafted backup can't
    // smuggle un-namespaced ids or junk fields in through this path.
    if (backup.linePacks && typeof backup.linePacks === 'object' && !Array.isArray(backup.linePacks)) {
      const packs = getPacks();
      let packsRestored = 0;
      for (const pid of Object.keys(backup.linePacks)) {
        if (RESERVED_KEYS.has(pid) || packs[pid]) continue;
        const clean = sanitizePack(backup.linePacks[pid]);
        if (!clean || clean.packId !== pid) continue;
        packs[pid] = clean;
        packsRestored++;
      }
      if (packsRestored) {
        bigSet(PACKS_KEY, packs);
        applyPacks();
      }
    }
    if (customsRestored) applyPacks();   // v8.94 FIX: a variant that shows a pack's picture had none until the next start
    // v6.82: restore durable catalog-add timestamps (Recently Added sort).
    // Merge without clobbering — if a figure already has a local add-date,
    // keep the earlier of the two so its "added" position stays stable.
    if (backup.figAdded && typeof backup.figAdded === 'object') {
      const map = getFigAdded();
      let added = false;
      for (const [id, ts] of Object.entries(backup.figAdded)) {
        const n = +ts;
        if (!Number.isFinite(n)) continue;
        if (!map[id] || n < map[id]) { map[id] = n; added = true; }
      }
      if (added) { try { store.set(FIG_ADDED_KEY, map); } catch {} }
    }
    // v8.24 (review #10, format v7): preferences and the rest of the user's
    // data. Replace writes every key in the file; Merge only fills keys this
    // phone doesn't have yet, except the status history and local Kids Core
    // figures, which are combined.
    let prefsRestored = 0;
    if (backup.prefs && typeof backup.prefs === 'object' && !Array.isArray(backup.prefs)) {
      for (const k of BACKUP_PREF_KEYS) {
        let v = backup.prefs[k];
        if (v == null) continue;
        const cur = store.get(k);
        if (k === 'motu-kids-core') {
          if (!Array.isArray(v)) continue;
          v = v.map(sanitizeFigFields).filter(f => typeof f.id === 'string' && f.id && f.name);
          if (!overwrite && Array.isArray(cur)) { const ids = new Set(cur.map(f => f.id)); v = [...cur, ...v.filter(f => !ids.has(f.id))]; }
        } else if (k === 'motu-events') {
          if (!Array.isArray(v)) continue;
          v = v.filter(e => e && typeof e === 'object' && Number.isFinite(+e.t)).map(e => _cleanPrims(e));
          if (!overwrite && Array.isArray(cur)) {
            const seen = new Set(cur.map(e => `${e.t}|${e.id}`));
            v = [...cur, ...v.filter(e => !seen.has(`${e.t}|${e.id}`))].sort((a, b) => a.t - b.t).slice(-EVENTS_CAP);
          }
          _events = null;
        } else if (k === 'motu-default-photo' || k === FILL_SKIP_KEY) {
          if (typeof v !== 'object' || Array.isArray(v)) continue;
          // v8.94 FIX: a photo can have another number here, and then another photo
          // was the main one. -1 = the catalog's (or the pack's) own picture.
          v = Object.fromEntries(Object.entries(v).map(([id, n]) => {
            if (RESERVED_KEYS.has(id)) return [id];
            if (k === FILL_SKIP_KEY) {
              // v8.98 FIX: the copy it was said about, which can have another number here (or not be here).
              const at = id.lastIndexOf('|'), f = id.slice(0, at), m = copyIdMaps[f], cid = id.slice(at + 1), to = m ? m[cid] : cid;
              return [f + '|' + to, Array.isArray(n) && to != null ? n.filter(x => typeof x === 'string') : undefined];
            }
            if (!overwrite && hadPhotos.has(id)) return [id];   // v8.98 FIX: your photos here keep their main one
            const m = n >= 0 && photoNMaps[id] ? photoNMaps[id][n] : n;
            return [id, m === null ? (S.customPhotos[id]?.length ? -1 : undefined) : Number.isInteger(m) ? m : undefined];
          }).filter(e => e[1] !== undefined));
          if (!overwrite && cur) v = { ...v, ...cur };
        } else if (!overwrite && cur != null) continue;
        if (store.set(k, v)) prefsRestored++;
        if (k === ACC_AVAIL_KEY) _accAvail = null;   // v8.25: reload the in-memory copy
      }
      // v8.94 FIX: and these. The app went on with the ones it had read at launch,
      // so the next tap (hiding a line, choosing a main photo, moving a line) wrote
      // those back over everything the backup had just brought.
      const kept = (k, d) => { const v = store.get(k); return v && typeof v === 'object' && Array.isArray(v) === Array.isArray(d) ? v : d; };
      S.hiddenItems = kept('motu-hidden', []); S._hiddenKey = null;
      S.defaultPhoto = kept('motu-default-photo', {});
      S._localSublineOrder = kept('motu-subline-order', {});
      S._recentChanges = kept('motu-recent', []);
      S.lineOrder = savedLineOrder();
      readCelebrated();
      _derived.invalidate();
    }
    // v8.98: the first photo was the pack's own picture: that one stays the main one.
    { const ids = [...firstIsArt].filter(id => S.defaultPhoto[id] == null && !hadPhotos.has(id) && S.customPhotos[id]?.length); for (const id of ids) S.defaultPhoto[id] = -1; if (ids.length) store.set('motu-default-photo', S.defaultPhoto); }
    if (backup.corrupt && typeof backup.corrupt === 'object') {
      for (const [k, raw] of Object.entries(backup.corrupt)) {
        if (typeof raw !== 'string' || !/^motu-[\w-]+\.corrupt$/.test(k)) continue;
        try { if (localStorage.getItem(k) == null) localStorage.setItem(k, raw); } catch {}
      }
    }
    const body = document.querySelector('.sheet-body');
    if (body) {
      body.innerHTML = `<div style="text-align:center;padding:20px 0">
        <div style="font-size:48px;margin-bottom:12px">${imported>0?'✅':'🤷'}</div>
        <div class="font-display" style="font-size:22px;color:var(--gold);margin-bottom:4px">${imported} restored</div>
        ${skipped>0 ? `<div class="text-sm text-dim" style="margin-bottom:4px">${skipped} skipped (already set)</div>` : ''}
        ${photos>0 ? `<div class="text-sm text-dim">${photos} photos restored</div>` : ''}
        ${customsRestored>0 ? `<div class="text-sm text-dim">${customsRestored} custom figure${customsRestored===1?'':'s'} restored</div>` : ''}
        ${salesRestored>0 ? `<div class="text-sm text-dim">${salesRestored} sale record${salesRestored===1?'':'s'} restored</div>` : ''}
        ${prefsRestored>0 ? `<div class="text-sm text-dim">${prefsRestored} setting${prefsRestored===1?'':'s'} and lists restored — some apply the next time you open the app</div>` : ''}
      </div>`;
    }
    // Ensure the collection write hits localStorage before the user can
    // close the app. The view re-renders automatically via popstate when
    // the sheet is dismissed, so no render() here (it would clobber the
    // success summary above).
    flushSaveColl();
  } catch (e) {
    toast('✗ Invalid backup: ' + (e.message || '').slice(0, 80));
  }
}

function importJSON(file) {
  const reader = new FileReader();
  reader.onload = ev => {
    let parsed;
    try { parsed = JSON.parse(ev.target.result); }
    catch { toast('✗ File is not valid JSON'); return; }
    applyImportedBackup(parsed);
  };
  reader.readAsText(file);
}

// v7.40: shareBackup() (v7.38, gesture-fix attempt in v7.39) removed.
// Used the Web Share API to offer "Save to Drive/Dropbox/etc." as an
// alternative to the plain download below. Kept failing with a
// permission-denied-style rejection even after fixing the known gesture-
// timing issue (navigator.share() needs to run inside a fresh, unexpired
// user gesture — the original bug was an async gap before the call
// letting that expire). The remaining failure couldn't be diagnosed
// further without direct device console access, and researched
// separately: the "native Save As" dialog experience the report was
// actually asking for (matching another app's file-export flow) turns out
// to require the File System Access API's showSaveFilePicker(), which has
// never reliably shipped on Android Chrome and is still rolling out with
// known bugs even as of this note. Removed rather than leave an
// unreliable button in place — plain Download below remains the
// consistently-working path; from there, uploading the one resulting
// file to Drive/Dropbox manually via that app takes a few seconds and
// sidesteps all of this.
window.exportJSON = exportJSON;

// v4.99: export/import app settings separately from collection data.
// Includes theme, sort, view mode, line order, hidden items, recent
// changes — anything that's a UI/preference toggle, NOT collection data.
// Useful when setting up a new device without touching what's already there.
const SETTINGS_KEYS = [
  'motu-theme', 'motu-sort', 'motu-view', 'motu-lines-view', 'motu-line-order',
  'motu-hidden', 'motu-recent', 'motu-default-photo', 'motu-onboarded',
  'motu-celebrated', 'motu-acc-avail', 'motu-custom-figs',
  'motu-tutorial-seen', 'motu-quick-details',
  // v8.23 (review #27): 'motu-pricing-backend' (v6.88) is OUT again. A
  // settings file is something people pass around; importing one silently
  // pointed the app's pricing calls at whatever server the file named, and
  // exporting one leaked the key. Re-enter it in Pricing settings instead.
];
window.exportSettings = () => {
  const settings = {};
  for (const k of SETTINGS_KEYS) {
    const v = store.get(k);
    if (v != null) settings[k] = v;
  }
  const payload = { version: 'motu-vault-settings-v1', exportedAt: Date.now(), settings };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  _downloadBlobSafe(blob, `motu-collector-settings-${new Date().toISOString().slice(0,10)}.json`);   // v7.50
  toast('✓ Settings exported');
};

// v6.27: split into apply-from-parsed-object + file wrapper so handleImportFile
// can route after a single read. Keeps the public window.importSettings(file)
// API for any external caller (and the older code path that passes a File).
async function applyImportedSettings(payload) {
  if (!payload || payload.version !== 'motu-vault-settings-v1' || !payload.settings || typeof payload.settings !== 'object') {
    toast('✗ Not a settings file'); return;
  }
  // v8.23 (review #27): say what will change and ask first — it overwrites
  // theme, hidden lines, custom figures etc. and reloads the app.
  const keys = SETTINGS_KEYS.filter(k => payload.settings[k] != null);
  if (!keys.length) { toast('✗ No settings in this file'); return; }
  const ok = await appConfirm(`Replace ${keys.length} setting${keys.length === 1 ? '' : 's'} (theme, sort, hidden lines, custom figures…) with this file's? Your collection isn't touched. The app reloads afterwards.`, { ok: 'Replace' });
  if (!ok) { toast('Settings import cancelled'); return; }
  let restored = 0;
  for (const k of keys) {
    let v = payload.settings[k];
    if (k === 'motu-custom-figs') {   // v8.23 (#36): same coercion as backups
      if (!Array.isArray(v)) continue;
      v = v.map(sanitizeFigFields).filter(cf => typeof cf.id === 'string' && cf.id && cf.name);
    }
    if (store.set(k, v) !== false) restored++;
  }
  toast(`✓ Restored ${restored} settings — reloading…`);
  setTimeout(() => location.reload(), 800);
}

window.importSettings = file => {
  const reader = new FileReader();
  reader.onload = ev => {
    try { applyImportedSettings(JSON.parse(ev.target.result)); }
    catch (e) { toast('✗ Import failed: ' + e.message); }
  };
  reader.readAsText(file);
};

window.handleImportFile = input => {
  const file = input.files?.[0]; if (!file) return;
  if (file.name.endsWith('.json')) {
    // v6.27: read the file once, then dispatch on the parsed shape. The
    // previous version peeked at .version then re-read the file in the
    // chosen path — fine for a small settings file, wasteful for a 50MB
    // photo backup.
    const reader = new FileReader();
    reader.onload = ev => {
      let parsed;
      try { parsed = JSON.parse(ev.target.result); }
      catch { toast('✗ File is not valid JSON'); return; }
      if (parsed && parsed.version === 'motu-vault-settings-v1') {
        applyImportedSettings(parsed);
      } else {
        applyImportedBackup(parsed);
      }
    };
    reader.onerror = () => toast('✗ Could not read file');
    reader.readAsText(file);
    return;
  }
  // v7.51: explicit window. — handleCSV is a window-assigned function in
  // photos.js; the bare reference worked only because window props are in
  // the global scope chain. Explicit is honest (and eslint-clean).
  window.handleCSV?.(input);
};

function renderExportSheet() {
  const stats = getStats();
  // v4.86: single linear scan instead of 5 separate S.figs.filter() passes.
  // anyStatus is the count of figures with any status set; the per-status
  // counts (wish/ord/sale) come from getStats() which already has them, but
  // getStats only includes non-hidden figures and we want the unfiltered
  // export totals here, so we re-tally locally.
  let anyStatus = 0, wish = 0, ord = 0, sale = 0, unowned = 0;
  for (const f of S.figs) {
    const s = S.coll[f.id]?.status;
    if (!s) { unowned++; continue; }
    anyStatus++;
    if (s === 'wishlist') wish++;
    else if (s === 'ordered') ord++;
    else if (s === 'for-sale') sale++;
  }
  const photoCount = Object.values(S.customPhotos).reduce((sum, arr) => sum + (arr?.length || 0), 0);
  const opts = [
    {filter:'', label:'Full Catalog', count:S.figs.length},
    {filter:'any-status', label:'All w/ Status', count:anyStatus},
    {filter:'owned', label:'Owned', count:stats.owned},
    {filter:'wishlist', label:'Wishlist', count:wish},
    {filter:'ordered', label:'Ordered', count:ord},
    {filter:'for-sale', label:'For Sale', count:sale},
    {filter:'unowned', label:'Unowned', count:unowned},
  ];
  let html = '';
  html += '<div class="label text-upper text-dim text-xs" style="margin-bottom:10px">Full Backup (JSON)</div>';
  html += `<button data-action="export-json" style="width:100%;display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-radius:12px;border:1px solid var(--gold);background:color-mix(in srgb, var(--gold) 8%, transparent);margin-bottom:8px;text-align:left;font-size:15px;color:var(--gold)">
    <span>Backup Collection + Photos</span>
    <span style="color:var(--t3);font-size:12px">${anyStatus} entries · ${photoCount} photos</span>
  </button>`;
  html += '<div class="text-sm text-dim" style="line-height:1.5">Includes all statuses, conditions, notes, variants, and custom photos. Use to restore your full collection.</div>';
  html += '<div style="height:1px;background:var(--bd);margin:16px 0"></div>';
  // v7.92: Full Backup moved to the top — it's the export that actually
  // protects a collection. ONE CSV control with a status choice replaces seven
  // full-width buttons ("Unowned" dropped). "Settings Only" export removed: rarely
  // useful, and it wrote the pricing API key into a shareable file (audit SEC-08).
  html += '<div style="height:1px;background:var(--bd);margin:16px 0"></div>';
  html += '<div class="label text-upper text-dim text-xs" style="margin-bottom:8px">Spreadsheet (CSV)</div>';
  html += '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px">' + opts.filter(o => o.filter !== 'unowned' && (o.count > 0 || o.filter === '')).map(o =>
    `<button data-action="export-csv" data-filter="${o.filter}" style="padding:9px 12px;border-radius:999px;border:1px solid var(--bd);background:var(--bg3);color:var(--t1);font-size:13px">${o.label} <span style="color:var(--t3)">${o.count}</span></button>`).join('') + '</div>';
  html += '<div class="text-sm text-dim" style="margin-bottom:6px">Opens in any spreadsheet app. Includes date acquired and price paid.</div>';
  html += '<div style="height:1px;background:var(--bd);margin:16px 0"></div>';
  html += '<div class="label text-upper text-dim text-xs" style="margin-bottom:10px">Insurance Report</div>';
  html += `<button data-action="export-insurance" style="width:100%;display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-radius:12px;border:1px solid var(--bd);background:var(--bg3);margin-bottom:8px;text-align:left;font-size:15px;color:var(--t1)">
    <span>Itemized Report (HTML)</span>
    <span style="color:var(--t3);font-size:12px">${stats.owned + sale} figures</span>
  </button>`;
  html += '<div class="text-sm text-dim" style="line-height:1.5">Printable inventory of owned figures with condition, paid, market value, and location. Optionally embeds photos.</div>';
  if (photoCount > 0) {
    html += '<div style="height:1px;background:var(--bd);margin:16px 0"></div>';
    html += '<div class="label text-upper text-dim text-xs" style="margin-bottom:10px">Photos Only (ZIP)</div>';
    html += `<button data-action="export-photos-zip" style="width:100%;display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-radius:12px;border:1px solid var(--bd);background:var(--bg3);margin-bottom:8px;text-align:left;font-size:15px;color:var(--t1)">
      <span>Download Photos as ZIP</span>
      <span style="color:var(--t3);font-size:12px">${photoCount} photos</span>
    </button>`;
    html += '<div class="text-sm text-dim" style="line-height:1.5">Downloads all custom photos as a ZIP archive, organized by figure folder. Useful for backing up to cloud storage (Drive, Dropbox, etc.) or transferring to another device.</div>';
  }
  html += '<div style="height:1px;background:var(--bd);margin:16px 0"></div>';
  html += '<div class="label text-upper text-dim text-xs" style="margin-bottom:10px">Maintenance</div>';
  const scan = S._orphanScan;
  if (scan === undefined) {
    html += `<button data-action="orphan-scan" style="width:100%;display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-radius:12px;border:1px solid var(--bd);background:var(--bg3);margin-bottom:8px;text-align:left;font-size:15px;color:var(--t1)">
      <span>Scan for Orphaned Entries</span>
      <span style="color:var(--t3);font-size:12px">read-only</span>
    </button>`;
    html += '<div class="text-sm text-dim" style="line-height:1.5">Finds collection entries whose figure id no longer exists in the database (e.g. after an id rename). Scanning is read-only — nothing is deleted without confirmation.</div>';
  } else if (scan === null) {
    html += '<div class="text-sm text-dim" style="line-height:1.5">Figure database isn\'t loaded yet — close this sheet and try again once figures have loaded.</div>';
  } else if (!scan.length) {
    html += '<div class="text-sm" style="color:var(--gn);line-height:1.5">✓ No orphaned entries — collection is clean.</div>';
  } else {
    html += `<div class="text-sm" style="color:var(--or);margin-bottom:8px">${scan.length} orphaned ${scan.length === 1 ? 'entry' : 'entries'} found:</div>`;
    // v8.24 (review #24): say how old the catalog is; deleting needs a fresh one.
    const age = S.syncTs ? Math.max(0, Math.round((Date.now() - S.syncTs) / 86400000)) : null;
    html += `<div class="text-sm text-dim" style="margin-bottom:8px;line-height:1.5">Checked against the figure catalog ${S._catalogSyncedAt ? 'downloaded just now' : age == null ? 'saved on this phone' : `saved on this phone ${age === 0 ? 'today' : age === 1 ? 'yesterday' : age + ' days ago'}`}.${S._catalogSyncedAt ? '' : ' An old catalog can make real entries look orphaned, so deleting is available after the catalog is refreshed.'}</div>`;
    scan.forEach(o => {
      html += `<div style="padding:10px 12px;border:1px solid var(--bd);border-radius:10px;background:var(--bg3);margin-bottom:6px">
        <div style="font-size:13px;color:var(--t1);word-break:break-all">${esc(o.id)}</div>
        <div class="text-sm text-dim">${esc(o.status)} · ${o.copies} ${o.copies === 1 ? 'copy' : 'copies'}${o.detail ? ' · ' + esc(o.detail) : ''}</div>
      </div>`;
    });
    html += `<div style="display:flex;gap:8px;margin-top:10px">
      ${S._catalogSyncedAt
        ? `<button data-action="orphan-clean" class="btn btn-danger btn-soft" style="flex:1">Delete ${scan.length} ${scan.length === 1 ? 'Entry' : 'Entries'}</button>`
        : `<button data-action="orphan-refresh" class="btn btn-primary" style="flex:1">Refresh catalog</button>`}
      <button data-action="orphan-cancel" class="btn" style="flex:1">Cancel</button>
    </div>`;
  }
  // v7.73: photo-index reconcile UI (see photoStore.reconcileIndex in
  // photos.js for the mechanism). Same lifecycle as the orphan scan
  // above: undefined = idle, null = can't run, [] = clean, list = confirm.
  const pscan = S._photoScan;
  html += '<div style="height:10px"></div>';
  if (pscan === undefined) {
    html += `<button data-action="photo-scan" style="width:100%;display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-radius:12px;border:1px solid var(--bd);background:var(--bg3);margin-bottom:8px;text-align:left;font-size:15px;color:var(--t1)">
      <span>Scan Photo Index</span>
      <span style="color:var(--t3);font-size:12px">read-only</span>
    </button>`;
    html += '<div class="text-sm text-dim" style="line-height:1.5">Verifies every indexed photo can actually be read back. Finds entries counted by backups but unreadable by exports (e.g. after an interrupted save).</div>';
  } else if (pscan === null) {
    html += '<div class="text-sm text-dim" style="line-height:1.5">Photo store isn\'t ready — try again in a moment.</div>';
  } else if (!pscan.length) {
    html += '<div class="text-sm" style="color:var(--gn);line-height:1.5">✓ Photo index is clean — every indexed photo reads back.</div>';
  } else {
    html += `<div class="text-sm" style="color:var(--or);margin-bottom:8px">${pscan.length} unreadable photo ${pscan.length === 1 ? 'entry' : 'entries'} found:</div>`;
    pscan.forEach(r => {
      const fig = figById(r.id);
      html += `<div style="padding:10px 12px;border:1px solid var(--bd);border-radius:10px;background:var(--bg3);margin-bottom:6px">
        <div style="font-size:13px;color:var(--t1);word-break:break-all">${esc(fig ? fig.name : r.id)}</div>
        <div class="text-sm text-dim">photo #${r.n}${r.label ? ' · "' + esc(r.label) + '"' : ''} · indexed but unreadable</div>
      </div>`;
    });
    html += `<div style="display:flex;gap:8px;margin-top:10px">
      <button data-action="photo-prune" class="btn btn-danger btn-soft" style="flex:1">Remove ${pscan.length} ${pscan.length === 1 ? 'Entry' : 'Entries'}</button>
      <button data-action="photo-scan-cancel" class="btn" style="flex:1">Cancel</button>
    </div>`;
  }
  return html;
}

// v7.70: orphaned-entry maintenance (user request, prompted by a real case:
// a collection entry keyed to 'beastman-1987-movie-8420' after the master
// id was renamed to 'beast-man-1987-movie-8420' — leaving an owned copy no
// UI could reach: orphans render nowhere, backup import assigns per-id and
// never deletes, and there is no wipe feature). Scan is read-only; deletion
// is a separate confirmed action. BOTH refuse to run unless the figure DB
// is actually loaded — otherwise a failed figures.json fetch would flag
// (or delete) the ENTIRE collection. Deletion re-checks each id at delete time
// and touches S.coll only: photos, figAdded, and recents tolerate unknown
// ids and are deliberately left alone.
function _figsLoaded() { return Array.isArray(S.figs) && S.figs.length > 0 && !!S._collLoaded; }
function findOrphanedEntries() {
  if (!_figsLoaded()) return null;   // null = "can't scan", distinct from "clean"
  const out = [];
  for (const id in S.coll) {
    if (figById(id)) continue;
    const e = S.coll[id];
    const copies = isMigrated(e) ? e.copies : (e?.status ? [{ id: 1 }] : []);
    out.push({
      id, status: e?.status || '—', copies: copies.length,
      detail: copies.map(cp => [cp.condition, cp.paid ? '$' + cp.paid : '', cp.notes].filter(Boolean).join(' · ')).filter(Boolean).join(' | '),
    });
  }
  return out;
}
// v8.24 (review #24): deleting also needs the catalog to have been fetched
// THIS session. A cached catalog can be months old (offline, or a backup
// made on a phone with a newer catalog), and then real entries look
// orphaned. Returns -1 when refused for that reason.
function cleanOrphanedEntries(ids) {
  if (!_figsLoaded()) return 0;      // same guard: never delete against an unloaded DB
  if (!S._catalogSyncedAt) return -1;
  let n = 0;
  for (const id of ids || []) {
    if (S.coll[id] && !figById(id)) { delete S.coll[id]; n++; }   // re-verify at delete time
  }
  if (n) { saveColl(); flushSaveColl(); }
  return n;
}
window.findOrphanedEntries = findOrphanedEntries;
window.cleanOrphanedEntries = cleanOrphanedEntries;

function doImport(csvText, overwrite = false) {
  // Detect format: MOTU Vault export has 'Line' header, AF411 has 'Series'
  const firstLine = csvText.split('\n')[0] || '';
  const isVaultFormat = /\b(Line|ID)\b/.test(firstLine) && !/\bSeries\b/.test(firstLine);   // v8.98: an ID and what to fill is enough

  if (isVaultFormat) return doImportVault(csvText, overwrite);
  return doImportAF411(csvText, overwrite);
}


function buildFigIndexes() {
  const idx4 = {}, idx3 = {}, idx2 = {};
  S.figs.forEach(f => {
    const k4 = normalize(f.name)+'|'+f.line+'|'+normalize(f.group||'')+'|'+normalize(f.wave||'');
    const k3 = normalize(f.name)+'|'+f.line+'|'+normalize(f.group||'');
    const k2 = normalize(f.name)+'|'+f.line;
    if (!idx4[k4]) idx4[k4] = f;
    if (!idx3[k3]) idx3[k3] = f;
    idx2[k2] = idx2[k2] ? 'AMBIGUOUS' : f;
  });
  return {idx4, idx3, idx2};
}
// v8.98: prices and months the way spreadsheets write them. "$24.99" was kept as
// text, which counts as nothing, and "1,250.00" counted as 1; Excel turns
// "04/2024" into "Apr-24", which was dropped without a word. What still can't be
// read is counted and said on the result screen (`odd`).
const _csvMoney = v => {
  const s = String(v || '').trim();
  if (!s || /^\d+(\.\d+)?$/.test(s)) return s;
  const n = /^[^\d-]*\d[\d.,\s]*[^\d]*$/.test(s) ? priceNum(s.replace(/^[^\d]+|[^\d]+$/g, '')) : NaN;
  return Number.isFinite(n) ? String(n) : '';
};
const _MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// → ['2024', '04'] ('' for the month when there's just a year), or null.
function _csvMonth(v, ahead = false) {
  const s = String(v || '').trim().toLowerCase(); let m, y = '', mo = '';
  if ((m = /^(\d{4})$/.exec(s))) y = m[1];
  else if ((m = /^(\d{1,2})[/-](\d{4})$/.exec(s))) [, mo, y] = m;                               // 04/2024, 4/2024
  else if ((m = /^(\d{4})[/-](\d{1,2})(?:[/-]\d{1,2})?$/.exec(s))) [, y, mo] = m;                // 2024-04, 2024-04-01
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) { y = m[3]; mo = +m[1] > 12 ? m[2] : m[1]; }   // 4/1/2024
  else if ((m = /^([a-z]{3})[a-z]*\.?[-\s,]+(\d{4}|\d{2})$/.exec(s)) || ((m = /^(\d{4}|\d{2})[-\s]+([a-z]{3})[a-z]*$/.exec(s)) && (m = [m[0], m[2], m[1]]))) {   // Apr-24, April 2024, 24-Apr
    mo = String(_MONTHS.indexOf(m[1]) + 1); y = m[2];
    if (y.length === 2) y = String((!ahead && +y > new Date().getFullYear() % 100 ? 1900 : 2000) + +y);
  } else return null;
  if (mo && !(+mo >= 1 && +mo <= 12)) return null;
  return [y, mo && mo.padStart(2, '0')];
}
const _csvAcquired = v => { const d = _csvMonth(v); return d ? (d[1] ? d[1] + '/' + d[0] : d[0]) : ''; };
const _csvDue = v => { const d = _csvMonth(v, true); return d && d[1] ? d.join('-') : ''; };
function doImportVault(csvText, overwrite) {
  const rows = parseCSVRows(csvText);
  if (rows.length === 0) return { matched: 0, skipped: 0, unmatched: [] };
  let odd = 0;
  const read = (v, how) => { const s = v?.trim() || '', r = s && how(s); if (s && !r) odd++; return r; };   // v8.98
  const headers = rows[0].map(h => (h || '').trim());
  const col = h => headers.indexOf(h);
  const [iName,iLine,iGroup,iWave,iStatus,iCond,iPaid,iNotes] =
    ['Name','Line','Group','Wave','Status','Condition','Paid','Notes'].map(col);
  // v4.87: Accessories + Location are optional columns — missing columns
  // stay blank without breaking older CSV exports.
  const iVariant = col('Variant');
  const iAcc = col('Accessories');
  const iLoc = col('Location');
  const iWhere = col('Where Purchased');   // v8.39
  const iOrigin = col('Country of Origin');   // v8.42
  // v6.83: optional ID column for lossless round-trip. When present, rows
  // match the figure by stable id directly (handles duplicate names like the
  // four "Rattlor" entries that the name-composite could mis-route). Falls
  // back to the name+line+group+wave index when ID is absent or unknown.
  const iId = col('ID');
  // v6.83: Acquired (date obtained, MM/YYYY) now round-trips. Older CSVs
  // without the column simply leave it blank.
  const iAcquired = col('Acquired');
  // v4.95: read Copy # for multi-copy round-trip. If absent (older exports
  // or single-copy lines), each row gets a unique copy id.
  const iCopyNum = col('Copy #');
  const iAsk = col('Asking Price'), iDue = col('Expected Date'), iTarget = col('Target Price');   // v8.58

  const {idx4, idx3, idx2} = buildFigIndexes();
  const lineIds = Object.fromEntries(LINES.map(l => [l.name, l.id]));   // v8.94 FIX: now, with the packs' lines in it

  const matchedIds = new Set(), changed = new Set(), left = new Set();   // v8.98: the counts are of figures, and only what changed is "imported"
  const unmatched = [];

  rows.slice(1).forEach(c => {
    const name = c[iName]?.trim();
    const rowId = iId >= 0 ? (c[iId]?.trim() || '') : '';
    // v6.83: a row is valid if it has a name OR a resolvable ID. Gap-fill
    // CSVs may legitimately carry only the ID + the fields being filled.
    if (!name && !(rowId && figById(rowId))) return;
    const lineName = c[iLine]?.trim() || '';
    const lineId = lineIds[lineName] || lineName.toLowerCase().replace(/\s+/g,'-');
    const group = c[iGroup]?.trim() || '';
    const wave = c[iWave]?.trim() || '';
    const cond = c[iCond]?.trim() || '';
    const paid = read(c[iPaid], _csvMoney);
    const notes = c[iNotes]?.trim() || '';
    const variant = iVariant >= 0 ? (c[iVariant]?.trim() || '') : '';
    const accRaw = iAcc >= 0 ? (c[iAcc]?.trim() || '') : '';
    const location = iLoc >= 0 ? (c[iLoc]?.trim() || '') : '';
    const where = iWhere >= 0 ? (c[iWhere]?.trim() || '') : '';
    const origin = iOrigin >= 0 ? (c[iOrigin]?.trim() || '') : '';
    const acquired = read(c[iAcquired], _csvAcquired);
    const asking = read(c[iAsk], _csvMoney), due = read(c[iDue], _csvDue), target = read(c[iTarget], _csvMoney);   // v8.58

    const k4 = normalize(name)+'|'+lineId+'|'+normalize(group)+'|'+normalize(wave);
    const k3 = normalize(name)+'|'+lineId+'|'+normalize(group);
    const k2 = normalize(name)+'|'+lineId;
    // v6.83: ID match wins when a valid ID column value is present.
    const fig = (rowId && figById(rowId)) || idx4[k4] || idx3[k3] || (() => {
      const c2 = idx2[k2];
      if (!c2 || c2 === 'AMBIGUOUS') return null;
      return c2;
    })();

    if (!fig) { unmatched.push(lineName + ': ' + name + (group ? ' [' + group + ']' : '')); return; }
    // v6.83: gap-fill support. A round-trip "fill missing data" CSV may carry
    // only ID + the fields being filled, with no Status. If the figure is
    // already in the collection, inherit its current status so the row patches
    // the existing copy instead of being dropped by the `if (status)` gate.
    const rowHasFieldData = cond || paid || variant || notes || accRaw || location || where || origin || acquired || asking || due || target;
    // v8.66 FIX: the v8.58 columns fill blanks too. The target price and the
    // expected date belong to the figure, not to a copy.
    const fillEntry = (e, more = {}) => {
      const add = { targetPrice: Number(target) > 0 ? target : '', orderedDate: e.status === 'ordered' ? due : '', ...more };
      const ks = Object.keys(add).filter(k => add[k] && !String(e[k] || '').trim());
      for (const k of ks) e[k] = add[k];
      return ks.length > 0;
    };
    // v8.23 (review #36): only known statuses ("For Sale" / "for-sale" both work).
    let status = (c[iStatus]?.trim() || '').toLowerCase().replace(/\s+/g, '-');
    if (status && !VALID_STATUS.has(status)) status = '';
    // v8.23 (review #4): a row naming a copy that already exists PATCHES that
    // copy (gap-fill CSV: fill the blanks, re-import). Copy # is the copy's
    // id — both CSV exports now write cp.id (it was the 1-based position,
    // which is the same number unless copies were removed). It used to be
    // read and ignored, so every gap-fill row was skipped (status set) or
    // appended a duplicate copy. Only BLANK fields are filled. Merge mode
    // only — Replace rebuilds from the file.
    let copyNum = iCopyNum >= 0 ? parseInt(c[iCopyNum], 10) : NaN;
    const ex = S.coll[fig.id];
    // v8.98 FIX: just an ID and what to fill, for a figure with one copy: that's the
    // copy meant. It added another one, again with every import.
    if (!overwrite && !(copyNum >= 1) && !c[iStatus]?.trim() && !matchedIds.has(fig.id) && (ex?.status === 'owned' || ex?.status === 'for-sale') && ex.copies?.length === 1) copyNum = Number(ex.copies[0].id);
    if (!overwrite && Number.isInteger(copyNum) && copyNum >= 1 && ex) {
      const entry = isMigrated(ex) ? { ...ex, copies: [...ex.copies] } : migrateEntry(ex);
      const ti = (entry.copies || []).findIndex(cp => Number(cp.id) === copyNum);
      const cur = ti >= 0 ? entry.copies[ti] : null;
      // v8.98 FIX: a copy you have, with nothing in the row to fill in. It was added as
      // one more copy when another row had filled the figure's first.
      if (cur && !rowHasFieldData) { left.add(fig.id); return; }
      if (cur) {
        const patch = {};
        const blank = k => cur[k] == null || cur[k] === '' || (Array.isArray(cur[k]) && !cur[k].length);
        if (cond && blank('condition')) patch.condition = cond;
        if (paid && blank('paid')) patch.paid = paid;
        if (variant && blank('variant')) patch.variant = variant;
        if (notes && blank('notes')) patch.notes = notes;
        if (location && blank('location')) patch.location = location;
        if (where && blank('purchasedFrom')) patch.purchasedFrom = where;
        if (origin && blank('origin')) patch.origin = origin;
        if (accRaw && blank('accessories')) patch.accessories = accRaw.split(/\s*;\s*/).filter(Boolean);
        if (acquired && blank('acquired')) patch.acquired = acquired;
        if (asking && blank('asking')) patch.asking = asking;
        (fillEntry(entry) || Object.keys(patch).length ? changed : left).add(fig.id);
        entry.copies[ti] = { ...cur, ...patch };
        S.coll[fig.id] = entry;
        matchedIds.add(fig.id);
        return;
      }
    }
    // A Wishlist or Ordered figure's row has no copy number.
    if (!overwrite && !(copyNum >= 1) && !matchedIds.has(fig.id) && (ex?.status === 'wishlist' || ex?.status === 'ordered') && (!status || status === ex.status)
        && !cond && !variant && !accRaw && !location && !acquired && !origin) {
      const entry = { ...ex }, ordered = ex.status === 'ordered';
      if (fillEntry(entry, { entryNotes: ex.copies?.length ? '' : notes, orderedPaid: ordered ? paid : '', orderedFrom: ordered ? where : '' })) {
        S.coll[fig.id] = entry;
        matchedIds.add(fig.id); changed.add(fig.id);
        return;
      }
      left.add(fig.id); return;   // v8.98 FIX: nothing was blank. Without a Status in the file, the row replaced what you had.
    }
    if (!status && rowHasFieldData && S.coll[fig.id]?.status) {
      status = S.coll[fig.id].status;
    }
    // v4.95: previously skipped any second row for the same figure, collapsing
    // multi-copy CSVs back to copy #1. Now append additional rows as new copies.
    // First-row-per-figure logic still respects overwrite vs merge semantics.
    const isFirstRow = !matchedIds.has(fig.id);
    if (isFirstRow && !overwrite && S.coll[fig.id]?.status && c[iStatus]?.trim()) { left.add(fig.id); return; }

    if (status) {
      changed.add(fig.id);
      const accessories = accRaw ? accRaw.split(/\s*;\s*/).filter(Boolean) : [];
      const existing = S.coll[fig.id];
      let base;
      if (isFirstRow) {
        // Reset/create on first row of this figure
        if (existing && isMigrated(existing) && !overwrite) base = {...existing, copies: [...existing.copies]};
        else if (existing && !overwrite) base = migrateEntry(existing);
        else base = { copies: [] };
        base.status = status;
        if (overwrite) base.copies = [];  // overwrite mode: drop pre-existing copies
      } else {
        base = isMigrated(S.coll[fig.id]) ? {...S.coll[fig.id], copies: [...S.coll[fig.id].copies]} : { copies: [], status };
      }
      if (isFirstRow && Number(target) > 0 && (overwrite || !base.targetPrice)) base.targetPrice = target;
      if (isFirstRow && status === 'ordered' && due && (overwrite || !base.orderedDate)) base.orderedDate = due;
      // v8.58: a Wishlist or Ordered row without a copy number carries order
      // details and notes, which belong to the figure, not to a copy.
      if (isFirstRow && (status === 'wishlist' || status === 'ordered') && !Number.isInteger(copyNum) && !cond && !variant && !accessories.length && !location && !acquired && !origin) {
        if (notes) base.entryNotes = notes;
        if (status === 'ordered' && paid) base.orderedPaid = paid;
        if (status === 'ordered' && where) base.orderedFrom = where;
        S.coll[fig.id] = base;
        matchedIds.add(fig.id);
        return;
      }
      // Build the copy from this row
      const copy = { id: 0 };  // id assigned below
      if (cond) copy.condition = cond;
      if (paid) copy.paid = paid;
      if (variant) copy.variant = variant;
      if (notes) copy.notes = notes;
      if (accessories.length) copy.accessories = accessories;
      if (location) copy.location = location;
      if (where) copy.purchasedFrom = where;
      if (origin) copy.origin = origin;
      if (asking) copy.asking = asking;   // v8.58
      if (acquired) copy.acquired = acquired;   // v8.98: MM/YYYY or a year, see _csvAcquired
      // Decide whether this row defines a copy (any data field set, OR
      // status is owned/for-sale which always needs at least one copy)
      // v8.58 FIX: or the row has a copy number. A second copy with only a shop,
      // a country or nothing filled in was dropped.
      const rowDefinesCopy = cond || paid || variant || notes || accessories.length || location || copy.acquired || where || origin || copyNum >= 1 ||
                              (isFirstRow && (status === 'owned' || status === 'for-sale'));
      if (rowDefinesCopy) {
        const nextId = base.copies.reduce((m, cp) => Math.max(m, cp.id || 0), 0) + 1;
        copy.id = copyNum >= 1 && !base.copies.some(cp => Number(cp.id) === copyNum) ? copyNum : nextId;   // v8.58: keep the number, photos are linked by it
        base.copies.push(copy);
      }
      S.coll[fig.id] = base;
    }
    matchedIds.add(fig.id);
  });
  saveColl();
  return { matched: changed.size, skipped: [...left].filter(id => !changed.has(id)).length, unmatched, odd };
}

function doImportAF411(csvText, overwrite) {
  const motuRows = parseCSV(csvText);
  const {idx4, idx3, idx2} = buildFigIndexes();
  const matchedIds = new Set();
  let skipped = 0, odd = 0; const unmatched = [];
  const read = (v, how) => { const r = v && how(v); if (v && !r) odd++; return r; };   // v8.98
  motuRows.forEach(row => {
    const lineId = SERIES_MAP[row.series];
    const k4 = normalize(row.name)+'|'+lineId+'|'+normalize(row.group||'')+'|'+normalize(row.wave||'');
    const k3 = normalize(row.name)+'|'+lineId+'|'+normalize(row.group||'');
    const k2 = normalize(row.name)+'|'+lineId;
    const fig = idx4[k4] || idx3[k3] || (() => {
      const c = idx2[k2];
      if (!c || c === 'AMBIGUOUS') return null;
      if (normalize(c.name) !== normalize(row.name)) return null;
      return c;
    })();
    if (!fig) { unmatched.push(ln(lineId)+': '+row.name+(row.group?' ['+row.group+']':'')); return; }
    if (matchedIds.has(fig.id)) {
      if (row.variation) {
        // Append variation to existing primary copy's variant field
        const cur = S.coll[fig.id];
        if (cur && isMigrated(cur) && cur.copies.length) {
          const ex = cur.copies[0].variant || '';
          if (!ex.split(',').map(v=>v.trim()).includes(row.variation)) {
            const merged = [ex, row.variation].filter(Boolean).join(', ');
            const newCopies = [...cur.copies];
            newCopies[0] = {...newCopies[0], variant: merged};
            S.coll[fig.id] = {...cur, copies: newCopies};
          }
        }
      }
      skipped++; return;
    }
    // v8.98 FIX: any status, as the switch says. A For Sale, Ordered or Wishlist
    // figure was replaced: other copies, asking price, order details, notes.
    if (!overwrite && S.coll[fig.id]?.status) { skipped++; return; }
    // Build the new entry directly in v4.42 schema.
    const copy = { id: 1 };
    if (row.cond) copy.condition = row.cond;
    const paid = read(row.paid, _csvMoney), acquired = read(row.acquired, _csvAcquired);   // v8.98
    if (paid) copy.paid = paid;
    if (row.note) copy.notes = row.note;   // v8.59: notes are the owner's; the shop goes to Where Purchased only
    if (row.variation) copy.variant = row.variation;
    if (acquired) copy.acquired = acquired;   // v6.39: AF411's 'Purchase Date', MM/YYYY
    if (row.where) copy.purchasedFrom = _shopName(row.where);   // v8.39
    S.coll[fig.id] = { status: 'owned', copies: [copy] };
    matchedIds.add(fig.id);
  });
  saveColl();
  return { matched: matchedIds.size, skipped, unmatched, odd };
}

// ── window.* mirrors for inline-onclick handlers ──
window.setStatus = setStatus;
window.fetchFigs = fetchFigs;
window.exportCSV = exportCSV;
// v6.33: tab-swipe handler needs to invalidate the derived cache when
// flipping S.tab to render a destination snapshot.
window._derivedInvalidate = () => _derived.invalidate();
window.logStatusEvent = logStatusEvent;
window.recordWishlistView = recordWishlistView;
window.getWishlistHistory = getWishlistHistory;
window.deleteWishlistHistoryEntry = deleteWishlistHistoryEntry;
window.clearWishlistHistory = clearWishlistHistory;
window.saveWishlistHistory = saveWishlistHistory;   // v8.03: Undo for a deleted entry
window.getSoldLog = getSoldLog;                     // v8.03: Sold sheet
window.deleteSale = deleteSale;
window.updateSale = updateSale;
window.insertSale = insertSale;

// ── Exports ─────────────────────────────────────────────────

// ── v8.21: Origins ↔ vintage links ─────────────────────────────────────
// Each Origins figure links to the 1980s figure it is based on, and each
// vintage figure lists its Origins versions. Matched by name at runtime —
// no catalog field, so new Origins releases link themselves. Name rules:
// "(…)" suffixes dropped, "He-Man - Battle Armor" read as "Battle Armor
// He-Man", the word "Playset" ignored, punctuation and spaces ignored.
// Ties prefer the original carded figure (Action Figures / She-Ra), then a
// name without a "(…)" suffix, then the earliest year — so He-Man links to
// the 1982 figure, not the Commemorative reissue or the Wonder Bread mail-in.
// WWE figures are skipped (wrestlers, not vintage characters).
// VINTAGE_LINK_OVERRIDES fixes names that differ (Origins id → vintage id,
// or null to suppress a wrong match).
const VINTAGE_LINK_OVERRIDES = {
  'camo-khan-deluxe-5540': 'manual-camo-kahn-mp0e6owj',
  'flying-fist-he-man-deluxe-3342': 'flying-fists-he-man-3778',
  'hordak-buzz-saw-deluxe-2421': 'buzz-saw-hordak-3979',
  'terror-claw-skeletor-deluxe-3343': 'terror-claws-skeletor-3783',
  'talon-fighter-point-dread-6223': 'point-dread-and-talon-fighter-2844',
  'skeletor-screeech-6219': 'skeletor-and-screeech-2847',
  'two-bad-multipack-cartoon-collection-8698': 'two-bad-3755',
};
const _VINTAGE_FIRST_GROUPS = ['Action Figures', 'She-Ra / Princess of Power', 'Vehicles & Playsets', 'Vehicles and Playsets'];
function _vintageKey(name) {
  let n = String(name || '').toLowerCase().replace(/[‘’]/g, "'");
  n = n.replace(/\([^)]*\)/g, '');
  const dash = n.match(/^(.*?)\s+-\s+(.*)$/);
  if (dash) n = dash[2] + ' ' + dash[1];
  n = n.replace(/\bplayset\b/g, '');
  return n.replace(/[^a-z0-9]/g, '');
}
let _vlCache = { figs: null, n: -1, toVintage: null, toOrigins: null };
function _vintageIndex() {
  if (_vlCache.figs === S.figs && _vlCache.n === S.figs.length) return _vlCache;
  const vintage = S.figs.filter(f => f.line === 'original');
  const rank = f => [
    _VINTAGE_FIRST_GROUPS.includes(f.group) ? 0 : (/commemorative/i.test(f.group || '') ? 2 : 1),
    /\(/.test(f.name || '') ? 1 : 0,
    Number(f.year) || 9999,
  ];
  const cmp = (a, b) => { const ra = rank(a), rb = rank(b); for (let i = 0; i < 3; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i]; return 0; };
  const byKey = new Map();
  for (const v of vintage) {
    const k = _vintageKey(v.name);
    if (!k) continue;
    const cur = byKey.get(k);
    if (!cur || cmp(v, cur) < 0) byKey.set(k, v);
  }
  const toVintage = new Map(), toOrigins = new Map();
  for (const f of S.figs) {
    if (f.line !== 'origins' || f.group === 'WWE') continue;
    let v = null;
    if (Object.prototype.hasOwnProperty.call(VINTAGE_LINK_OVERRIDES, f.id)) {
      const vid = VINTAGE_LINK_OVERRIDES[f.id];
      v = vid ? figById(vid) : null;
    } else {
      v = byKey.get(_vintageKey(f.name)) || null;
    }
    if (!v || v.line !== 'original') continue;
    toVintage.set(f.id, v);
    if (!toOrigins.has(v.id)) toOrigins.set(v.id, []);
    toOrigins.get(v.id).push(f);
  }
  for (const list of toOrigins.values()) list.sort((a, b) => (Number(a.year) || 9999) - (Number(b.year) || 9999) || String(a.name).localeCompare(String(b.name)));
  _vlCache = { figs: S.figs, n: S.figs.length, toVintage, toOrigins };
  return _vlCache;
}
// The vintage figure an Origins figure is based on, or null.
function vintageOriginalOf(f) { return f ? (_vintageIndex().toVintage.get(f.id) || null) : null; }
// The Origins figures based on a vintage figure (oldest first), or [].
function originsVersionsOf(f) { return f ? (_vintageIndex().toOrigins.get(f.id) || []) : []; }

// ── v8.35: Build-A-Figure (BAF) ─────────────────────────────────────────
// A figure that comes with a piece of a build-a-figure carries two catalog
// fields, set in the figures editor: bafOf (the BAF entry's id) and bafPart
// ("left arm"). The BAF entry itself is an ordinary figure whose name keeps
// "(BAF)". A bafOf that names no figure, or the figure itself, is ignored.
let _bafCache = { figs: null, n: -1, parts: null };
function _bafIndex() {
  if (_bafCache.figs === S.figs && _bafCache.n === S.figs.length) return _bafCache;
  const parts = new Map();
  for (const f of S.figs) {
    const b = typeof f.bafOf === 'string' && f.bafOf && f.bafOf !== f.id ? figById(f.bafOf) : null;
    if (!b) continue;
    if (!parts.has(b.id)) parts.set(b.id, []);
    parts.get(b.id).push(f);
  }
  const wv = f => { const n = parseInt(f.wave, 10); return Number.isFinite(n) ? n : 999; };
  for (const list of parts.values()) list.sort((a, b) => wv(a) - wv(b) || String(a.name).localeCompare(String(b.name)));
  _bafCache = { figs: S.figs, n: S.figs.length, parts };
  return _bafCache;
}
// The BAF entry a part figure builds toward, or null.
function bafEntryOf(f) {
  if (!f || typeof f.bafOf !== 'string' || !f.bafOf || f.bafOf === f.id) return null;
  return figById(f.bafOf) || null;
}
// The part figures that build a BAF entry (wave order), or [].
function bafPartsOf(f) { return f ? (_bafIndex().parts.get(f.id) || []) : []; }
// The BAF's name without its "(BAF)" tag: "Metal-Boto (BAF)" → "Metal-Boto".
function bafBaseName(b) { return String(b?.name || '').replace(/\s*\((?:BAF|build[- ]a[- ]figure)\)\s*/ig, ' ').trim() || String(b?.name || ''); }
// The accessory a part figure's copies tick when they still have the piece:
// "Metal-Boto left arm (BAF)". Part of the figure's loadout (getLoadout).
function bafPieceName(f) {
  const b = bafEntryOf(f);
  if (!b) return null;
  const part = String(f.bafPart || '').trim();
  return `${bafBaseName(b)} ${part || 'piece'} (BAF)`;
}

export {
  HAS_FILTERS, filtersSet, figHasNote, copyOrigins, originGroups, originHeading,
  vintageOriginalOf, originsVersionsOf, bafEntryOf, bafPartsOf, bafBaseName, bafPieceName,
  withFolded, VENDOR_PRESETS, getVendorOf, getAllVendors, autofillCopyAccessories,
  parseCSV, parseCSVRows, fetchFigs, saveColl, flushSaveColl, flushAllPending, rebuildFigIndex, figById, figVariants, OVERRIDES_KEY, loadOverrides, saveOverrides, applyOverrides, getOverrideField, getOverridesFor, setOverrideField, clearOverrides, isMigrated, migrateEntry, migrateColl, getPrimaryCopy, copyCondition, copyPaid, copyNotes, copyVariant, entryCopyCount, toggleHidden, isLineFullyHidden, isSublineHidden, getOrderedSublines, figIsHidden, migrateOrderedToOwned, orderDue, setStatus, resetCollBaseline, adoptStoredColl, applyStatusChange, saveRecent, _isBareCopy, ownedPct, debounceSave, flushDebounced, nextCopyId, getAllLocations, moveOrderedFromNotes, renderSheetBody, renderAccessoryPickerSheet, findOrphanedEntries, cleanOrphanedEntries, ACC_AVAIL_KEY, getAccAvail, saveAccAvail, getLoadout, getCopyCompleteness, flushFieldDebounces, _derived, getStats, getSortedFigs, statusCounts, searchSuggestion, getLineStats, hasFilters, progressRing, exportCSV, crc32, buildZip, exportJSON, exportGaps, gapCopies, fillQueue, fillAskAgain, setFillSkip, importJSON, applyImportedBackup, applyImportedSettings, SETTINGS_KEYS, renderExportSheet, doImport, buildFigIndexes, doImportVault, doImportAF411, loadPersistedNewFigIds, NEW_FIG_IDS_KEY, getEvents, groupEventsByMonth, EVENTS_KEY, getBackupMeta, markBackupDone, backupDue, backupPending, getSoldLog, recordSale, deleteSale, updateSale, insertSale, getWishlistHistory, recordWishlistView, clearWishlistHistory, deleteWishlistHistoryEntry, WISHLIST_HISTORY_KEY, mergeCustomSublines, getPacks, sanitizePack, applyPacks, importPackObject, exportPack, removePack, parseZip, exportPackBundle, importPackBundle, updatePackMeta, packAddSubline, packRemoveSubline, packAddFigure, packRemoveFigure, PACK_BAKE_FIELDS
};
