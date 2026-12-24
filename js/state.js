// ════════════════════════════════════════════════════════════════════
// MOTU Vault — state.js
// ────────────────────────────────────────────────────────────────────
// Constants, icons, localStorage wrapper, and the shared `S` state
// object. This is the leaf module — imports from nothing, imported
// by everything else. Order within file matters: STORAGE must be
// defined before STATE because S = { theme: store.get(...), ... }.
// ════════════════════════════════════════════════════════════════════

// § ICONS ── SVG icon paths + icon() helper ────────────────────────
const DISCORD_URL = 'https://discord.gg/7VG9FcadXT';   // v8.86: never expires, opens on #start-here
const ICO = {
  play:    'M10 8l6 4-6 4zM22 12a10 10 0 11-20 0 10 10 0 0120 0z',   // v8.54
  chat:    'M21 11.5a8.4 8.4 0 0 1-12.2 7.5L3 21l2-5.8A8.4 8.4 0 1 1 21 11.5z',   // v8.86
  info:    'M12 16v-5M12 8h.01M22 12a10 10 0 11-20 0 10 10 0 0120 0z',
  lines:   'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  list:    'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  heart:   'M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z',
  search:  'M11 3a8 8 0 100 16 8 8 0 000-16zM21 21l-4.35-4.35',
  filter:  'M22 3H2l8 9.46V19l4 2V12.46L22 3z',
  sort:    'M3 6h18M6 12h12M10 18h4',
  grip:    'M9 6L9 6M9 12L9 12M9 18L9 18M15 6L15 6M15 12L15 12M15 18L15 18',
  check:   'M20 6L9 17l-5-5',
  plus:    'M12 5v14M5 12h14',
  x:       'M18 6L6 18M6 6l12 12',
  back:    'M19 12H5M12 19l-7-7 7-7',
  edit:    'M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7M18.5 2.5a2.12 2.12 0 013 3L12 15l-4 1 1-4 9.5-9.5z',
  trash:   'M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2',
  export:  'M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3',
  import:  'M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12',
  chart:   'M18 20V10M12 20V4M6 20v-6',
  question:'M12 2a10 10 0 100 20 10 10 0 000-20zM9.1 9a3 3 0 015.8 1c0 2-3 3-3 3M12 17h.01',
  dollar:  'M12 1v22M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6',
  external:'M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3',   // v7.96: link-out arrow (View on AF411)
  palette: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10c.55 0 1-.45 1-1 0-.26-.1-.5-.26-.69-.16-.2-.25-.44-.25-.69 0-.55.45-1 1-1h1.18c3.07 0 5.57-2.5 5.57-5.57C20.26 5.6 16.56 2 12 2z',
  img:     'M21 19V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14l4-4h12a2 2 0 002-2zM8.5 12.5l2.5 3 3.5-4.5 4.5 6H5l3.5-4.5z',
  sync:    'M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15',
  chevR:   'M9 18l6-6-6-6',
  lock:    'M5 11h14a2 2 0 012 2v7a2 2 0 01-2 2H5a2 2 0 01-2-2v-7a2 2 0 012-2zM7 11V7a5 5 0 0110 0v4',   // v8.73
  unlock:  'M5 11h14a2 2 0 012 2v7a2 2 0 01-2 2H5a2 2 0 01-2-2v-7a2 2 0 012-2zM7 11V7a5 5 0 019.9-1',
  eye:     'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 15a3 3 0 100-6 3 3 0 000 6z',
  eyeOff:  'M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19M14.12 14.12a3 3 0 11-4.24-4.24M1 1l22 22',
  menu:    'M4 6h16M4 12h16M4 18h16',
  more:    'M5 12h.01M12 12h.01M19 12h.01',
  printer: 'M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6z',   // v8.31 (UI review #18)
  pin:     'M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0118 0zM12 13a3 3 0 100-6 3 3 0 000 6z',                   // v8.31: map pin (Locations)
  shelf:   'M3 3h18v7H3zM3 14h18v7H3zM7 6.5h3M7 17.5h3',   // v8.31: Collection tab (two shelves)   // v8.29: "More" (three dots; round caps draw the dots)
  share:   'M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8M16 6l-4-4-4 4M12 2v13',
  qr:      'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM17 14h.01M14 14h.01M14 17h.01M17 17h.01M20 14h.01M20 17h.01M20 20h.01M14 20h.01M17 20h.01',
  // v5.06: status-button icons (audit recommended visual redundancy)
  box:     'M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16zM3.27 6.96L12 12.01l8.73-5.05M12 22.08V12',
  tag:     'M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82zM7 7h.01',
  // v6.91: detail-screen redesign — hero FABs + databox affordances.
  camera:  'M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2zM12 17a4 4 0 100-8 4 4 0 000 8z',
  dollar:  'M12 1v22M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6',
  // Filled star for the "Default" hero badge / primary-photo marker.
  // v8.03: warning triangle for error states (replaces emoji in state screens).
  alert:   'M12 9v4M12 17h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z',
  star:    'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14l-5-4.87 6.91-1.01L12 2z',
};

function icon(d, size = 20, strokeW = 2) {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
}

// § CONSTANTS ── IMG, URLs, LINES, FACTIONS, STATUS_*, THEMES, SUBLINES, maps ──
const ROOT = 'https://raw.githubusercontent.com/shkankin/motu-images/main';
const IMG  = ROOT + '/images';
// v8.92: the address of a figure's catalog picture. The editor stamps a figure
// whose picture was replaced (`pic`: when, in base 36) and the stamp goes on the
// address, so a phone that saved the old picture fetches the new one, once.
// GitHub's own cache ignores the stamp and can hand out the old picture for five
// minutes, which the phone would then keep: the new address waits ten.
const PIC_WAIT = 10 * 60 * 1000;
const figPicURL = f => {
  if (!f?.slug) return '';
  const at = /^[0-9a-z]{7,10}$/.test(f.pic || '') ? parseInt(f.pic, 36) : 0, age = Date.now() - at;
  return `${IMG}/${f.slug}.jpg${at && (age > PIC_WAIT || age < -864e5) ? '?v=' + f.pic : ''}`;   // a day in the future = this device's clock is wrong
};
const FIGS_URL     = ROOT + '/figures.json';
const LOADOUTS_URL = ROOT + '/loadouts.json';
// v7.85: generated by sync_af411.py from the hrefs it already parses.
// { version, paths: { "<line>|<group>": "<series>/<group-slug>" } }
// Optional — a 404 just means the app falls back (see openAF411).
const AF411_PATHS_URL = ROOT + '/af411-paths.json';
const KIDS_CORE_URL = ROOT + '/kids-core.json';
// v6.03: shared loadouts (what each figure shipped with). Local override
// in motu-acc-avail beats repo default for the same figId — same merge
// model as kids-core. File is optional; 404 is fine.
const CACHE_KEY = 'motu-figs-cache';
const LOADOUTS_CACHE_KEY = 'motu-loadouts-cache'; // v6.24: persisted alongside figs cache
const AF411_PATHS_CACHE_KEY = 'motu-af411-paths-cache'; // v7.85
const KIDS_CORE_KEY = 'motu-kids-core';  // localStorage key for local Kids Core figures
const CUSTOM_FIGS_KEY = 'motu-custom-figs'; // v5.04: localStorage key for user-defined custom figures
const PACKS_KEY = 'motu-line-packs';        // v7.79: community line packs (IDB via bigGet/bigSet; hydrated at boot)
const CACHE_TTL = 24 * 60 * 60 * 1000;

const LINES = [
  {id:'origins',    name:'Origins',         yr:'2019–2026', mfr:'Mattel',  sc:'5.5"'},
  {id:'masterverse',name:'Masterverse',     yr:'2021–2026', mfr:'Mattel',  sc:'7"'},
  {id:'kids-core',  name:'Kids Core',        yr:'2026–',     mfr:'Mattel',  sc:'5.5"'},
  {id:'chronicles', name:'Chronicles',      yr:'2026',      mfr:'Mattel',  sc:'7"'},
  // v6.61: Cross-Brand & Collabs — designer collabs (Mondo, Super7-style art toys
  // when not housed under their own line), fashion/collector dolls (Barbie x MOTU,
  // Monster High crossover), Hot Wheels & die-cast (Hot Wheels Character Cars,
  // Hot Wheels Wheelos, etc.), and mini/build/games (Mega Construx, Monopoly,
  // Clue, Operation, Loyal Subjects minis, etc.). Manufacturer "Various" since
  // these span Mattel, Hasbro partnerships, Hot Wheels, Mega, USAopoly, etc.
  {id:'cross-brand',name:'Cross-Brand & Collabs', yr:'2020–', mfr:'Various', sc:'Various'},
  // v7.01: "Mattel Classics" → "Classics", "Mattel 200x" → "200x" (display names only; ids unchanged)
  {id:'classics',   name:'Classics',        yr:'2008–2016', mfr:'Mattel',  sc:'6"'},
  {id:'200x',       name:'200x',            yr:'2002–2004', mfr:'Mattel',  sc:'6"'},
  // v6.99: "Original" renamed to "Vintage" — display name only; the id stays
  // 'original' so all 1,194 figures (which reference the line by id) and the
  // scraper/AF411 mapping keep working unchanged.
  {id:'original',   name:'Vintage',         yr:'1981–1988', mfr:'Mattel',  sc:'5.5"'},
  {id:'new-adventures', name:'New Adventures', yr:'1989–1992', mfr:'Mattel', sc:'5.5"'},
  {id:'mondo',      name:'Mondo',           yr:'2018–2025', mfr:'Mondo',   sc:'1/6'},
  {id:'super7',     name:'Super7',          yr:'2016–2020', mfr:'Super7',  sc:'7"'},
  {id:'eternia-minis', name:'Eternia Minis', yr:'2013–2022', mfr:'Mattel', sc:'2"'},
  // v6.99: new flat line (no sublines).
  // v7.01: year corrected to 2026.
  {id:'mighty-masters', name:'Mighty Masters', yr:'2026', mfr:'Mattel', sc:'—'},
  // v7.01: new line.
  {id:'motu-giants', name:'MOTU Giants', yr:'2014', mfr:'Mattel', sc:'12"'},
];

const FACTIONS = ['Heroic Warriors','Evil Warriors','Evil Horde','Snake Men','Great Rebellion','Other'];
// v8.42 (collector request): where a VINTAGE copy was made. Most vintage
// MOTU figures were produced in several countries (Taiwan, Hong Kong,
// Malaysia, Mexico's Lili Ledy, Brazil's Estrela…), so it is recorded per
// copy (cp.origin), not on the catalog entry. Shown on these lines only.
const ORIGIN_LINES = new Set(['original', 'new-adventures']);
const ORIGIN_COUNTRIES = ['Taiwan','Hong Kong','Malaysia','China','Indonesia','Mexico','USA','Spain','Italy','France','Brazil','Argentina','Other'];
// v8.64: every list filter with its "off" value — the one place to add one.
// Reset, the Filter button's dot, the list cache and Back from a Stats list
// all read this.
const FILTERS = {
  filterFaction: '',
  filterLine: '',
  filterStatus: '',
  filterLoadout: '',   // v6.37: 'complete' | 'incomplete'. Only Owned figures with a loadout.
  filterHas: '',       // v8.64: HAS_FILTERS keys (data.js), comma-joined; a figure must match all
  filterOrigin: '',    // v8.64: a country, or 'none' = a copy without one
};
const CONDITIONS = ['Mint in Box','Mint on Card','Loose Complete','Loose Incomplete','Damaged','New/Sealed'];
const SEALED_CONDITIONS = new Set(['Mint in Box', 'Mint on Card', 'New/Sealed']);
// v4.87: canonical accessory list. Covers classic MOTU loadouts — the
// "Custom…" picker option lets users enter anything not listed. The list
// intentionally stays flat (no categories) to keep the picker simple on mobile.
const ACCESSORIES = [
  'Sword','Power Sword','Half Sword','Shield','Axe','Mace','Club',
  'Hammer','Staff','Spear','Trident','Bow','Crossbow','Gun/Blaster',
  'Chain','Chain & Lock','Whip','Nunchucks','Hook',
  'Cape','Harness','Armor','Helmet','Mask','Belt',
  'Backpack','Comic','Minicomic','Mini-figure',
  'Stand','Info Card','Accessory Card','Instructions','Other',
];
const STATUSES = ['owned','wishlist','ordered','for-sale'];
const STATUS_LABEL = {owned:'Owned',wishlist:'Wishlist',ordered:'Ordered','for-sale':'For Sale'};
const STATUS_COLOR = {owned:'var(--gn)',wishlist:'var(--bl)',ordered:'var(--or)','for-sale':'var(--rd)'};
const STATUS_HEX = {owned:'#34d399',wishlist:'#60a5fa',ordered:'#fb923c','for-sale':'#f87171'};

// v6.23: paper goods — accessories that don't count toward "complete."
// A figure with the full hard-goods loadout (sword/cape/etc.) but missing
// these is still considered Loose Complete. They appear in the missing-
// pills row so users can still add them, but absence doesn't block the
// ✓ Complete badge or the auto-flip to Loose Complete.
const OPTIONAL_ACCESSORIES = new Set([
  'Comic', 'Minicomic', 'Info Card', 'Accessory Card', 'Instructions',
]);

// v6.94: each entry carries fg/fg2 (its own primary/secondary text color,
// mirroring the --t1/--t2 in vault.css) so the picker renders every option
// legibly regardless of the active theme.
// v6.97: theme reshuffle. The display NAMES and palettes changed but the KEYS
// are intentionally unchanged, so saved `motu-theme` values keep working with
// no migration and the title-tap egg dispatch (keyed on S.theme==='eternia')
// still fires for the right theme:
//   • key `eternia` → now shown as "Snake Mountain" (the dark default, :root in
//     vault.css; its Orko title-tap egg is now the Snake Mountain egg). Palette
//     from snake.html.
//   • key `light`   → shown as "Eternia" until v8.82, now "She-Ra" (the light
//     theme: pearl, gold and rose).
// v8.89: community packs whose header art the app has itself (images/<lineId>-hero.webp and
// <lineId>.webp), so it shows whichever copy of the pack is installed. Art in the pack wins.
const PACK_HEADERS = new Set(['pack-golden-girl', 'pack-galaxy-warriors', 'pack-flip-or',
  'pack-legends-of-dragonore', 'pack-warriors-of-the-galaxy', 'pack-warrior-beasts', 'pack-warlord']);   // v8.91: the last four
const THEMES = {
  // v7.72: display name "Snake Mountain" -> "Grayskull" (second rename of
  // this slot; v6.97 was "Eternia" -> "Snake Mountain"). Key stays `eternia`
  // per house precedent so saved motu-theme values, the title-tap dispatch,
  // and the Orko egg all keep working untouched.
  eternia:  {name:'Grayskull',      bg:'#11131a', acc:'#a855f7', gold:'#3b82f6', fg:'#f8fafc', fg2:'#94a3b8', icons:['eternia1-icon.png']},
  skeletor: {name:'Skeletor',      bg:'#090212', acc:'#b14eff', gold:'#f2e162', fg:'#faf5ff', fg2:'#c0a8e6', icons:['skeletor-icon.png'], titles:['MOTU Collector','NYAAAH!','I Must Possess All'], sounds:[null, '/nyaaah.mp3', '/i-must-possess-all.mp3']},
  heman:    {name:'He-Man',        bg:'#140803', acc:'#cbd5e1', gold:'#ff8a1f', fg:'#fff7ed', fg2:'#d6c5b3', icons:['he-man-icon.png']},
  // v7.72: green "Grayskull" theme retired (user request — final lineup is
  // Eternia light / Grayskull dark / Skeletor / He-Man). Entry kept commented
  // for possible revival; its [data-theme="grayskull"] block in vault.css and
  // its castle egg in eggs.js are commented out alongside. Saved 'grayskull'
  // themes auto-fall-back to 'eternia' (now displayed as Grayskull) via the
  // v6.75 THEMES[t] guard on S.theme below — no separate migration needed.
  // grayskull:{name:'Grayskull',     bg:'#030d06', acc:'#a3e635', gold:'#b8e070', fg:'#f0fdf4', fg2:'#86a693', icons:['grayskull-icon.png']},
  // Light theme (v8.82: She-Ra). bg matches vault.css
  // [data-theme="light"] --bg so the picker preview and the dynamic
  // <meta name="theme-color"> stay accurate.
  light:    {name:'She-Ra',        bg:'#fdf6f4', acc:'#9b1c63', gold:'#d4a22c', fg:'#241421', fg2:'#4e3547', icons:['she-ra-icon.webp']},
};

const SUBLINES = {
  origins: [
    {key:'action',label:'Action Figures',groups:['Action Figures']},
    {key:'exclusives',label:'Exclusives',groups:['Exclusives']},
    {key:'vehicles',label:'Vehicles & Playsets',groups:['Vehicles & Playsets']},
    {key:'turtles',label:'Turtles of Grayskull',groups:['Turtles of Grayskull']},
    {key:'crossovers',label:'Crossovers',groups:['Crossovers']},
    {key:'wwe',label:'WWE',groups:['WWE']},
    {key:'movie',label:'Movie (2026)',groups:['Movie (2026)']},
    {key:'rulers',label:'Rulers of the Sun',groups:['Rulers of the Sun']},
    {key:'cartoon',label:'Cartoon Collection',groups:['Cartoon Collection']},
    {key:'powers',label:'Powers of Grayskull',groups:['Powers of Grayskull']},
    {key:'thundercats',label:'MOTU x Thundercats',groups:['MOTU x Thundercats']},
    {key:'sketchbook',label:'Sketchbook Series',groups:['Sketchbook Series']},
    {key:'vintage-card',label:'Vintage Card Back',groups:['Vintage Card Back']},   // v8.15
  ],
  masterverse: [
    {key:'revelation',label:'Revelation',groups:['Revelation','Revelation Deluxe']},
    {key:'new-eternia',label:'New Eternia',groups:['New Eternia']},
    {key:'new-etheria',label:'New Etheria',groups:['New Etheria']},
    {key:'princess-power',label:'Princess of Power',groups:['Princess of Power']},
    {key:'revolution',label:'Revolution',groups:['Revolution']},
    {key:'new-adventures',label:'New Adventures',groups:['New Adventures']},
    {key:'movie',label:'Movie (1987)',groups:['Movie']},
    {key:'cgi',label:'CGI Cartoon',groups:['CGI Cartoon']},
    {key:'40th',label:'40th Anniversary',groups:['40th Anniversary']},
    {key:'rulers',label:'Rulers of the Sun',groups:['Rulers of the Sun']},
    {key:'vintage',label:'Vintage Collection',groups:['Vintage Collection']},
  ],
  classics: [
    {key:'heroic',label:'Heroic Warriors',groups:['Heroic Warriors']},
    {key:'evil',label:'Evil Warriors',groups:['Evil Warriors']},
    {key:'horde',label:'Evil Horde',groups:['Evil Horde']},
    {key:'snake',label:'Snake Men',groups:['Snake Men']},
    {key:'rebellion',label:'Great Rebellion',groups:['Great Rebellion']},
    {key:'galactic',label:'Galactic Protectors',groups:['Galactic Protectors']},
    {key:'mutants',label:'Evil Mutants',groups:['Evil Mutants']},
    {key:'packs',label:'Packs',groups:['Packs']},
    {key:'creatures',label:'Creatures',groups:['Creatures']},
    {key:'vehicles',label:'Vehicles & Playsets',groups:['Vehicles & Playsets']},
  ],
  'kids-core': [
    {key:'action',label:'Action Figures',groups:['Action Figures']},
    {key:'movie',label:'Movie (2026)',groups:['Movie (2026)','Movie']},
    {key:'subternia',label:'Battle of Subternia',groups:['Battle of Subternia','Battle for Subternia']},   // v8.15; v8.16 renamed (old name kept so already-tagged figures still match)
  ],
  original: [
    {key:'action',label:'Action Figures',groups:['Action Figures']},
    {key:'vehicles',label:'Vehicles & Playsets',groups:['Vehicles and Playsets','Vehicles & Playsets']},
    {key:'sheera',label:'She-Ra / Princess of Power',groups:['She-Ra / Princess of Power']},
    {key:'meteorbs',label:'Meteorbs',groups:['Meteorbs']},
    {key:'commemorative',label:'Commemorative Series',groups:['Commemorative Series']},
  ],
  '200x': [
    {key:'action',label:'Action Figures',groups:['Action Figures']},
    {key:'creatures',label:'Creatures',groups:['Creatures']},
    {key:'vehicles',label:'Vehicles & Playsets',groups:['Vehicles & Playsets']},
    {key:'stactions',label:'Stactions',groups:['Stactions']},   // v8.65
    {key:'busts',label:'Busts',groups:['Busts']},   // v8.91: NECA's mini and micro busts
  ],
  // v7.83: ReAction added. Super7's 3.75" retro-Kenner MOTU line (waves 1-6,
  // 2015-2019, plus blind boxes, con exclusives and regional cards). It is a
  // Super7 product, so it belongs here rather than under cross-brand.
  // NOTE: AF411's super7 checklist has NO ReAction section, so every figure in
  // this subline is a manual-* entry. sync_af411.py never modifies existing
  // figures and only *reports* removed_ids, so they are safe — they will simply
  // be listed under `--audit` as "in figures.json but not on AF411".
  super7: [
    {key:'ultimate',label:'Ultimate',groups:['Ultimate']},
    {key:'club',label:'Club Grayskull',groups:['Club Grayskull']},
    {key:'vintage',label:'Vintage',groups:['Vintage']},
    {key:'reaction',label:'ReAction',groups:['ReAction']},
    {key:'classics',label:'Classics',groups:['Classics']},
  ],
  chronicles: [
    {key:'movie',label:'Movie',groups:['Movie']},
    {key:'action',label:'Action Figures',groups:['Action Figures']},
    {key:'vehicles',label:'Vehicles & Playsets',groups:['Vehicles & Playsets']},   // v8.15
  ],
  'new-adventures': [
    {key:'action',label:'Action Figures',groups:['Action Figures']},
    {key:'veh-playsets',label:'Vehicles & Playsets',groups:['Vehicles & Playsets']},
  ],
  'eternia-minis': [
    {key:'action',label:'Action Figures',groups:['Action Figures']},
    {key:'vehicles',label:'Vehicles & Playsets',groups:['Vehicles & Playsets']},
  ],
  'mighty-masters': [
    {key:'action',label:'Action Figures',groups:['Action Figures']},
  ],
  // v6.61: Cross-Brand & Collabs sublines.
  //  - designer:    artist/designer collabs and limited-run art toys (e.g. Mondo
  //                 one-offs not housed in the main Mondo line, KAWS-style, etc.)
  //  - dolls:       Barbie x MOTU, Monster High crossover dolls, Integrity Toys
  //  - hot-wheels:  Hot Wheels Character Cars, Hot Wheels Premium, die-cast tie-ins
  //  - minis-games: Mega Construx sets, Monopoly/Clue/Operation MOTU editions,
  //                 Loyal Subjects minis, blind-bag minis, board games
  'cross-brand': [
    {key:'designer',label:'Designer & Artist Collaborations',groups:['Designer & Artist Collaborations']},
    {key:'dolls',label:'Fashion & Collector Dolls',groups:['Fashion & Collector Dolls']},
    {key:'hot-wheels',label:'Hot Wheels & Die-Cast',groups:['Hot Wheels & Die-Cast']},
    {key:'loyal-subjects',label:'Loyal Subjects',groups:['Loyal Subjects']},
    // v7.83: Fisher-Price Little People Collector MOTU sets. One entry per SET
    // (they were never sold as singles) — same shape as the Hot Wheels
    // "5-pack Character Vehicles" row.
    {key:'little-people',label:'Little People',groups:['Little People']},
  ],
};

const SERIES_MAP = {
  'Origins':'origins','Masterverse':'masterverse',
  // Legacy names kept for backup/import compatibility; new display names also mapped.
  'Mattel Classics':'classics','Classics':'classics',
  'Mattel 200x':'200x','200x':'200x',
  'Eternia Minis':'eternia-minis','Mondo':'mondo',
  'Super7':'super7','The New Adventures of He-Man':'new-adventures','Original':'original',
  'Kids Core':'kids-core','Chronicles':'chronicles',
  // v6.99: 'Original' line renamed to 'Vintage' (id unchanged). Keep 'Original'
  // so older backups/imports still resolve; add 'Vintage' and the new lines.
  'Vintage':'original','Mighty Masters':'mighty-masters',
  // v7.01: new line.
  'MOTU Giants':'motu-giants',
  // v6.61: cross-brand accepts a couple of common spellings from imports.
  'Cross-Brand & Collabs':'cross-brand','Cross-Brand':'cross-brand',
};
const COND_MAP = {'Boxed':'Mint in Box','Loose':'Loose Complete','Incomplete':'Loose Incomplete','Damaged':'Damaged','':''};
const GROUP_MAP = {
  'Origins Action Figures':'Action Figures','Origins Deluxe':'Action Figures',
  'Origins Exclusives':'Exclusives','Origins Beasts, Vehicles and Playsets':'Vehicles & Playsets',
  'Turtles of Grayskull':'Turtles of Grayskull','Stranger Things Crossover':'Crossovers',
  'Thundercats Crossover':'Crossovers','Transformers Collaboration':'Crossovers',
  'Revelation Action Figures':'Revelation','Revelation Deluxe Figures':'Revelation Deluxe',
  'Eternia Action Figures':'Action Figures','Eternia Vehicles and Playsets':'Vehicles & Playsets',
  'Original Action Figures':'Action Figures','Original Vehicles and Playsets':'Vehicles & Playsets',
};

const ln = id => LINES.find(l => l.id === id)?.name || id;
const normalize = s => (s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const esc = s => String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
// v6.26: JS-string-literal-safe interpolation for inline event handlers.
// `esc()` alone is unsafe inside `onclick="fn('${esc(x)}')"` because the HTML
// parser decodes `&#39;` back to `'` *before* the JS engine sees the string,
// letting a value like `evil');alert(1);//` break out. `jsArg()` JSON-encodes
// (which produces a valid JS string literal with embedded quotes) and then
// HTML-escapes the result so it survives the attribute layer too. Use as:
//   `<button onclick="openStatusMenu(${jsArg(figId)})">…</button>`
// Note: NO surrounding quotes — JSON.stringify already adds them.
const jsArg = s => esc(JSON.stringify(s == null ? '' : String(s)));
// A typed price as a number. v8.95 FIX: where the keypad has a comma for the cents,
// "45,50" is 45.50 (it was 4550); "1,250" is still 1250.
const priceNum = v => parseFloat(String(v).replace(/,(\d{1,2})\s*$/, '.$1').replace(/[$,\s]/g, ''));
const isSelecting = () => !!S.selectMode;
// v4.86: structuredClone is ~3× faster than JSON.parse(JSON.stringify(...)) for
// the small undo snapshots we take on every status tap. Fallback retained for
// older Safari/Android WebView that predate structuredClone.
const _clone = (typeof structuredClone === 'function')
  ? (v => structuredClone(v))
  : (v => JSON.parse(JSON.stringify(v)));

// § STORAGE ── localStorage wrapper (store.get/set) ───────────────
// v6.30: storage failure is now persistent. Safari private mode in
// particular returns 0 quota and rejects every write. The previous
// version showed exactly one toast on first failure, then silently
// dropped subsequent writes — leaving a user with the impression that
// their collection was being saved when it wasn't. Now we expose
// `storageBroken` so render.js can show a persistent banner that the
// user has to deliberately dismiss; once shown, every save attempt
// re-checks (in case quota was freed up).
let _quotaWarned = false;
let _storageBroken = false;
const _storageListeners = new Set();
function _notifyStorageChange() {
  for (const fn of _storageListeners) {
    try { fn(_storageBroken); } catch {}
  }
}
// v7.74: normalized read for the pull-to-refresh flag. The v5.00 toggle
// wrote the STRINGS 'true'/'false' — and JSON-parsed 'false' is a truthy
// non-empty string, so every read site (`if (store.get(...))`,
// `!!store.get(...)`) saw "on" forever and the toggle could never turn it
// off (user report: "turned pull to refresh on and now i can't turn it
// off"). The toggle now writes real booleans; this helper reads both the
// new booleans and the legacy strings correctly, self-healing stuck
// devices without a migration pass. Defined as a function *declaration
// hoisting isn't needed* — placed right after `store` below.
// v8.24 (review #46): a value that can't be PARSED is not "empty". Callers
// turn null into [] / {}, so the next save used to replace an unreadable —
// but possibly recoverable — sold log, edit list or photo map with an empty
// one. Now the raw text is copied to '<key>.corrupt' (kept, and included in
// backups), and writes to that key are refused until the user says to start
// it fresh (app.js asks after boot: store.corruptKeys / store.ackCorrupt).
const _corrupt = new Set();
const _corruptListeners = new Set();
function _quarantine(k, raw) {
  if (_corrupt.has(k)) return;
  _corrupt.add(k);
  try { if (localStorage.getItem(k + '.corrupt') == null) localStorage.setItem(k + '.corrupt', raw); } catch {}
  for (const fn of _corruptListeners) { try { fn(k); } catch {} }
}
const store = {
  get: k => {
    let v;
    try { v = localStorage.getItem(k); } catch { return null; }
    if (!v) return null;
    try { return JSON.parse(v); } catch { _quarantine(k, v); return null; }
  },
  set: (k, v) => {
    if (_corrupt.has(k)) return false;   // v8.24: never overwrite an unreadable value unasked
    try {
      localStorage.setItem(k, JSON.stringify(v));
      // Recovery path: a previously-broken store starts working again
      // (e.g. user freed up quota in another tab, exited private mode).
      if (_storageBroken) {
        _storageBroken = false;
        _notifyStorageChange();
      }
      return true;
    }
    catch(e) {
      const quota = e && (e.name === 'QuotaExceededError' || e.code === 22 || /quota/i.test(e.message||''));
      if (!_storageBroken) {
        _storageBroken = true;
        _notifyStorageChange();
      }
      if (quota && !_quotaWarned) {
        _quotaWarned = true;
        // v7.51: explicit window.toast — state.js is the leaf module and
        // cannot import render.js; the bare `toast` resolved only via the
        // Object.assign(window,…) side effect in app.js. Optional-chained:
        // before app.js runs (or if it never does), this quietly no-ops,
        // which is exactly what the old try/catch was hedging against.
        try { window.toast?.('✗ Storage full — changes may not persist', { duration: 8000 }); } catch {}
      }
      return false;
    }
  },
  isBroken: () => _storageBroken,
  corruptKeys: () => [..._corrupt],
  ackCorrupt: k => { _corrupt.delete(k); },
  onCorrupt: fn => { _corruptListeners.add(fn); return () => _corruptListeners.delete(fn); },
  // Subscribe to storageBroken transitions. Used by render.js to add/remove
  // the persistent storage banner without needing a full re-render.
  onChange: (fn) => { _storageListeners.add(fn); return () => _storageListeners.delete(fn); },
};

// v7.89: ptrEnabled() removed along with pull-to-refresh itself (owner
// request). The stored 'motu-ptr-enabled' key is left in place and simply
// never read — harmless, and deleting user storage to tidy up isn't worth it.
// v8.06: also dropped from SETTINGS_KEYS, so settings backups stop carrying it.

// § STATE ── Global S object, DEFAULT_TITLE ────────────────────────
// The line order you saved. v8.94 FIX: a pack's line keeps its place. Packs join
// LINES later (data.js applyPacks), so their ids were thrown out here as lines that
// no longer exist, and the pack went back to the bottom at every start.
function savedLineOrder() {
  const stored = store.get('motu-line-order'), allIds = LINES.map(l => l.id);
  if (!Array.isArray(stored)) return allIds;
  const known = new Set(stored);
  return [...stored.filter(id => allIds.includes(id) || String(id).startsWith('pack-')), ...allIds.filter(id => !known.has(id))];
}
const S = {
  figs: [],
  coll: {},
  customPhotos: {},
  imgErrors: {},
  tab: 'lines',       // lines | all | collection
  activeLine: null,
  activeSubline: null,
  screen: 'main',     // main | figure
  activeFig: null,
  search: '',
  ...FILTERS,
  // v6.37: Filter sheet keeps the long Line list collapsed by default,
  // expanded inline by tapping the section header. UI-only state, not
  // persisted — defaults to collapsed each session.
  _filterLineExpanded: false,
  // v6.33: 'all' (name + line name + group/subline) | 'name' (name only).
  // Setting persists via 'motu-search-scope'. Default 'all' preserves the
  // existing behavior where "she-ra" pulls everything in the She-Ra
  // subline; users who want strictly figure-name matches set this to 'name'.
  searchScope: store.get('motu-search-scope') || 'all',
  sortBy: store.get('motu-sort') || 'year',
  viewMode: (v => (v === 'grid' || v === 'list') ? v : 'list')(store.get('motu-view')),  // list | grid — v6.72: sanitized (short-lived 'text' mode removed)
  theme: (t => THEMES[t] ? t : 'eternia')(store.get('motu-theme')),  // v6.75: fall back if saved theme was removed (e.g. snake)
  // v6.62: merge any line ids from LINES that are missing from the stored
  // order. Previously, when a new line was added (e.g. cross-brand in v6.61),
  // users with an existing stored lineOrder array got the new line appended
  // by the render fallback but it wasn't actually IN lineOrder, so the
  // up/down arrows in Manage Collection couldn't move it. New ids are pushed
  // to the end so existing user ordering is preserved.
  lineOrder: savedLineOrder(),
  hiddenItems: store.get('motu-hidden') || [],
  sheet: null,
  loaded: false,
  fetchError: false,
  isOffline: typeof navigator !== 'undefined' && navigator.onLine === false,
  // v6.30: per-session dismiss for the storage-unavailable banner. Not
  // persisted because the storage that would persist it is the same one
  // we're warning about — and we want users to see the warning each new
  // session if their environment still doesn't support storage.
  storageDismissed: false,
  syncStatus: 'idle',
  syncTs: null,
  editingOrder: false,
  savedScroll: 0,
  searchBarHidden: false,
  barsHidden: false,
  titleIdx: 0,
  newFigIds: new Set(),     // IDs added since last sync
  openVars: new Set(),      // v8.68: figures whose variants are opened out in the lists
  _recentChanges: [],       // Last changed figure IDs (most recent first)
  _justNavigated: false,
  _hiddenKey: null,         // cached join of hiddenItems for figIsHidden
  _collVersion: 0,          // v4.86: bumped on every saveColl, used by _derived._makeKey
  photoViewer: null,        // {figId, photos[], idx} when full-screen viewer open
  confirmClear: false,      // pending clear confirmation in select actionbar
  iconBubble: false,        // v8.82: Orko put the header icon in a bubble (until restart or a theme change)
  onboarded: !!store.get('motu-onboarded'),
  selected: new Set(),      // selected figure IDs
  defaultPhoto: {},         // { figId: n } — which photo is the list/grid thumbnail (-1 = stock)
  _af411Paths: {},          // v7.85: generated AF411 deep-link paths, {"<line>|<group>": "<series>/<group-slug>"}. See openAF411.
  _repoLoadouts: {},        // v6.03: shared loadouts.json from repo. {[figId]: ['Power Sword', ...]}. Local override (motu-acc-avail) beats this.
  _repoCustomAccessories: [], // v6.33: master list of admin-added accessory names from loadouts.json schema v2. Merged into picker offer below the canonical ACCESSORIES list.
  _repoCustomSublines: {},  // v6.40: custom subline definitions from loadouts.json. Injected into SUBLINES at runtime.
  _lastDetailFigId: null,   // v6.40: fig id last viewed in detail — used to scroll list back to it on exit.
  _sublineOrder: {},        // v6.43: {[lineId]: [key, ...]} — persisted display order for sublines per line.
  // v7.12: per-device subline order, set via drag-and-drop in the app itself
  // (Lines tab → drill into a line → Reorder). Same shape as _sublineOrder
  // ({[lineId]: [key,...]}) so it's a drop-in fit if this is ever promoted
  // to the canonical/shared loadouts.json order later — but for now it's
  // local-only (localStorage key 'motu-subline-order') and, where set,
  // takes precedence over the admin/canonical order from loadouts.json.
  // See getOrderedSublines() in data.js for the precedence.
  _localSublineOrder: (store.get('motu-subline-order') || {}),
};

const DEFAULT_TITLE = 'MOTU Collector';

function getThemeTitles() {
  return THEMES[S.theme]?.titles || [DEFAULT_TITLE];
}
// v7.34: delegate-handlers.js's 'title-cycle' action (fires for any theme
// with multiple titles — currently just skeletor, 3 titles) calls
// window.getThemeTitles?.() — that module system has no imports at all by
// design, window-only. This was only ever an ES module export, never
// actually assigned to window, so the call silently resolved to undefined
// and the handler returned immediately without doing anything. This is
// the real cause of "tapping the title does nothing" for the skeletor
// theme specifically — it always takes this code path since it has 3
// titles, not the single-title-per-theme branches the other themes use.
window.getThemeTitles = getThemeTitles;

// ── Exports ─────────────────────────────────────────────────
export {
  ICO, icon, DISCORD_URL, PACK_HEADERS, ROOT, IMG, figPicURL, FIGS_URL, KIDS_CORE_URL, LOADOUTS_URL, AF411_PATHS_URL, CACHE_KEY, LOADOUTS_CACHE_KEY, AF411_PATHS_CACHE_KEY, KIDS_CORE_KEY, CUSTOM_FIGS_KEY, PACKS_KEY, CACHE_TTL, LINES, FACTIONS, CONDITIONS, SEALED_CONDITIONS, FILTERS, ORIGIN_LINES, ORIGIN_COUNTRIES, ACCESSORIES, OPTIONAL_ACCESSORIES, STATUSES, STATUS_LABEL, STATUS_COLOR, STATUS_HEX, THEMES, SUBLINES, SERIES_MAP, COND_MAP, GROUP_MAP, ln, normalize, esc, jsArg, isSelecting, priceNum, _clone, store, S, savedLineOrder, DEFAULT_TITLE, getThemeTitles
};
