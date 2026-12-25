// js/wantcards.js — v9.01: one wanted figure as the person shopping sees it.
// Used by the shared want list (desktop.html#wl=…) and the family link
// (family.html). They are often not collectors: what they need is WHICH version,
// so the line is the first thing under the name. No imports, on purpose.
//
// An item: { id, n name, l line id, ln line name, s subline, y year, r retail,
//            u barcode, img picture address, note, max target price }

export const esc = s => s == null ? '' : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// "Origins · Deluxe". Cross-Brand & Collabs is only the app's shelf for other
// makers' toys: there the subline ("Loyal Subjects") is what's on the box.
export const wantTag = it => it.l === 'cross-brand' && it.s ? it.s : [it.ln, it.s && it.s !== it.ln ? it.s : ''].filter(Boolean).join(' · ');

export const wantSearchURL = it => 'https://www.google.com/search?q=' + encodeURIComponent(
  ['Masters of the Universe', it.n, it.l === 'cross-brand' && it.s ? it.s : it.ln, it.y, 'toy figure'].filter(Boolean).join(' '));

export function wantCard(it, { cls = '', side = '', below = '' } = {}) {
  const tag = wantTag(it), img = /^(https:\/\/|blob:)/.test(it.img || '') ? it.img : '';
  const small = [it.y, Number.isFinite(it.r) && it.r > 0 ? `$${it.r.toFixed(2)} retail` : ''].filter(Boolean).join(' · ');
  return `<div class="shared-card${cls ? ' ' + cls : ''}" data-id="${esc(it.id)}">
    ${img ? `<img class="shared-thumb" loading="lazy" src="${esc(img)}" alt="" data-fallback="shared-thumb ph">` : '<span class="shared-thumb ph">—</span>'}
    <div class="shared-info">
      <div class="n">${esc(it.n)}</div>
      ${tag ? `<div class="tag">${esc(tag)}</div>` : ''}
      ${small ? `<div class="meta">${esc(small)}</div>` : ''}
      ${it.u ? `<div class="meta upc" title="Barcode on the box">Barcode ${esc(it.u)}</div>` : ''}
      ${it.note ? `<div class="note">💬 ${esc(it.note)}</div>` : ''}
      ${it.max ? `<div class="price">Try to pay $${esc(it.max)} or less</div>` : ''}
      <a class="shared-search-link" href="${esc(wantSearchURL(it))}" target="_blank" rel="noopener"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg><span>Look this one up</span></a>
      ${below}
    </div>
    ${side}
  </div>`;
}

// Cards under one heading per line, in the order the lines first appear.
export function wantGroups(items, card) {
  const by = new Map();
  for (const it of items) { const t = wantTag(it) || 'Other'; if (!by.has(t)) by.set(t, []); by.get(t).push(it); }
  return [...by].map(([t, list]) => `<h2 class="shared-group">${esc(t)} <span>${list.length}</span></h2>${list.map(card).join('')}`).join('');
}

// Tap a picture to see it large.
export function zoomPictures(root) {
  root.addEventListener('click', e => {
    const t = e.target.closest('img.shared-thumb');
    if (!t) return;
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(6,3,12,0.92);z-index:999;display:grid;place-items:center;cursor:zoom-out';
    ov.innerHTML = `<img src="${esc(t.src)}" alt="" style="max-width:92vw;max-height:92vh;border-radius:12px">`;
    ov.addEventListener('click', () => ov.remove());
    document.body.appendChild(ov);
  });
}

// Broken picture → a dash.
export function pictureFallback() {
  document.addEventListener('error', e => {
    const t = e.target;
    if (t?.tagName !== 'IMG' || !t.dataset?.fallback) return;
    const ph = document.createElement('span');
    ph.className = t.dataset.fallback; ph.textContent = '—';
    t.replaceWith(ph);
  }, true);
}
