// MOTU Collector — the tour (v8.76)
// ─────────────────────────────────────────────────────────────────────
// He-Man, above the bottom bar, says one thing to do at a time, and a hand taps
// the spot (v8.80, owner's pick; it was a quiet dark card). The app
// stays fully usable: search, scroll, open anything, and the card moves on by
// itself once the thing is done, however you got there.
//
// Before v8.76 the tour dimmed the screen, blocked every other tap, showed a
// made-up copy and threw away what you had done. Now the figure you add is
// yours to keep, and the tour itself never writes to the collection. (v8.78:
// except to take that figure out again, if you tap Remove.)
//
// Storage: motu-tutorial-state { version, seen, completed }
//          (motu-tutorial-seen, the older flag, is still kept up to date)
// ─────────────────────────────────────────────────────────────────────

import { S, store, esc, FILTERS, IMG } from './state.js';
import { figById } from './data.js';

const KEY = 'motu-tutorial-state', OLD_KEY = 'motu-tutorial-seen';

let tour = null;   // { i, had, before, fig, card, point, timer, said, typed, since }

const _status = id => S.coll[id]?.status || '';
const _name = () => esc(figById(tour.fig)?.name || '');
const _wanted = () => _status(tour.fig) === 'wishlist';
const _mine = () => Object.keys(S.coll).filter(id => _status(id));
// The figure added since the tour began, if there is one.
const added = () => !!(tour.fig = _mine().find(id => !tour.had.has(id)) || null);
window.tourOwns = id => !!tour && (tour.fig ? tour.fig === id : !tour.had.has(id));   // v8.95: the figure it's about (data.js setStatus)
const toAdd = () => document.querySelector('#contentArea [data-action="set-status-owned"]');
const _row = id => id && document.querySelector(`.fig-row[data-fig-id="${CSS.escape(id)}"], .fig-card[data-fig-id="${CSS.escape(id)}"]`);

const onPage = () => S.screen === 'figure';
const editing = () => S.sheet === 'editCopy';
const typing = () => !!S.search || document.activeElement?.id === 'searchInput';
const rows = () => document.querySelector('#contentArea [data-fig-id]');
const searchBox = () => document.querySelector('.search-wrap');
const backBtn = () => document.querySelector('.back-fab[data-action="close-detail"]');
const editBtn = () => document.querySelector('#detailStatusBlock .yc-edit');
const tab = n => document.querySelector(`.bottom-nav button:nth-child(${n})`);
const BACK = 'Tap the arrow at the top to go back.';

// title, text  what the card says (text is HTML; only _name() comes from data)
// done         true once it has been done, or no longer applies
// ring         the element to tap
// hand         where in it the hand taps, if not in the middle; null for no hand
// enter        done once, as the step begins
// next         a Next button, for when there is nothing left to do here
// sheet        the sheet this step is about; any other hides the card
//
// v8.81: every step asks for one thing, and doing it is the only way on. There
// was a Next button beside each one, so people tapped that and saw nothing.
const STEPS = [
  // v8.78: a name to type, then one to add. "Add a figure you own" left you to
  // think of one and find the box yourself.
  {
    title: () => 'Let’s find Teela',
    text: () => onPage() ? BACK : typing() ? 'Type <strong>Teela</strong>.' : 'Tap the search box.',
    // Another name is fine too, once you stop typing.
    done: () => {
      if (added()) return true;
      const s = S.search.trim(), now = Date.now();
      if (s !== tour.typed) { tour.typed = s; tour.since = now; }
      return now - tour.since > (/^teela$/i.test(s) ? 350 : s.length > 2 ? 1500 : Infinity) && !!rows();
    },
    ring: () => onPage() ? backBtn() : searchBox(),
    hand: el => !onPage() && typing() ? null : el.getBoundingClientRect(),   // typing now
  },
  {
    title: () => 'Add it to your collection',
    text: () => onPage() ? 'Tap <strong>Owned</strong>.'
      : toAdd() ? `Tap ${S.viewMode === 'grid' ? 'the <strong>+</strong>' : '<strong>+ Own</strong>'}. It’s only practice: you can remove it at the end.`
      : rows() ? 'You already have all of these.' : 'Type <strong>Teela</strong> in the search box.',
    done: () => added(),
    ring: () => onPage() ? document.querySelector('.status-pill[data-status="owned"]') : toAdd() || (rows() ? null : searchBox()),
    enter: () => document.getElementById('searchInput')?.blur(),   // the keyboard would cover the list
    next: () => !onPage() && !toAdd() && !!rows(),
  },
  {
    title: () => !_status(tour.fig) ? 'Open a figure' : `${_name()} is ${_wanted() ? 'on your wishlist' : _status(tour.fig) === 'ordered' ? 'marked as ordered' : 'in your collection'}`,
    text: () => !rows() ? 'Tap <strong>All</strong> at the bottom.' : _status(tour.fig) ? 'Tap its name to open its page.' : 'Tap any name in the list to open its page.',
    done: onPage,
    ring: () => rows() ? _row(tour.fig) : tab(2),
    hand: el => {
      const name = el.querySelector('.fig-name, .card-fig-name');
      if (!name) return el.getBoundingClientRect();
      const r = document.createRange();
      r.selectNodeContents(name);
      return r.getBoundingClientRect();
    },
  },
  {
    title: () => 'This is its page',
    text: () => 'Its photos, price and accessories are here. ' + (editBtn() ? 'Tap <strong>Edit</strong> to add the details of your copy.' : BACK),
    done: () => editing() || !onPage(),
    ring: () => editBtn() || backBtn(),
  },
  {
    title: () => 'About your copy',
    text: () => 'Its condition, what you paid, where you got it. Fill in what you like, then tap <strong>Done</strong>.',
    sheet: 'editCopy',
    done: () => !editing(),
    ring: () => document.querySelector('.sheet-done'),
  },
  {
    title: () => 'You can change it any time',
    text: () => (store.get('motu-quick-details') === false ? '' : 'After the tour, the app asks for this as you add a figure. ') + BACK,
    done: () => !onPage(),
    ring: backBtn,
  },
  {
    title: () => _status(tour.fig) ? 'See what you’ve added' : 'See your figures',
    text: () => onPage() ? BACK : _wanted() ? 'Tap <strong>Wishlist</strong> at the bottom. Figures you own are next to it, under <strong>Collection</strong>.'
      : 'Tap <strong>Collection</strong> at the bottom. Figures you still want are next to it, under <strong>Wishlist</strong>.',
    done: () => S.screen === 'main' && S.tab === (_wanted() ? 'wishlist' : 'collection'),
    ring: () => onPage() ? backBtn() : tab(_wanted() ? 4 : 3),
    bars: true,
  },
  {
    title: () => 'You’re all set',
    text: () => 'Your collection is saved on this device only. To keep a copy somewhere safe, open the menu and tap <strong>Backup &amp; Restore</strong>.'
      + (_status(tour.fig) ? `<br>Only added ${_name()} to try it out? Tap <strong>Remove</strong>.` : ''),
    last: true,
  },
];
const COUNTED = STEPS.length - 1;   // the closing card isn't a step

// ── Seen / finished ──────────────────────────────────────────────────

function loadState() {
  const s = store.get(KEY);
  if (s && typeof s === 'object') return s;
  return store.get(OLD_KEY) ? { seen: 1, completed: 1 } : { seen: 0, completed: 0 };
}
function saveState(patch) {
  store.set(KEY, { ...loadState(), ...patch, version: 'v8' });
  store.set(OLD_KEY, 1);
}
function tutorialState() {
  const s = loadState();
  return { seen: !!s.seen, completed: !!s.completed };
}

// ── The card ─────────────────────────────────────────────────────────

const says = step => step.title() + step.text();

function drawCard() {
  const step = STEPS[tour.i], c = tour.card;
  tour.said = says(step);
  c.querySelector('.tour-title').innerHTML = step.title();
  c.querySelector('.tour-text').innerHTML = step.text();
  c.querySelector('.tour-dots').innerHTML = step.last ? '' :
    `<span class="sr-only">Step ${tour.i + 1} of ${COUNTED}</span>` + STEPS.slice(0, COUNTED).map((_, n) => `<i class="${n < tour.i ? 'past' : n === tour.i ? 'now' : ''}"></i>`).join('');
  const skip = c.querySelector('.tour-skip');
  skip.textContent = step.last ? 'Remove' : 'Skip tour';
  skip.hidden = !!step.last && !_status(tour.fig);
  const next = c.querySelector('.tour-next');
  next.textContent = step.last ? 'Done' : 'Next';
  next.hidden = !step.last && !step.next?.();
  c.classList.toggle('last', !!step.last);
}

const HAND = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 13V4.5a1.5 1.5 0 0 1 3 0v5.7a1.5 1.5 0 0 1 3 .1 1.5 1.5 0 0 1 3 .6 1.5 1.5 0 0 1 3 .6V16a6 6 0 0 1-6 6h-2a6 6 0 0 1-5-2.7c-.5-.8-1.7-2.8-3.5-6a1.5 1.5 0 0 1 .55-2.05 1.87 1.87 0 0 1 2.28.28z"/></svg>';
const LIFT = 52;   // room for the hand between the bubble and the tabs

const moving = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;
const again = el => el.getAnimations?.({ subtree: true }).forEach(a => { a.cancel(); a.play(); });

function buildPoint() {
  const c = document.createElement('div');
  c.className = 'tour-point';
  c.setAttribute('aria-hidden', 'true');
  c.innerHTML = `<div class="tour-glow"></div><div class="tour-hand">${HAND}</div>`;
  document.body.appendChild(c);
  return c;
}

// The glow and the hand sit over the page, so they follow it as it scrolls.
function place() {
  if (!tour) return;
  const at = tour.card.hidden ? null : document.querySelector('.tour-ring'), [glow, hand] = tour.point.children;
  const r = at?.getBoundingClientRect(), c = tour.card.getBoundingClientRect(), nav = !!at?.closest('.bottom-nav');
  const seen = !!r?.width && r.bottom > 0 && r.top < innerHeight && (!at.closest('#contentArea, .detail-scroll')
    || (r.top > (document.getElementById('topBar')?.getBoundingClientRect().bottom || 0) - 8 && r.bottom < c.bottom && (r.bottom < c.top || r.left > c.right || r.right < c.left)));   // not under the bubble or a bar
  const step = STEPS[tour.i], h = !seen ? null : step.hand ? step.hand(at) : r;
  glow.hidden = !seen;
  hand.hidden = !h;
  if (seen) Object.assign(glow.style, { transform: `translate(${r.left}px, ${r.top}px)`, width: r.width + 'px', height: r.height + 'px' });
  // The fingertip is 21px in and 7px down in the 54px drawing; from above it's turned round.
  hand.classList.toggle('down', nav);
  if (h) hand.style.transform = nav ? `translate(${h.left + h.width / 2 - 33}px, ${h.top - 41}px)` : `translate(${h.left + h.width / 2 - 21}px, ${h.bottom - 15}px)`;
}

function buildCard() {
  const c = document.createElement('div');
  c.id = 'tourCard';
  c.className = 'tour-card';
  c.setAttribute('role', 'region');
  c.setAttribute('aria-label', 'Tour');
  c.innerHTML = `<div class="tour-who"><img alt=""></div><div class="tour-bubble"><div aria-live="polite"><div class="tour-title" tabindex="-1"></div><div class="tour-text"></div></div>
    <div class="tour-foot"><button type="button" class="tour-skip">Skip tour</button><span class="tour-dots"></span><button type="button" class="tour-next">Next</button></div></div>`;
  const img = c.querySelector('img');
  img.addEventListener('load', () => c.classList.add('ready'));    // he comes up once he's there to be seen
  img.addEventListener('error', () => c.classList.add('solo'));    // offline: just the bubble
  img.src = `${IMG}/he-man-icon.png`;
  c.querySelector('.tour-skip').addEventListener('click', () => {
    if (!STEPS[tour.i].last) return endTutorial(false);
    const undo = removeFig();
    endTutorial(true);
    undo();
  });
  c.querySelector('.tour-next').addEventListener('click', onNext);
  document.body.appendChild(c);
  return c;
}

function onNext() {
  if (!tour) return;
  const step = STEPS[tour.i];
  if (step.last) return endTutorial(true);
  showStep(tour.i + 1);
}

function showStep(i) {
  const up = i > 0 && !tour.card.hidden;   // already standing there
  while (!STEPS[i].last && STEPS[i].done()) i++;   // went ahead by yourself
  tour.i = i;
  drawCard();
  if (STEPS[i].bars && S.barsHidden) {   // the tabs may have slid away while scrolling
    S.barsHidden = false;
    document.querySelectorAll('#topBar, #bottomNav').forEach(el => el.classList.remove('immersive-hide'));
  }
  STEPS[i].enter?.();
  const at = STEPS[i].ring?.(), r = at?.closest('#contentArea, .detail-scroll') && at.getBoundingClientRect();
  if (r && (r.top < (onPage() ? 0 : 130) || r.bottom > innerHeight - 290)) at.scrollIntoView({ block: 'center' });
  tick();
  if (tour?.i !== i || tour.card.hidden || !moving()) return;
  again(tour.card.querySelector('.tour-bubble'));
  again(tour.point);
  if (up) tour.card.querySelector('.tour-who img').animate([{ transform: 'none' }, { transform: 'translateY(-8px) rotate(-3deg)', offset: .4 }, { transform: 'none' }], { duration: 420, easing: 'ease-out' });
}

// Has it been done? Where should the card and the ring be? Asked a few times a
// second, so it doesn't matter which part of the app did it or redrew the page.
function tick() {
  if (!tour) return;
  // Out of the way of anything that opens on top.
  const own = S.sheet && [STEPS[tour.i], STEPS[tour.i + 1]].some(s => s?.sheet === S.sheet);   // the sheet it's about, or is about to be
  const busy = !!document.querySelector(`#ctxOverlay, .photo-viewer, [role="alertdialog"], #detailMoreMenu:not([hidden])${own ? '' : ', .sheet-overlay:not(.leaving)'}`) || (S.sheet && !own) || document.body.classList.contains('unlocked') || S.selectMode;
  if (!busy && STEPS[tour.i].done?.()) return showStep(tour.i + 1);
  if (!busy && says(STEPS[tour.i]) !== tour.said) {   // what it says follows what's on screen
    drawCard();
    if (moving()) tour.card.querySelector('.tour-bubble').animate([{ transform: 'scale(.93)' }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,1.5,.4,1)' });
  }
  tour.card.hidden = busy;
  const over = !!STEPS[tour.i].sheet && document.querySelector('.sheet-panel');   // he stands on the sheet then
  const bar = over ? [innerHeight - over.offsetTop] : [...document.querySelectorAll('.bottom-nav:not(.immersive-hide), .action-bar-bottom')].map(e => e.getBoundingClientRect()).filter(r => r.height && r.top > innerHeight / 2 && r.top < innerHeight).map(r => innerHeight - r.top);
  tour.card.classList.toggle('over', !!over);
  tour.point.classList.toggle('over', !!over);
  // Above the keyboard too: it covers the page without the page getting any smaller.
  const v = window.visualViewport, keys = v && v.scale < 1.05 ? innerHeight - v.height - v.offsetTop : 0;
  const at = busy ? null : STEPS[tour.i].ring?.(), lift = at?.closest('.bottom-nav') ? LIFT : 0;
  const floor = Math.max(0, keys, ...bar), up = floor + 10 + lift, who = tour.card.querySelector('.tour-who');
  tour.card.style.bottom = up + 'px';
  who.style.bottom = -10 - lift + 'px';   // he stays on the bar when the bubble makes room for the hand
  tour.card.classList.toggle('lift', !!lift);
  document.documentElement.style.setProperty('--tour-top', busy ? '' : `${Math.max(up + tour.card.offsetHeight, floor + who.offsetHeight) + 10}px`);
  document.querySelectorAll('.tour-ring').forEach(el => { if (el !== at) el.classList.remove('tour-ring'); });
  at?.classList.add('tour-ring');
  place();
}

const onKey = ev => {
  if (ev.key !== 'Escape' || !tour || tour.card.hidden) return;
  ev.preventDefault(); ev.stopPropagation();
  endTutorial(false);
};

function startTutorial() {
  if (tour) return;
  tour = { i: 0, had: new Set(_mine()), before: structuredClone(S.coll), fig: null, card: buildCard(), point: buildPoint(), timer: setInterval(tick, 150) };
  saveState({ seen: 1 });
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('scroll', place, { capture: true, passive: true });
  document.body.classList.add('touring');
  S.search = '';
  S.selectMode = false; S.selected = new Set();   // v8.96: it stayed out of sight while selecting
  Object.assign(S, FILTERS);
  window.navTo('all');
  showStep(0);
  tour.card.querySelector('.tour-title').focus({ preventScroll: true });
}

// The figure added only to try it: back to how it was before the tour. Returns
// what says so, with an Undo, to call once the card is gone.
function removeFig() {
  const id = tour.fig, now = S.coll[id], old = tour.before[id], name = figById(id)?.name || id;
  const put = (entry, from, to) => {
    if (entry) S.coll[id] = entry; else delete S.coll[id];
    window.logStatusEvent?.(id, from, to);
    window.saveColl?.();
    window.render();
  };
  document.querySelectorAll('.toast.has-undo').forEach(el => el.remove());   // about adding it
  put(old, now?.status, old?.status);
  return () => window.toastAction(`✓ ${name} removed`, 'Undo', () => put(now, old?.status, now?.status));
}

function endTutorial(finished) {
  if (!tour) return;
  const left = !finished && _status(tour.fig) && removeFig, name = figById(tour.fig)?.name, was = tour;
  const where = _wanted() ? 'on your wishlist' : _status(tour.fig) === 'ordered' ? 'marked as ordered' : 'in your collection';
  clearInterval(tour.timer);
  document.removeEventListener('keydown', onKey, true);
  document.removeEventListener('scroll', place, { capture: true });
  tour.card.remove();
  tour.point.remove();
  tour = null;
  document.body.classList.remove('touring');
  document.documentElement.style.removeProperty('--tour-top');
  document.querySelectorAll('.tour-ring').forEach(el => el.classList.remove('tour-ring'));
  saveState({ completed: finished ? 1 : 0 });
  // The welcome box on Lines has done its job; the tour stays in the menu.
  S.onboarded = true;
  store.set('motu-onboarded', 1);
  document.querySelector('.onboard-banner')?.remove();
  if (left) {   // stopped halfway, with a figure added
    window.toastAction(`${name} stays ${where}`, 'Remove', () => {
      if (tour) return;
      tour = was;
      const undo = removeFig();
      tour = null;
      undo();
    });
  } else if (!finished) window.toast?.('You can take the tour any time, from the menu');
}

window.startTutorial = startTutorial;
window.tutorialState = tutorialState;

export { startTutorial, tutorialState };
