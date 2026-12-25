// js/family-link.js — v9.01: the family link, the app's side.
// A page (family.html) that always shows the current wishlist. The app sends the
// list to the owner's own price server (worker v6.119) whenever it changes; the
// page reads it from there. Only the wishlist goes: never what is owned or paid.
// Notes and target prices go along only with "Include notes & target prices" on.
//
// motu-family-link = { id: in the link, k: only this device has it — without it
//   nobody can change the list, sig: what was last sent, at: when }
import { S, store, SUBLINES, IMG, esc, figPicURL, ln } from './state.js';
import { toast, haptic } from './render.js';

const KEY = 'motu-family-link', WAIT = 6000, KEEPALIVE_MAX = 60000;
let _timer = null, _sending = null, _claims = null, _claimsAt = 0, _err = '', _busy = false, _show = false;

const cfg = () => { const c = store.get(KEY); return c && c.id && c.k ? c : null; };
const backend = () => { const b = store.get('motu-pricing-backend'); return b && b.url ? b : null; };
// The link names the server, so only the short *.workers.dev form fits in it.
const host = () => /^https:\/\/([a-z0-9-]+\.[a-z0-9-]+)\.workers\.dev$/i.exec(backend()?.url || '')?.[1] || '';
export const familyOn = () => !!cfg();
export const familyAvailable = () => !!host() && !!backend().apiKey;
const linkOf = c => location.href.split(/[?#]/)[0].replace(/[^/]*$/, '') + `family.html#${c.id}.${host()}`;
export const familyURL = () => { const c = cfg(); return c && host() ? linkOf(c) : ''; };
const rand = n => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const sublineLabel = f => SUBLINES[f.line]?.find(s => s.groups.includes(f.group))?.label || '';

function items() {
  const extras = !!store.get('motu-share-extras'), out = [];
  for (const f of S.figs) {
    const c = S.coll[f.id];
    if (c?.status !== 'wishlist') continue;
    const pic = f.source === 'custom-local' ? '' : figPicURL(f);
    const it = { id: f.id, n: f.name, l: f.line, ln: ln(f.line), s: sublineLabel(f), y: f.year || undefined, u: f.upc || undefined,
      r: Number.isFinite(f.retail) ? f.retail : undefined, i: pic.startsWith(IMG + '/') ? pic.slice(IMG.length + 1) : undefined };
    if (extras) {
      it.note = String(c.copies?.[0]?.notes || c.entryNotes || '').trim().slice(0, 300) || undefined;
      const m = Math.round(parseFloat(c.targetPrice)); if (m > 0) it.max = m;
    }
    out.push(it);
  }
  const order = [...new Set(S.figs.map(f => f.line))];
  return out.sort((a, b) => order.indexOf(a.l) - order.indexOf(b.l) || a.s.localeCompare(b.s) || a.n.localeCompare(b.n));
}
const sigOf = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return s.length + '.' + h.toString(36); };

async function post(c, body, leaving) {
  const b = backend(), text = JSON.stringify({ k: c.k, ...body });
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(`${b.url}/family/${c.id}`, { method: 'POST', signal: ctl.signal, body: text, keepalive: !!leaving && text.length < KEEPALIVE_MAX,
      headers: { 'Content-Type': 'application/json', ...(b.apiKey ? { Authorization: 'Bearer ' + b.apiKey } : {}) } });
    if (r.ok) return '';
    return r.status === 404 ? 'old' : r.status === 401 ? 'key' : 'server';
  } catch { return 'net'; } finally { clearTimeout(t); }
}
const WHY = { old: 'Your price server needs its update first', key: 'The price server didn’t accept the API key', server: 'The price server had a problem', net: 'No connection to the price server' };

// Sends the list if it differs from what was last sent.
async function send(leaving) {
  clearTimeout(_timer); _timer = null;
  const c = cfg();
  // Never from a start where the collection or the catalog didn't load: that would empty the page.
  if (!c || !host() || !S._collLoaded || !S.loaded || !S.figs.length) return;
  if (_sending) { await _sending; if (cfg()?.id !== c.id) return; }
  const list = items(), sig = sigOf(JSON.stringify(list));
  if (sig === cfg()?.sig) { _err = ''; return; }
  _sending = post(c, { items: list }, leaving);
  const err = await _sending; _sending = null;
  _err = err;
  const now = cfg();
  if (!err && now?.id === c.id) store.set(KEY, { ...now, sig, at: Date.now() });
  refresh();
}
export function familyChanged() {
  if (!cfg()) return;
  clearTimeout(_timer); _timer = setTimeout(() => send(), WAIT);
}
window.familyChanged = familyChanged;
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { if (_timer) send(true); } else if (_err) familyChanged(); });
window.addEventListener('online', () => { if (cfg()) send(); });
// And once after a start: the catalog may have changed, or the last try had no signal.
setTimeout(() => send(), 12000);

const refresh = () => { if (S.sheet === 'share') window.refreshSheetBody?.(); };

// What people marked as bought. Asked for when the sheet opens, at most twice a minute.
async function loadClaims() {
  const c = cfg();
  if (!c || !host() || Date.now() - _claimsAt < 30000) return;
  _claimsAt = Date.now();
  try {
    const r = await fetch(`${backend().url}/family/${c.id}`, { cache: 'no-store', signal: AbortSignal.timeout?.(8000) });
    if (!r.ok || cfg()?.id !== c.id) return;
    const was = JSON.stringify(_claims); _claims = (await r.json()).got || [];
    if (JSON.stringify(_claims) !== was) refresh();
  } catch { /* shown next time */ }
}

export function renderFamilySection() {
  if (!familyAvailable()) return '';
  const c = cfg(), row = 'display:flex;align-items:center;gap:10px';
  if (!c) return `<div style="background:var(--bg3);border:1px solid var(--bd);border-radius:14px;padding:14px;margin-bottom:18px">
      <div style="font-size:15px;font-weight:700;color:var(--t1);margin-bottom:4px">Family link</div>
      <div style="font-size:13px;color:var(--t2);line-height:1.45;margin-bottom:12px">One link that always shows your current wishlist. Send it once. Family can mark what they’ve bought, so nobody buys it twice.</div>
      <button data-action="family-on" class="btn btn-block btn-primary"${_busy ? ' disabled' : ''}>${_busy ? 'Setting up…' : 'Turn on the family link'}</button>
    </div>`;
  loadClaims();
  const mine = (_claims || []).filter(id => S.coll[id]?.status === 'wishlist');
  const names = mine.map(id => S.figs.find(f => f.id === id)?.name).filter(Boolean);
  const state = _err ? `<span style="color:var(--rd)">${esc(WHY[_err])}. It tries again by itself.</span>` : _timer || _sending ? 'Sending your latest changes…' : 'Up to date. Changes to your wishlist show up by themselves.';
  return `${names.length ? `<div style="${row};background:var(--bg3);border:1px solid var(--gn);border-radius:12px;padding:10px 12px;margin-bottom:12px">
      <div style="flex:1;font-size:13px;color:var(--t1)">${names.length} figure${names.length === 1 ? '' : 's'} marked as bought${_show ? `: <b>${names.map(esc).join(', ')}</b>` : '. It could be a surprise.'}</div>
      ${_show ? '' : '<button data-action="family-show" class="btn">Show</button>'}
    </div>` : ''}
    <div style="font-size:12px;color:var(--t3);text-align:center;line-height:1.45;margin-bottom:12px">${state}</div>
    <button data-action="family-share" class="btn btn-block btn-primary" style="margin-bottom:8px">${navigator.share ? 'Share the family link' : 'Copy the family link'}</button>
    <button data-action="family-off" style="display:block;margin:0 auto;padding:10px 14px;border:0;background:none;color:var(--t3);font-size:13px">Turn off the family link</button>`;
}

window.familyLinkOn = async () => {
  if (_busy || cfg() || !familyAvailable()) return;
  if (!S._collLoaded || !S.loaded) { toast('Your collection is still loading'); return; }
  _busy = true; refresh();
  const c = { id: rand(16), k: rand(24) }, list = items();
  const err = await post(c, { items: list });
  _busy = false;
  if (err) toast(`✗ ${WHY[err]}`);
  else {
    _claims = []; _claimsAt = Date.now(); _err = ''; _show = false;
    store.set(KEY, { ...c, sig: sigOf(JSON.stringify(list)), at: Date.now() });
    haptic(); toast('✓ Family link is on');
  }
  refresh();
};
window.familyLinkOff = async () => {
  const c = cfg();
  if (!c || !await window.appConfirm?.('Turn off the family link? The page stops working for everyone you sent it to. Turning it on again makes a new link.', { danger: true, ok: 'Turn off' })) return;
  clearTimeout(_timer); _timer = null;
  if (_sending) await _sending;
  const err = await post(c, { off: true });
  if (err) { toast(`✗ Still on. ${WHY[err]}`); return; }
  localStorage.removeItem(KEY); _claims = null; _err = '';
  toast('✓ Family link is off'); refresh();
};
window.familyLinkShow = () => { _show = true; refresh(); };
window.familyLinkShare = async () => {
  const url = familyURL(); if (!url) return;
  if (navigator.share) { navigator.share({ title: 'My MOTU wishlist', text: 'My Masters of the Universe wishlist. It’s always up to date:', url }).catch(() => {}); return; }
  try { await navigator.clipboard.writeText(url); toast('✓ Link copied'); } catch { toast('✗ Copy failed'); }
};
