#!/usr/bin/env python3
"""Offline tests for sync_retail.py and for the barcode claim in sync_af411.py.
Run:  python scripts/tests/test_retail.py
The store fixtures are trimmed copies of the stores' public replies. No network."""

import contextlib
import copy
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import sync_af411 as A   # noqa: E402
import sync_retail as R  # noqa: E402

FIX = {k: json.loads((HERE / "fixtures" / f"{k}.json").read_text(encoding="utf-8")) for k in R.STORES}

CATALOG = [
    {"id": "manual-eldor-1", "name": "Eldor", "line": "origins", "group": "Action Figures", "faction": "Heroic Warriors", "retail": 22},
    {"id": "manual-man-at-arms-2", "name": "Battle Armor Man-at-Arms", "line": "origins", "group": "Vintage Card Back", "upc": "194735410675", "retail": 19.99, "bafOf": "manual-shadow-beast-4"},
    {"id": "manual-beast-man-3", "name": "Beast Man", "line": "origins", "group": "Vintage Card Back", "upc": "194735410675", "retail": 19.99},
    {"id": "manual-shadow-beast-4", "name": "Shadow Beast (BAF)", "line": "origins", "group": "Vintage Card Back"},
    {"id": "skeletor-5", "name": "Skeletor", "line": "origins", "group": "Action Figures", "faction": "Evil Warriors", "upc": "887961875287", "retail": 15},
    {"id": "he-man-6", "name": "He-Man", "line": "chronicles", "group": "Movie", "faction": "Heroic Warriors", "upc": "", "retail": 0},
    {"id": "lion-o-7", "name": "Lion-O", "line": "origins", "group": "MOTU x Thundercats", "upc": "1", "retail": 20},
]


class FakeStore(R.Store):
    """Answers from the fixtures; `refuse_after` = how many requests it allows."""

    def __init__(self, key, refuse_after=None, products=None):
        super().__init__(key, gap=0)
        self.refuse_after, self.products, self.asked = refuse_after, products, []

    def _get(self, path, accept):
        self.asked.append(path)
        if self.refuse_after is not None and len(self.asked) > self.refuse_after:
            raise R.urllib.error.HTTPError(path, 429, "Too Many Requests", {}, None)
        if path == "/robots.txt":
            return "User-agent: *\nDisallow: /cart\n"
        if path.startswith(R.COLLECTION):
            return json.dumps({"products": self.products if self.products is not None else FIX[self.key]["list"]["products"]})
        d = FIX[self.key]["details"].get(path.split("/")[-1][:-3])
        if d is None:
            raise R.urllib.error.HTTPError(path, 404, "Not Found", {}, None)
        return json.dumps(d)


def book(catalog=CATALOG, pending=(), rejected=(), seen=None, sugg=None):
    return R.Book(copy.deepcopy(list(catalog)), copy.deepcopy(list(pending)), list(rejected), seen if seen is not None else {}, sugg if sugg is not None else {})


def go(b, stores, n=40):
    refused = {}
    with contextlib.redirect_stdout(io.StringIO()):
        stats = R.run(b, stores, n, refused)
        R.prune(b)
    return stats, refused


def listing(title, **kw):
    p = {"id": kw.pop("id", 999), "handle": kw.pop("handle", "x"), "title": title, "product_type": "", "published_at": kw.pop("published", R.today()),
         "tags": kw.pop("tags", []), "body_html": kw.pop("body", ""), "variants": [{"id": 1, "title": "Default", "sku": kw.pop("sku", "ZZZ99"), "price": "20.00"}]}
    li = R.parse_product("creations", p)[0]
    li.update(kw)
    return li


class Parsing(unittest.TestCase):
    def all(self, k):
        return [li for p in FIX[k]["list"]["products"] for li in R.parse_product(k, p)]

    def test_creations(self):
        keep, _ = R.pick(self.all("creations"))
        by = {li["sku"]: li for li in keep}
        self.assertEqual(by["JHK26"]["price"], 22.0)
        self.assertEqual(by["JHK26"]["url"], "https://creations.mattel.com/products/masters-of-the-universe-origins-eldor-action-figure-jhk26")
        self.assertNotIn("MOTUWEAPONSBUNDLE", by)          # a bundle of things sold separately
        # One page that sells four figures is four listings.
        self.assertIn("Masterverse New Eternia Keldor Action Figure", by["JHJ84"]["title"])
        self.assertEqual(len({li["lid"] for li in keep}), len(keep))

    def test_shop_one_language_each(self):
        keep, _ = R.pick(self.all("shop"))
        skus = [li["sku"] for li in keep]
        self.assertEqual(sorted(skus), sorted(set(skus)))
        by = {li["sku"]: li for li in keep}
        self.assertEqual(by["JTN97"]["price"], 26.99)      # the US page, not the $0.01 ones
        self.assertIsNone(by["JNP97"]["price"])            # only listed in Canada: no US price
        self.assertNotIn("JNH52", by)                      # brick set

    def test_detail(self):
        d = FIX["shop"]["details"]["masters-of-the-universe-origins-man-at-arms-action-figure-jpm07"]
        self.assertEqual(R.parse_detail(d, "JPM07"), "194735410750")
        self.assertIsNone(R.parse_detail({"variants": [{"sku": "A", "barcode": "194735410751"}]}, "A"))   # bad check digit
        self.assertIsNone(R.parse_detail({"variants": [{"sku": "A", "barcode": ""}, {"sku": "B", "barcode": "194735410750"}]}, "A"))
        self.assertIsNone(R.parse_detail(None))

    def test_titles(self):
        g = book().groups
        cases = {
            "Masters Of The Universe Origins Battle Armor Man-At-Arms 5.5-Inch Action Figure, Baf Part": ("Battle Armor Man-At-Arms", "origins", ""),
            "Masters Of The Universe Origins He-Man Action Figure, 5.5-Inch MOTU Toy With Baf Part": ("He-Man", "origins", ""),
            "Masters Of The Universe 2026 Movie Accurate Chronicles Man-At-Arms 6.5 Inch Scale Action Figure Hero": ("Man-At-Arms", "chronicles", "Movie"),
            "Masters Of The Universe Chronicles Flight Armor He-Man 6.5 Inch Action Figure, Metallic Deco": ("Flight Armor He-Man", "chronicles", ""),
            "Masters of the Universe® Origins Trap Jaw™ Action Figure": ("Trap Jaw", "origins", ""),
            "Masters of the Universe Origins & ThunderCats Lion-O Action Figure": ("Lion-O", "origins", "MOTU x Thundercats"),
            "Masters Of The Universe Origins Action Figure Toy, Mer-Man": ("Mer-Man", "origins", ""),
            "Masters of the Universe Vintage Castle Grayskull Playset": ("Vintage Castle Grayskull Playset", "", ""),   # doesn't say whose
        }
        for title, want in cases.items():
            i = R.read_title(title, g)
            self.assertEqual((i["name"], i["line"], i["group"]), want, title)

    def test_not_figures(self):
        for t in ("Masters of the Universe Skeletor T-Shirt", "UNO Masters of the Universe Movie", "MOTU Skeletor Mug",
                  "Masters Of The Universe Skeletor Mask", "Life-Size Masters of the Universe Chronicles Havoc Staff"):
            self.assertFalse(R.wanted(listing(t)), t)
        for t in ("Masters Of The Universe 2026 Movie Roton Vehicle", "Barbie Signature Masters of the Universe Teela Doll",
                  "Little People Collector MOTU: Skeletor's Stronghold", "Masters Of The Universe He-Man And Sky Sled Pack"):
            self.assertTrue(R.wanted(listing(t)), t)

    def test_upc_key(self):
        self.assertEqual(A.upc_key("194735267948"), A.upc_key("10194735267945"))   # carton code of the same toy
        self.assertEqual(A.upc_key("194735267948"), A.upc_key("0194735267948"))
        self.assertIsNone(A.upc_key(""))


class Matching(unittest.TestCase):
    def test_known_figures_only_get_suggestions(self):
        b = book()
        before = json.dumps(b.catalog)
        go(b, [FakeStore("creations"), FakeStore("shop")])
        self.assertEqual(json.dumps(b.catalog), before)                       # the catalog is never touched
        row = b.sugg["manual-eldor-1"]["upc"][0]
        self.assertEqual((row["value"], row["note"]), ("194735345908", "check packaging"))
        self.assertNotIn("retail", b.sugg["manual-eldor-1"])                  # it has a price already
        # Two figures share 194735410675, so at least one is wrong: worth a suggestion.
        self.assertEqual(b.sugg["manual-man-at-arms-2"]["upc"][0]["value"], "194735410750")
        self.assertEqual(b.sugg["he-man-6"]["retail"][0]["value"], 26.99)
        self.assertNotIn("manual-eldor-1", [f["id"] for f, _ in b.added])

    def test_new_figure(self):
        b = book()
        li = listing("Masters Of The Universe Origins Skeletor Warlord 5.5-Inch Action Figure With Baf Part", sku="QQQ01", upc="194735999999",
                     body="<p>includes one Build-A-Figure body part for a 7-inch tall Shadow Beast.</p>")
        R.handle(b, li)
        f = b.added[0][0]
        self.assertEqual((f["id"], f["name"], f["line"], f["source"]), ("manual-skeletor-warlord-qqq01", "Skeletor Warlord", "origins", "retail"))
        self.assertEqual((f["group"], f["wave"], f["year"], f["faction"]), ("", "", None, ""))      # not stated, so left empty
        self.assertEqual(f["_bafOfSuggested"], "manual-shadow-beast-4")
        self.assertNotIn("_bafPartSuggested", f)                                                  # the store doesn't name the piece
        self.assertEqual(set(f["_sources"][0]), {"store", "url", "price", "upc", "sku", "seen"})

    def test_second_store_joins_the_queued_figure(self):
        b = book()
        R.handle(b, listing("MOTU Origins Newguy Action Figure", sku="QQQ02", upc="194735999999"))
        R.handle(b, {**listing("MOTU Origins New-Guy Toy Figure", id=1000, sku="QQQ02", upc="194735999999"), "store": "shop", "url": "https://shop.mattel.com/x"})
        self.assertEqual(len(b.added), 1)
        self.assertEqual([s["store"] for s in b.added[0][0]["_sources"]], ["Mattel Creations", "Mattel Shop"])

    def test_same_name_other_barcode(self):
        b = book()
        R.handle(b, listing("MOTU Origins Skeletor Action Figure", sku="QQQ03", upc="194735999999"))
        self.assertEqual(b.added[0][0]["_maybeSame"], ["skeletor-5"])            # recent: queue it, and say what it looks like
        b = book()
        rec = R.handle(b, listing("MOTU Origins Skeletor Action Figure", sku="QQQ03", upc="194735999999", published="2021-01-01"))
        self.assertEqual((rec["as"], b.added), ("unclear", []))                  # years old: not news

    def test_shared_barcode_is_no_proof_among_namesakes(self):
        # The catalog has two Beast Men; one carries a barcode that another figure has too.
        fig = lambda fid, name, upc: {"id": fid, "name": name, "line": "origins", "group": "", "upc": upc, "retail": 20}
        b = R.Book([fig("beast-man-1", "Beast Man (Cartoon Collection)", "194735190249"), fig("beast-man-2", "Beast Man", "194735410675"),
                    fig("maa-3", "Battle Armor Man-at-Arms", "194735410675")], [], [], {}, {})
        rec = R.handle(b, listing("MOTU Origins Beast Man Action Figure", sku="HYD18", upc="194735244287"))
        self.assertEqual((rec["as"], b.sugg), ("new", {}))                       # asked, not guessed
        self.assertEqual(set(b.added[0][0]["_maybeSame"]), {"beast-man-1", "beast-man-2"})

    def test_sets_dolls_and_mixed_cases(self):
        fig = lambda fid, name, group: {"id": fid, "name": name, "line": "cross-brand", "group": group, "retail": 27}
        b = R.Book([fig("lp-1", "Evil Warriors", "Little People"), fig("doll-2", "Teela MOTU x Barbie Signature Collection", "Fashion & Collector Dolls")], [], [], {}, {})
        self.assertEqual(R.handle(b, listing("Little People Collector Masters of the Universe: Evil Warriors Special Edition Set", sku="A1", upc="194735355228"))["to"], "lp-1")
        R.handle(b, listing("Barbie Signature Masters of the Universe Teela Doll", sku="A2", upc="194735349357"))
        self.assertEqual(b.added[0][0]["_maybeSame"], ["doll-2"])
        self.assertTrue(R.is_assortment("Masters Of The Universe 2026 Movie Action Figure Toys 5.5 inch With Accessory, Heroes & Villains"))
        self.assertFalse(R.is_assortment("Masters Of The Universe 2026 Movie Teela 5.5 Inch Action Figure"))

    def test_shop_price_is_not_the_list_price(self):
        b = book()
        R.handle(b, {**listing("MOTU Origins Newguy Action Figure", sku="QQQ09", upc="0194735999999"), "store": "shop", "retail": 11.99})
        self.assertEqual(b.added[0][0]["retail"], 0)      # shown with the listing, for the owner to judge

    def test_whole_dollars_are_whole(self):
        # The editor writes 20; a dismissed "20" must not come back as "20.0".
        self.assertEqual([str(R._money(x)) for x in ("20.00", "19.99", "0.01")], ["20", "19.99", "None"])

    def test_rejected_stays_rejected_in_both_stores(self):
        seen = {}
        b = book(seen=seen)
        R.handle(b, listing("MOTU Origins Nope Action Figure", sku="QQQ04", upc="194735999999"))
        fid = b.added[0][0]["id"]
        b2 = book(rejected=[fid], seen=seen)                                     # the owner rejected it; the queue is empty
        R.handle(b2, {**listing("MOTU Origins Nope Figure", id=1001, sku="QQQ04", upc="194735999999"), "store": "shop"})
        self.assertEqual((b2.added, b2.sugg), ([], {}))

    def test_dismissed_and_filled_suggestions(self):
        b = book(sugg={"dismissed": ["manual-eldor-1|upc|194735345908"]})
        go(b, [FakeStore("creations")])
        self.assertNotIn("manual-eldor-1", b.sugg)
        filled = copy.deepcopy(CATALOG)
        filled[0]["upc"] = "194735345908"
        b = book(filled, sugg={"suggestions": {"manual-eldor-1": {"upc": [{"value": "194735345908", "store": "x"}]}, "gone": {"upc": [{"value": "1"}]}}})
        R.prune(b)
        self.assertEqual(b.sugg, {})

    def test_stores_disagree(self):
        b = book()
        f = b.in_catalog["manual-eldor-1"]
        b.suggest(f, "upc", "111", listing("x"), "check packaging")
        b.suggest(f, "upc", "222", {**listing("x"), "store": "shop"}, "check packaging")
        b.suggest(f, "upc", "222", {**listing("x"), "store": "shop"}, "check packaging")
        self.assertEqual([r["value"] for r in b.sugg["manual-eldor-1"]["upc"]], ["111", "222"])


class Likely(unittest.TestCase):
    """Listings worded differently from the catalog, as on the first real run."""
    YEAR = int(R.today()[:4])
    UPC, KEY = "194735350476", "manual-man-at-arms-9|upc|194735350476"
    CAT = CATALOG + [
        {"id": "manual-vs-8", "name": "He-Man vs. Skeletor", "line": "chronicles", "group": "Movie", "year": YEAR, "retail": 50},
        {"id": "manual-man-at-arms-9", "name": "Man-At-Arms", "line": "kids-core", "group": "Movie (2026)", "year": YEAR, "retail": 9.99},
        {"id": "man-at-arms-10", "name": "Man-At-Arms", "line": "chronicles", "group": "Movie", "year": YEAR, "retail": 24.99, "upc": "194735350773"},
        {"id": "man-at-arms-11", "name": "Man-at-Arms", "line": "original", "group": "Action Figures", "year": 1982, "retail": 9.99},
        {"id": "manual-teela-12", "name": "Teela MOTU x Barbie Signature Collection", "line": "cross-brand", "group": "Fashion & Collector Dolls", "year": YEAR, "retail": 60},
    ]
    TITLE = "Masters of the Universe 2026 Movie Man-At-Arms Action Figure"

    def maa(self, **kw):
        return listing(self.TITLE, **{"sku": "JKH95", "price": 10, "retail": 10, "upc": self.UPC, **kw})

    def test_vs_and(self):
        b = book(self.CAT)
        li = listing("Masters of the Universe Chronicles He-Man and Skeletor Action Figure 2-Pack", sku="JRT38", price=50, retail=50, upc="194735427642")
        self.assertEqual(R.handle(b, li)["to"], "manual-vs-8")
        self.assertEqual(b.sugg["manual-vs-8"]["upc"][0]["value"], "194735427642")

    def test_no_line_in_the_title(self):
        b = book(self.CAT)
        rec = R.handle(b, self.maa())
        self.assertEqual((rec["to"], rec["as"], b.pending), ("manual-man-at-arms-9", "likely", []))
        self.assertIn(self.TITLE, b.sugg["manual-man-at-arms-9"]["upc"][0]["note"])

    def test_dolls(self):
        b = book(self.CAT)
        li = listing("Barbie Signature Teela Collectible Doll in MOTU Movie Fashions", sku="JKG65", price=59.4, retail=59.4, upc="194735349357")
        self.assertEqual(R.handle(b, li)["to"], "manual-teela-12")

    def test_something_does_not_fit(self):
        for kw in ({"price": 17, "retail": 17}, {"price": None, "retail": None}, {"upc": None}, {"published": f"{self.YEAR + 2}-01-01"}):
            b = book(self.CAT)
            self.assertNotEqual(R.handle(b, self.maa(**kw))["as"], "likely", kw)
        taken = copy.deepcopy(self.CAT)
        taken[8]["upc"] = "194735350469"
        self.assertEqual(R.handle(book(taken), self.maa())["as"], "new")
        two = self.CAT + [{**self.CAT[8], "id": "twin-13", "line": "masterverse"}]
        b = book(two)
        self.assertEqual(R.handle(b, self.maa())["as"], "new")
        self.assertIn("twin-13", b.pending[0]["_maybeSame"])

    def test_dismissed_means_new(self):
        p = {"id": 5, "handle": "maa", "title": self.TITLE, "published_at": R.today(), "variants": [{"id": 1, "sku": "JKH95", "price": "10.00"}]}
        b = book(self.CAT)
        with mock.patch.dict(FIX["creations"]["details"], {"maa": {"variants": [{"sku": "JKH95", "barcode": self.UPC}]}}):
            go(b, [FakeStore("creations", products=[p])])
            self.assertEqual(b.listings["creations:5"]["as"], "likely")
            again = R.Book(b.catalog, b.pending, [], {"listings": b.listings}, {"suggestions": {}, "dismissed": [self.KEY]})
            st = FakeStore("creations", products=[p])
            go(again, [st])
            self.assertEqual([f["upc"] for f in again.pending], [self.UPC])
            self.assertFalse([a for a in st.asked if a.endswith(".js")], "the page was read once already")
            third = R.Book(again.catalog, again.pending, [], {"listings": again.listings}, {"suggestions": {}, "dismissed": [self.KEY]})
            R.recheck_queue(third)
            go(third, [FakeStore("creations", products=[p])])
            self.assertEqual(len(third.pending), 1)

    def queued(self, catalog):
        """A find queued before it counted as a match."""
        b = book(catalog)
        with mock.patch.object(R.Book, "likely", lambda *a: None):
            R.handle(b, self.maa())
            R.handle(b, listing("Anything", sku="OTHER", id=7, upc="194735244287"))
        self.assertEqual(len(b.pending), 2)
        return b

    def test_queue_is_checked_again(self):
        b = self.queued(self.CAT)
        R.recheck_queue(b)
        self.assertEqual([f["name"] for f in b.pending], ["Anything"])
        self.assertEqual(list(b.sugg), ["manual-man-at-arms-9"])
        self.assertEqual(b.listings["creations:999"]["to"], "manual-man-at-arms-9")
        R.recheck_queue(b)
        self.assertEqual((len(b.pending), len(b.moved)), (1, 1))

    def test_queue_after_the_owner_typed_the_barcode(self):
        b = self.queued(self.CAT)
        cat = copy.deepcopy(self.CAT)
        cat[8]["upc"] = self.UPC
        b = R.Book(cat, b.pending, [], {"listings": b.listings}, {})
        R.recheck_queue(b)
        self.assertEqual(([f["name"] for f in b.pending], b.sugg), (["Anything"], {}))

    def test_queue_leaves_the_rest_alone(self):
        for change in ({"name": "Duncan"}, {"source": "af411"}, {"upc": ""}):
            b = self.queued(self.CAT)
            b.pending[0].update(change)
            b = R.Book(b.catalog, b.pending, [], {"listings": b.listings}, {})
            before = copy.deepcopy(b.pending)
            R.recheck_queue(b)
            self.assertEqual(b.pending, before, change)
        b = self.queued(self.CAT)
        b = R.Book(b.catalog, b.pending, [], {"listings": b.listings}, {"dismissed": [self.KEY]})
        R.recheck_queue(b)
        self.assertEqual(len(b.pending), 2)


class Manners(unittest.TestCase):
    def test_second_run_asks_nothing_twice(self):
        seen, sugg = {}, {}
        go(book(seen=seen, sugg=sugg), [FakeStore("creations"), FakeStore("shop")])
        b = book(seen=seen, sugg=sugg)
        again = [FakeStore("creations"), FakeStore("shop")]
        go(b, again)
        self.assertEqual([p for s in again for p in s.asked if p.startswith("/products/")], [])
        self.assertEqual((b.added, b.suggested), ([], []))

    def test_refusal_stops_that_store_only(self):
        c, s = FakeStore("creations", refuse_after=3), FakeStore("shop")
        seen = {}
        b = book(seen=seen)
        stats, refused = go(b, [c, s])
        self.assertEqual(refused, {"creations": "HTTP 429"})
        self.assertEqual(len(c.asked), 4)                       # the refusal itself, then silence
        self.assertGreater(stats["creations"]["waiting"], 0)
        self.assertEqual(stats["shop"]["waiting"], 0)
        # What wasn't read isn't marked as done, so it comes back next time.
        self.assertEqual(sum(k.startswith("creations:") for k in seen["listings"]), stats["creations"]["handled"])

    def test_refused_second_page_keeps_the_first(self):
        # robots.txt, page 1, page 2 (refused), then silence.
        products = FIX["creations"]["list"]["products"]
        c = FakeStore("creations", refuse_after=2)
        known = next(li for li in R.pick([li for p in products for li in R.parse_product("creations", p)])[0])
        b = book(seen={"barcodes": {}})
        b.barcodes[f"creations:{known['lid']}"] = "194735777777"
        with mock.patch.object(R, "PAGE_SIZE", len(products)):
            stats, refused = go(b, [c])
        self.assertEqual((refused, len(c.asked)), ({"creations": "HTTP 429"}, 3))
        s = stats["creations"]
        self.assertGreater(s["listings"], 1)
        self.assertEqual(s["handled"], 1)                       # its barcode was read before
        self.assertEqual(s["waiting"], s["listings"] - 1)       # the rest come back next time

    def test_a_web_page_instead_of_data_is_a_refusal(self):
        s = FakeStore("creations")
        s._get = lambda path, accept: "User-agent: *" if path == "/robots.txt" else "<html>Checking your browser</html>"
        self.assertIn("creations", go(book(), [s])[1])

    def test_robots(self):
        s = FakeStore("creations")
        s._get = lambda path, accept: "User-agent: *\nDisallow: /collections/"
        self.assertIn("robots.txt disallows", go(book(), [s])[1]["creations"])

    def test_budget(self):
        s = FakeStore("shop")
        stats, _ = go(book(), [s], n=2)
        self.assertEqual(len([p for p in s.asked if p.startswith("/products/")]), 2)
        self.assertEqual(stats["shop"]["waiting"], stats["shop"]["listings"] - stats["shop"]["handled"])


class Af411Claim(unittest.TestCase):
    """AF411 lists a figure the catalog or the queue already has, by barcode."""

    PAGE = "<div><b>Wave</b> : 1 <b>Year</b> : 2027 <b>Retail</b> : $23.99 <b>UPC</b>&nbsp;: 194735999999 <b>ASIN</b> : B0</div>"

    def sync(self, root, scraped, page=PAGE):
        """The real main() on files in `root`, with AF411 replaced by `scraped`."""
        files = {"FIGURES_JSON": "figures.json", "PENDING_JSON": "figures-pending.json", "REJECTED_JSON": "figures-rejected.json"}
        fetched = []

        def fetch_page(url, *a, **k):
            fetched.append(url)
            return page
        with mock.patch.multiple(A, REPO_ROOT=root, IMAGES_DIR=root / "images", fetch_page=fetch_page, download_image=lambda *a: True,
                                 LINES=[("origins", "c.php", "origins")], scrape_line=lambda *a: copy.deepcopy(scraped),
                                 **{k: root / v for k, v in files.items()}), \
             mock.patch.object(A.time, "sleep"), mock.patch.object(sys, "argv", ["sync_af411.py", "--commit"]), \
             contextlib.redirect_stdout(io.StringIO()) as out:
            A.main()
        read = lambda n: json.loads((root / n).read_text(encoding="utf-8")) if (root / n).exists() else []
        return read("figures.json"), read("figures-pending.json"), fetched, out.getvalue()

    SCRAPED = [{"id": "skeletor-warlord-15001", "slug": "skeletor-warlord-15001", "name": "Skeletor Warlord", "line": "origins", "group": "Action Figures",
                "wave": "3", "year": 2027, "retail": 23.99, "af411_url": "/masters-of-the-universe/origins/origins-action-figures/skeletor-warlord-15001.php"}]
    RETAIL = {"id": "manual-skeletor-warlord-qqq01", "name": "Skeletor Warlord", "line": "origins", "group": "", "wave": "", "year": None, "retail": 20,
              "slug": "skeletor-warlord-qqq01", "faction": "", "source": "retail", "upc": "194735999999", "_sources": [{"store": "Mattel Creations"}]}
    OTHER = {"id": "he-man-1", "name": "He-Man", "line": "origins", "group": "Action Figures", "upc": "887961875270", "source": "af411"}

    def with_files(self, figures, pending):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        root = Path(d.name)
        (root / "figures.json").write_text(json.dumps(figures), encoding="utf-8")
        (root / "figures-pending.json").write_text(json.dumps(pending), encoding="utf-8")
        return root

    def check(self, f):
        self.assertEqual((f["id"], f["af411"], f["af411_id"]), ("manual-skeletor-warlord-qqq01", 15001, "skeletor-warlord-15001"))
        self.assertEqual((f["wave"], f["year"], f["group"], f["retail"]), ("3", 2027, "Action Figures", 23.99))

    def test_figure_still_in_the_queue(self):
        root = self.with_files([self.OTHER], [self.RETAIL])
        figs, pend, fetched, _ = self.sync(root, self.SCRAPED)
        self.assertEqual((len(figs), len(pend), len(fetched)), (1, 1, 1))
        self.check(pend[0])
        self.assertEqual(pend[0]["_sources"], [{"store": "Mattel Creations"}])
        # The next day it's an ordinary claim: no page read, nothing written, no duplicate.
        figs, pend2, fetched, out = self.sync(root, self.SCRAPED)
        self.assertEqual((pend2, fetched), (pend, []))
        self.assertIn("Everything is in sync", out)

    def test_figure_already_in_the_catalog(self):
        root = self.with_files([self.OTHER, self.RETAIL], [])
        figs, pend, _, _ = self.sync(root, self.SCRAPED)
        self.assertEqual((len(figs), pend), (2, []))
        self.check(next(f for f in figs if f["source"] == "retail"))

    def test_barcode_that_appears_later(self):
        # Queued on a day its page had no barcode; found on a later one.
        root = self.with_files([self.OTHER], [self.RETAIL])
        figs, pend, _, _ = self.sync(root, self.SCRAPED, self.PAGE.replace("194735999999", ""))
        self.assertEqual(len(pend), 2)
        figs, pend, fetched, _ = self.sync(root, self.SCRAPED)
        self.assertEqual((len(figs), len(pend), len(fetched)), (1, 1, 1))
        self.check(pend[0])

    def test_queued_barcode_is_saved_and_not_read_again(self):
        root = self.with_files([self.OTHER], [self.RETAIL])
        page = self.PAGE.replace("194735999999", "194735888888")
        self.sync(root, self.SCRAPED, self.PAGE.replace("194735999999", ""))
        _, pend, fetched, _ = self.sync(root, self.SCRAPED, page)
        self.assertEqual((len(pend), len(fetched)), (2, 1))
        _, pend, fetched, _ = self.sync(root, self.SCRAPED, page)
        self.assertEqual((len(pend), fetched), (2, []))

    def test_other_barcode_is_a_new_figure(self):
        root = self.with_files([self.OTHER], [self.RETAIL])
        _, pend, _, _ = self.sync(root, self.SCRAPED, self.PAGE.replace("194735999999", "194735888888"))
        self.assertEqual(len(pend), 2)
        self.assertNotIn("af411", next(p for p in pend if p["source"] == "retail"))

    def test_af411_entries_are_never_claimed(self):
        # A second AF411 figure with the same barcode stays its own figure.
        root = self.with_files([{**self.OTHER, "upc": "194735999999"}], [])
        _, pend, fetched, _ = self.sync(root, self.SCRAPED)
        self.assertEqual(([p["id"] for p in pend], fetched), (["skeletor-warlord-15001"], []))


if __name__ == "__main__":
    unittest.main()
