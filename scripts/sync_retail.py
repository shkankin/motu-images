#!/usr/bin/env python3
"""
MOTU Collector — retail release watcher

Reads the public Masters of the Universe listings of Mattel's two own stores
once a day and:
  • puts figures the catalog doesn't have into figures-pending.json, for review
    in figures-editor.html (source "retail", with the listing in _sources);
  • writes data a catalog entry is missing (UPC, retail price, BAF piece) to
    figures-suggestions.json, for the editor's Suggestions tab. That includes a
    listing that only probably is a catalog figure (see Book.likely); dismissing
    its UPC puts the listing in the queue as a new figure after all.
It never changes figures.json.

Politeness rules, on purpose and not to be loosened:
  • one request per 2 seconds per store, an honest User-Agent, robots.txt obeyed;
  • a store that refuses (401/403/429/430/503, or a page instead of data) is left
    alone for the rest of the run. No retries, no disguises, no other route in.
  • a listing's own page is read once, ever, and at most --max-details per store
    per run. A long first backlog is spread over several days.

Usage:
    python scripts/sync_retail.py              # audit: report, write nothing
    python scripts/sync_retail.py --commit     # write the files
    python scripts/sync_retail.py --store creations --max-details 10

Files (all in the repo root):
    figures-pending.json       review queue, shared with sync_af411.py
    figures-suggestions.json   {version, suggestions: {figId: {field: [{value, store, url, seen, note?}]}},
                                dismissed: ["figId|field|value", …]}
                               The editor removes accepted and dismissed ones.
    retail-seen.json           {version, listings: {"store:listingId": {...}}, refused: {store: {...}}}
                               Listings already dealt with, so nothing is queued twice.
"""

import argparse
import html
import json
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.request
import urllib.robotparser
from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sync_af411 import (  # noqa: E402  (shared helpers, one copy)
    FIGURES_JSON, LINES, PENDING_JSON, REJECTED_JSON, REPO_ROOT,
    apply_baf_titles, atomic_write_text, normalize_group, split_baf_title, upc_key,
)

SUGGESTIONS_JSON = REPO_ROOT / "figures-suggestions.json"
SEEN_JSON = REPO_ROOT / "retail-seen.json"
SUMMARY_PATH = Path("/tmp/motu-retail-summary.json")

USER_AGENT = "motu-images-retail-watch/1.0 (+https://motucollector.app)"
REQUEST_GAP = 2.0        # seconds between requests to the same store
PAGE_SIZE = 250          # Shopify's maximum
MAX_PAGES = 8
REFUSALS = {401, 403, 429, 430, 503}

# The Shop sells below list price without saying so, so its price isn't taken as
# a new figure's retail price; it's still shown with the listing.
STORES = {
    "creations": {"name": "Mattel Creations", "host": "creations.mattel.com", "list_price": True},
    "shop":      {"name": "Mattel Shop",      "host": "shop.mattel.com",      "list_price": False},
}
COLLECTION = "/collections/masters-of-the-universe/products.json"


class Refused(Exception):
    """The store doesn't want this request. Stop asking it for this run."""


# ── Fetching ────────────────────────────────────────────────────────────

class Store:
    def __init__(self, key, gap=REQUEST_GAP):
        self.key, self.gap = key, gap
        self.name, self.host = STORES[key]["name"], STORES[key]["host"]
        self.last = 0.0
        self.requests = 0
        self.robots = None
        self.failed = False      # the last page couldn't be read (not: it doesn't exist)

    def _get(self, path, accept):
        wait = self.last + self.gap - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        req = urllib.request.Request(f"https://{self.host}{path}", headers={"User-Agent": USER_AGENT, "Accept": accept})
        self.requests += 1
        try:
            with urllib.request.urlopen(req, timeout=40) as resp:
                return resp.read().decode("utf-8", errors="replace")
        finally:
            self.last = time.monotonic()

    def get(self, path, accept="application/json"):
        """Body text, or None when this one page is missing or the network
        failed twice (then `failed` is set). Raises Refused when the store says no."""
        self.failed = False
        for attempt in (1, 2):
            try:
                return self._get(path, accept)
            except urllib.error.HTTPError as e:
                if e.code in REFUSALS:
                    raise Refused(f"HTTP {e.code}") from None
                if e.code < 500:
                    return None
                print(f"    ⚠ {self.name} {path}: HTTP {e.code}")
            except (urllib.error.URLError, TimeoutError, OSError) as e:
                print(f"    ⚠ {self.name} {path}: {e}")
        self.failed = True
        return None

    def allowed(self, path):
        if self.robots is None:
            text = self.get("/robots.txt", "text/plain")
            if text is None:
                raise Refused("robots.txt could not be read")
            self.robots = urllib.robotparser.RobotFileParser()
            self.robots.parse(text.splitlines())
        return self.robots.can_fetch(USER_AGENT, f"https://{self.host}{path}")

    def json(self, path):
        if not self.allowed(path):
            raise Refused(f"robots.txt disallows {path.split('?')[0]}")
        text = self.get(path)
        if text is None:
            return None
        try:
            return json.loads(text)
        except ValueError:
            # A page where data should be is a challenge or a block page.
            raise Refused("got a web page instead of data") from None


def fetch_listings(store):
    """Every wanted listing of the store's MOTU collection. Pages already read
    count even if a later one is refused (nothing is ever removed because a
    listing is absent). Returns (listings, left_out_titles, refusal or "")."""
    out, refusal = [], ""
    for page in range(1, MAX_PAGES + 1):
        try:
            data = store.json(f"{COLLECTION}?limit={PAGE_SIZE}&page={page}")
        except Refused as e:
            if page == 1:
                raise
            refusal = str(e)
            break
        products = data.get("products") if isinstance(data, dict) else None
        if not isinstance(products, list):
            if page == 1:
                raise Refused("the listing format changed")
            break
        for p in products:
            out += parse_product(store.key, p)
        if len(products) < PAGE_SIZE:
            break
    return *pick(out), refusal


# ── Parsing ─────────────────────────────────────────────────────────────

def _money(v):
    try:
        n = round(float(v), 2)
    except (TypeError, ValueError):
        return None
    if n < 1:
        return None      # the Shop lists $0.01 placeholders
    return int(n) if n == int(n) else n      # 20, not 20.0: the editor writes it that way too


def parse_product(store_key, p):
    """One entry of products.json → a list of listings with the few fields used
    here. Usually one; a page that sells several figures gives one for each."""
    if not isinstance(p, dict) or not p.get("id") or not p.get("handle") or not p.get("title"):
        return []
    variants = [v for v in p.get("variants") or [] if isinstance(v, dict)] or [{}]
    tags = p.get("tags") or []
    if isinstance(tags, str):
        tags = [t.strip() for t in tags.split(",")]
    title = re.sub(r"\s+", " ", str(p["title"])).strip()
    text = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", str(p.get("body_html") or ""))))
    baf = re.search(r"(?:build[\s-]*a[\s-]*figure|\bbaf\b).{0,140}", text, re.I)
    out = []
    for v in variants:
        price, was = _money(v.get("price")), _money(v.get("compare_at_price"))
        several = len(variants) > 1
        out.append({
            "store": store_key,
            "lid": f"{p['id']}.{v.get('id')}" if several else str(p["id"]),
            "handle": str(p["handle"]),
            "url": f"https://{STORES[store_key]['host']}/products/{p['handle']}",
            # "Masterverse Action Figures" + "Keldor Action Figure"
            "title": re.sub(r"\s*action figures?\b.*$", "", title, flags=re.I) + " " + str(v.get("title") or "") if several else title,
            "type": str(p.get("product_type") or ""),
            "tags": [str(t) for t in tags],
            "sku": re.sub(r"[^A-Z0-9-]", "", str(v.get("sku") or "").upper()),
            "price": price,
            # On sale, the struck-through price is the retail price.
            "retail": max(price, was) if price and was else price,
            "published": str(p.get("published_at") or p.get("created_at") or ""),
            "baf_text": baf.group(0) if baf else "",
            "upc": None,
        })
    return out


def parse_detail(data, sku=""):
    """This toy's barcode in /products/<handle>.js, or None if it has no valid one."""
    variants = [v for v in (data or {}).get("variants") or [] if isinstance(v, dict)]
    mine = [v for v in variants if sku and str(v.get("sku") or "").upper() == sku] or (variants if len(variants) == 1 else [])
    for v in mine:
        d = re.sub(r"\D", "", str(v.get("barcode") or ""))
        if valid_upc(d):
            return d[1:] if len(d) == 13 and d[0] == "0" else d      # as printed on the box: 12 digits
    return None


def valid_upc(d):
    """UPC-A, EAN-13 or GTIN-14 with a correct check digit."""
    if not re.fullmatch(r"\d{12,14}", d or "") or not d.strip("0"):
        return False
    body, check = d.zfill(14)[:-1], int(d[-1])
    return (10 - sum(int(c) * (3 if i % 2 == 0 else 1) for i, c in enumerate(body)) % 10) % 10 == check


_NOT_A_FIGURE = re.compile(
    r"\b(t-?shirts?|tees?|shirts?|hoodies?|sweatshirts?|sweaters?|jackets?|joggers|shorts|hats?|beanies?|socks|shoes|sneakers"
    r"|mugs?|tumblers?|bottles?|pint glass|posters?|art prints?|prints?|wall art|canvas|stickers?|decals?|enamel pins?|pins?|patch(?:es)?"
    r"|keychains?|bags?|totes?|backpacks?|blankets?|pillows?|ornaments?|puzzles?|uno|games?|costumes?|masks?|towels?|necklaces?"
    r"|role ?play|plush|books?|comics?|gift cards?|magnets?|notebooks?|phone case|display case|building (?:sets?|toy)|brick shop|mega"
    r"|protectors?|subscription|membership|skateboards?|lunch ?box|bundles?|life-?size)\b", re.I)
_A_FIGURE = re.compile(
    r"\b(figures?|vehicles?|playsets?|(?:multi-?|\d-?|two-?)?packs?|dolls?|little people|character cars"
    r"|origins|masterverse|chronicles|eternia minis|mighty masters)\b", re.I)


def language(li):
    """'' for a US page or one that doesn't say; otherwise its language tag.
    The Shop lists the same toy once per language, in that country's currency."""
    langs = [t.split(":", 1)[1].strip().lower() for t in li["tags"] if t.lower().startswith("filter-language:")]
    return "" if not langs or "en-us" in langs else langs[0]


def wanted(li):
    """Is this one of the kinds of thing the catalog holds: figures, vehicles,
    playsets, collector dolls and cars? Not clothing, mugs, props or brick sets."""
    if li["type"] or _NOT_A_FIGURE.search(li["title"]):
        return False      # only the print-on-demand merchandise has a product type
    cats = " ".join(t.lower() for t in li["tags"] if t.lower().startswith("category:"))
    if re.search(r"apparel|decor|accessories|prints|builder", cats):
        return False
    return bool(_A_FIGURE.search(li["title"]) or re.search(r"figure|vehicle|playset|doll", cats))


def is_assortment(title):
    """A mixed case ("5.5 inch Action Figures, Heroes & Villains"): it names no figure."""
    info = read_title(title, {})
    left = re.sub(r"\b(?:with|accessor(?:y|ies)|heroes|villains?|good|evil|feature|toys?|set|assortment|styles?|may vary|action)\b", " ", _plain(info["name"]))
    return not name_key(left) and not re.search(r"\bpacks?\b", title, re.I)


def pick(listings):
    """Wanted listings, one language each: the US page where there is one, else
    the Canadian English page, whose price (in another currency) is dropped."""
    keep, left, other = [], [], []
    for li in listings:
        lang = language(li)
        if not wanted(li) or is_assortment(li["title"]):
            if not lang:
                left.append(li)
        elif not lang:
            keep.append(li)
        elif lang == "en-ca" and li["sku"]:
            other.append(li)
    skus = {li["sku"] for li in keep}
    for li in other:
        if li["sku"] not in skus:
            skus.add(li["sku"])
            li["price"] = li["retail"] = None
            keep.append(li)
    return keep, left


_LINE_WORDS = [
    ("masterverse",    r"\bmasterverse\b"),
    ("chronicles",     r"\bchronicles\b"),
    ("eternia-minis",  r"\beternia minis?\b"),
    ("mighty-masters", r"\bmighty masters\b"),
    ("kids-core",      r"\bkids core\b|\bbattle (?:of|for) subternia\b"),
    ("cross-brand",    r"\blittle people\b"),
    # Both crossovers are Origins figures; the store leaves the line out of some titles.
    ("origins",        r"\borigins\b|\bturtles of grayskull\b|\bthundercats\b"),
]
_BRAND = r"masters of the universe(?: classics)?|motu(?= |$)"
_SIZE = r"\b\d+(?:\.\d+)?[\s-]*(?:-?\s*inch(?:es)?|in\.?|[\"”″])(?:[\s-]*scale)?"
_CUT = re.compile(_SIZE + r"|\b(?:collectible )?action figures?\b|\btoy figures?\b|\bcollectible figures?\b", re.I)


# Shelf names, not something a title states.
_SHELVES = {"action figures", "exclusives", "crossovers", "vehicles and playsets", "core", "figures"}


def read_title(title, groups_by_line):
    """What a store title states outright: name, line, group and BAF wording.
    Anything it doesn't state stays empty — nothing here guesses."""
    t = re.sub(r"[®™©]", "", title)
    t = re.sub(r"\s+", " ", t).strip()
    clean, baf_name, part, is_entry = split_baf_title(t)
    work = clean if not is_entry else t
    line = next((lid for lid, rx in _LINE_WORDS if re.search(rx, t, re.I)), "")

    # A group counts as stated when its own words are in the title.
    group, low = "", " " + _plain(t) + " "
    for g in sorted(groups_by_line.get(line, ()), key=lambda g: (-len(g), g)):
        key = _plain(re.sub(r"\(.*?\)", "", g))
        if key not in _SHELVES and (f" {key} " in low or ("thundercats" in key and " thundercats " in low)):
            group = g
            break
    group = normalize_group(line, group) if group else ""

    work = re.sub(r"\b((?:figure|playset|vehicle)s?)\s+(?:with|for|-?\s*made to order)\b.*", r"\1", work, flags=re.I)
    m = _CUT.search(work)
    head = work[:m.start()] if m else work
    if "," in head and name_key(_strip_name(head.split(",")[0], line, group)):
        head = head.split(",")[0]
    name = _strip_name(head, line, group)
    if not name and m:      # "Origins Action Figure Skeletor": the name comes after
        parts = [_strip_name(x, line, group) for x in _CUT.sub(" ", work[m.end():]).split(",")]
        name = next((x for x in parts if name_key(x)), "")
    if not name_key(name):      # only "2026 Movie 4 Pack" left: say what the store says
        name = re.sub(_BRAND, " ", work[:m.start()] if m else work, flags=re.I)
        name = re.sub(r"\s+", " ", name).strip(" -–—:,|&")
    return {"name": name, "line": line, "group": group,
            "baf": baf_name if not is_entry else None, "part": part, "is_baf": is_entry}


def _strip_name(s, line, group):
    s = re.sub(_BRAND, " ", s, flags=re.I)
    for _, rx in _LINE_WORDS:
        s = re.sub(rx, " ", s, flags=re.I)
    s = re.sub(r"\b(?:20\d\d )?movie(?:[- ]accurate)?\b|\b2026\b", " ", s, flags=re.I)
    if group:
        s = re.sub(re.escape(re.sub(r"\(.*?\)", "", group).strip()), " ", s, flags=re.I)
    if group == "Cartoon Collection":
        s = re.sub(r"\b200x\b", " ", s, flags=re.I)
    s = re.sub(r"\btoys?\b|\bcollectibles?\b|\bcrowdfund\b|\bspecial edition set\b|\bset for fans\b|\b(?:collector|feature)?\s*figures?\s*$|\bcollector\s*$", " ", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip(" -–—:,|&")
    return re.sub(r"^(?:x (?=\w)|collector\s*:\s*)", "", s, flags=re.I).strip()


def _plain(s):
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s.replace("&", " and ")).strip()


def name_key(s):
    """Name for comparing: 'Tri-Klops' = 'Triklops', 'Deluxe X' = 'X (Deluxe)'.
    Too coarse to prove anything alone; the barcode decides."""
    s = _plain(re.sub(r"\((?!baf)[^)]*\)", "", str(s or ""), flags=re.I))
    return re.sub(r"\b(?:the|and|vs|versus|deluxe|figures?|playset|vehicle|collector|\d|packs?|movie|20\d\d)\b|\s", "", s)


# ── Matching ────────────────────────────────────────────────────────────

class Book:
    """The catalog and the review queue, and everything already processed."""

    def __init__(self, catalog, pending, rejected, seen, suggestions):
        self.catalog, self.pending = catalog, pending
        self.rejected = set(rejected)
        self.listings = seen.setdefault("listings", {})
        self.sugg = suggestions.setdefault("suggestions", {})
        self.dismissed = set(suggestions.setdefault("dismissed", []))
        self.in_catalog = {f["id"]: f for f in catalog}
        self.in_pending = {f["id"]: f for f in pending}
        self.by_upc, self.upc_count = {}, {}
        for f in catalog + pending:
            k = upc_key(f.get("upc"))
            if k:
                self.by_upc.setdefault(k, []).append(f)
        self.groups = {}
        for f in catalog:
            if f.get("group"):
                self.groups.setdefault(f["line"], set()).add(f["group"])
        self.added, self.suggested, self.linked, self.moved = [], [], [], []
        self.barcodes = {}      # listing → barcode, for listings looked at again
        self.reopen()

    def get(self, fid):
        return self.in_catalog.get(fid) or self.in_pending.get(fid)

    def was_dismissed(self, fid, upc):
        return f"{fid}|upc|{upc}" in self.dismissed

    def reopen(self):
        """The owner dismissed a likely match, so the listing is some other
        figure: forget the answer and look at it again."""
        wrong = {(r["to"], r["upc"]) for r in self.listings.values() if r.get("as") == "likely" and self.was_dismissed(r["to"], r["upc"])}
        for key in [k for k, r in self.listings.items() if (r.get("to"), r.get("upc")) in wrong]:
            self.barcodes[key] = self.listings.pop(key)["upc"]

    def likely(self, li, alike):
        """The one look-alike this listing must be, or None. `alike` share its
        name, which proves little (most characters have a dozen figures), so the
        rest has to fit as well: a catalog figure with no barcode yet, from about
        the year the store put it up, at about the same price. The result is only
        ever a suggestion."""
        prices = [p for p in (li["price"], li["retail"]) if p]
        if not li["upc"] or not prices:
            return None
        if "movie" in li["title"].lower():
            alike = [f for f in alike if "movie" in str(f.get("group")).lower()] or alike
        year = int((li["published"] or today())[:4])
        fits = [f for f in alike if f["id"] in self.in_catalog and not f.get("upc") and f.get("year") and f.get("retail")
                and abs(f["year"] - year) <= 1 and any(abs(p - f["retail"]) <= 0.1 * f["retail"] for p in prices)
                and not self.was_dismissed(f["id"], li["upc"])]
        return fits[0] if len(fits) == 1 else None

    def same_product(self, li):
        """An earlier listing of the same toy (other store, or relisted)."""
        for rec in self.listings.values():
            if li["sku"] and rec.get("sku") == li["sku"]:
                return rec
            if li["upc"] and upc_key(rec.get("upc")) == upc_key(li["upc"]):
                return rec
        return None

    def find(self, li, info):
        """→ (figure, how, maybe) — `how` is what it was recognized by; "likely"
        means the owner should check. `maybe` are look-alikes to show the owner
        when nothing fits well enough."""
        key = name_key(info["name"])
        uk = upc_key(li["upc"])
        if uk and uk in self.by_upc:
            hits = self.by_upc[uk]
            if len(hits) == 1:
                return hits[0], "upc", []
            named = [f for f in hits if name_key(f["name"]) == key]
            if len(named) == 1:
                return named[0], "upc", []
            return None, "", hits
        rec = self.same_product(li)
        if rec and rec.get("to") and self.get(rec["to"]):
            return self.get(rec["to"]), "sku", []
        if not key:
            return None, "", []
        pool = [f for f in self.catalog + self.pending if not info["line"] or f.get("line") == info["line"]]
        exact = [f for f in pool if name_key(f["name"]) == key]
        if info["group"] and any(f.get("group") == info["group"] for f in exact):
            exact = [f for f in exact if f.get("group") == info["group"]]
        is200 = "200x" in li["title"].lower()
        same200 = [f for f in exact if ("200x" in f["name"].lower()) == is200]
        exact = same200 or exact
        # A different barcode means a different product. A barcode two catalog figures
        # carry proves nothing, but only clears the way when no other figure has the name.
        open_ = [f for f in exact if not uk or not f.get("upc") or (len(exact) == 1 and self.lacks(f, "upc"))]
        if info["line"] and len(open_) == 1 and (uk or len(exact) == 1):
            return open_[0], "name", []
        if exact:
            one = self.likely(li, exact)
            return (one, "likely", []) if one else (None, "", exact)
        near = [f for f in pool if info["line"] and SequenceMatcher(None, name_key(f["name"]), key).ratio() >= 0.88]
        if not near and "barbie" in li["title"].lower():      # "Teela MOTU x Barbie Signature Collection"
            words = set(_plain(info["name"]).split()) - {"doll", "signature", "in", "fashions"}
            near = [f for f in pool if len(words) > 1 and words <= set(_plain(f["name"]).split())]
            one = self.likely(li, near)
            if one:
                return one, "likely", []
        return None, "", near

    @staticmethod
    def likeliest(maybe, title):
        """Look-alikes in the order worth checking: movie with movie, then newest."""
        movie = "movie" in title.lower()
        return sorted(maybe, key=lambda f: (("movie" in str(f.get("group")).lower()) != movie, -(f.get("year") or 0)))

    def lacks(self, f, field):
        if field == "upc" and f.get("upc"):
            return len(self.by_upc.get(upc_key(f["upc"]), ())) > 1
        return not f.get(field)

    def suggest(self, f, field, value, li, note=""):
        if value in (None, "", 0) or not self.lacks(f, field):
            return
        if f"{f['id']}|{field}|{value}" in self.dismissed:
            return
        have = self.sugg.setdefault(f["id"], {}).setdefault(field, [])
        if any(str(h.get("value")) == str(value) and h.get("store") == STORES[li["store"]]["name"] for h in have):
            return
        row = {"value": value, "store": STORES[li["store"]]["name"], "url": li["url"], "seen": today()}
        if note:
            row["note"] = note
        if not any(str(h.get("value")) == str(value) for h in have):
            self.suggested.append((f, field, value, li))      # a second store saying the same isn't news
        have.append(row)


def today():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def days_ago(n):
    return (datetime.now(timezone.utc) - timedelta(days=n)).strftime("%Y-%m-%d")


def source_row(li):
    return {"store": STORES[li["store"]]["name"], "url": li["url"], "price": li["price"],
            "upc": li["upc"], "sku": li["sku"] or None, "seen": today()}


def handle(book, li):
    """Deal with one listing whose barcode has been looked up."""
    info = read_title(li["title"], book.groups)
    rec = {"sku": li["sku"], "upc": li["upc"], "to": None, "as": "", "on": today()}
    book_key = f"{li['store']}:{li['lid']}"

    earlier = book.same_product(li)
    if earlier and earlier.get("to") in book.rejected:
        rec.update(to=earlier["to"], **{"as": "rejected"})
        book.listings[book_key] = rec
        return rec

    if earlier and earlier.get("as") == "unclear":      # the other store's copy of it
        rec["as"] = "unclear"
        book.listings[book_key] = rec
        return rec

    fig, how, maybe = book.find(li, info)
    if fig is not None:
        rec.update(to=fig["id"], **{"as": "likely" if how == "likely" else "known"})
        if fig["id"] in book.in_pending:
            srcs = fig.setdefault("_sources", [])
            if not any(s.get("url") == li["url"] for s in srcs):
                srcs.append(source_row(li))
                book.linked.append((fig, li))
            if info["part"] and not fig.get("bafPart") and not fig.get("_bafPartSuggested"):
                fig["_bafPartSuggested"] = info["part"]
        else:
            if how != "upc":
                now = f" (the catalog has {fig['upc']}, which another figure has too)" if fig.get("upc") else ""
                said = f" · listed as “{li['title']}”" if how == "likely" else ""
                book.suggest(fig, "upc", li["upc"], li, "check packaging" + said + now)
            book.suggest(fig, "retail", li["retail"], li, "" if STORES[li["store"]]["list_price"] else "today's price, may be below list")
            if fig.get("bafOf"):
                book.suggest(fig, "bafPart", info["part"], li)
        book.listings[book_key] = rec
        return rec

    # An old listing that shares its name with a catalog figure is far more likely
    # that figure (another barcode, a reissue) than something nobody noticed.
    if maybe and li["published"][:10] < days_ago(180) and any(name_key(f["name"]) == name_key(info["name"]) for f in maybe):
        rec["as"] = "unclear"
        book.listings[book_key] = rec
        return rec

    new = new_figure(book, li, info, maybe)
    if new["id"] in book.rejected or book.get(new["id"]):
        rec.update(to=new["id"], **{"as": "rejected" if new["id"] in book.rejected else "known"})
        book.listings[book_key] = rec
        return rec
    book.pending.append(new)
    book.in_pending[new["id"]] = new
    k = upc_key(new.get("upc"))
    if k:
        book.by_upc.setdefault(k, []).append(new)
    book.added.append((new, li))
    rec.update(to=new["id"], **{"as": "new"})
    book.listings[book_key] = rec
    return rec


def recheck_queue(book):
    """Queued finds that are a catalog figure after all: the owner has typed the
    barcode into it since, or it now counts as a match. They leave the queue, and
    a barcode the catalog lacks becomes a suggestion."""
    by_name = {s["name"]: k for k, s in STORES.items()}
    for i in range(len(book.pending) - 1, -1, -1):
        q = book.pending[i]
        rows = [r for r in q.get("_sources") or [] if r.get("store") in by_name]
        if q.get("source") != "retail" or not q.get("upc") or not rows or (q["name"], q["line"]) != (q.get("sourceName"), q.get("sourceLine")):
            continue      # not from here, no barcode to go by, or changed by hand
        lis = [{"store": by_name[r["store"]], "title": q.get("_sourceTitle") or q["name"], "url": r.get("url"), "sku": r.get("sku") or "",
                "price": r.get("price"), "retail": r.get("price"), "upc": q["upc"], "published": r.get("seen") or ""} for r in rows]
        same_code = book.by_upc[upc_key(q["upc"])]
        del book.pending[i], book.in_pending[q["id"]]
        same_code.remove(q)
        if not same_code:
            del book.by_upc[upc_key(q["upc"])]
        fig, how, _ = book.find(lis[0], read_title(lis[0]["title"], book.groups))
        if fig is None or fig["id"] not in book.in_catalog or (how != "upc" and book.was_dismissed(fig["id"], q["upc"])):
            book.pending.insert(i, q)
            book.in_pending[q["id"]] = q
            book.by_upc.setdefault(upc_key(q["upc"]), []).append(q)
            continue
        for rec in book.listings.values():
            if rec.get("to") == q["id"]:
                rec.update(to=fig["id"], **{"as": "likely" if how == "likely" else "known"})
        if how != "upc":
            for li in lis:
                book.suggest(fig, "upc", li["upc"], li, f"check packaging · listed as “{li['title']}”")
        book.moved.append((q, fig))


def new_figure(book, li, info, maybe):
    name = info["name"] or li["title"]
    if info["is_baf"] and "(BAF)" not in name:
        name += " (BAF)"
    base = _plain(name).replace(" ", "-")[:60].strip("-") or "listing"
    code = (li["sku"] or f"{li['store']}{li['lid'][-8:]}").lower().replace("-", "")
    # Same character everywhere in one faction → that's its faction. Otherwise empty.
    facs = {f.get("faction") for f in book.catalog if f.get("faction") and name_key(f["name"]) == name_key(name)}
    fig = {
        # "manual-": the same id family as hand-added figures, so AF411 numbers,
        # share links and the AF411 sync's claims work the same way for it.
        "id": f"manual-{base}-{code}",
        "name": name, "sourceName": name,
        "line": info["line"], "sourceLine": info["line"],
        "group": info["group"], "sourceGroup": info["group"],
        "wave": "", "year": None,
        "retail": (li["retail"] if STORES[li["store"]]["list_price"] else 0) or 0,
        "slug": f"{base}-{code}",
        "faction": facs.pop() if len(facs) == 1 else "",
        "source": "retail",
        "_addedToPending": int(time.time()),
        "_sourceTitle": li["title"],
        "_sources": [source_row(li)],
    }
    if li["upc"]:
        fig["upc"] = li["upc"]
    if info["baf"] or info["part"]:
        probe = {"id": fig["id"], "name": li["title"], "line": fig["line"], "group": fig["group"], "year": None}
        apply_baf_titles([probe], book.catalog + book.pending)
        for k in ("_bafOfSuggested", "_bafPartSuggested"):
            if probe.get(k):
                fig[k] = probe[k]
    if "_bafOfSuggested" not in fig and li["baf_text"] and not info["is_baf"]:
        # The store's text says whose piece it is ("…body part for a 7-inch tall Shadow Beast").
        said = " " + _plain(li["baf_text"]) + " "
        hits = {f["id"] for f in book.catalog + book.pending if "(BAF)" in f["name"] and f" {_plain(f['name'].split('(')[0])} " in said}
        if len(hits) == 1:
            fig["_bafOfSuggested"] = hits.pop()
    if maybe:
        fig["_maybeSame"] = [f["id"] for f in Book.likeliest(maybe, li["title"])[:4]]
    return fig


# ── Files ───────────────────────────────────────────────────────────────

def load(path, default, kind):
    """An unreadable file is not an empty one: stop before writing anything."""
    if not path.exists():
        return default
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (ValueError, OSError) as e:
        sys.exit(f"✗ Could not read {path.name} ({e}). Nothing written; fix the file first.")
    if not isinstance(data, kind):
        sys.exit(f"✗ {path.name} is not what this script writes. Nothing written.")
    return data


def prune(book):
    """Drop suggestions that no longer apply: the field was filled in, the
    figure is gone, or the owner dismissed them."""
    for fid in list(book.sugg):
        f = book.in_catalog.get(fid)
        for field in list(book.sugg[fid]):
            rows = [r for r in book.sugg[fid][field]
                    if f and book.lacks(f, field) and f"{fid}|{field}|{r.get('value')}" not in book.dismissed]
            if rows:
                book.sugg[fid][field] = rows
            else:
                del book.sugg[fid][field]
        if not book.sugg[fid]:
            del book.sugg[fid]


def run(book, stores, max_details, refused):
    """Read every store and fill the book. `refused` collects {store: reason}."""
    stats = {}
    for store in stores:
        s = stats[store.key] = {"name": store.name, "listings": 0, "left_out": [], "done_before": 0, "handled": 0, "unclear": 0, "waiting": 0}
        try:
            listings, left, refusal = fetch_listings(store)
        except Refused as e:
            refused[store.key] = str(e)
            print(f"  ✗ {store.name}: {e}. Leaving it alone this run.")
            continue
        s["listings"], s["left_out"] = len(listings), [li["title"] for li in left]
        fresh = [li for li in listings if f"{store.key}:{li['lid']}" not in book.listings]
        s["done_before"] = len(listings) - len(fresh)
        fresh.sort(key=lambda li: li["published"], reverse=True)      # newest first
        budget, pages = max_details, {}
        if refusal:      # no further requests; what was read is still dealt with
            refused[store.key], budget = refusal, 0
            print(f"  ✗ {store.name}: {refusal} on a later page of the list. Going on with the {len(listings)} listings already read.")
        for li in fresh:
            twin = book.same_product(li)
            if twin and twin.get("upc"):
                li["upc"] = twin["upc"]      # same toy number: no need to ask again
            elif f"{store.key}:{li['lid']}" in book.barcodes:
                li["upc"] = book.barcodes[f"{store.key}:{li['lid']}"]      # read before
            elif li["handle"] in pages:
                li["upc"] = parse_detail(pages[li["handle"]], li["sku"])
            else:
                if budget <= 0:
                    s["waiting"] += 1      # the ones whose barcode is known don't have to wait
                    continue
                budget -= 1
                try:
                    data = store.json(f"/products/{li['handle']}.js")
                    if data is None and store.failed:
                        # Filed now, it would count as a toy without a barcode for good.
                        s["waiting"] += 1
                        continue
                    pages[li["handle"]] = data
                    li["upc"] = parse_detail(pages[li["handle"]], li["sku"])
                except Refused as e:
                    refused[store.key], budget = str(e), 0
                    s["waiting"] += 1
                    print(f"  ✗ {store.name}: {e} after {s['handled']} listings. Listings without a known barcode wait for the next run.")
                    continue
            rec = handle(book, li)
            s["handled"] += 1
            s["unclear"] += rec["as"] == "unclear"
            print(f"    {rec['as']:<8} {li['title'][:86]} → {rec['to']}")
    return stats


def main():
    ap = argparse.ArgumentParser(description="MOTU Collector retail release watcher")
    ap.add_argument("--commit", action="store_true", help="write the files (default: audit only)")
    ap.add_argument("--store", choices=sorted(STORES), help="only this store")
    ap.add_argument("--max-details", type=int, default=40, help="listing pages to read per store per run (default 40)")
    args = ap.parse_args()

    catalog = load(FIGURES_JSON, None, list)
    if not catalog:
        sys.exit("✗ figures.json is missing or empty. Nothing written.")
    pending = load(PENDING_JSON, [], list)
    rejected = load(REJECTED_JSON, [], (list, dict))
    rejected = rejected if isinstance(rejected, list) else rejected.get("rejected", [])
    seen = load(SEEN_JSON, {"version": 1}, dict)
    sugg = load(SUGGESTIONS_JSON, {"version": 1}, dict)
    before = {p: json.dumps(d, sort_keys=True) for p, d in ((PENDING_JSON, pending), (SEEN_JSON, seen), (SUGGESTIONS_JSON, sugg))}

    print(f"Retail watch · {'commit' if args.commit else 'audit only'} · {len(catalog)} catalog, {len(pending)} pending")
    book = Book(catalog, pending, rejected, seen, sugg)
    refused = {}
    recheck_queue(book)
    stores = [Store(k) for k in STORES if not args.store or k == args.store]
    stats = run(book, stores, max(0, args.max_details), refused)
    prune(book)

    # Say "refused" once when it starts, not every day it goes on.
    was = seen.setdefault("refused", {})
    newly_refused = [k for k in refused if k not in was]
    for st in stores:
        if st.key in refused:
            was.setdefault(st.key, {"since": today(), "reason": refused[st.key]})
        else:
            was.pop(st.key, None)

    print("\n── Summary ──")
    for k, s in stats.items():
        print(f"  {s['name']}: {s['listings']} figures listed · {s['done_before']} already known to the watcher · "
              f"{s['handled']} processed ({s['unclear']} unclear, not queued) · {s['waiting']} waiting for a later run"
              + (f" · REFUSED: {refused[k]}" if k in refused else ""))
        if s["left_out"]:
            print(f"    left out as not a figure ({len(s['left_out'])}): " + " | ".join(t[:60] for t in s["left_out"]))
    print(f"  New figures: {len(book.added)}")
    for f, li in book.added:
        extra = f" · looks like {', '.join(f['_maybeSame'])}" if f.get("_maybeSame") else ""
        print(f"    + [{f['line'] or 'line?'}{' / ' + f['group'] if f['group'] else ''}] {f['name']} · ${f['retail']} · UPC {f.get('upc', '—')}{extra}")
    for q, f in book.moved:
        print(f"  Left the queue: {q['name']} is {f['name']} [{f['line']}] {f['id']}")
    print(f"  Suggestions: {len(book.suggested)}")
    for f, field, value, li in book.suggested:
        print(f"    ? {f['name']} [{f['line']}] {field} = {value} ({STORES[li['store']]['name']})")
    print(f"  Listings added to figures already in the queue: {len(book.linked)}")

    if not args.commit:
        print("\n  Audit only: nothing written.")
        return

    line_order = {l[0]: i for i, l in enumerate(LINES)}
    if book.added:
        pending.sort(key=lambda f: (line_order.get(f.get("line", ""), 99), f.get("name", "")))
    sugg["dismissed"] = sorted(book.dismissed)
    for path, data in ((PENDING_JSON, pending), (SUGGESTIONS_JSON, sugg), (SEEN_JSON, seen)):
        if json.dumps(data, sort_keys=True) != before[path]:
            atomic_write_text(path, json.dumps(data, indent=2 if path != SEEN_JSON else 1, ensure_ascii=False))
            print(f"  ✓ Wrote {path.name}")

    if book.added or book.suggested or newly_refused:
        try:
            SUMMARY_PATH.write_text(json.dumps({
                "new": [{"name": f["name"], "line": f["line"], "store": STORES[li["store"]]["name"], "url": li["url"]} for f, li in book.added],
                "suggestions": [{"name": f["name"], "field": field, "value": str(value)} for f, field, value, li in book.suggested],
                "refused": [f"{STORES[k]['name']} ({refused[k]})" for k in newly_refused],
            }, ensure_ascii=False, indent=1), encoding="utf-8")
        except OSError as e:
            print(f"  ⚠ Could not write the Discord summary: {e}")


if __name__ == "__main__":
    main()
