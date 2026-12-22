// MOTU Collector — the tour (v8.76)
// ─────────────────────────────────────────────────────────────────────
// A small card above the bottom bar with one thing to do at a time. The app
// stays fully usable: search, scroll, open anything, and the card moves on by
// itself once the thing is done, however you got there. "Next" does it for you.
//
// Before v8.76 the tour dimmed the screen, blocked every other tap, showed a
// made-up copy and threw away what you had done. Now the figure you add is
// yours to keep, and the tour itself never writes to the collection.
//
// Storage: motu-tutorial-state { version, seen, completed }
//          (motu-tutorial-seen, the older flag, is still kept up to date)
// ─────────────────────────────────────────────────────────────────────

import { S, store, esc, FILTERS } from './state.js';
import { figById } from './data.js';

const KEY = 'motu-tutorial-state', OLD_KEY = 'motu-tutorial-seen';

let tour = null;   // { i, had, fig, card, timer, sig }

const _status = id => S.coll[id]?.status || '';
const _name = () => esc(figById(tour.fig)?.name || '');
const _wanted = () => _status(tour.fig) === 'wishlist';
const _mine = () => Object.keys(S.coll).filter(id => _status(id));
const _row = id => id && document.querySelector(`.fig-row[data-fig-id="${CSS.escape(id)}"], .fig-card[data-fig-id="${CSS.escape(id)}"]`);

// title, text  what the card says (text is HTML; only _name() comes from data)
// done         true once it has been done
// next         what "Next" does before moving on
// ring         the element to point at
const STEPS = [
  {
    title: () => 'Add a figure you own',
    text: () => `Search for it by name, then tap ${S.viewMode === 'grid' ? 'the <strong>+</strong> under its picture' : '<strong>+ Own</strong> next to it'}.`,
    done: () => {
      tour.fig = _mine().find(id => !tour.had.has(id)) || null;
      return !!tour.fig;
    },
    ring: () => S.screen !== 'main' ? null : document.querySelector(S.search ? '#contentArea [data-action="set-status-owned"]' : '.search-wrap'),
  },
  {
    title: () => !tour.fig ? 'Open a figure' : `${_name()} is ${_wanted() ? 'on your wishlist' : _status(tour.fig) === 'ordered' ? 'marked as ordered' : 'in your collection'}`,
    text: () => tour.fig ? 'Tap its name to open its page.' : 'Tap any name in the list to open its page.',
    done: () => S.screen === 'figure',
    next: () => { const id = tour.fig || document.querySelector('.fig-row[data-fig-id], .fig-card[data-fig-id]')?.dataset.figId || S.figs[0]?.id; if (id) window.openFig(id); },
    ring: () => _row(tour.fig),
  },
  {
    title: () => 'This is its page',
    text: () => 'You’ll find its photos, price and accessories here.' + (['owned', 'for-sale'].includes(_status(S.activeFig?.id)) ? ' Tap <strong>Edit</strong> to change the details of your copy.' : ''),
    done: () => S.screen !== 'figure',
    next: () => window.closeDetail(),
  },
  {
    title: () => tour.fig ? 'See what you’ve added' : 'See your figures',
    text: () => _wanted() ? 'Tap <strong>Wishlist</strong> at the bottom. Figures you own are next to it, under <strong>Collection</strong>.'
      : 'Tap <strong>Collection</strong> at the bottom. Figures you still want are next to it, under <strong>Wishlist</strong>.',
    done: () => S.screen === 'main' && S.tab === (_wanted() ? 'wishlist' : 'collection'),
    next: () => window.navTo(_wanted() ? 'wishlist' : 'collection'),
    ring: () => S.screen === 'main' ? document.querySelector(`.bottom-nav button:nth-child(${_wanted() ? 4 : 3})`) : null,
    bars: true,
  },
  {
    title: () => 'You’re all set',
    text: () => 'Your collection is saved on this device only. To keep a copy somewhere safe, open the menu and tap <strong>Backup &amp; Restore</strong>.',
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

function drawCard() {
  const step = STEPS[tour.i], c = tour.card;
  c.querySelector('.tour-title').innerHTML = step.title();
  c.querySelector('.tour-text').innerHTML = step.text();
  c.querySelector('.tour-dots').innerHTML = step.last ? '' :
    `<span class="sr-only">Step ${tour.i + 1} of ${COUNTED}</span>` + STEPS.slice(0, COUNTED).map((_, n) => `<i class="${n < tour.i ? 'past' : n === tour.i ? 'now' : ''}"></i>`).join('');
  c.querySelector('.tour-skip').hidden = !!step.last;
  c.querySelector('.tour-next').textContent = step.last ? 'Done' : 'Next';
  c.classList.toggle('last', !!step.last);
}

function buildCard() {
  const c = document.createElement('div');
  c.id = 'tourCard';
  c.className = 'tour-card';
  c.setAttribute('role', 'region');
  c.setAttribute('aria-label', 'Tour');
  c.innerHTML = `<div aria-live="polite"><div class="tour-title" tabindex="-1"></div><div class="tour-text"></div></div>
    <div class="tour-foot"><button type="button" class="tour-skip">Skip tour</button><span class="tour-dots"></span><button type="button" class="tour-next">Next</button></div>`;
  c.querySelector('.tour-skip').addEventListener('click', () => endTutorial(false));
  c.querySelector('.tour-next').addEventListener('click', onNext);
  document.body.appendChild(c);
  return c;
}

function onNext() {
  if (!tour) return;
  const step = STEPS[tour.i];
  if (step.last) return endTutorial(true);
  const i = tour.i;
  step.next?.();   // first: the next step looks at where you are
  if (tour?.i === i) showStep(i + 1);
}

function showStep(i) {
  tour.i = i;
  drawCard();
  if (STEPS[i].bars && S.barsHidden) {   // the tabs may have slid away while scrolling
    S.barsHidden = false;
    document.querySelectorAll('#topBar, #bottomNav').forEach(el => el.classList.remove('immersive-hide'));
  }
  const row = i === 1 && _row(tour.fig), r = row && row.getBoundingClientRect();
  if (r && (r.top < 130 || r.bottom > innerHeight - 260)) row.scrollIntoView({ block: 'center' });
  tick();
}

// Has it been done? Where should the card and the ring be? Asked a few times a
// second, so it doesn't matter which part of the app did it or redrew the page.
function tick() {
  if (!tour) return;
  // Out of the way of anything that opens on top.
  const busy = !!S.sheet || !!document.querySelector('#ctxOverlay, .sheet-overlay, .photo-viewer, .confirm-overlay') || document.body.classList.contains('unlocked') || S.selectMode;
  if (!busy && STEPS[tour.i].done?.()) return showStep(tour.i + 1);
  tour.card.hidden = busy;
  const bar = [...document.querySelectorAll('.bottom-nav:not(.immersive-hide), .action-bar-bottom')].map(e => e.getBoundingClientRect()).filter(r => r.height && r.top > innerHeight / 2 && r.top < innerHeight).map(r => innerHeight - r.top);
  const up = Math.max(0, ...bar) + 10;
  tour.card.style.bottom = up + 'px';
  document.documentElement.style.setProperty('--tour-top', busy ? '' : `${up + tour.card.offsetHeight + 10}px`);
  const at = busy ? null : STEPS[tour.i].ring?.();
  document.querySelectorAll('.tour-ring').forEach(el => { if (el !== at) el.classList.remove('tour-ring'); });
  at?.classList.add('tour-ring');
}

const onKey = ev => {
  if (ev.key !== 'Escape' || !tour || tour.card.hidden) return;
  ev.preventDefault(); ev.stopPropagation();
  endTutorial(false);
};

function startTutorial() {
  if (tour) return;
  tour = { i: 0, had: new Set(_mine()), fig: null, card: buildCard(), timer: setInterval(tick, 150) };
  saveState({ seen: 1 });
  document.addEventListener('keydown', onKey, true);
  document.body.classList.add('touring');
  S.search = '';
  Object.assign(S, FILTERS);
  window.navTo('all');
  showStep(0);
  tour.card.querySelector('.tour-title').focus({ preventScroll: true });
}

function endTutorial(finished) {
  if (!tour) return;
  clearInterval(tour.timer);
  document.removeEventListener('keydown', onKey, true);
  tour.card.remove();
  tour = null;
  document.body.classList.remove('touring');
  document.documentElement.style.removeProperty('--tour-top');
  document.querySelectorAll('.tour-ring').forEach(el => el.classList.remove('tour-ring'));
  saveState({ completed: finished ? 1 : 0 });
  // The welcome box on Lines has done its job; the tour stays in the menu.
  S.onboarded = true;
  store.set('motu-onboarded', 1);
  document.querySelector('.onboard-banner')?.remove();
  if (!finished) window.toast?.('You can take the tour any time, from the menu');
}

window.startTutorial = startTutorial;
window.tutorialState = tutorialState;

export { startTutorial, tutorialState };
