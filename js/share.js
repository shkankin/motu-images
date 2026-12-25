// ════════════════════════════════════════════════════════════════════
// share.js — Want-List Share Link + QR + Trade List (extracted in v6.81)
// ════════════════════════════════════════════════════════════════════
// Self-contained share/want-list layer pulled out of render.js:
//   • buildShareURL / decodeShareURL — compact #wl= want-list links
//   • qrEncode (window) + renderQR — minimal byte-mode QR encoder/SVG
//   • renderShareSheet — the outgoing "Share want list" sheet body
//   • copyShareURL / nativeShare / shareTradeList (window) — share actions
//   • SHORTCUT_ACTIONS + checkShortcutAction — PWA app-icon shortcuts
//   • checkShareLink + renderWantListViewSheet — incoming shared want lists
// Cross-module data comes through explicit imports below. render() and
// openSheet() are reached via window.* (bridged in app.js / eggs.js) to
// avoid a circular import with render.js — same recipe as stats.js (v6.80).

import { S, store, ICO, icon, esc, ln, IMG, STATUS_HEX, STATUS_LABEL } from './state.js';
import { fetchFigs, figIsHidden } from './data.js';
import { pushNav } from './handlers.js';
import { toast } from './render.js';
import { familyOn, familyURL, renderFamilySection, sublineLabel } from './family-link.js';
import { wantTag } from './wantcards.js';

// v9.01: "Loyal Subjects", "Origins · Deluxe": which version it is, in words.
const figTag = f => wantTag({ l: f.line, ln: ln(f.line), s: sublineLabel(f) });

// Local shim mirroring render.js: openSheet is owned by eggs.js (window.openSheet).
const openSheet = (...a) => window.openSheet?.(...a);
// render() is bridged onto window in app.js; reach it lazily to avoid a cycle.
const render = (...a) => window.render?.(...a);

// ─── Want-List Share Link (v4.58, v7.33: opens desktop.html, v7.35: fixes,
//      v7.36: compact binary encoding, v7.37: shorter manual-figure tokens) ─
// v7.37: manually-added figures were still encoding their FULL descriptive
// suffix (e.g. "jungle-he-man-he-man-guerrero-mp0e83ff", ~38 chars) — for
// a wishlist with many manual figures this dominated the link length and
// made the v7.36 improvement much smaller than it should've been (14%
// instead of the ~35-55% typical elsewhere). Checked the real catalog:
// just the segment after the LAST hyphen (e.g. "mp0e83ff", ≤8 chars) is
// already unique across all 107 manually-added figures on its own — the
// descriptive name prefix was never actually needed for uniqueness.
// Manual figures now encode only that trailing segment.
function buildShareURL(onlyIds = null) {   // v8.02: optional explicit figure list (single-figure share)
  // v7.41: trailing digits are no longer assumed unique for catalog
  // figures — a real collision now exists (two kids-core sets both end in
  // 13924), the exact silent-substitution failure v7.35 fixed for manual
  // figures. Any figure whose trailing number is shared by another
  // catalog figure is encoded as a string token (existing 0x01 type)
  // carrying its FULL id, which the decoder resolves exactly. Costs
  // length only for the colliding figures (currently 2 in the catalog);
  // everything else keeps the 3-byte numeric form. Old links and old
  // decoders are unaffected — no new type byte.
  const numCount = new Map();
  for (const f of S.figs) {
    if (!f.id || f.id.startsWith('manual-')) continue;
    const m = f.id.match(/(\d+)$/);
    if (m) numCount.set(m[1], (numCount.get(m[1]) || 0) + 1);
  }
  const ids = Array.isArray(onlyIds)
    ? onlyIds
    : Object.entries(S.coll).filter(([, c]) => c.status === 'wishlist').map(([id]) => id);
  const entries = ids
    .map(id => {
      if (id.startsWith('manual-')) {
        const suffix = id.slice('manual-'.length);
        const code = suffix.includes('-') ? suffix.slice(suffix.lastIndexOf('-') + 1) : suffix;
        return { manual: true, suffix: code, id };
      }
      const m = id.match(/(\d+)$/);
      if (!m) return null;
      if ((numCount.get(m[1]) || 0) > 1) return { manual: true, suffix: id, id };  // ambiguous → full id
      return { manual: false, num: parseInt(m[1], 10), id };
    })
    .filter(Boolean);
  if (!entries.length) return null;

  // v7.58: optional per-figure extras, emitted AFTER the figure's token —
  // 0x02 = note (len + utf8, notes trimmed to 120 chars), 0x03 = target
  // price (2 bytes, whole dollars). Off by default and gated behind the
  // share sheet's "Include notes & target prices" toggle
  // (motu-share-extras): notes are private annotations and shouldn't leak
  // into a link by surprise. Both deployed decoders ship in the same
  // release, and links are always minted fresh, so no compatibility
  // window exists; old links simply contain no 0x02/0x03 tokens.
  // Single-figure shares never carry notes/target prices — those stay private.
  const extras = !onlyIds && !!store.get('motu-share-extras');
  const coll = S.coll;
  const bytes = [0xFE];
  const enc = new TextEncoder();
  for (const e of entries) {
    if (e.manual) {
      const strBytes = enc.encode(e.suffix);
      if (strBytes.length > 255) continue;  // pathological; skip rather than corrupt the stream
      bytes.push(0x01, strBytes.length, ...strBytes);
    } else if (e.num <= 0xFFFF) {
      bytes.push(0x00, (e.num >> 8) & 0xFF, e.num & 0xFF);
    } else { continue; }
    if (extras && e.id) {
      const c = coll[e.id];
      // v8.58 FIX: a Wishlist figure's note is on the entry since v8.16, so the
      // link left every one of them out. Also cut to fit (emoji, accents), not dropped.
      const note = [..._wishNote(c)].slice(0, 120);
      let nb = enc.encode(note.join(''));
      while (nb.length > 255) { note.pop(); nb = enc.encode(note.join('')); }
      if (nb.length) bytes.push(0x02, nb.length, ...nb);
      const tp = Math.round(parseFloat(c?.targetPrice));
      if (Number.isFinite(tp) && tp > 0 && tp <= 0xFFFF) bytes.push(0x03, (tp >> 8) & 0xFF, tp & 0xFF);
    }
    // ids over 65535 silently skipped — none exist in the catalog today
    // (max ~14,000); the old text format is still readable as a fallback
    // if that ever changes before this format is revisited.
  }
  const binStr = bytes.map(b => String.fromCharCode(b)).join('');
  const payload = btoa(binStr)
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  // Swap whatever page this was generated from (normally motu-vault.html)
  // for its sibling desktop.html — same directory, just a different file.
  const base = location.href.split('#')[0].replace(/[^/]*$/, '') + 'desktop.html';
  return `${base}#wl=${payload}`;
}

const _wishNote = c => String(c?.copies?.[0]?.notes || c?.entryNotes || '').trim();

function decodeShareURL(hash) {
  const m = hash.match(/[#&]wl=([A-Za-z0-9\-_]+)/);
  if (!m) return null;
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64);
    // v7.36: binary format marker. The old text format's decoded string
    // only ever starts with a digit ('0'-'9', code 48-57) or 'm' (code
    // 109) — 0xFE (254) can never collide with that, so it safely tells
    // the two formats apart. Old-format links already sent out before
    // this change still decode correctly via the fallback below.
    if (bin.charCodeAt(0) === 0xFE) {
      // v7.58: items are now objects { t, note?, price? }. 0x02 (note) and
      // 0x03 (target price, whole dollars) attach to the most recent
      // figure token. Links without extras decode to items with just t.
      const items = [];
      let i = 1;
      const readStr = () => {
        if (i + 1 > bin.length) return null;
        const len = bin.charCodeAt(i++);
        if (i + len > bin.length) return null;
        const strBytes = new Uint8Array(len);
        for (let j = 0; j < len; j++) strBytes[j] = bin.charCodeAt(i + j);
        i += len;
        return new TextDecoder().decode(strBytes);
      };
      while (i < bin.length) {
        const type = bin.charCodeAt(i++);
        if (type === 0x00) {
          if (i + 2 > bin.length) break;
          const num = (bin.charCodeAt(i) << 8) | bin.charCodeAt(i + 1);
          i += 2;
          items.push({ t: String(num) });
        } else if (type === 0x01) {
          const s = readStr();
          if (s === null) break;
          items.push({ t: 'm:' + s });
        } else if (type === 0x02) {
          const s = readStr();
          if (s === null) break;
          if (items.length) items[items.length - 1].note = s;
        } else if (type === 0x03) {
          if (i + 2 > bin.length) break;
          const p = (bin.charCodeAt(i) << 8) | bin.charCodeAt(i + 1);
          i += 2;
          if (items.length) items[items.length - 1].price = p;
        } else {
          break;  // unrecognized type byte — stop rather than misread the rest
        }
      }
      return items;
    }
    return bin.split(',').map(n => n.trim()).filter(Boolean).map(t => ({ t }));
  } catch { return null; }
}

// v8.23 (review #63): QR encoder REPLACED. The v6.x hand-written encoder made
// codes no phone could scan (wrong capacity table, format bits written to the
// wrong cells, no version info from v7, one alignment pattern only): 0 of 4
// test strings decoded. This is a compact port of Project Nayuki's QR Code
// generator (MIT License, Copyright (c) Project Nayuki,
// https://www.nayuki.io/page/qr-code-generator-library), trimmed to what the
// app needs: byte mode, error correction M, versions 1–25, best mask by the
// standard penalty score. Same API as before: qrEncode(str) → {mat, size}
// (mat[row][col] = 1 dark / 0 light) or null when the text doesn't fit.
//
// QR Code generator library — Copyright (c) Project Nayuki. (MIT License)
// https://www.nayuki.io/page/qr-code-generator-library
//
// Permission is hereby granted, free of charge, to any person obtaining a copy of
// this software and associated documentation files (the "Software"), to deal in
// the Software without restriction, including without limitation the rights to
// use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
// the Software, and to permit persons to whom the Software is furnished to do so,
// subject to the following conditions:
// - The above copyright notice and this permission notice shall be included in
//   all copies or substantial portions of the Software.
// - The Software is provided "as is", without warranty of any kind, express or
//   implied, including but not limited to the warranties of merchantability,
//   fitness for a particular purpose and noninfringement. In no event shall the
//   authors or copyright holders be liable for any claim, damages or other
//   liability, whether in an action of contract, tort or otherwise, arising from,
//   out of or in connection with the Software or the use or other dealings in the
//   Software.
(function() {
  const MAX_VER = 25;
  // Error correction level M, indexed by version (Nayuki's tables).
  const ECC_PER_BLOCK = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
  const NUM_BLOCKS = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];
  const ECC_FORMAT_BITS = 0;   // M

  const getBit = (x, i) => ((x >>> i) & 1) !== 0;
  function rawDataModules(ver) {
    let r = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      const na = Math.floor(ver / 7) + 2;
      r -= (25 * na - 10) * na - 55;
      if (ver >= 7) r -= 36;
    }
    return r;
  }
  const dataCodewords = ver => Math.floor(rawDataModules(ver) / 8) - ECC_PER_BLOCK[ver] * NUM_BLOCKS[ver];

  function gfMul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; }
    return z;
  }
  function rsDivisor(degree) {
    const r = new Array(degree).fill(0);
    r[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i++) {
      for (let j = 0; j < r.length; j++) { r[j] = gfMul(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
      root = gfMul(root, 0x02);
    }
    return r;
  }
  function rsRemainder(data, div) {
    const r = div.map(() => 0);
    for (const b of data) {
      const f = b ^ r.shift();
      r.push(0);
      div.forEach((c, i) => { r[i] ^= gfMul(c, f); });
    }
    return r;
  }

  function encode(str) {
    const bytes = Array.from(new TextEncoder().encode(String(str)));
    let ver = 1;
    for (;; ver++) {
      if (ver > MAX_VER) return null;
      const ccBits = ver <= 9 ? 8 : 16;
      if (4 + ccBits + bytes.length * 8 <= dataCodewords(ver) * 8) break;
    }
    const ccBits = ver <= 9 ? 8 : 16;
    // Bit stream: mode, count, data, terminator, byte align, pad bytes.
    const bb = [];
    const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bb.push((val >>> i) & 1); };
    put(0x4, 4); put(bytes.length, ccBits);
    for (const b of bytes) put(b, 8);
    const capBits = dataCodewords(ver) * 8;
    put(0, Math.min(4, capBits - bb.length));
    put(0, (8 - bb.length % 8) % 8);
    for (let pad = 0xEC; bb.length < capBits; pad ^= 0xEC ^ 0x11) put(pad, 8);
    const data = [];
    for (let i = 0; i < bb.length; i += 8) { let b = 0; for (let j = 0; j < 8; j++) b = (b << 1) | bb[i + j]; data.push(b); }

    // Error correction + interleaving.
    const nb = NUM_BLOCKS[ver], eccLen = ECC_PER_BLOCK[ver];
    const rawCw = Math.floor(rawDataModules(ver) / 8);
    const numShort = nb - rawCw % nb, shortLen = Math.floor(rawCw / nb);
    const div = rsDivisor(eccLen);
    const blocks = [];
    for (let i = 0, k = 0; i < nb; i++) {
      const dat = data.slice(k, k + shortLen - eccLen + (i < numShort ? 0 : 1));
      k += dat.length;
      const ecc = rsRemainder(dat, div);
      if (i < numShort) dat.push(0);
      blocks.push(dat.concat(ecc));
    }
    const cw = [];
    for (let i = 0; i < blocks[0].length; i++) {
      blocks.forEach((blk, j) => { if (i !== shortLen - eccLen || j >= numShort) cw.push(blk[i]); });
    }

    // Matrix. m[y][x], fn marks function modules.
    const size = ver * 4 + 17;
    const m = Array.from({ length: size }, () => new Array(size).fill(false));
    const fn = Array.from({ length: size }, () => new Array(size).fill(false));
    const setF = (x, y, dark) => { m[y][x] = dark; fn[y][x] = true; };
    for (let i = 0; i < size; i++) { setF(6, i, i % 2 === 0); setF(i, 6, i % 2 === 0); }
    const finder = (x, y) => {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy)), xx = x + dx, yy = y + dy;
        if (xx >= 0 && xx < size && yy >= 0 && yy < size) setF(xx, yy, d !== 2 && d !== 4);
      }
    };
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    if (ver > 1) {
      const na = Math.floor(ver / 7) + 2;
      const step = Math.floor((ver * 8 + na * 3 + 5) / (na * 4 - 4)) * 2;
      const pos = [6];
      for (let p = size - 7; pos.length < na; p -= step) pos.splice(1, 0, p);
      const last = pos.length - 1;
      for (let i = 0; i <= last; i++) for (let j = 0; j <= last; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
          setF(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
    const drawFormat = mask => {
      const d = (ECC_FORMAT_BITS << 3) | mask;
      let rem = d;
      for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      const bits = ((d << 10) | rem) ^ 0x5412;
      for (let i = 0; i <= 5; i++) setF(8, i, getBit(bits, i));
      setF(8, 7, getBit(bits, 6)); setF(8, 8, getBit(bits, 7)); setF(7, 8, getBit(bits, 8));
      for (let i = 9; i < 15; i++) setF(14 - i, 8, getBit(bits, i));
      for (let i = 0; i < 8; i++) setF(size - 1 - i, 8, getBit(bits, i));
      for (let i = 8; i < 15; i++) setF(8, size - 15 + i, getBit(bits, i));
      setF(8, size - 8, true);
    };
    drawFormat(0);   // reserve the cells; redrawn per mask below
    if (ver >= 7) {
      let rem = ver;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
      const bits = (ver << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const c = getBit(bits, i), a = size - 11 + i % 3, b = Math.floor(i / 3);
        setF(a, b, c); setF(b, a, c);
      }
    }
    // Codewords in the zigzag.
    let bi = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
        const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - v : v;
        if (!fn[y][x] && bi < cw.length * 8) { m[y][x] = getBit(cw[bi >>> 3], 7 - (bi & 7)); bi++; }
      }
    }

    const MASKS = [
      (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
      (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => x * y % 2 + x * y % 3 === 0,
      (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0,
    ];
    const applyMask = k => {
      const f = MASKS[k];
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && f(x, y)) m[y][x] = !m[y][x];
    };
    // Penalty: runs (N1), 2×2 blocks (N2), finder-like patterns (N3), balance (N4).
    const penalty = () => {
      let p = 0, dark = 0;
      const lineScore = get => {
        let s = 0;
        for (let a = 0; a < size; a++) {
          let run = 1;
          const seq = [];
          for (let b = 0; b < size; b++) seq.push(get(a, b) ? 1 : 0);
          for (let b = 1; b <= size; b++) {
            if (b < size && seq[b] === seq[b - 1]) run++;
            else { if (run >= 5) s += 3 + (run - 5); run = 1; }
          }
          const str = seq.join('');
          for (const pat of ['10111010000', '00001011101']) {
            let i = str.indexOf(pat);
            while (i >= 0) { s += 40; i = str.indexOf(pat, i + 1); }
          }
        }
        return s;
      };
      p += lineScore((a, b) => m[a][b]);
      p += lineScore((a, b) => m[b][a]);
      for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
        const c = m[y][x];
        if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3;
      }
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (m[y][x]) dark++;
      const total = size * size;
      p += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
      return p;
    };
    let best = 0, bestP = Infinity;
    for (let k = 0; k < 8; k++) {
      applyMask(k); drawFormat(k);
      const s = penalty();
      if (s < bestP) { best = k; bestP = s; }
      applyMask(k);   // XOR undoes it
    }
    applyMask(best); drawFormat(best);
    return { mat: m.map(row => row.map(d => (d ? 1 : 0))), size };
  }

  window.qrEncode = encode;
})();

function renderQR(str, px=4) {
  const result = window.qrEncode(str);   // v7.51: explicit window. (see data.js handleCSV note)
  if (!result) return '<div class="text-sm text-dim">This list is too long for a QR code — use Copy or Share instead.</div>';
  const {mat, size} = result;
  const quiet = 2; // quiet zone modules
  // v8.42: the code shrinks to fit. It used to be a fixed (size+4)*px square
  // plus CSS padding, so a long want list (a version-20+ code is 100+
  // modules, 400–700px) ran off the side of a phone. The quiet zone now
  // lives inside the viewBox, and the SVG fills a box capped at its natural
  // size and at the sheet's width — a 4px module never grows, it only
  // shrinks on screens too narrow for it.
  const total = (size + quiet*2) * px;
  let svg = `<svg class="qr-svg" viewBox="${-quiet*px} ${-quiet*px} ${total} ${total}" width="${total}" height="${total}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" role="img" aria-label="QR code">`;
  for (let r=0;r<size;r++) for(let c=0;c<size;c++)
    if (mat[r][c]===1) svg += `<rect x="${c*px}" y="${r*px}" width="${px}" height="${px}" fill="#000"/>`;
  svg += '</svg>';
  return `<div class="qr-box" style="max-width:min(100%, ${total + 20}px)">${svg}</div>`;
}

function renderShareSheet() {
  const wishFigs = S.figs.filter(f => {
    const c = S.coll[f.id];
    return c && c.status === 'wishlist';   // v7.100: the link carries Wishlist only — so does the count
  });
  const orderedN = S.figs.filter(f => S.coll[f.id]?.status === 'ordered').length;
  if (!wishFigs.length) {
    return `<div style="text-align:center;padding:32px 16px">
      <div class="state-ico">${icon(ICO.heart,32,1.75)}</div>
      <div style="font-size:15px;font-weight:600;color:var(--t1);margin-bottom:6px">No want list yet</div>
      <div style="font-size:13px;color:var(--t3)">${orderedN ? `Mark figures as Wishlist to share them. Your ${orderedN} ordered figure${orderedN === 1 ? '' : 's'} aren't included in the link.` : 'Mark figures as Wishlist to share them.'}</div>
    </div>`;
  }

  // v9.01: with the family link on, that is the code and the button on top; the
  // one-time copy of the list moves below it.
  const fam = familyOn() && familyURL();
  const url = fam || buildShareURL();
  const qrSvg = renderQR(url, 4);
  const canShare = !!navigator.share;

  return `
    ${fam ? '' : renderFamilySection()}
    <div style="text-align:center;margin-bottom:16px">
      <button data-action="go-to-filtered" data-status="wishlist" style="display:inline-flex;align-items:center;gap:4px;padding:6px 10px;margin-bottom:12px;border-radius:10px;border:1px solid var(--bd);background:var(--bg3);font-size:13px;color:var(--t1)">${wishFigs.length} figure${wishFigs.length===1?'':'s'} on your want list${icon(ICO.chevR,14)}</button>${orderedN ? `<div style="font-size:12px;color:var(--t3);margin:-6px 0 12px">${orderedN} ordered not included</div>` : ''}
      ${qrSvg}
      <div style="font-size:11px;color:var(--t3);margin-bottom:14px">${qrSvg.includes('<svg') ? (fam ? 'Scan to open the family link' : 'Scan to view want list') : ''}</div>
    </div>
    ${fam ? renderFamilySection() : ''}
    ${(() => {
      // v7.58: notes & target prices are OPT-IN — notes are private
      // annotations and must not leak into a link by surprise. The toggle
      // persists (motu-share-extras); flipping it re-renders this sheet,
      // which re-mints the URL and QR above with/without 0x02/0x03 tokens.
      const on = !!store.get('motu-share-extras');
      let carrying = 0;
      for (const f2 of wishFigs) {
        const c2 = S.coll[f2.id];
        if (_wishNote(c2) || (parseFloat(c2?.targetPrice) > 0)) carrying++;
      }
      if (!carrying) return '';
      return `<button data-action="toggle-share-extras" role="switch" aria-checked="${on ? 'true' : 'false'}" style="width:100%;display:flex;align-items:center;gap:10px;padding:11px 12px;border-radius:10px;border:1px solid ${on ? 'var(--acc)' : 'var(--bd)'};background:var(--bg3);margin-bottom:12px;text-align:left">
        <div style="width:18px;height:18px;border-radius:5px;border:2px solid ${on ? 'var(--acc)' : 'var(--bd)'};background:${on ? 'var(--acc)' : 'transparent'};color:var(--btn-t);font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0">${on ? '✓' : ''}</div>
        <div style="flex:1"><div style="font-size:13px;color:var(--t1)">Include notes & target prices</div>
        <div style="font-size:11px;color:var(--t3)">${carrying} figure${carrying === 1 ? ' has' : 's have'} them ${fam ? '' : '· makes the link longer'}</div></div>
      </button>`;
    })()}
    <div style="background:var(--bg3);border:1px solid var(--bd);border-radius:10px;padding:10px 12px;margin-bottom:12px;display:flex;align-items:center;gap:8px">
      <div style="flex:1;font-size:12px;color:var(--t3);line-height:1.4">${fam ? 'For someone else: a one-time copy of the list as it is now.' : qrSvg.includes('<svg') ? 'Share link ready — scan the code above, or copy it.' : 'Share link ready — copy it to send.'}</div>
      <button data-action="copy-share-url" style="flex-shrink:0;padding:8px 12px;border-radius:8px;border:1px solid var(--bd);background:var(--bg2);color:var(--acc);font-size:12px;font-weight:600">Copy</button>
    </div>
    ${canShare && !fam ? `<button data-action="native-share" class="btn btn-block btn-primary" style="margin-bottom:10px">
      ${icon(ICO.share,16)} Share…
    </button>` : ''}
    ${(() => {
      // v6.69: trade list — extra copies (×2+) and for-sale figures as a
      // shareable text block for forums/DMs. Counts shown here; the text
      // itself is built on tap (shareTradeList) so it's always current.
      let extras = 0, sale = 0;
      for (const f2 of S.figs) {
        const c2 = S.coll[f2.id];
        if (!c2) continue;
        if (c2.status === 'for-sale') sale++;
        else if (c2.status === 'owned' && Array.isArray(c2.copies) && c2.copies.length > 1) extras++;
      }
      if (!extras && !sale) return '';
      return `<div style="height:1px;background:var(--bd);margin:14px 0"></div>
      <div class="label text-upper text-dim text-xs" style="margin-bottom:8px">Trade List</div>
      <div style="font-size:12px;color:var(--t3);margin-bottom:10px">${sale ? `${sale} for sale` : ''}${sale && extras ? ' · ' : ''}${extras ? `${extras} with extra copies` : ''}</div>
      <button data-action="share-trade-list" style="width:100%;padding:13px;border-radius:12px;border:1px solid color-mix(in srgb,var(--gold) 45%,transparent);background:var(--bg3);color:var(--gold);font-size:14px;font-weight:600">
        ${icon(ICO.export,15)} ${navigator.share ? 'Share' : 'Copy'} trade list as text
      </button>`;
    })()}
    <div style="margin-top:14px">
      <div class="label text-upper text-dim text-xs" style="margin-bottom:8px">On your list</div>
      ${wishFigs.map(f => {   /* v7.92: full list; each row opens the figure */
        const c = S.coll[f.id];
        const color = STATUS_HEX[c.status];
        return `<button data-action="open-fig" data-fig-id="${esc(f.id)}" style="width:100%;border:0;background:none;text-align:left;cursor:pointer;display:flex;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid color-mix(in srgb,var(--bd) 40%,transparent)">
          <div style="width:8px;height:8px;border-radius:50%;background:${color};flex-shrink:0"></div>
          <div style="font-size:13px;color:var(--t1);flex:1;min-width:0;overflow:hidden"><div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(f.name)}</div><div style="font-size:12px;color:var(--t3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc([figTag(f), f.year].filter(Boolean).join(' · '))}</div></div>
          ${c.status !== 'wishlist' ? `<div style="font-size:11px;color:var(--t3)">${STATUS_LABEL[c.status]}</div>` : ''}
        </button>`;
      }).join('')}
    </div>`;
}

// v8.02: share one figure. Reuses the want-list link (desktop.html#wl=…) with a
// single figure, so recipients get the existing viewer — no new link format.
// The figure's name goes in the message text: link previews can't show it
// (the #fragment never reaches the server, and the site is static).
window.shareFigure = figId => {
  const fig = S.figs.find(f => f.id === figId);
  if (!fig) return;
  const url = buildShareURL([figId]);
  if (!url) { toast('✗ This figure can\'t be shared as a link'); return; }
  const st = S.coll[figId]?.status;
  // v8.13: the status key is 'for-sale' — this compared against 'forsale', so a
  // For Sale figure was shared as "Check out:". It now also carries the asking
  // price when one of its copies has one.
  const lead = st === 'for-sale' ? 'For sale' : (!st || st === 'wishlist') ? 'Looking for' : 'Check out';
  const meta = [figTag(fig), fig.year].filter(Boolean).join(', ');
  const asks = st === 'for-sale' ? (S.coll[figId]?.copies || []).map(c => parseFloat(c?.asking)).filter(n => Number.isFinite(n) && n > 0) : [];
  const ask = asks.length ? Math.min(...asks) : null;
  const askTxt = ask == null ? '' : ` — $${Number.isInteger(ask) ? ask : ask.toFixed(2)}`;
  const text = `${lead}: ${fig.name}${meta ? ` (${meta})` : ''}${askTxt}`;
  if (navigator.share) {
    navigator.share({ title: fig.name, text, url }).catch(err => {
      if (err && err.name !== 'AbortError') toast('✗ Couldn\'t open the share menu');
    });
    return;
  }
  const full = `${text}\n${url}`;
  const done = () => toast('✓ Link copied');
  const fallback = () => {
    const ta = document.createElement('textarea');
    ta.value = full; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch { toast('✗ Copy failed'); }
    ta.remove();
  };
  if (!navigator.clipboard?.writeText) { fallback(); return; }
  navigator.clipboard.writeText(full).then(done, fallback);
};

window.copyShareURL = () => {
  const url = buildShareURL();
  if (!url) return;
  // v6.30: navigator.clipboard is undefined on insecure (http://) origins
  // and inside some embedded webviews. Guard the access so we don't throw
  // a TypeError before reaching the fallback path.
  const fallback = () => {
    const ta = document.createElement('textarea');
    ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('✓ Link copied'); } catch { toast('✗ Copy failed — long-press the URL to copy'); }
    ta.remove();
  };
  if (!navigator.clipboard?.writeText) { fallback(); return; }
  navigator.clipboard.writeText(url).then(
    () => toast('✓ Link copied'),
    fallback,
  );
};

window.nativeShare = () => {
  const url = buildShareURL();
  if (!url || !navigator.share) return;
  navigator.share({ title: 'MOTU Collector — Want List', url })
    .catch(() => {});
};

// ─── Want-List View (incoming share link) ─────────────────────────
// Reads #wl= fragment on load and shows a read-only list.
// v5.00: PWA app-icon shortcuts. The manifest.json declares shortcuts that
// long-pressing the installed PWA icon exposes as quick actions; each links
// back to the app with ?action=<key>. We dispatch on that key here once
// figures are loaded. Action runs once then the URL is cleaned so a refresh
// doesn't re-trigger.
const SHORTCUT_ACTIONS = {
  // v8.20: Android share sheet → sw.js → here (see data.js importSharedPack)
  'import-shared': () => window.importSharedPack?.(),
  'share-wantlist': () => openSheet('share'),
  'stats':          () => openSheet('stats'),
  'sync':           () => fetchFigs(true),
  'menu':           () => openSheet('menu'),
};
function checkShortcutAction() {
  const params = new URLSearchParams(location.search);
  const action = params.get('action');
  if (!action || !SHORTCUT_ACTIONS[action]) return;
  // Wait for figures to land for actions that need them.
  let _retries = 0;
  function run() {
    if (!S.figs.length && action !== 'sync') {
      if (++_retries > 100) return;
      setTimeout(run, 150);
      return;
    }
    try { SHORTCUT_ACTIONS[action](); } catch {}
    // Clean the URL so reload doesn't re-fire the action.
    if (history.replaceState) {
      params.delete('action');
      const q = params.toString();
      history.replaceState({}, '', location.pathname + (q ? '?' + q : '') + location.hash);
    }
  }
  run();
}

function checkShareLink() {
  const tokens = decodeShareURL(location.hash);
  if (!tokens || !tokens.length) {
    // v7.100: a want-list link that can't be read used to do nothing at all.
    if (/[#&]wl=/.test(location.hash)) toast('✗ That want list link couldn\'t be read');
    return;
  }
  // Wait for figs to be loaded (may be called before/after figures.json)
  let _retries = 0;
  function show() {
    if (!S.figs.length) {
      if (++_retries > 150) { toast('✗ Could not load want list'); return; }
      setTimeout(show, 200); return;
    }
    // v7.35: two lookup maps — bare numeric tokens match a catalog
    // figure's trailing AF411 id; 'm:' tokens match a manually-added
    // figure's trailing unique code (see buildShareURL's note on why
    // that used to silently collide).
    // v7.41: trailing numbers turned out NOT to be unique by construction
    // after all (real collision: 13924, two kids-core sets). New links
    // encode ambiguous figures by full id inside the same string-token
    // type, so 'm:' resolution now tries the manual map first, then a
    // full-id map. Old links with an ambiguous bare number can't be
    // disambiguated — first catalog match wins, as before.
    const byNum = new Map(), byManual = new Map(), byFullId = new Map();
    S.figs.forEach(f => {
      if (!f.id) return;
      byFullId.set(f.id, f);
      if (f.id.startsWith('manual-')) {
        const suffix = f.id.slice('manual-'.length);
        const code = suffix.includes('-') ? suffix.slice(suffix.lastIndexOf('-') + 1) : suffix;
        byManual.set(code, f);
      }
      else { const m = f.id.match(/(\d+)$/); if (m && !byNum.has(m[1])) byNum.set(m[1], f); }
    });
    // v7.58: tokens are item objects { t, note?, price? }; the shared list
    // is now [{ fig, note, price }] so the view can show the sender's note
    // and target price. recordWishlistView keeps its old (tokens, figs)
    // string/figure shapes.
    const items = tokens
      .map(it => {
        const t = it.t;
        const fig = t.startsWith('m:') ? (byManual.get(t.slice(2)) || byFullId.get(t.slice(2))) : byNum.get(t);
        return fig ? { fig, note: it.note, price: it.price } : null;
      })
      .filter(Boolean);
    if (!items.length) {
      toast('✗ None of those figures are in your catalog yet — try Sync, then open the link again');
      return;
    }
    if (items.length < tokens.length) setTimeout(() => toast(`Showing ${items.length} of ${tokens.length} — the rest aren't in your catalog yet`), 600);
    try { window.recordWishlistView?.(tokens.map(it => it.t), items.map(it => it.fig)); } catch {}
    S.sheet = 'wantListView';
    S._sharedWantList = items;
    pushNav();
    render();
  }
  show();
}

// ── v6.69: trade list text builder ──────────────────────────────────
// "FOR SALE" = for-sale figures (with per-copy asking when set);
// "EXTRAS / FOR TRADE" = owned figures with 2+ copies (the spares).
// Shared via native sheet where available, else copied to clipboard.
window.shareTradeList = async () => {
  const saleLines = [], extraLines = [];
  const sorted = [...S.figs].sort((a, b) => a.name.localeCompare(b.name));
  for (const f of sorted) {
    const c = S.coll[f.id];
    if (!c || figIsHidden(f)) continue;
    if (c.status === 'for-sale' && Array.isArray(c.copies)) {
      for (const cp of c.copies) {
        const bits = [cp.condition, cp.variant].filter(Boolean).join(', ');
        const ask = parseFloat(cp.asking);
        saleLines.push(`• ${f.name} (${ln(f.line)})${bits ? ` — ${bits}` : ''}${Number.isFinite(ask) ? ` — $${ask.toFixed(2)}` : ''}`);
      }
    } else if (c.status === 'owned' && Array.isArray(c.copies) && c.copies.length > 1) {
      const spare = c.copies.length - 1;
      extraLines.push(`• ${f.name} (${ln(f.line)}) — ${spare} spare cop${spare === 1 ? 'y' : 'ies'}`);
    }
  }
  if (!saleLines.length && !extraLines.length) { toast('Nothing to trade yet'); return; }
  let text = `MY TRADE LIST — ${new Date().toLocaleDateString()}\n`;
  if (saleLines.length) text += `\nFOR SALE (${saleLines.length}):\n${saleLines.join('\n')}\n`;
  if (extraLines.length) text += `\nEXTRAS / FOR TRADE (${extraLines.length}):\n${extraLines.join('\n')}\n`;
  text += `\n— via MOTU Collector`;
  if (navigator.share) {
    try { await navigator.share({ text }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast('✓ Trade list copied');
  } catch {
    toast('✗ Could not copy — clipboard unavailable');
  }
};

// v7.58: local-only "found it" checklist for the recipient — someone
// working a shared list at a convention or across stores ticks items off
// as they find them. Keyed by a prefix of the link payload so different
// shared lists keep separate checklists; stored locally, never sent
// anywhere, invisible to the sender.
function _sharedFoundKey() {
  const m = location.hash.match(/[#&]wl=([A-Za-z0-9\-_]+)/);
  return m ? 'wl:' + m[1].slice(0, 24) : 'wl:current';
}
function _sharedFound() {
  const all = store.get('motu-shared-found') || {};
  return new Set(all[_sharedFoundKey()] || []);
}
// v7.59: full-size image overlay for the shared view. Built via DOM (the
// app page's CSP forbids inline scripts; delegated data-action + this
// window fn is the house pattern). Tap anywhere to dismiss.
window.sharedImgZoom = src => {
  if (!src) return;
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(6,3,12,0.92);z-index:9999;display:grid;place-items:center;cursor:zoom-out';
  const img = document.createElement('img');
  img.src = src;
  img.style.cssText = 'max-width:94vw;max-height:90vh;border-radius:12px';
  ov.appendChild(img);
  ov.addEventListener('click', () => ov.remove());
  document.body.appendChild(ov);
};

window.toggleSharedFound = figId => {
  const all = store.get('motu-shared-found') || {};
  const key = _sharedFoundKey();
  const set = new Set(all[key] || []);
  set.has(figId) ? set.delete(figId) : set.add(figId);
  all[key] = [...set];
  // keep the store tidy: cap at 20 remembered lists, oldest-ish out
  const keys = Object.keys(all);
  if (keys.length > 20) delete all[keys[0]];
  store.set('motu-shared-found', all);
  // v7.60: refresh the sheet body IN PLACE (scroll preserved). A full
  // render() rebuilt the entire app behind the overlay — visible flash
  // of the app "in the background" — and replaced the sheet, resetting
  // scroll to the top on every tap. User-reported, and fair.
  window.refreshSheetBody ? window.refreshSheetBody() : render();
};

function renderWantListViewSheet() {
  const items = (S._sharedWantList || []).map(x => x.fig ? x : { fig: x });  // tolerate legacy shape
  const figs = items.map(x => x.fig);
  if (!figs.length) return '<div class="text-sm text-dim">Empty want list.</div>';
  const found = _sharedFound();
  const scrollHint = figs.length > 4 ? '<div style="font-size:11px;color:var(--t3);text-align:center;margin-bottom:8px">↕ Scroll to see all</div>' : '';
  let h = `<div style="font-size:13px;color:var(--t2);margin-bottom:6px">${figs.length} figure${figs.length===1?'':'s'} wanted</div>`;
  // v7.57: scan-to-verify for the person HOLDING the list. Collectors are
  // exact about releases (an Origins He-Man ≠ a Masterverse He-Man); the
  // recipient often isn't a collector at all. In a store, they can point
  // the scanner at a box and get a plain verdict: on the list, or not
  // (and if not, what it actually is). Uses the same BarcodeDetector
  // scanner as the app's search; S._scanVerifyIds switches its verdict
  // to list-membership. Feature-gated: no BarcodeDetector → a quiet hint
  // instead of a dead button. UPCs are printed per figure below too, so
  // even without the scanner the number on the box can be eyeballed.
  const scannable = figs.filter(f => f.upc).length;
  if ('BarcodeDetector' in window && scannable) {
    h += `<button data-action="shared-scan-verify" style="width:100%;padding:12px;border-radius:12px;border:1px solid var(--acc);background:var(--bg3);color:var(--acc);font-size:14px;font-weight:700;margin-bottom:6px">${icon(ICO.camera || ICO.search, 15)} Scan a barcode to verify</button>
    <div style="font-size:11px;color:var(--t3);text-align:center;margin-bottom:10px">${scannable} of ${figs.length} on this list can be verified by barcode</div>`;
  } else if (scannable) {
    h += `<div style="font-size:11px;color:var(--t3);text-align:center;margin-bottom:10px">Tip: barcode numbers are shown below — compare against the box. (Scanning needs Chrome on Android.)</div>`;
  }
  if (found.size) h += `<div style="font-size:12px;color:var(--gn);text-align:center;margin-bottom:8px">✓ ${found.size} of ${figs.length} found</div>`;
  h += scrollHint;
  // v6.26: only allow http(s) and data: image URLs. Custom figures can carry
  // user-controlled image fields, so reject anything else (javascript:, etc.)
  // and HTML-escape what we keep so it can't break out of the src attribute.
  const safeImgSrc = (u) => {
    const s = String(u || '');
    return /^(https?:|data:image\/|blob:)/i.test(s) ? esc(s) : '';
  };
  // v7.59: catalog figures get their real catalog image (custom figures
  // keep their own f.image), and tapping any thumbnail opens a full-size
  // view — buying the right release is easier with a big picture.
  const cardImg = f => safeImgSrc(f.image) || (f.slug ? esc(`${IMG}/${f.slug}.jpg`) : '');
  items.forEach(({ fig: f, note, price }) => {
    const entry = S.coll[f.id];
    const owned = entry?.status === 'owned' || entry?.status === 'for-sale';
    const isFound = found.has(f.id);
    const imgSrc = cardImg(f);
    h += `<div style="display:flex;align-items:center;gap:12px;padding:12px;background:var(--bg3);border:1px solid ${isFound?'var(--gn)':owned?'var(--gn)':'var(--bd)'};border-radius:12px;margin-bottom:10px;${isFound?'opacity:0.55':''}">
      <button data-action="shared-toggle-found" data-fig-id="${esc(f.id)}" title="Mark as found" style="width:30px;height:30px;border-radius:50%;border:2px solid ${isFound?'var(--gn)':'var(--bd)'};background:${isFound?'var(--gn)':'transparent'};color:var(--btn-t);font-size:16px;font-weight:700;flex-shrink:0;display:flex;align-items:center;justify-content:center">${isFound?'✓':''}</button>
      ${imgSrc ? `<img src="${imgSrc}" alt="" data-action="shared-img-zoom" data-error-action="img-hide" style="width:72px;height:72px;object-fit:cover;border-radius:8px;flex-shrink:0;background:var(--bd);cursor:zoom-in">` : `<div style="width:72px;height:72px;border-radius:8px;flex-shrink:0;background:var(--bd)"></div>`}
      <div style="flex:1;min-width:0">
        <div style="font-size:15px;font-weight:700;color:var(--t1);line-height:1.25">${esc(f.name)}</div>
        <div style="font-size:12px;color:var(--t3);margin-top:2px">${esc([figTag(f), f.wave ? 'W' + f.wave : null, f.year].filter(Boolean).join(' · '))}${Number.isFinite(f.retail) ? ` · $${f.retail.toFixed(2)} MSRP` : ''}</div>
        ${f.upc ? `<div style="font-size:11px;color:var(--t3);font-family:monospace;letter-spacing:0.5px;margin-top:3px" title="Barcode on the box">▌${esc(f.upc)}</div>` : ''}
        ${note ? `<div style="font-size:12px;color:var(--t2);font-style:italic;margin-top:4px">💬 ${esc(note)}</div>` : ''}
        ${price ? `<div style="font-size:12px;color:var(--gold);font-weight:600;margin-top:2px">Try to pay ≤ $${price}</div>` : ''}
      </div>
      ${owned ? `<div style="font-size:11px;font-weight:700;color:var(--gn)">✓ You own it</div>` : ''}
    </div>`;
  });
  return h;
}

// v6.31: window mirror so delegated handlers (delegate-handlers.js) can
// call checkShareLink without an import cycle. (Moved here from render.js
// in v6.81 along with the rest of the share layer.)
window.checkShareLink = checkShareLink;

export {
  buildShareURL, decodeShareURL, renderQR, renderShareSheet,
  renderWantListViewSheet, checkShareLink, checkShortcutAction,
  SHORTCUT_ACTIONS,
};
