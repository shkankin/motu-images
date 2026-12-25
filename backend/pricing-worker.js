// ════════════════════════════════════════════════════════════════════
// MOTU Vault — pricing-worker.js (Cloudflare Workers) — v6.119
// ────────────────────────────────────────────────────────────────────
// Reference backend for the client-side pricing.js. Deploy to Cloudflare
// Workers (free tier covers a multi-thousand-figure catalog comfortably).
//
// Routes:
//   GET  /pricing/<figId>         → JSON in the shape pricing.js expects
//   POST /pricing/bulk            → batch lookups (1–50 figIds)
//   GET  /health                  → status + active provider chain
//   POST /admin/community/<figId> → write community-curated price (admin auth)
//   GET  /family/<id>             → a shared wishlist (v6.119)
//   POST /family/<id>             → the app sends or removes it (app key + its own key)
//   POST /family/<id>/got         → someone with the link marks a figure bought
//
// Providers (configured via env.PROVIDER_CHAIN — comma-separated list, tried
// in order until one returns a positive result):
//   "community"    — KV-backed crowdsource/curate. Zero API cost. Authoritative.
//   "ebay-sold"    — eBay Marketplace Insights API (true sold prices).
//                    Requires partner approval; throws until enabled.
//   "ebay-active"  — eBay Browse API. ASKING prices, not sold. Flagged so
//                    the UI can warn the user.
//   "apify-sold"   — v6.105: real eBay SOLD prices (last 90 days) through an
//                    Apify scraper. v6.108: a paid lookup starts ONLY when a
//                    request asks for it with ?sold=1 (the app's "Check sold"
//                    button); every other lookup just reads saved sold results.
//                    Was: any single-figure lookup could start one.
//                    Apify scraper (default caffein.dev~ebay-sold-listings).
//                    Unofficial and paid per result, so it is cost-guarded:
//                    runs are started in the background and picked up on a
//                    later lookup, results are kept SOLD_CACHE_DAYS (30), bulk
//                    lookups never start runs, and APIFY_DAILY_RUNS caps spend.
//   "stub"         — deterministic mock data for dev.
//
// v6.119 — THE FAMILY LINK (app v9.01). The app sends the wishlist here and
// family.html shows it, always current. fam:<id> = { kh, at, items }; the id is
// 128 random bits and is the only way in. Writing needs APP_KEY and the key the
// app made with the link (kept hashed as kh). A figure someone marked as bought is
// its own small entry, famc:<id>:<figId>, so two people marking at once can't undo
// each other; it goes when the figure leaves the wishlist, or after 180 days.
//
// v6.118 — NECA'S STACTIONS AND BUSTS. They were searched as "motu 200x neca <name>"
// and a listing had to say "200x", which few NECA sellers write (eBay has 267
// listings for the Hordak one, 15 with "200x"). Now "motu neca <name>", and the
// listing has to say NECA, so the Mattel figure of the same name stays out.
// Also: starting a sold lookup dropped the cached answer under a key that no
// longer exists (since the line became part of it), so the sold prices only
// appeared once that answer ran out.
//
// v6.117 — SEARCHES BY THE FIGURE'S NAME. The search and the name check went by
// the catalog id, and 203 of the 1,378 ids hold words the figure's name doesn't:
// ids of figures added by hand end in a random code ("manual-man-at-arms-mw1iy0kt"),
// so no listing could match. The app (v8.66+) sends the name as ?n= (bulk:
// body.n) and watched figures remember it; without a name, "manual-" and the
// code are cut off the id. "Merman" and "Mer-Man", "Blaster Hawk" and
// "Blasterhawk" count as the same words now.
//
// v6.116 — SIMPLER SEARCHES (owner). "motu <line> <subline> <figure>" instead
// of "<figure> Masters of the Universe <line>" (eBay treats the two brand names
// as one: both gave 252 results for 200X Stratos). Each lookup now asks three
// ways — plain, on card "(moc,carded,sealed,mib)" and "loose" — and merges the
// answers. On eBay's site, of the first 60 results for Origins Skeletor, the old
// search gave 13 usable on-card and 2 loose listings; the on-card one gives 49
// and the loose one 13. The app sends the subline as ?g= (bulk: body.g); if the
// subline leaves few results the search is repeated without it. A listing must
// name the figure on every line now (was vintage only). A bulk request makes at
// most 14 live lookups (was 20): three searches each, Free plan 50 subrequests.
//
// v6.115 — ACCESSORIES ALONE DON'T COUNT. A listing whose title names an
// accessory (shield, comb, armor, whip, staff, sword, helmet, cape, belt,
// bow, net, mask, comic, cardback, replacement part…) but no sign of the
// figure itself (figure, doll, complete, with / w / w/, no / without, MOC,
// MIB, carded, sealed, AFA; "new" on modern lines) is left out. The
// figure's own name words don't count as accessories (Battle Armor He-Man).
// Measured on real eBay results for nine vintage figures: 26 counted
// listings removed — shields, combs, armor, whips, a saddle, a cardback,
// belts, a Bow figure — and one real figure ("Beast Man … MOTU Armor Whip",
// no figure word). Mermista loose $30.60 from 11 → $39.99 from her 5
// actual figures; bigger samples move a few dollars up. Origins: none.
//
// v6.114 — WHICH LISTINGS COUNT (app v8.53). Measured on real eBay results
// for six vintage figures before building: vintage LOOSE prices — the ones
// the app uses for vintage — rested on 0–4 listings (Catra 2, He-Man 1,
// Skeletor 1, Netossa and Mermista none) and some were other figures.
//   • Vintage: a listing must name the figure (as sold prices already did) —
//     "1984 Princess of Power She-Ra … Loose" counted toward Catra.
//   • Vintage: eBay's condition "Pre-owned"/"Used" counts as loose when the
//     title doesn't say. "Brand New" does NOT count as sealed for vintage:
//     it brought in 2024 Vintage Collection reissues, Funko, party plates,
//     erasers. After: Catra loose 71 listings, Netossa 8, Mermista 11,
//     Beast Man 84, Skeletor 40 — spot-checked, nearly all the right figure.
//   • Every line: the app sends the figure's variants (?x= / bulk "x": the
//     extra words of catalog figures whose name contains this one —
//     "scratchin sound|shower power|storm" for Catra); a title with all the
//     words of one is left out. Skeletor's sealed price was mostly Battle
//     Armor Skeletor.
//   • Every line but cross-brand: merchandise words (kite, eraser, crayons,
//     wallet, flashlight, lunch box, puzzle, costume, VHS, Funko, tote…)
//     reject a listing. Vintage also rejects "Vintage Collection".
//   • Known limit: "He-Man" is in most MOTU titles, so his own listings
//     still include other figures; no worse than before.
//
// v6.113 — WHICH LISTINGS (app v8.52; owner: a vintage Netossa price alert
// said $53 and the listing couldn't be found):
//   • Asking answers carry the listings they were worked out from:
//     asking.listings = [{ t: title, p: price, b: 'sealed'|'loose', u: link }],
//     cheapest first (up to 12), and asking.q = the eBay search used. The app
//     lists them under "See listings". Titles and prices only — what eBay's
//     search already shows anyone.
//   • Vintage ('original'): titles naming a modern line (Classics, MOTUC,
//     Origins, Masterverse, Super7, Matty…) are rejected even when they also
//     say "vintage", "1980s" or "Filmation". The $53 was a sealed Classics
//     Netossa titled "…NETOSSA Filmation Princess of Power MOTU SEALED".
//     Other lines keep the old order (their line word wins), on purpose.
//
// v6.112 — HARDENING (hostile review #6, #22, #23, #31, #37):
//   • With APP_KEY set, a request WITHOUT the key is answered from the cache
//     only — it can no longer trigger live eBay calls or KV writes (cycling
//     random ids used to burn the eBay quota and the free plan's 1,000 KV
//     writes/day). ?debug=1 needs the key too.
//   • Without APP_KEY, live lookups (cache misses) are rate-limited per IP.
//   • The cache key includes the line: results depend on ?line= (search terms
//     and filters), and whoever asked first used to set the answer for
//     everyone for 24 h. "No data" answers are cached for an hour, errors for
//     5 minutes, so repeating a bad id no longer calls eBay every time.
//   • Concurrent lookups share ONE eBay token request; a bulk request makes at
//     most BULK_LIVE_MAX live lookups and returns the rest as pending.
//   • Watch list: one small KV key per figure (trk:i:<id>) instead of one
//     shared index the hourly run rewrote from a stale copy (figures added
//     during a run were lost). The run's own bookkeeping rides on the
//     trk:<id> record it already writes. The old trk:index migrates once.
//   • Two-character products ("Skeletor and Panthor") no longer reject their
//     own listings as bundles.
//   • /health without the key says only ok/keyOk; error notes no longer echo
//     internal messages.
//
// v6.111 — APP KEY (v8.17 audit D1/D2):
//   The read endpoints had no authentication, so anyone who learned the worker
//   URL could start a paid sold lookup (?sold=1), force live eBay calls
//   (?fresh=1) or push figures onto the watch list. With the APP_KEY secret
//   set, those three things need "Authorization: Bearer <APP_KEY>" — the app
//   already sends that header with the key from its Pricing Backend sheet.
//   A plain cached lookup still works without the key. With APP_KEY NOT set
//   the worker behaves exactly as v6.110 did; /health reports appKey true/false
//   so setup can be checked from a browser.
//   Bulk lookups no longer return upstream error text (logged instead), the
//   same as single lookups since v6.109.
//
// v6.110 — WATCHED SALES (AF411-style sold history, free):
//   Every figure the app looks up is added to a watch list (v6.112: one
//   trk:i:<id> key per figure; was trk:index), newest 150. A scheduled run (Cron Trigger, hourly) searches eBay for each
//   watched figure's auctions and Buy It Now listings and remembers them
//   (trk:<id>). Once an auction's end time passes, or a Buy It Now listing
//   drops out of the results, the run asks eBay's Trading API GetItem — the
//   one official call that still reads ENDED listings — whether it sold and
//   for how much. Sales are kept 120 days. Needs the EBAY_AUTH_TOKEN secret
//   (an Auth'n'Auth user token from developer.ebay.com); without it listings
//   are watched but no sales are recorded.
//   Every /pricing response now also carries:
//     asking: { sealed, loose }  — current Buy It Now listings
//     sold:   { sealed, loose, sales[], watching, since, apifyAsof }
//             — watched sales and Apify sold results merged (duplicates
//               dropped), last 90 days. Top-level fields are unchanged.
//   Budgets per run (free plan safe): 4 searches, 15 GetItem calls, ~10 KV
//   writes. /health reports the last run.
//
// Sold prices via Apify: PROVIDER_CHAIN = "apify-sold,ebay-active"
// plus the APIFY_TOKEN secret. Until a sold run finishes, that figure falls
// back to ebay-active with a note saying sold prices are on the way.
//
// Default chain: "community,ebay-active". Community fills authoritative
// data when present; eBay active is the honest fallback. Once Marketplace
// Insights is approved, change to "community,ebay-sold,ebay-active".
//
// Cache: positive provider responses cached in KV for CACHE_TTL_SECONDS
// (default 24h). Negative results are NOT cached.
//
// Bindings (see wrangler.toml):
//   KV: PRICING_CACHE, COMMUNITY_PRICES, (optional) QUERY_MAP
//   vars: PROVIDER_CHAIN (or legacy PROVIDER), ALLOWED_ORIGINS, MIN_SAMPLES
//   secrets: EBAY_APP_ID, EBAY_CERT_ID, ADMIN_TOKEN, (optional) APIFY_TOKEN,
//     (recommended, v6.111) APP_KEY — any long random string; the same value goes
//       in the app's Pricing Backend sheet. Guards sold/fresh lookups and the watch list.
//     (optional, v6.110) EBAY_AUTH_TOKEN — Trading API user token for watched sales
//   trigger (v6.110): Cron Trigger "17 * * * *" runs the watched-sales tracker
//   apify vars (optional): APIFY_SOLD_ACTOR, APIFY_SOLD_COUNT (25),
//     APIFY_SOLD_DAYS (90), APIFY_DAILY_RUNS (15), SOLD_CACHE_DAYS (30)
// ════════════════════════════════════════════════════════════════════

const CACHE_TTL_SECONDS = 24 * 60 * 60;
const MIN_SAMPLES_DEFAULT = 1;          // v6.56: keep low-sample data, flag confidence
const DEFAULT_CHAIN = 'community,ebay-active';
const BULK_MAX = 50;
const LISTINGS_MAX = 12;                // v6.113: asking listings sent back per figure (cheapest first)
const BULK_LIVE_MAX = 14;               // v6.112 (#22): live provider lookups per bulk request (Free plan: 50 subrequests; v6.116: 3 searches each)
const NEG_TTL_SECONDS = 60 * 60;        // v6.112 (#6): "no data" answers
const ERR_TTL_SECONDS = 5 * 60;         // v6.112 (#6): provider errors
const MISS_RATE_LIMIT = 60;             // v6.112 (#6): live lookups per IP per window, when APP_KEY is not set
const MISS_RATE_WINDOW = 60 * 60;
// v6.112 (#6): the answer depends on ?line=, so the line is part of the key.
const cacheKey = (figId, line) => line ? `${figId}|${line}` : figId;

// v6.103 (M-3): per-IP rate limit on cache-bypass paths (?fresh=1 / bulk fresh:true).
// Standard (cached) lookups are NOT rate-limited — they're cheap KV reads.
// Only the cache-bypass paths that fan out to live eBay API calls are throttled.
// Backed by PRICING_CACHE KV with a 60-second TTL counter per IP.
// Limit: 10 fresh requests per IP per 60 seconds — generous for legitimate
// use (tapping Refresh on a dozen figures) but stops a ?fresh=1 loop.
const FRESH_RATE_LIMIT  = 10;   // max fresh calls per window
const FRESH_RATE_WINDOW = 60;   // seconds

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    if (url.pathname === '/health') {
      // v6.110: watched-sales status, so setup can be checked from a browser.
      // v6.111: appKey = the check is on; keyOk = the key sent with THIS request
      // matches (null when the check is off), so "Save & test" can tell.
      const keyOk = env.APP_KEY ? await hasAppKey(request, env) : null;
      // v6.112 (#37): configuration is shown only to the key holder.
      if (keyOk === false) return json({ status: 'ok', appKey: true, keyOk }, 200, cors);
      const last = await env.PRICING_CACHE.get('trk:lastrun', { type: 'json' }).catch(() => null);
      return json({ status: 'ok', chain: getChain(env), appKey: !!env.APP_KEY, keyOk, watchedSales: {
        resolving: !!env.EBAY_AUTH_TOKEN, lastRun: last?.at || null, lastResult: last?.stats || null,
      } }, 200, cors);
    }

    // POST /pricing/bulk  body: { figIds: [...], meta?: {line, wave, year} }
    if (url.pathname === '/pricing/bulk' && request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json({ error: 'invalid json' }, 400, cors); }
      const ids = Array.isArray(body?.figIds) ? body.figIds : [];
      if (ids.length === 0 || ids.length > BULK_MAX) {
        return json({ error: `provide 1–${BULK_MAX} figIds` }, 400, cors);
      }
      const invalid = ids.filter(id => !isValidFigId(id));
      if (invalid.length) return json({ error: 'invalid figIds', invalid }, 400, cors);
      const rawMeta = (body.meta && typeof body.meta === 'object') ? body.meta : {};
      const meta = { line: cleanLine(rawMeta.line), wave: rawMeta.wave, year: rawMeta.year };
      // v6.114: per-figure variants — body.x = { figId: "scratchin sound|storm" }.
      const xs = (body.x && typeof body.x === 'object' && !Array.isArray(body.x)) ? body.x : {};
      const gs = (body.g && typeof body.g === 'object' && !Array.isArray(body.g)) ? body.g : {};
      const ns = (body.n && typeof body.n === 'object' && !Array.isArray(body.n)) ? body.n : {};
      const metaFor = id => {
        const x = Object.prototype.hasOwnProperty.call(xs, id) ? parseVariants(xs[id]) : undefined;
        const g = Object.prototype.hasOwnProperty.call(gs, id) ? cleanSub(gs[id]) : undefined;   // v6.116
        const n = Object.prototype.hasOwnProperty.call(ns, id) ? cleanName(ns[id]) : undefined;   // v6.117
        return x || g || n ? { ...meta, ...(x ? { x } : {}), ...(g ? { g } : {}), ...(n ? { n } : {}) } : meta;
      };
      const fresh = body.fresh === true;
      const keyed = await hasAppKey(request, env);
      // v6.112: live lookups are shared out — at most BULK_LIVE_MAX per request;
      // without the key (APP_KEY set) none at all, cache only.
      const live = { left: (env.APP_KEY && !keyed) ? 0 : BULK_LIVE_MAX };
      // v6.103 (M-3): rate-limit bulk fresh calls — each bulk-fresh fans out to
      // up to 50 live eBay API calls. Count the whole batch as one rate-limit hit.
      if (fresh) {
        if (!keyed) return json({ error: 'key_required' }, 401, cors);   // v6.111
        const limited = await checkFreshRateLimit(request, env, ctx);
        if (limited) return json({ error: 'rate_limited', retryAfter: FRESH_RATE_WINDOW }, 429, cors);
      }
      const results = await Promise.all(
        // v6.105: bulk never starts paid sold runs (noStart) — it only reads
        // sold results that single-figure lookups already paid for.
        ids.map(id => getPricing(id, env, ctx, metaFor(id), { fresh, noStart: true, live, request, keyed, bulk: true })
          .then(d => addMarketDetail(id, d, env, ctx, metaFor(id), { bulk: true }))   // v6.110
          .catch(e => {
          // v6.111: log the upstream text, don't hand it to the caller.
          console.log('bulk pricing error', id, String(e?.stack || e));
          return { figId: id, sealed: null, loose: null, source: 'error',
                   error: 'upstream', asof: new Date().toISOString() };
        }))
      );
      return json({ results }, 200, cors);
    }

    // GET /pricing/<figId>
    const m = url.pathname.match(/^\/pricing\/([^\/]+)$/);
    if (m && request.method === 'GET') {
      const figId = decodeURIComponent(m[1]);
      if (!isValidFigId(figId)) return json({ error: 'invalid figId' }, 400, cors);
      const meta = {
        line: cleanLine(url.searchParams.get('line')),
        wave: url.searchParams.get('wave') || undefined,
        year: url.searchParams.get('year') || undefined,
        x: parseVariants(url.searchParams.get('x')),   // v6.114
        g: cleanSub(url.searchParams.get('g')),   // v6.116
        n: cleanName(url.searchParams.get('n')),   // v6.117
      };
      // v6.59: ?fresh=1 bypasses the worker KV cache so the in-app refresh
      // button can re-query eBay through the new filters without manual KV deletes.
      // v6.108: ?sold=1 = the user asked for sold prices. It also skips the 24h
      // cache (that holds the asking answer) and counts toward the rate limit.
      const wantSold = url.searchParams.get('sold') === '1';
      const fresh = url.searchParams.get('fresh') === '1' || wantSold;
      // v6.111: with APP_KEY set, sold/fresh lookups and watch-list adds are the owner's only.
      const keyed = await hasAppKey(request, env);
      if (fresh && !keyed) return json({ error: 'key_required' }, 401, cors);
      // v6.103 (M-3): rate-limit fresh single-figure calls.
      if (fresh) {
        const limited = await checkFreshRateLimit(request, env, ctx);
        if (limited) return json({ error: 'rate_limited', retryAfter: FRESH_RATE_WINDOW }, 429, cors);
      }
      // v6.60: ?debug=1 returns up to 8 sample rejected titles per bucket so
      // we can see exactly what the filters caught.
      // v6.112 (#6): only for the key holder.
      if (url.searchParams.get('debug') === '1' && keyed) meta._debug = true;
      try {
        // v6.112 (#6): with APP_KEY set, no key = cached answers only.
        const live = { left: (env.APP_KEY && !keyed) ? 0 : 1 };
        const data = await getPricing(figId, env, ctx, meta, { fresh, wantSold, noStart: !wantSold, live, request, keyed });
        // v6.110: a figure you look at gets watched for sales from now on.
        if (!meta._debug && keyed) ctx.waitUntil(trackFigure(figId, meta, env).catch(e => console.log('track add failed', String(e))));
        // v6.112: the extra asking-price lookup obeys the same rules — none
        // without the key or after a rate-limit, and counted when APP_KEY is unset.
        const noAsk = !!(env.APP_KEY && !keyed) || !!data?.rateLimited;
        return json(await addMarketDetail(figId, data, env, ctx, meta, { bulk: noAsk, request: env.APP_KEY ? null : request }), 200, cors);
      } catch (e) {
        console.log('pricing error', figId, String(e?.stack || e));
        return json({ error: 'upstream' }, 502, cors);
      }
    }

    // POST /admin/community/<figId>  body: {sealed?, loose?, note?}
    const am = url.pathname.match(/^\/admin\/community\/([^\/]+)$/);
    if (am && request.method === 'POST') {
      if (!(await authorizeAdmin(request, env))) return json({ error: 'unauthorized' }, 401, cors);
      const figId = decodeURIComponent(am[1]);
      if (!isValidFigId(figId)) return json({ error: 'invalid figId' }, 400, cors);
      let body;
      try { body = await request.json(); } catch { return json({ error: 'invalid json' }, 400, cors); }
      const cleaned = cleanCommunityEntry(body);
      if (!cleaned.sealed && !cleaned.loose) return json({ error: 'no buckets' }, 400, cors);
      cleaned.updatedAt = new Date().toISOString();
      await env.COMMUNITY_PRICES.put(figId, JSON.stringify(cleaned));
      await env.PRICING_CACHE.delete(figId);   // bust cache so next read sees fresh (v6.112: line-less key; line-keyed answers expire within 24 h)
      return json({ ok: true, figId }, 200, cors);
    }

    // v6.119: the family link.
    const fm = url.pathname.match(/^\/family\/([A-Za-z0-9_-]{20,40})(\/got)?$/);
    if (fm) {
      try { return await familyRoute(request, env, { ...cors, 'Cache-Control': 'no-store' }, fm[1], !!fm[2]); }
      catch (e) { console.log('family error', String(e?.stack || e)); return json({ error: 'upstream' }, 502, cors); }
    }

    return json({ error: 'not found' }, 404, cors);
  },

  // v6.110: Cron Trigger → watched-sales tracker.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runTracker(env, Number(event?.scheduledTime) || Date.now()).catch(e => console.log('tracker failed', String(e?.stack || e))));
  },
};

// ── Family link (v6.119) ─────────────────────────────────────────────
const FAMILY_MAX = 3000, FAMILY_BYTES = 1500000, FAMILY_GOT_TTL = 180 * 24 * 60 * 60;

function cleanFamilyItem(it) {
  if (!it || typeof it !== 'object' || !isValidFigId(it.id)) return null;
  const s = (v, n) => typeof v === 'string' && v ? v.slice(0, n) : undefined;
  const num = v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e6 ? v : undefined;
  return { id: it.id, n: s(it.n, 200) || '', l: s(it.l, 60), ln: s(it.ln, 80), s: s(it.s, 80), i: s(it.i, 220), u: s(String(it.u || ''), 20),
    y: num(Number(it.y)), r: num(it.r), max: num(it.max), note: s(it.note, 300) };
}

async function familyRoute(request, env, cors, id, isGot) {
  const kv = env.PRICING_CACHE, key = 'fam:' + id, pre = 'famc:' + id + ':';
  if (request.method === 'GET' && !isGot) {
    const rec = await kv.get(key, { type: 'json' });
    if (!rec) return json({ error: 'gone' }, 404, cors);
    const got = (await _listAll(kv, pre)).map(k => k.name.slice(pre.length));
    return json({ at: rec.at, items: rec.items, got }, 200, cors);
  }
  if (request.method !== 'POST') return json({ error: 'method' }, 405, cors);
  if (!isGot && !(await hasAppKey(request, env))) return json({ error: 'key_required' }, 401, cors);
  const text = await request.text();
  if (text.length > (isGot ? 1000 : FAMILY_BYTES)) return json({ error: 'too big' }, 413, cors);
  let body;
  try { body = JSON.parse(text); } catch { return json({ error: 'invalid json' }, 400, cors); }
  const rec = await kv.get(key, { type: 'json' });

  if (isGot) {
    if (!rec) return json({ error: 'gone' }, 404, cors);
    if (!rec.items.some(it => it.id === body?.id)) return json({ error: 'not on the list' }, 400, cors);
    const k = pre + body.id, had = await kv.get(k);
    if (body.on === true && !had) await kv.put(k, '1', { expirationTtl: FAMILY_GOT_TTL });
    // Deleted without looking: a mark made a moment ago may not be readable here yet.
    if (body.on !== true) await kv.delete(k);
    return json({ ok: true }, 200, cors);
  }

  if (typeof body?.k !== 'string' || body.k.length < 20 || body.k.length > 100) return json({ error: 'invalid key' }, 400, cors);
  const kh = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.k)))].map(b => b.toString(16).padStart(2, '0')).join('');
  if (rec && !(await timingSafeEqual(rec.kh, kh))) return json({ error: 'not yours' }, 403, cors);
  const off = body.off === true;
  if (!off && (!Array.isArray(body.items) || body.items.length > FAMILY_MAX)) return json({ error: 'invalid items' }, 400, cors);
  const items = off ? [] : body.items.map(cleanFamilyItem).filter(Boolean), on = new Set(items.map(it => it.id));
  if (off) await kv.delete(key); else await kv.put(key, JSON.stringify({ kh, at: new Date().toISOString(), items }));
  if (rec || off) {
    const stale = (await _listAll(kv, pre)).filter(k => !on.has(k.name.slice(pre.length)));
    await Promise.all(stale.slice(0, 40).map(k => kv.delete(k.name)));   // the free plan allows 50 calls a request
  }
  return json({ ok: true, n: items.length }, 200, cors);
}

// ── Provider registry & dispatch ────────────────────────────────────

const PROVIDERS = {
  'community':   communityProvider,
  'ebay-sold':   ebaySoldProvider,
  'ebay-active': ebayActiveProvider,
  'apify-sold':  apifySoldProvider,
  'stub':        stubProvider,
};

function getChain(env) {
  // Backwards-compat: legacy PROVIDER env still works as single-entry chain.
  const raw = env.PROVIDER_CHAIN || env.PROVIDER || DEFAULT_CHAIN;
  return raw.split(',').map(s => s.trim()).filter(Boolean);
}

async function getPricing(figId, env, ctx, meta = {}, opts = {}) {
  const ck = cacheKey(figId, meta.line);
  // 1. Cache (skipped when opts.fresh — used by the in-app Refresh button via ?fresh=1)
  if (!opts.fresh) {
    const cached = await env.PRICING_CACHE.get(ck, { type: 'json' });
    if (cached) { const { neg, ...c } = cached; return c; }
  }
  // v6.112 (#6/#22): may this request make a live lookup?
  if (opts.live) {
    if (opts.live.left <= 0) {
      const keyless = !!(env.APP_KEY && !opts.keyed);
      return { figId, sealed: null, loose: null, asof: new Date().toISOString(), source: 'unavailable', currency: 'USD',
        note: keyless ? 'Not in the cache yet' : 'Busy — try again shortly', ...(keyless ? {} : { pending: true }) };
    }
    opts.live.left--;
    if (!env.APP_KEY && opts.request && await checkMissRateLimit(opts.request, env, ctx)) {
      return { figId, sealed: null, loose: null, asof: new Date().toISOString(), source: 'unavailable', currency: 'USD', note: 'Too many lookups — try again later', rateLimited: true };
    }
  }

  // 2. Try each provider in chain until one returns positive data
  const chain = getChain(env);
  let lastErr = null;
  let pendingNote = null;   // v6.105: a sold lookup is running in the background
  let soldUnavailable = null;   // v6.108: why ?sold=1 couldn't give sold prices
  for (const name of chain) {
    const fn = PROVIDERS[name];
    if (!fn) continue;
    try {
      const raw = await fn(figId, env, meta, opts, ctx);
      if (raw?.pending) { pendingNote = raw.note; continue; }
      if (raw?.soldUnavailable) soldUnavailable = raw.soldUnavailable;
      const out = shapeResult(figId, raw, name, env);
      if (out.sealed || out.loose) {
        // v6.105: a fallback shown while sold prices are still coming is NOT
        // cached, or it would hide the sold result for the next 24h.
        if (pendingNote) {
          out.note = (out.note ? out.note + ' · ' : '') + pendingNote;
          out.pending = true;   // v6.106: tells the app to re-ask shortly instead of caching for 24h
          return out;
        }
        if (soldUnavailable && opts.wantSold) {
          out.soldUnavailable = soldUnavailable;   // v6.108: not cached — it answers one tap
          return out;
        }
        // v6.60-fix2: don't cache debug responses, and strip the _debug field
        // before write so a non-debug call later doesn't get a debug-shaped
        // hit (defensive — debug responses aren't supposed to be cached at all).
        if (!meta._debug) {
          const { _debug, ...cacheable } = out;
          ctx.waitUntil(env.PRICING_CACHE.put(ck, JSON.stringify(cacheable), { expirationTtl: CACHE_TTL_SECONDS }));
        }
        return out;
      }
      // empty — try next provider
    } catch (e) {
      lastErr = e;
      // continue to next provider — soft-fail one provider, don't kill the request
    }
  }

  // 3. All providers exhausted — return graceful no-data shape.
  // v6.112 (#6): cached briefly (an hour for "no data", 5 minutes for an
  // error) so repeating the same id doesn't call eBay every time; the error
  // text is logged, not returned (#37).
  if (lastErr) console.log('providers failed', figId, String(lastErr?.message || lastErr));
  const none = {
    figId, sealed: null, loose: null,
    asof: new Date().toISOString(),
    source: 'unavailable',
    currency: 'USD',
    note: pendingNote || (lastErr ? 'Pricing temporarily unavailable' : 'No market data found'),
    ...(pendingNote ? { pending: true } : {}),
    ...(soldUnavailable && opts.wantSold ? { soldUnavailable } : {}),
  };
  if (!pendingNote && !(soldUnavailable && opts.wantSold) && !meta._debug) {
    ctx.waitUntil(env.PRICING_CACHE.put(ck, JSON.stringify({ ...none, neg: true }), { expirationTtl: lastErr ? ERR_TTL_SECONDS : NEG_TTL_SECONDS }).catch(() => {}));
  }
  return none;
}

function shapeResult(figId, raw, providerName, env) {
  const minN = parseInt(env.MIN_SAMPLES || MIN_SAMPLES_DEFAULT, 10);
  const sealed = validateBucket(raw?.sealed, minN);
  const loose  = validateBucket(raw?.loose,  minN);

  // v6.56: append confidence note if any bucket is low-sample.
  let note = raw?.note || null;
  const lowConf = (sealed?.confidence === 'low') || (loose?.confidence === 'low');
  if (lowConf) note = (note ? note + ' · ' : '') + 'Low sample size — estimate only';

  const out = {
    figId,
    sealed,
    loose,
    asof:     raw?.asof || new Date().toISOString(),
    source:   raw?.source || providerName,
    currency: raw?.currency || 'USD',
    note,
  };
  // v6.60-fix2: pass _debug through when present so ?debug=1 actually works.
  if (raw?._debug) out._debug = raw._debug;
  // v6.113: the asking listings and the search they came from.
  if (Array.isArray(raw?.listings)) out.listings = raw.listings;
  if (typeof raw?.q === 'string') out.q = raw.q;
  return out;
}

// ── Providers ───────────────────────────────────────────────────────

async function communityProvider(figId, env) {
  const raw = await env.COMMUNITY_PRICES.get(figId, { type: 'json' });
  if (!raw) return { sealed: null, loose: null, source: 'community' };
  return {
    sealed: raw.sealed,
    loose:  raw.loose,
    asof:   raw.updatedAt,
    source: 'community',
    note:   raw.note,
  };
}

function stubProvider(figId) {
  // Deterministic mock for development.
  let h = 0;
  for (let i = 0; i < figId.length; i++) h = (h * 31 + figId.charCodeAt(i)) >>> 0;
  const base = (h % 80) + 20;
  return {
    sealed: { avg: base * 1.4, median: base * 1.35, n: 5 + (h % 15) },
    loose:  { avg: base * 0.6, median: base * 0.55, n: 8 + (h % 20) },
    source: 'stub',
    note:   'Mock data — configure a real provider before deploying',
  };
}

// ── eBay Sold (Marketplace Insights) — wired but inert until approved ──
async function ebaySoldProvider(figId, env, meta) {
  // Marketplace Insights API returns true sold-price history but requires
  // partner-program approval. Once approved, replace this body with a real
  // call to /buy/marketplace_insights/v1_beta/item_sales/search.
  throw new Error('MARKETPLACE_INSIGHTS_REQUIRED — apply at developer.ebay.com');
}

// ── Apify eBay Sold — real sold prices, cost-guarded (v6.105) ──
// A run takes ~15-30 s and the app gives up after 8 s, so lookups never wait
// on Apify. The first lookup STARTS a run and falls through to ebay-active;
// a later lookup finds the finished run, parses it once and keeps the result
// for SOLD_CACHE_DAYS. KV keys (PRICING_CACHE): sold:<id>, soldrun:<id>,
// soldfail:<id>, apifyruns:<YYYY-MM-DD>.
const APIFY_API = 'https://api.apify.com/v2';
const SOLD_PENDING_NOTE = 'Sold prices are being looked up — check again in a minute';

async function apifySoldProvider(figId, env, meta = {}, opts = {}, ctx) {
  if (!env.APIFY_TOKEN) throw new Error('APIFY_TOKEN not set');
  const kv = env.PRICING_CACHE;
  const auth = { 'Authorization': 'Bearer ' + env.APIFY_TOKEN };
  const queryName = (await getQueryMapping(figId, env)) || figIdToQuery(figId, meta);

  // 1. A finished result we already paid for. Even ?fresh=1 reuses it for a
  //    day, so tapping Refresh can't buy the same data twice.
  // v6.107: the raw sales are kept, not the computed price, so filter fixes
  // apply to sales already paid for. (v6.105/6 entries have no rows: ignored.)
  const kept = await kv.get('sold:' + figId, { type: 'json' });
  const keptAgeMs = kept?.items ? Date.now() - Date.parse(kept.asof || 0) : Infinity;
  // v6.108: only an explicit ?sold=1 older than a day buys a new lookup.
  if (kept?.items && (!opts.wantSold || keptAgeMs < 24 * 3600 * 1000)) {
    const out = { ...shapeSoldItems(kept.items, figId, meta, queryName), asof: kept.asof };
    if (!out.sealed && !out.loose) return { sealed: null, loose: null, soldUnavailable: 'no-sales' };
    return out;
  }

  // 2. A run started earlier: collect it if it's done.
  const run = await kv.get('soldrun:' + figId, { type: 'json' });
  if (run) {
    const st = await fetch(`${APIFY_API}/actor-runs/${encodeURIComponent(run.id)}`, { headers: auth });
    if (!st.ok) throw new Error('Apify run status HTTP ' + st.status);
    const info = (await st.json())?.data || {};
    if (info.status === 'READY' || info.status === 'RUNNING') return { pending: true, note: SOLD_PENDING_NOTE };
    await kv.delete('soldrun:' + figId);
    if (info.status !== 'SUCCEEDED') {
      await kv.put('soldfail:' + figId, info.status || 'failed', { expirationTtl: 6 * 3600 });
      throw new Error('Apify run ' + (info.status || 'failed'));
    }
    const ds = await fetch(`${APIFY_API}/datasets/${encodeURIComponent(info.defaultDatasetId || run.ds)}/items?clean=true&format=json`, { headers: auth });
    if (!ds.ok) throw new Error('Apify dataset HTTP ' + ds.status);
    const raw = await ds.json();
    const items = (Array.isArray(raw) ? raw : []).slice(0, 200).map(it => ({
      id: apifyItemId(it),   // v6.110: matches the same sale seen by the watcher
      title: String(it?.title || '').slice(0, 160), soldPrice: it?.soldPrice ?? null,
      totalPrice: it?.totalPrice ?? null, condition: it?.condition || '',
      isBestOfferAccepted: !!it?.isBestOfferAccepted, endedAt: it?.endedAt || null,
    }));
    const asof = new Date().toISOString();
    const days = parseInt(env.SOLD_CACHE_DAYS || '30', 10);
    // Kept even when empty, so a figure with no sales doesn't re-buy a run on every view.
    await kv.put('sold:' + figId, JSON.stringify({ asof, items }), { expirationTtl: days * 86400 });
    const out = { ...shapeSoldItems(items, figId, meta, queryName), asof };
    if (!out.sealed && !out.loose) return { sealed: null, loose: null, soldUnavailable: 'no-sales' };
    return out;
  }

  // 3. Start a run — single-figure lookups only, within the daily cap.
  if (opts.noStart || meta._debug) return { sealed: null, loose: null };
  if (await kv.get('soldfail:' + figId)) return { sealed: null, loose: null, soldUnavailable: 'failed' };
  const dayKey = 'apifyruns:' + new Date().toISOString().slice(0, 10);
  const used = parseInt((await kv.get(dayKey)) || '0', 10);
  if (used >= parseInt(env.APIFY_DAILY_RUNS || '15', 10)) return { sealed: null, loose: null, soldUnavailable: 'daily-limit' };
  const count = parseInt(env.APIFY_SOLD_COUNT || '25', 10);
  const actor = env.APIFY_SOLD_ACTOR || 'caffein.dev~ebay-sold-listings';
  // maxItems / maxTotalChargeUsd are Apify's own per-run spend caps.
  const startUrl = `${APIFY_API}/acts/${encodeURIComponent(actor)}/runs?` + new URLSearchParams({
    maxItems: String(count), maxTotalChargeUsd: '0.25',
  });
  const res = await fetch(startUrl, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      keywords: [queryName],
      count,
      daysToScrape: parseInt(env.APIFY_SOLD_DAYS || '90', 10),
      ebaySite: 'ebay.com',
      sortOrder: 'endedRecently',
    }),
  });
  if (!res.ok) { console.log('Apify start failed', res.status, (await res.text()).slice(0, 500)); throw new Error('sold lookup failed (' + res.status + ')'); }
  const started = (await res.json())?.data || {};
  if (!started.id) throw new Error('Apify start: no run id');
  await kv.put('soldrun:' + figId, JSON.stringify({ id: started.id, ds: started.defaultDatasetId }), { expirationTtl: 3600 });
  // v6.108: drop the 24h-cached asking answer, so ordinary lookups reach this
  // provider again and pick up the sold result once the run finishes.
  await kv.delete(cacheKey(figId, meta.line));   // v6.118: with the line
  await kv.put(dayKey, String(used + 1), { expirationTtl: 2 * 86400 });
  return { pending: true, note: SOLD_PENDING_NOTE };
}

// Apify sold rows → the same {sealed, loose} buckets ebay-active produces.
function shapeSoldItems(items, figId, meta, queryName) {
  const all = Array.isArray(items) ? items : [];
  // "Best Offer accepted" rows show the ASKING price — eBay hides the real
  // amount — so they would overstate value. Dropped.
  const offers = all.filter(it => it?.isBestOfferAccepted).length;
  const rows = all
    .filter(it => !it?.isBestOfferAccepted)
    // v6.107: price + shipping. A $5 auction with $19.80 shipping and a $24.99
    // free-shipping sale cost the buyer the same; item price alone made
    // shipping-loaded sales look like bargains.
    .map(it => ({ title: it?.title || '', price: parseFloat(it?.totalPrice ?? it?.soldPrice), condition: it?.condition || '' }));
  const { sealed, loose, rejJunk, rejLine, rejAmbig } = classifyListings(rows, figId, meta, { requireName: true });
  const filterParts = [];
  if (rejJunk)  filterParts.push(`${rejJunk} junk`);
  if (rejLine)  filterParts.push(`${rejLine} other figures or lines`);
  if (rejAmbig) filterParts.push(`${rejAmbig} unlabeled`);
  if (offers)   filterParts.push(`${offers} best-offer`);
  return {
    sealed: bucketStats(sealed),
    loose:  bucketStats(loose),
    asof:   new Date().toISOString(),
    source: 'ebay-sold',
    note:   `eBay sold prices incl. shipping, last 90 days, for "${queryName}"${filterParts.length ? ` · filtered ${filterParts.join(', ')}` : ''}`,
  };
}

// ── eBay Active (Browse API) — ASKING prices, flagged honestly ──
async function ebayActiveProvider(figId, env, meta = {}, opts = {}) {
  const token = await getEbayToken(env);
  const mapped = await getQueryMapping(figId, env);
  const queryName = mapped || figIdToQuery(figId, meta);
  // v6.58: fetch the full 100-item page so trimmed mean / median have more
  // to chew on. eBay caps Browse at 200; 100 is plenty without a second call.
  const search = async q => {
    const res = await fetch('https://api.ebay.com/buy/browse/v1/item_summary/search?' + new URLSearchParams({
      q: q.slice(0, 100),   // eBay's limit
      filter: 'buyingOptions:{FIXED_PRICE},price:[5..]',  // price floor: kill $0.99 shipping bait
      limit: '100',
    }), {
      headers: {
        'Authorization': 'Bearer ' + token,
        'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US',
        'X-EBAY-C-ENDUSERCTX': 'contextualLocation=country%3DUS',
      },
    });
    const rawBody = await res.text();
    // v6.109: upstream bodies go to the worker log, not to the caller.
    if (!res.ok) { console.log('eBay Browse failed', res.status, rawBody.slice(0, 500)); throw new Error('eBay unavailable (' + res.status + ')'); }
    return JSON.parse(rawBody).itemSummaries || [];
  };
  // v6.116: the same words three ways, merged. One failing search doesn't lose the others.
  const items = [], seenIds = new Set();
  const add = list => { for (const it of list) { const k = String(it?.legacyItemId || it?.itemId || ''); if (k && seenIds.has(k)) continue; seenIds.add(k); items.push(it); } };
  const tries = await Promise.allSettled((mapped ? [mapped] : [queryName, queryName + EBAY_ON_CARD, queryName + ' loose']).map(search));
  if (tries.every(t => t.status === 'rejected')) throw tries[0].reason;
  for (const t of tries) if (t.status === 'fulfilled') add(t.value);
  const wider = figIdToQuery(figId, { ...meta, g: undefined });   // v6.117: the same words when the name has the subline
  if (!mapped && meta.g && meta.g !== 'neca' && wider !== queryName && items.length < 12 && !opts.bulk) {   // v6.118: without "neca" it's another figure
    try { add(await search(wider)); } catch { /* the subline search already answered */ }
  }

  // v6.114: vintage — eBay's used conditions count as loose when the title
  // doesn't say (never "new" as sealed: reissues and merchandise are "new").
  const vintage = meta.line === 'original';
  const used = it => /^[3-6]\d{3}$/.test(String(it?.conditionId || '')) || /^(pre-?owned|used)\b/i.test(String(it?.condition || ''));
  const rows = items.map(it => ({ title: it?.title || '', price: parseFloat(it?.price?.value), id: String(it?.legacyItemId || String(it?.itemId || '').split('|')[1] || ''),
    ...(vintage && used(it) ? { condition: 'Used' } : {}) }));
  const debug = !!meta._debug;
  const { sealed, loose, rejJunk, rejLine, rejAmbig, dbg, keptSealed, keptLoose } = classifyListings(rows, figId, meta, { tagRows: true, requireName: true });
  // v6.113: the listings behind the price, cheapest first, so the app can
  // show which ones they were ("See listings").
  const listings = rows.filter(r => r._bucket && Number.isFinite(r.price))
    .sort((a, b) => a.price - b.price).slice(0, LISTINGS_MAX)
    .map(r => ({ t: r.title.slice(0, 100), p: round2(r.price), b: r._bucket, ...(/^\d{6,20}$/.test(r.id) ? { u: 'https://www.ebay.com/itm/' + r.id } : {}) }));
  const filterParts = [];
  if (rejJunk)  filterParts.push(`${rejJunk} junk`);
  if (rejLine)  filterParts.push(`${rejLine} off-line`);
  if (rejAmbig) filterParts.push(`${rejAmbig} unlabeled`);
  const out = {
    sealed: bucketStats(sealed),
    loose:  bucketStats(loose),
    source: 'ebay-active',
    note:   `Active listings (asking prices) for "${queryName}" — not sold prices${filterParts.length ? ` · filtered ${filterParts.join(', ')}` : ''}`,
    listings, q: queryName,   // v6.113
  };
  if (debug) out._debug = { query: queryName, total: items.length, kept: sealed.length + loose.length, rejected: dbg, keptSealed, keptLoose };
  return out;
}

// ── Listing classifier (v6.105: shared by ebay-active and apify-sold) ──
// rows: [{ title, price, condition? }]. Returns sealed/loose price arrays plus
// rejection counts. Extracted verbatim from ebayActiveProvider; the only
// additions are opt-in (requireName, condition) so ebay-active is unchanged.
function classifyListings(rows, figId, meta = {}, opts = {}) {
  const figName = figNameOf(figId, meta);   // v6.117
  const nameWords = opts.requireName ? figNameWords(figName) : [];
  const variants = Array.isArray(meta.x) ? meta.x : [];   // v6.114: from parseVariants
  // v6.114: merchandise that names a figure and says "sealed"/"new".
  const MERCH_RE = /\b(kites?|erasers?|crayons?|wallets?|flashlights?|zipper|napkins|party plates|paper plates|slime can|lunch ?box(?:es)?|thermos|puzzles?|costumes?|toothbrush|bubble bath|sleeping bag|coloring book|story ?book|cassette|vhs|dvd|pillow(?:case)?|board game|card game|trading cards?|mugs?|funko|tote|satchel|backpack|duffle|gym bag)\b/i;
  // v6.58: sealed markers — strict, no bare \bnew\b.
  // v6.60-fix4: expanded with real-world phrasings seen in eBay listings.
  // v6.60-fix5: split into STRICT (always sealed) and HINT (sealed only for
  // modern lines — bare "new" or "unp(unched)" is ambiguous on vintage but
  // strongly indicates MOC on modern carded lines).
  const SEALED_RE = /\b(mib|moc|mosc|nib|nip|sealed|unopened|never opened|new in (?:box|package|card)|brand new in (?:box|package)|mint in (?:box|package|card)|in (?:the )?(?:box|package|card)|complete in card|carded|factory sealed|still sealed)\b/i;
  const SEALED_HINT_RE = /\b(new|unp|unpunched|brand new)\b/i;

  // v6.60-fix4: loose markers — explicit signals that a listing is NOT sealed.
  const LOOSE_RE = /\b(loose|opened|out of (?:box|package)|complete loose|no (?:box|package|card)|figure only|displayed|used|preowned|pre-owned|played with)\b/i;

  // v6.58: junk filter — drop listings that aren't a single complete figure.
  // These contaminate both buckets:
  //  - "lot of 5 figures" → wrong unit price
  //  - "custom Tung Lashor" / "repro card" → not the official product
  //  - "broken / parts only / missing head" → not market value
  //  - "art print / poster / sticker / magnet" → merch, not figure
  const JUNK_RE = /\b(lot of|bundle|joblot|job lot|x ?\d+ figures?|custom (?:painted|head|made)|reproduction|repro card|repro bubble|bootleg|knockoff|ko[ -]?figure|broken|damaged|incomplete|missing|parts only|for parts|parts|fodder|read description|art print|poster|sticker|magnet|t-?shirt|button pin|keychain|fan art|3d print(?:ed)?)\b/i;

  // v6.60-fix5: multi-figure bundle detector. Titles like "Tung Lashor | Slamurai"
  // or "Tung Lashor + He-Man" or "Tung Lashor and Mer-Man Wave 12 & 13" are
  // bundles priced for multiple figures. JUNK_RE catches "lot of" / "bundle"
  // but not these. We detect bundles by counting MOTU character names in the
  // title — 2+ distinct names = bundle.
  // v6.60-fix6: tightened. The previous version flagged ANY occurrence of a
  // second character name, which caught false positives:
  //   "...MOTU He-Man Masters of the Universe"  ("He-Man" as franchise word)
  //   "...MOC, carded, He-Man, sealed"          (keyword-spam, not a bundle)
  // Now we require the OTHER character name to appear in a separator context
  // (preceded or followed by + & | "and" "with" "feat" comma-then-name) OR be
  // a less-ambiguous character name. "He-Man", "Skeletor", and "MOTU" are
  // dropped from the list entirely since they double as franchise words.
  const MOTU_CHARACTERS = ['tung lashor','slamurai','mer-man','merman','beast man','beastman','man-at-arms','teela','evil-lyn','evillyn','trap jaw','trapjaw','tri-klops','triklops','stratos','zodac','mosquitor','two bad','twobad','clamp champ','rio blast','sy-klone','ram man','ramman','fisto','snout spout','roboto','mekaneck','stinkor','spikor','buzz-off','buzzoff','grizzlor','leech','mantenna','modulok','multi-bot','hordak','king hiss','rattlor','kobra khan','snake face','snakeface','sssqueeze','orko','prince adam','battle cat','battlecat','panthor','cringer','horde trooper','faker','sorceress','queen marlena','king randor','prahvus','flogg','optikk','hoove','nocturna','crita','slush head','butthead','blade','saurod','blast attak','dragon blaster','clawful','jitsu','whiplash','dragstor','extendar','rotar','twistoid','karatti','staghorn','draego-man','geldor','demo-man','demogorgon','mighty spector','procrustus','keldor','strobo','marzo','hypno','reptilax','huntara','ninjor','spinwit'];
  const SEP_CTX = '(?:^|[\\s,+&|/\\\\]|\\band\\b|\\bwith\\b|\\bfeat(?:uring)?\\b)';
  // Require the character name to appear in a separator context — this
  // distinguishes "Tung Lashor + Slamurai" (bundle) from "He-Man brand
  // figure" (franchise word). v6.110: the per-character regexes are built
  // once per call instead of once per title (same matches, ~100× less CPU —
  // the scheduled tracker classifies several searches per run).
  // v6.112 (#31): every character named in the figure's OWN name is exempt —
  // "Skeletor and Panthor" listings name Panthor, and were all rejected.
  // v6.117: spelled together too — "Merman" is Mer-Man, not another figure.
  const ownName = ' ' + figName.replace(/[^a-z0-9]+/g, ' ') + ' ', ownJoined = joinWords(figName);
  const otherCharRes = MOTU_CHARACTERS.filter(c => !ownName.includes(' ' + c.replace(/[^a-z0-9]+/g, ' ') + ' ') && !ownJoined.has(c.replace(/[^a-z0-9]+/g, ''))).map(c =>
    new RegExp(SEP_CTX + c.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&') + '(?=[\\s,+&|/\\\\]|$|\\bwith\\b)', 'i'));
  const countOtherCharacters = (title) => {
    let count = 0;
    for (const re of otherCharRes) if (re.test(title)) count++;
    return count;
  };

  // v6.58: line mismatch — if the user is asking about Origins, reject titles
  // that strongly signal a different line. Origins-specific because that's
  // the most contaminated query (vintage Tung Lashor sells for 10× Origins).
  const lineNegative = LINE_NEGATIVE_TERMS[meta.line];
  // v6.59: line REQUIRED — title must explicitly mention the line. Unlabeled
  // ambiguous listings are tossed rather than guessed. Far less contamination,
  // smaller but more honest samples.
  const lineRequired = meta.g === 'neca' ? /\bneca\b/i : LINE_REQUIRED_TERMS[meta.line];   // v6.118
  // v6.60: collect a few rejected titles for diagnostics so we can tune the
  // filters against real eBay traffic. Only kept when meta._debug truthy.
  const debug = !!meta._debug;
  const dbg = { junk: [], line: [], ambig: [] };

  const sealed = [], loose = [];
  let rejJunk = 0, rejLine = 0, rejAmbig = 0;
  const keptSealed = [], keptLoose = [];
  const isModernLine = ['origins', 'masterverse', 'classics', 'super7', 'mondo', 'kids-core', 'eternia-minis', 'chronicles', 'cross-brand', 'mighty-masters', 'motu-giants'].includes(meta.line);
  // v6.115: accessory named, figure not. The figure's own name words are
  // taken out first, so "Battle Armor He-Man" isn't an accessory.
  const ACC_RE = /\b(shields?|combs?|weapons?|accessor(?:y|ies)|armou?r|staffs?|swords?|axes?|whips?|helmets?|capes?|belts?|bows?|crossbow|nets?|harness|masks?|replacement|part|pieces?|mini ?comics?|comics?|card ?backs?|cardback|backer card|box only|empty box|instructions?)\b/;
  const FIG_RE = isModernLine
    ? /(\b(figures?|dolls?|complete|cmplt|with|w|no|without|moc|mib|misb|nrfb|carded|sealed|nib|nip|afa|new)\b|\bw\/)/
    : /(\b(figures?|dolls?|complete|cmplt|with|w|no|without|moc|mib|misb|nrfb|carded|sealed|nib|nip|afa)\b|\bw\/)/;
  const ownWords = [...new Set(figName.split(/[^a-z0-9]+/).filter(Boolean))];
  const isAccessoryOnly = (title, normTitle) => {
    if (FIG_RE.test(title)) return false;
    let t = normTitle;
    for (const w of ownWords) t = t.split(' ' + w + ' ').join(' ');
    return ACC_RE.test(t);
  };
  for (const it of rows) {
    const price = Number(it?.price);
    const rawTitle = it?.title || '';
    if (!Number.isFinite(price) || price < 5) {
      rejJunk++; if (debug && dbg.junk.length < 8) dbg.junk.push(`$${price} ${rawTitle.slice(0, 80)}`);
      continue;
    }
    const title = rawTitle.toLowerCase();
    const normTitle = ' ' + title.replace(/[^a-z0-9]+/g, ' ') + ' ';
    if (JUNK_RE.test(title)) { rejJunk++; if (debug && dbg.junk.length < 8) dbg.junk.push(rawTitle.slice(0, 80)); continue; }
    // v6.114: merchandise, not a figure (cross-brand may list Funko etc. on purpose).
    if (meta.line !== 'cross-brand' && MERCH_RE.test(title)) { rejJunk++; if (debug && dbg.junk.length < 8) dbg.junk.push(`[merch] ${rawTitle.slice(0, 80)}`); continue; }
    // v6.115: an accessory on its own ("Mermista Shield", "Beast Man Whip").
    if (isAccessoryOnly(title, normTitle)) { rejJunk++; if (debug && dbg.junk.length < 8) dbg.junk.push(`[accessory] ${rawTitle.slice(0, 80)}`); continue; }
    // v6.114: one of the figure's catalog variants ("Scratchin Sound Catra" for Catra).
    if (variants.length && variants.some(ws => ws.every(w => normTitle.includes(' ' + w + ' ')))) {
      rejLine++; if (debug && dbg.line.length < 8) dbg.line.push(`[variant] ${rawTitle.slice(0, 80)}`);
      continue;
    }
    // v6.60-fix5: multi-figure bundle rejection. If the title names another
    // MOTU character, it's almost certainly priced as a multi-figure bundle.
    if (countOtherCharacters(title) >= 1) {
      rejJunk++; if (debug && dbg.junk.length < 8) dbg.junk.push(`[bundle] ${rawTitle.slice(0, 80)}`);
      continue;
    }
    // v6.105: sold search is far looser than the Browse API ("masterverse
    // skeletor" returned Man-At-Arms, Stratos, Whiplash…), so the sold provider
    // also requires every significant word of the figure's own name.
    if (nameWords.length && !namesFigure(title, nameWords, figName)) {
      rejLine++; if (debug && dbg.line.length < 8) dbg.line.push(`[name] ${rawTitle.slice(0, 80)}`);
      continue;
    }
    // v6.113: vintage only — a modern line named in the title rejects it even
    // when it also says "vintage"/"Filmation" ("Masters of Universe Classics
    // NETOSSA Filmation … SEALED" counted as a $53 sealed vintage Netossa).
    // Other lines keep required-first: "Origins … vintage style" is Origins.
    if (meta.line === 'original' && lineNegative && lineNegative.test(title)) {
      rejLine++; if (debug && dbg.line.length < 8) dbg.line.push(rawTitle.slice(0, 80));
      continue;
    }
    const hasRequired = !lineRequired || lineRequired.test(title);
    if (hasRequired) {
      // v6.60-fix5: classify with STRICT sealed/loose first; if neither, try
      // the HINT marker (which only counts for modern lines); if STILL neither,
      // reject as ambiguous rather than guess. This stops untagged listings
      // from defaulting into either bucket and polluting the stats.
      const hasSealed = SEALED_RE.test(title);
      const hasLoose  = LOOSE_RE.test(title);
      // v6.107: "New Eternia" / "New Adventures" are line names, not "new".
      const hasHint   = !hasSealed && !hasLoose && SEALED_HINT_RE.test(title.replace(/\bnew (?:eternia|adventures)\b/g, ' '));
      const condBucket = /^(brand )?new$/i.test(it?.condition || '') ? 'sealed'
        : /^(pre-?owned|used)$/i.test(it?.condition || '') ? 'loose' : null;
      let bucket = null;
      if (hasSealed && !hasLoose) bucket = 'sealed';
      else if (hasLoose && !hasSealed) bucket = 'loose';
      else if (hasSealed && hasLoose) bucket = 'loose';  // mixed: loose wins
      // v6.105/v6.107: sold rows carry eBay's condition field ("Brand New" =
      // unopened, "Pre-Owned"/"Used" = opened). It settles any title without a
      // clear sealed/loose word, and outranks the weaker bare-"new" hint.
      else if (condBucket) bucket = condBucket;
      else if (hasHint && isModernLine) bucket = 'sealed';
      // else: no marker at all — too ambiguous, reject
      if (opts.tagRows && bucket) it._bucket = bucket;   // v6.110: per-row result for the sales list
      if (bucket === 'sealed') { sealed.push(price); if (debug && keptSealed.length < 8) keptSealed.push(`$${price} ${rawTitle.slice(0, 70)}`); }
      else if (bucket === 'loose') { loose.push(price); if (debug && keptLoose.length < 8) keptLoose.push(`$${price} ${rawTitle.slice(0, 70)}`); }
      else { rejAmbig++; if (debug && dbg.ambig.length < 8) dbg.ambig.push(`[no-cond] ${rawTitle.slice(0, 80)}`); }
      continue;
    }
    if (lineNegative && lineNegative.test(title)) { rejLine++; if (debug && dbg.line.length < 8) dbg.line.push(rawTitle.slice(0, 80)); continue; }
    rejAmbig++; if (debug && dbg.ambig.length < 8) dbg.ambig.push(rawTitle.slice(0, 80));
  }
  return { sealed, loose, rejJunk, rejLine, rejAmbig, dbg, keptSealed, keptLoose };
}

// v6.105: significant words of a figure's name (terror, claws, skeletor).
// v6.117: from the name the app sends; without one, from the id.
const NAME_STOPWORDS = new Set(['the', 'and', 'with', 'of', 'vs', 'version', 'figure', 'action']);
function figNameOf(figId, meta) {
  return meta?.n || String(figId || '').toLowerCase().replace(/^manual-(.+)-[a-z0-9]{5,9}$/, '$1').replace(/-\d{2,6}$/, '').replace(/[-_]+/g, ' ').trim();
}
// "he-man (battle armor)" → [{ all: 'heman', parts: ['he','man'] }, …]
function figNameWords(name) {
  return name.split(/\s+/).map(w => ({ all: w.replace(/[^a-z0-9]/g, ''), parts: w.split(/[^a-z0-9]+/).filter(Boolean) }))
    .filter(w => w.all.length >= 3 && !NAME_STOPWORDS.has(w.all));
}
// The words of a text, and each two or three neighbours written as one, so
// "Mer-Man", "Mer Man" and "Merman" are the same, like "Man-E-Faces".
function joinWords(text) {
  const ws = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean), out = new Set(ws);
  ws.forEach((w, i) => { if (ws[i + 1]) out.add(w + ws[i + 1]); if (ws[i + 2]) out.add(w + ws[i + 1] + ws[i + 2]); });
  return out;
}
// Does the title say every word of the name? A hyphenated word may be said in
// parts ("Man @ Arms"), but its short leftovers don't count: "man" isn't He-Man.
function namesFigure(title, nameWords, name) {
  const said = joinWords(title);
  if (said.has(name.replace(/[^a-z0-9]/g, ''))) return true;
  return nameWords.every(w => {
    if (said.has(w.all)) return true;
    const long = w.parts.filter(p => p.length >= 3);
    return w.parts.length > 1 && (long.length > 1 || long[0]?.length > 3) && long.every(p => said.has(p));
  });
}

// ── eBay OAuth token (client-credentials, KV-cached 2h) ─────────────
// v6.112 (#22): one token request at a time per isolate — a cold bulk
// lookup used to send up to 50 concurrent OAuth requests.
let _tokenMem = null, _tokenInflight = null;
async function getEbayToken(env) {
  if (_tokenMem && _tokenMem.expires > Date.now()) return _tokenMem.token;
  if (_tokenInflight) return _tokenInflight;
  _tokenInflight = _getEbayToken(env).finally(() => { _tokenInflight = null; });
  return _tokenInflight;
}
async function _getEbayToken(env) {
  const cached = await env.PRICING_CACHE.get('int:ebay-token', { type: 'json' }).catch(() => null);
  if (cached && cached.expires > Date.now()) { _tokenMem = cached; return cached.token; }

  if (!env.EBAY_APP_ID || !env.EBAY_CERT_ID) throw new Error('EBAY_APP_ID / EBAY_CERT_ID not configured');
  const creds = btoa(env.EBAY_APP_ID + ':' + env.EBAY_CERT_ID);
  const res = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: {
      'Authorization': 'Basic ' + creds,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope'),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    console.log('eBay token failed', res.status, body.slice(0, 500));
    throw new Error('eBay unavailable (' + res.status + ')');
  }
  const data = await res.json();
  const token = data.access_token;
  const expires = Date.now() + (data.expires_in - 300) * 1000;   // 5-min buffer
  _tokenMem = { token, expires };
  // Fire-and-forget write. Concurrent cold requests may double-fetch, accepted.
  env.PRICING_CACHE.put('int:ebay-token', JSON.stringify({ token, expires }), { expirationTtl: 7200 }).catch(() => {});
  return token;
}

// ── Stats & validation ──────────────────────────────────────────────

function bucketStats(arr) {
  if (!arr.length) return null;
  const sorted = [...arr].sort((a, b) => a - b);
  const n = sorted.length;

  // v6.58: trimmed mean — drop the bottom 20% and top 20% before averaging.
  // For collectibles markets where listings span "parts" to "graded perfect",
  // trimmed mean is FAR more representative than a plain avg, and more robust
  // than IQR for skewed distributions. Floor of 1 trim either side so even
  // small samples benefit.
  let use;
  if (n >= 5) {
    const trim = Math.max(1, Math.floor(n * 0.2));
    use = sorted.slice(trim, n - trim);
  } else {
    use = sorted; // too small to trim meaningfully
  }
  if (!use.length) use = sorted;

  const sum = use.reduce((a, b) => a + b, 0);
  const avg = sum / use.length;
  // True median across the FULL sorted set (not the trimmed slice) — median is
  // already outlier-resistant by definition.
  const median = n % 2
    ? sorted[(n - 1) / 2]
    : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;

  // Confidence: keep low/medium/high but base on FULL n, not trimmed length.
  let confidence = 'high';
  if (n < 5) confidence = 'low';
  else if (n < 15) confidence = 'medium';

  return {
    avg:    round2(avg),       // trimmed mean — shown in raw data, not headline
    median: round2(median),    // CLIENT renders this as the headline price
    n,
    low:  round2(use[0]),                // low/high of the trimmed range, not raw
    high: round2(use[use.length - 1]),
    confidence,
    samples: use.slice(0, 10).map(round2),
  };
}
function round2(n) { return Math.round(n * 100) / 100; }

function validateBucket(b, minN) {
  if (!b) return null;
  const avg    = Number(b.avg);
  const median = Number(b.median);
  const n      = parseInt(b.n, 10);
  if (!Number.isFinite(avg) || !Number.isFinite(median)) return null;
  if (!Number.isInteger(n) || n < minN) return null;
  const low  = Number.isFinite(Number(b.low))  ? round2(Number(b.low))  : null;
  const high = Number.isFinite(Number(b.high)) ? round2(Number(b.high)) : null;
  const confidence = typeof b.confidence === 'string'
    ? b.confidence
    : (n < 5 ? 'low' : n < 15 ? 'medium' : 'high');
  return { avg: round2(avg), median: round2(median), n, low, high, confidence };
}

function cleanCommunityEntry(body) {
  return {
    sealed: validateBucket(body?.sealed, 1),
    loose:  validateBucket(body?.loose, 1),
    note:   typeof body?.note === 'string' ? body.note.slice(0, 200) : null,
  };
}

async function getQueryMapping(figId, env) {
  if (!env.QUERY_MAP) return null;
  return await env.QUERY_MAP.get(figId).catch(() => null);
}

// ── Search query construction ───────────────────────────────────────

// v6.116: the short line name sellers use, after "motu". Keep in step with
// EBAY_LINE in js/pricing.js (the app's own eBay links).
const LINE_SEARCH_TERMS = {
  'original':       'vintage',
  'new-adventures': 'new adventures',
  '200x':           '200x',
  'classics':       'classics',
  'origins':        'origins',
  'masterverse':    'masterverse',
  'kids-core':      'kids core',
  'super7':         'super7',
  'mondo':          'mondo',
  'eternia-minis':  'eternia minis',
  'chronicles':     'chronicles',
  'cross-brand':    '',   // collabs share no line name; the subline (Loyal Subjects…) does the work
  'mighty-masters': 'mighty masters',
  'motu-giants':    'giants',
};
const EBAY_ON_CARD = ' (moc,carded,sealed,mib)';

// v6.58: per-line negative title regex — applied to eBay results to reject
// cross-line contamination. Origins is the worst offender because the
// generic toy name (e.g. "Tung Lashor") matches vintage listings that sell
// for 10× the Origins price. Each regex rejects titles signalling the
// WRONG line for the requested figure.
// v6.60-fix3: Restored vintage/198[0-9]/filmation markers — now safe because
// the filter order changed (required check runs first). Reissue listings that
// contain "origins" or "retro play" are accepted regardless of what else they
// say. Only listings missing the line keyword reach this negative filter, so
// flagging "vintage" and "1985" here correctly catches vintage listings that
// snuck through ambiguity.
const LINE_NEGATIVE_TERMS = {
  'origins':        /\b(vintage|vtg|198[0-9]|199[0-9]|1980s?|1990s?|filmation|motuc|classics|masterverse|super ?7|club grayskull|mondo|200x toy line|new adventures of he[- ]?man)\b/i,
  'classics':       /\b(vintage|vtg|198[0-9]|1980s?|filmation|origins|masterverse|super ?7|mondo|200x|new adventures|kids[- ]?core)\b/i,
  'masterverse':    /\b(vintage|vtg|198[0-9]|1980s?|filmation|origins|motuc|classics|super ?7|mondo|200x|new adventures|kids[- ]?core)\b/i,
  // v6.113: checked FIRST for vintage (see classifyListings) — modern lines
  // put "vintage", "1980s" and "Filmation" in their titles too.
  'original':       /\b(origins|motuc|classics|masterverse|masters ?verse|super ?7|mondo|200x|kids[- ]?core|movie 2025|2023 reissue|retro play|matty(?: ?collector)?|mattel creations|chronicles|netflix|vintage collection)\b/i,
  '200x':           /\b(vintage|vtg|198[0-9]|1980s?|filmation|origins|motuc|classics|masterverse|super ?7|mondo|new adventures|kids[- ]?core)\b/i,
  'new-adventures': /\b(vintage|vtg|198[0-9]|1980s?|filmation|origins|motuc|classics|masterverse|super ?7|mondo|200x|kids[- ]?core)\b/i,
  'super7':         /\b(vintage|vtg|198[0-9]|1980s?|origins|motuc|classics|masterverse|mondo|200x|new adventures|kids[- ]?core)\b/i,
  'mondo':          /\b(vintage|vtg|198[0-9]|1980s?|origins|motuc|classics|masterverse|super ?7|200x|new adventures|kids[- ]?core)\b/i,
  'kids-core':      /\b(vintage|vtg|198[0-9]|1980s?|origins|motuc|classics|masterverse|super ?7|mondo|200x|new adventures)\b/i,
  'eternia-minis':  /\b(vintage|vtg|198[0-9]|1980s?|origins|motuc|classics|masterverse|super ?7|mondo|200x)\b/i,
  // v6.103: new lines. Chronicles rejects vintage/retro-line contamination;
  // cross-brand has no useful negative filter (it's a catch-all by design);
  // mighty-masters rejects other lines until its market is better understood.
  'chronicles':     /\b(vintage|vtg|198[0-9]|1980s?|filmation|origins|motuc|classics|masterverse|super ?7|mondo|200x|new adventures|kids[- ]?core)\b/i,
  'mighty-masters': /\b(vintage|vtg|198[0-9]|1980s?|filmation|origins|motuc|classics|masterverse|super ?7|mondo|200x|new adventures|kids[- ]?core|chronicles)\b/i,
  'motu-giants':    /\b(vintage|vtg|198[0-9]|1980s?|filmation|origins|motuc|classics|masterverse|super ?7|mondo|200x|new adventures|kids[- ]?core|chronicles)\b/i,
};

// v6.59: per-line REQUIRED title regex — listing must match at least one of
// these to count. Listings that don't mention any line keyword are ambiguous
// wildcards and historically polluted the buckets (an unlabeled "Tung Lashor
// MOC" listing could be vintage at $300 or Origins at $30). Better to be
// strict and discard than guess wrong. Multiple acceptable phrasings per
// line — "new adventures of he-man" or "he-man new adventures" both match;
// "kids core" or "kids-core" or bare "core" all match; etc.
// v6.60-fix3: Origins also accepts "retro play" — Mattel's actual carded
// marketing phrase. Lots of Origins listings use it instead of "origins".
const LINE_REQUIRED_TERMS = {
  'origins':        /\b(origins|retro play)\b/i,
  'classics':       /\b(classics|motuc)\b/i,
  'masterverse':    /\b(masterverse|masters ?verse)\b/i,
  'original':       /\b(vintage|198[0-9]|199[0-9]|1980s?|1990s?|filmation|original)\b/i,
  '200x':           /\b(200x|2002|mike young|mya|modern series)\b/i,
  'new-adventures': /\b(new adventures|nahm|new[- ]?adv|na he[- ]?man)\b/i,
  'super7':         /\b(super ?7|club grayskull|filmation collection)\b/i,
  'mondo':          /\b(mondo)\b/i,
  'kids-core':      /\b(kids[- ]?core|core power|core(?:[- ]eternia)?)\b/i,
  'eternia-minis':  /\b(minis?|eternia minis|micro)\b/i,
  // v6.103: new lines. Chronicles requires the word "chronicles" or "2026 movie";
  // cross-brand has no required term (too heterogeneous — skip the filter entirely
  // so at least some listings are returned); mighty-masters uses its exact name.
  'chronicles':     /\b(chronicles|2026 movie)\b/i,
  // cross-brand: no LINE_REQUIRED_TERMS entry → filter skipped, broad search only
  'mighty-masters': /\b(mighty masters)\b/i,
  'motu-giants':    /\b(giants?|motu giants?)\b/i,
};

function figIdToQuery(figId, meta = {}) {
  const name = figNameOf(figId, meta);   // v6.117
  const g = meta.g && !` ${name} `.includes(` ${meta.g} `) ? meta.g : '';
  return ['motu', (meta.g !== 'neca' && meta.line && LINE_SEARCH_TERMS[meta.line]) || '', g, name].filter(Boolean).join(' ');   // v6.118
}
// v6.116: the subline words the app sends ("cartoon collection") — a few plain
// lowercase words, or nothing.
function cleanSub(v) {
  return typeof v === 'string' && /^[a-z0-9][a-z0-9 .'-]{1,38}$/.test(v) ? v : undefined;
}
// v6.117: the figure's name as the app sends it ("man-at-arms", "king grayskull (movie)" without the brackets).
function cleanName(v) {
  return typeof v === 'string' && /^[a-z0-9][a-z0-9 .'-]{1,79}$/.test(v) ? v : undefined;
}
// v6.109: must start with a letter or digit. Internal keys used to live in
// the same KV under '__ebay_token__', so GET /pricing/__ebay_token__ read the
// cached eBay OAuth token back through the normal cache path (pre-launch
// review, blocker). Internal keys now also use a ':' prefix, which no figure
// id can contain — two independent locks.
// v6.114: "scratchin sound|storm" → [['scratchin','sound'],['storm']]. Only
// short lowercase words; anything else is dropped, never echoed back.
function parseVariants(v) {
  if (typeof v !== 'string' || !v) return undefined;
  const out = [];
  for (const g of v.toLowerCase().split('|').slice(0, 20)) {
    const ws = g.split(/\s+/).filter(w => /^[a-z0-9]{3,24}$/.test(w)).slice(0, 6);
    if (ws.length) out.push(ws);
  }
  return out.length ? out : undefined;
}
function isValidFigId(s) {
  return typeof s === 'string' && s.length > 0 && s.length < 200 && /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(s);
}
// v6.109: only known line ids reach the lookup tables. '?line=constructor'
// returned Object.prototype.constructor from LINE_REQUIRED_TERMS and every
// provider threw on `.test`.
function cleanLine(v) {
  return (typeof v === 'string' && Object.prototype.hasOwnProperty.call(LINE_SEARCH_TERMS, v)) ? v : undefined;
}

// v6.103 (L-1): constant-time string comparison to resist timing side-channels
// on the admin token check. Over the public internet with network jitter this
// is largely theoretical, but it's the correct practice for auth comparisons.
// v6.104: genuinely constant-time compare. The previous version early-returned
// on a length mismatch (`if (ea.length !== eb.length) return false;`), which
// leaked the secret's length through timing — the exact side-channel the
// function claimed to close. Hashing both inputs to a fixed-length SHA-256
// digest first means the byte loop always runs over 32 bytes regardless of
// input length, so neither the token's length nor its contents are observable
// from how long the check takes. SHA-256 is preimage-resistant, so digesting
// attacker-supplied input is safe.
async function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const va = new Uint8Array(da), vb = new Uint8Array(db);
  let result = 0;
  for (let i = 0; i < va.length; i++) result |= va[i] ^ vb[i];
  return result === 0;
}

async function authorizeAdmin(request, env) {
  if (!env.ADMIN_TOKEN) return false;
  const auth = request.headers.get('authorization') || '';
  return timingSafeEqual(auth, 'Bearer ' + env.ADMIN_TOKEN);
}

// v6.111: the app key. No APP_KEY secret = check off (v6.110 behaviour), so
// pasting this worker in changes nothing until the secret is added.
async function hasAppKey(request, env) {
  if (!env.APP_KEY) return true;
  const auth = request.headers.get('authorization') || '';
  return timingSafeEqual(auth, 'Bearer ' + env.APP_KEY);
}

// v6.103 (M-3): KV-backed per-IP token-bucket rate limiter for cache-bypass paths.
// Uses a simple counter key with a TTL. Last-write-wins on concurrent increments
// is acceptable — the small over-count only benefits the attacker marginally and
// avoids the need for a Durable Object (which would require a different binding).
async function checkFreshRateLimit(request, env, ctx) {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const key = `int:rl:${ip}`;
  try {
    const raw = await env.PRICING_CACHE.get(key);
    const count = raw ? parseInt(raw, 10) : 0;
    if (count >= FRESH_RATE_LIMIT) return true; // rate limited
    // Increment counter, reset TTL each time so the window slides.
    ctx.waitUntil(
      env.PRICING_CACHE.put(key, String(count + 1), { expirationTtl: FRESH_RATE_WINDOW })
    );
    return false;
  } catch {
    // If KV is unavailable, fail open — don't block legitimate requests over an infra blip.
    return false;
  }
}

// v6.112 (#6): live lookups (cache misses) per IP, used when APP_KEY is not set.
async function checkMissRateLimit(request, env, ctx) {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const key = `int:rm:${ip}`;
  try {
    const raw = await env.PRICING_CACHE.get(key);
    const count = raw ? parseInt(raw, 10) : 0;
    if (count >= MISS_RATE_LIMIT) return true;
    ctx.waitUntil(env.PRICING_CACHE.put(key, String(count + 1), { expirationTtl: MISS_RATE_WINDOW }));
    return false;
  } catch { return false; }
}

function corsHeaders(request, env) {
  const origin = request.headers.get('origin') || '';
  const allowList = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  // v6.103 (L-2): when ALLOWED_ORIGINS is unset, fall back to '*' (appropriate for
  // a public pricing API with no credential cookies). When a list is configured,
  // only echo the exact matching origin — non-matching origins get no ACAO header
  // rather than the confusing allowList[0] fallback that browsers would reject anyway.
  let allow;
  if (allowList.length === 0) {
    allow = '*';
  } else if (allowList.includes(origin)) {
    allow = origin;
  } else {
    // Non-matching origin: return no ACAO — the browser will block the request,
    // which is correct. Don't include a wrong origin value.
    return {
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };
  }
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function json(body, status, extra) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...(extra || {}) },
  });
}

// ════════════════════════════════════════════════════════════════════
// v6.110 — Watched sales (AF411-style sold history) + combined response
// ════════════════════════════════════════════════════════════════════
const TRACK_MAX_FIGS        = 150;              // figures watched (most recently looked up)
const TRACK_REFRESH_PER_RUN = 4;                // eBay searches per scheduled run
const TRACK_RESOLVE_PER_RUN = 15;               // Trading API GetItem calls per run
const TRACK_REFRESH_AGE_MS  = 6 * 3600 * 1000;  // re-search a figure at most every 6h
const TRACK_WATCH_MAX       = 150;              // listings remembered per figure
const TRACK_SALES_MAX       = 60;               // sales remembered per figure
const TRACK_SALES_KEEP_DAYS = 120;
const SALES_WINDOW_DAYS     = 90;               // what the price uses
const ENDED_GRACE_MS        = 10 * 60 * 1000;   // ask about an auction 10 min after it ends
const BROWSE_SEARCH = 'https://api.ebay.com/buy/browse/v1/item_summary/search';
const TRADING_API   = 'https://api.ebay.com/ws/api.dll';

// Add (or refresh) a figure on the watch list. One small write at most per
// figure per day, so browsing the app doesn't eat the KV write allowance.
// v6.112 (review #23): one KV key per watched figure, 'trk:i:<id>', holding
// {line, seen} as metadata. The shared 'trk:index' it replaces was rewritten
// by the hourly run from the copy it read at its start, so figures added
// during a run (and concurrent adds) were lost. This function only ever
// writes its own figure's key; the run keeps snap/due as metadata on the
// 'trk:<id>' record it writes anyway, so neither overwrites the other.
async function trackFigure(figId, meta, env) {
  if (!env.EBAY_APP_ID || !env.EBAY_CERT_ID) return;
  const kv = env.PRICING_CACHE;
  const now = Date.now();
  const cur = await kv.getWithMetadata('trk:i:' + figId).catch(() => null);
  const m = cur && cur.metadata;
  const n = meta.n || (m && m.n) || undefined;   // v6.117: the hourly run searches by it
  if (m && now - (m.seen || 0) < 86400000 && (!meta.line || m.line === meta.line) && m.n === n) return;
  await kv.put('trk:i:' + figId, '1', { metadata: { line: meta.line || (m && m.line) || null, seen: now, ...(n ? { n } : {}) } });
}

async function _listAll(kv, prefix) {
  const out = [];
  let cursor;
  do {
    const page = await kv.list({ prefix, cursor });
    out.push(...page.keys);
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return out;
}

// The watch list as the run sees it: [{id, line, seen, snap, due}], newest first.
// Migrates a pre-v6.112 'trk:index' once.
async function loadWatchList(kv) {
  const legacy = await kv.get('trk:index', { type: 'json' }).catch(() => null);
  if (Array.isArray(legacy)) {
    for (const e of legacy) {
      if (!e || typeof e.id !== 'string') continue;
      await kv.put('trk:i:' + e.id, '1', { metadata: { line: e.line || null, seen: e.seen || 0, snap0: e.snap || 0, due0: e.due || 0 } });
    }
    await kv.delete('trk:index');
  }
  const idxKeys = await _listAll(kv, 'trk:i:');
  const recMeta = new Map();
  for (const k of await _listAll(kv, 'trk:')) if (!k.name.startsWith('trk:i:') && k.metadata) recMeta.set(k.name.slice(4), k.metadata);
  let list = idxKeys.map(k => {
    const id = k.name.slice(6), m = k.metadata || {}, r = recMeta.get(id) || {};
    return { id, line: m.line || null, n: cleanName(m.n), seen: m.seen || 0, snap: r.snap ?? m.snap0 ?? 0, due: r.due ?? m.due0 ?? 0 };
  }).sort((a, b) => (b.seen || 0) - (a.seen || 0));
  // Keep the most recently looked-up figures; forget the rest.
  for (const e of list.slice(TRACK_MAX_FIGS)) await kv.delete('trk:i:' + e.id);
  return list.slice(0, TRACK_MAX_FIGS);
}
// Write a figure's record together with the run's bookkeeping for it.
function putTrack(kv, e, rec) {
  return kv.put('trk:' + e.id, JSON.stringify(rec), { metadata: { snap: e.snap || 0, due: e.due || 0 } });
}

async function loadTrack(kv, figId) {
  const r = await kv.get('trk:' + figId, { type: 'json' });
  return (r && r.watch && Array.isArray(r.sales)) ? r : { watch: {}, sales: [], since: new Date().toISOString() };
}

// Earliest time something on this figure needs a GetItem check (0 = nothing).
function nextDue(rec) {
  let due = 0;
  for (const w of Object.values(rec.watch)) {
    const t = w.g ? 1 : (w.ty === 'A' && w.end ? Date.parse(w.end) + ENDED_GRACE_MS : 0);
    if (t && (!due || t < due)) due = t;
  }
  return due;
}

// The scheduled run. nowMs is injectable for tests.
async function runTracker(env, nowMs = Date.now()) {
  const kv = env.PRICING_CACHE;
  const idx = await loadWatchList(kv);   // v6.112 (#23)
  const stats = { figures: idx.length, refreshed: 0, checked: 0, sold: 0, errors: 0 };
  if (idx.length) {
    const canResolve = !!env.EBAY_AUTH_TOKEN;
    let budget = TRACK_RESOLVE_PER_RUN;
    let authBroken = false;
    // A. Check ended auctions and vanished Buy It Now listings.
    for (const e of idx.filter(x => x.due && x.due <= nowMs).sort((a, b) => a.due - b.due)) {
      if (canResolve && (budget <= 0 || authBroken)) break;
      const rec = await loadTrack(kv, e.id);
      const res = await resolveFigure(rec, env, nowMs, canResolve ? budget : 0, stats);
      budget -= res.used;
      if (res.authBroken) authBroken = true;
      const due = nextDue(rec);
      const dueChanged = due !== e.due;
      e.due = due;
      if (res.changed || dueChanged) await putTrack(kv, e, rec);   // v6.112: bookkeeping rides on the record
    }
    // B. Re-search the figures that haven't been looked at for longest.
    const stale = idx.filter(x => nowMs - (x.snap || 0) > TRACK_REFRESH_AGE_MS)
      .sort((a, b) => (a.snap || 0) - (b.snap || 0)).slice(0, TRACK_REFRESH_PER_RUN);
    for (const e of stale) {
      try {
        const rec = await loadTrack(kv, e.id);
        await snapshotFigure(rec, e, env);
        e.due = nextDue(rec);
        e.snap = nowMs;
        await putTrack(kv, e, rec);
        stats.refreshed++;
      } catch (err) {
        stats.errors++;
        console.log('watched-sales search failed', e.id, String(err?.message || err));
        // a failing figure waits its turn instead of blocking the queue
        e.snap = nowMs;
        try { await putTrack(kv, e, await loadTrack(kv, e.id)); } catch {}
      }
    }
    if (authBroken) stats.authError = true;
  }
  await kv.put('trk:lastrun', JSON.stringify({ at: new Date(nowMs).toISOString(), stats }));
  return stats;
}

// One Browse search (auctions + Buy It Now) for a watched figure. Listings
// that pass the same filters as the price (right figure, right line, sealed
// or loose, not a lot/custom/broken) are remembered.
async function snapshotFigure(rec, e, env) {
  const token = await getEbayToken(env);
  const meta = { line: e.line || undefined, n: e.n };
  const queryName = (await getQueryMapping(e.id, env)) || figIdToQuery(e.id, meta);
  const res = await fetch(BROWSE_SEARCH + '?' + new URLSearchParams({
    q: queryName, filter: 'buyingOptions:{AUCTION|FIXED_PRICE}', limit: '100',
  }), { headers: {
    'Authorization': 'Bearer ' + token,
    'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US',
    'X-EBAY-C-ENDUSERCTX': 'contextualLocation=country%3DUS',
  } });
  const body = await res.text();
  if (!res.ok) { console.log('eBay Browse (watch) failed', res.status, body.slice(0, 300)); throw new Error('eBay search ' + res.status); }
  const data = JSON.parse(body);
  const items = Array.isArray(data.itemSummaries) ? data.itemSummaries : [];
  // Price 100 is a stand-in: an auction's opening bid says nothing about
  // whether it's the right figure, so only the title/condition filters apply.
  const rows = items.map(it => ({ it, title: String(it?.title || ''), price: 100, condition: String(it?.condition || '') }));
  classifyListings(rows, e.id, meta, { requireName: true, tagRows: true });
  const seen = new Set();
  for (const r of rows) {
    if (!r._bucket) continue;
    const it = r.it;
    const id = String(it.legacyItemId || String(it.itemId || '').split('|')[1] || '');
    if (!/^\d{6,20}$/.test(id)) continue;
    seen.add(id);
    const auction = Array.isArray(it.buyingOptions) && it.buyingOptions.includes('AUCTION');
    const prev = rec.watch[id] || {};
    rec.watch[id] = {
      t: r.title.slice(0, 120),
      ty: auction ? 'A' : 'B',
      end: it.itemEndDate || prev.end || null,
      s: it.itemCreationDate || prev.s || null,
      cn: r.condition.slice(0, 24),
    };
  }
  // A Buy It Now listing that dropped out of the results probably ended.
  // Only trusted when the search returned everything (else it may just have
  // slipped past the first 100).
  const complete = (Number(data.total) || items.length) <= items.length;
  if (complete) for (const [id, w] of Object.entries(rec.watch)) if (w.ty === 'B' && !seen.has(id)) w.g = 1;
  const ids = Object.keys(rec.watch);
  if (ids.length > TRACK_WATCH_MAX) {
    ids.sort((a, b) => {
      const A = rec.watch[a], B = rec.watch[b];
      if ((A.ty === 'A') !== (B.ty === 'A')) return A.ty === 'A' ? -1 : 1;   // auctions first
      return (Date.parse(B.s || 0) || 0) - (Date.parse(A.s || 0) || 0);       // then newest listings
    });
    for (const id of ids.slice(TRACK_WATCH_MAX)) delete rec.watch[id];
  }
  rec.asof = new Date().toISOString();
}

// GetItem every due listing on this figure (within budget). A sale is
// recorded when eBay says the listing is over and at least one sold.
async function resolveFigure(rec, env, nowMs, budget, stats) {
  const out = { used: 0, changed: false, authBroken: false };
  const due = Object.entries(rec.watch).filter(([, w]) =>
    w.g || (w.ty === 'A' && w.end && Date.parse(w.end) + ENDED_GRACE_MS <= nowMs));
  for (const [id, w] of due) {
    if (!env.EBAY_AUTH_TOKEN) {
      // Can't ask eBay how it ended. Forget it once it's clearly over.
      if (w.g || Date.parse(w.end) < nowMs - 2 * 86400000) { delete rec.watch[id]; out.changed = true; }
      continue;
    }
    if (out.used >= budget) break;
    out.used++;
    let r;
    try { r = await tradingGetItem(id, env); }
    catch (err) {
      stats.errors++;
      if (err.auth) { out.authBroken = true; console.log('Trading API token rejected —', err.message); break; }
      console.log('GetItem failed', id, String(err?.message || err));
      continue;
    }
    stats.checked++;
    out.changed = true;
    if (r.status === 'Active') { delete w.g; continue; }   // still for sale — the search just didn't show it
    delete rec.watch[id];
    if (r.qtySold > 0 && Number.isFinite(r.price) && r.price > 0) {
      const end = r.end || new Date(nowMs).toISOString();
      const start = r.start || w.s;
      const days = start ? Math.max(0, Math.round((Date.parse(end) - Date.parse(start)) / 86400000)) : null;
      rec.sales = rec.sales.filter(s => s.id !== id);
      rec.sales.unshift({
        id, t: String(r.title || w.t || '').slice(0, 120),
        p: round2(r.price + (Number.isFinite(r.ship) ? r.ship : 0)),   // incl. shipping, like the Apify prices
        d: end, ty: r.auction ? 'A' : 'B', days: Number.isFinite(days) ? days : null,
        bo: !r.auction && !!r.bestOffer,   // the accepted offer is hidden — kept out of the price
        cn: String(r.cond || w.cn || '').slice(0, 24),
      });
      stats.sold++;
    }
  }
  const keep = nowMs - TRACK_SALES_KEEP_DAYS * 86400000;
  rec.sales = rec.sales.filter(s => Date.parse(s.d) > keep)
    .sort((a, b) => Date.parse(b.d) - Date.parse(a.d)).slice(0, TRACK_SALES_MAX);
  return out;
}

// eBay Trading API GetItem — reads a listing even after it has ended
// (about 90 days). Auth'n'Auth tokens go in the XML body; an OAuth user
// token (starts "v^1.1#") goes in the IAF header instead.
async function tradingGetItem(itemId, env) {
  const tok = String(env.EBAY_AUTH_TOKEN || '');
  const oauth = tok.startsWith('v^1.1');
  const xmlEsc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const body = '<?xml version="1.0" encoding="utf-8"?>'
    + '<GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents">'
    + (oauth ? '' : `<RequesterCredentials><eBayAuthToken>${xmlEsc(tok)}</eBayAuthToken></RequesterCredentials>`)
    + `<ItemID>${itemId}</ItemID>`
    + '</GetItemRequest>';
  const headers = {
    'Content-Type': 'text/xml',
    'X-EBAY-API-CALL-NAME': 'GetItem',
    'X-EBAY-API-SITEID': '0',
    'X-EBAY-API-COMPATIBILITY-LEVEL': '1349',
  };
  if (oauth) headers['X-EBAY-API-IAF-TOKEN'] = tok;
  if (env.EBAY_APP_ID) headers['X-EBAY-API-APP-NAME'] = env.EBAY_APP_ID;
  if (env.EBAY_DEV_ID) headers['X-EBAY-API-DEV-NAME'] = env.EBAY_DEV_ID;
  if (env.EBAY_CERT_ID) headers['X-EBAY-API-CERT-NAME'] = env.EBAY_CERT_ID;
  const res = await fetch(TRADING_API, { method: 'POST', headers, body });
  const xml = await res.text();
  const tag = (name, src = xml) => {
    const m = new RegExp('<' + name + '(?:\\s[^>]*)?>([^<]*)</' + name + '>').exec(src);
    return m ? m[1].trim() : null;
  };
  const ack = tag('Ack');
  if (!res.ok || ack === 'Failure') {
    const code = parseInt(tag('ErrorCode') || '0', 10);
    const msg = tag('ShortMessage') || ('HTTP ' + res.status);
    // 17 / 21916002 etc.: listing removed — nothing to learn, treat as ended unsold.
    if ([17, 21916002, 21916012].includes(code)) return { status: 'Ended', qtySold: 0 };
    const err = new Error(`GetItem ${code || res.status}: ${msg}`);
    if ([931, 932, 16110, 17470, 21916984].includes(code) || res.status === 401) err.auth = true;
    throw err;
  }
  const sell = /<SellingStatus>([\s\S]*?)<\/SellingStatus>/.exec(xml)?.[1] || '';
  const ld = /<ListingDetails>([\s\S]*?)<\/ListingDetails>/.exec(xml)?.[1] || '';
  const ship = /<ShippingServiceOptions>([\s\S]*?)<\/ShippingServiceOptions>/.exec(xml)?.[1] || '';
  const price = parseFloat(tag('ConvertedCurrentPrice', sell) ?? tag('CurrentPrice', sell));
  const shipCost = parseFloat(tag('ShippingServiceCost', ship));
  return {
    status: tag('ListingStatus', sell) || 'Active',
    qtySold: parseInt(tag('QuantitySold', sell) || '0', 10) || 0,
    price,
    ship: Number.isFinite(shipCost) ? shipCost : null,
    auction: tag('ListingType') === 'Chinese',
    bestOffer: tag('BestOfferEnabled') === 'true',
    title: tag('Title'),
    start: tag('StartTime', ld),
    end: tag('EndTime', ld),
    cond: tag('ConditionDisplayName'),
  };
}

// Apify rows carry the listing id under different names; keep whichever exists.
function apifyItemId(it) {
  const direct = String(it?.itemId ?? it?.id ?? '').replace(/\D/g, '');
  if (/^\d{9,20}$/.test(direct)) return direct;
  const m = /\/itm\/(?:[^/?#]*\/)?(\d{9,20})/.exec(String(it?.url || it?.itemUrl || ''));
  return m ? m[1] : null;
}

// Adds `asking` (current Buy It Now) and `sold` (watched + Apify sales) to a
// /pricing answer. Read fresh on every request — sales arrive between the
// 24h cache refreshes. Bulk lookups never make the extra eBay call.
async function addMarketDetail(figId, out, env, ctx, meta = {}, opts = {}) {
  if (!out || typeof out !== 'object' || out.source === 'error') return out;
  const res = { ...out };
  try {
    // v6.113: listings + search go inside asking only — not twice.
    delete res.listings; delete res.q;
    if (out.source === 'ebay-active') {
      if (out.sealed || out.loose) res.asking = { sealed: out.sealed, loose: out.loose, asof: out.asof, ...(out.listings ? { listings: out.listings } : {}), ...(out.q ? { q: out.q } : {}) };
    } else {
      let ask = await env.PRICING_CACHE.get('ask:' + figId, { type: 'json' });
      // v6.116: not when the price lookup just asked eBay and found nothing.
      const asked = out.source === 'unavailable' && getChain(env).includes('ebay-active');
      if (!ask && !asked && !opts.bulk && env.EBAY_APP_ID && !meta._debug && !(opts.request && await checkMissRateLimit(opts.request, env, ctx))) {
        const raw = await ebayActiveProvider(figId, env, meta);
        const shaped = shapeResult(figId, raw, 'ebay-active', env);
        ask = { sealed: shaped.sealed, loose: shaped.loose, asof: shaped.asof, ...(shaped.listings ? { listings: shaped.listings } : {}), ...(shaped.q ? { q: shaped.q } : {}) };
        ctx.waitUntil(env.PRICING_CACHE.put('ask:' + figId, JSON.stringify(ask), { expirationTtl: CACHE_TTL_SECONDS }));
      }
      if (ask && (ask.sealed || ask.loose)) res.asking = ask;
    }
  } catch (e) { console.log('asking detail failed', figId, String(e?.message || e)); }
  try {
    const sold = await buildSold(figId, env, meta);
    if (sold) res.sold = sold;
  } catch (e) { console.log('sold detail failed', figId, String(e?.message || e)); }
  return res;
}

async function buildSold(figId, env, meta = {}, nowMs = Date.now()) {
  const kv = env.PRICING_CACHE;
  const [kept, trk] = await Promise.all([
    kv.get('sold:' + figId, { type: 'json' }),
    kv.get('trk:' + figId, { type: 'json' }),
  ]);
  if (!kept?.items && !trk) return null;
  const cutoff = nowMs - SALES_WINDOW_DAYS * 86400000;
  const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 60);
  const seen = new Set();
  const sales = [];
  for (const s of (Array.isArray(trk?.sales) ? trk.sales : [])) {
    if (!(Date.parse(s.d) > cutoff)) continue;
    if (s.id) seen.add('id:' + s.id);
    seen.add(norm(s.t) + '|' + String(s.d).slice(0, 10));
    sales.push({ t: s.t, p: s.p, d: s.d, ty: s.ty, days: s.days, bo: !!s.bo, cn: s.cn || '', src: 'watched' });
  }
  for (const it of (Array.isArray(kept?.items) ? kept.items : [])) {
    const p = parseFloat(it?.totalPrice ?? it?.soldPrice);
    const d = it?.endedAt || kept.asof;
    if (!Number.isFinite(p) || !(Date.parse(d) > cutoff)) continue;
    if ((it.id && seen.has('id:' + it.id)) || seen.has(norm(it.title) + '|' + String(d).slice(0, 10))) continue;
    sales.push({ t: it.title, p, d, ty: null, days: null, bo: !!it.isBestOfferAccepted, cn: it.condition || '', src: 'search' });
  }
  // Same filters as every other price: right figure, right line, sealed/loose.
  const rows = sales.map(s => ({ s, title: s.t || '', price: s.p, condition: s.cn }));
  classifyListings(rows, figId, meta, { requireName: true, tagRows: true });
  const minN = parseInt(env.MIN_SAMPLES || MIN_SAMPLES_DEFAULT, 10);
  const prices = b => rows.filter(r => r._bucket === b && !r.s.bo).map(r => r.s.p);
  const list = rows.filter(r => r._bucket)
    .sort((a, b) => Date.parse(b.s.d) - Date.parse(a.s.d)).slice(0, 40)
    .map(r => ({ t: String(r.s.t || '').slice(0, 100), p: round2(r.s.p), d: r.s.d, ty: r.s.ty || null,
      days: r.s.days ?? null, bo: r.s.bo, b: r._bucket, src: r.s.src }));
  return {
    sealed: validateBucket(bucketStats(prices('sealed')), minN),
    loose:  validateBucket(bucketStats(prices('loose')), minN),
    sales: list,
    watching: trk?.watch ? Object.keys(trk.watch).length : 0,
    since: trk?.since || null,
    apifyAsof: kept?.asof || null,
  };
}
