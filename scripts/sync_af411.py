#!/usr/bin/env python3
"""
MOTU Vault — AF411 Catalog Sync
Scrapes actionfigure411.com checklist pages for all MOTU lines,
diffs against the existing figures.json, downloads new images,
and outputs an updated figures.json.

Usage:
  python sync_af411.py                    # dry run — shows what's new
  python sync_af411.py --commit           # updates figures.json + downloads images
  python sync_af411.py --audit            # compare only, detailed report

CHANGELOG
  v1.12.1 (2026-12-21) — the barcode is looked for again
    • A figure whose AF411 page had no barcode the day it was queued was never
      compared again, so it could be approved beside the entry the retail
      watcher had made for it. Queued figures are now checked on every run.

  v1.12.0 (2026-12-18) — merge by barcode
    - sync_retail.py queues a figure as soon as a store lists it, often before
      AF411 does. When AF411 then lists a figure whose UPC is on such an entry
      (or on one added by hand), in the catalog or in the review queue, it is
      merged into that entry through the existing "AF411 #" claim instead of
      being queued as a second figure. Only new AF411 figures' pages are read
      for this, and only while there is an unlinked entry with a UPC.
  v1.11.0 (2026-12-07) — build-a-figure (BAF) titles
    - AF411 titles carry BAF wording ("Leonardo w/ Metal-Boto BAF Head",
      "Raphael (BAF Piece)"). Scraped names are cleaned before anything is
      queued: the BAF wording is stripped from a part figure's name, and a
      BAF entry's own name is normalised to "<Name> (BAF)". The raw title
      is kept on the pending record as _sourceTitle; sourceName is the
      cleaned name, so the name-override audit stays quiet.
    - New pending records get _bafOfSuggested (the BAF entry's id) and
      _bafPartSuggested ("Head") when one can be worked out: a BAF named in
      the title matched against BAF entries in the catalog, pending queue
      and this scrape; or, with no name, the only BAF entry in the same
      line, group and year. The figures editor shows it with a Use button;
      nothing is set until the owner confirms. Existing figures are still
      never modified.
  v1.10.0 (2026-11-29) — hostile review #76 #78 #79 #81
    - #76 A catalog file that can't be read is NOT empty: the run stops
      before writing anything (it used to rebuild figures.json as [] and
      commit it). figures.json is also never written if it would shrink by
      more than 10%.
    - #78 Each line's scrape is counted. A line that returns nothing, or
      under half of what the catalog has for it, fails the run (non-zero
      exit → the workflow goes red) instead of a green "in sync".
      af411-paths.json is merged into, never rebuilt from a partial scrape.
    - #79 Images must be JPEGs (Content-Type image/*, bytes FF D8 FF); an
      error page saved earlier as images/<slug>.jpg is replaced next run.
    - #81 MANUAL_PATCHES removed: nothing ever applied it, and the catalog
      has since moved those figures to "Movie (2026)" in the editor —
      applying it now would undo the owner's choice.
  v1.9.4 (2026-07-16) — rename acknowledgment
    - Unacknowledged AF411 renames were re-reported on EVERY run forever
      with no way to resolve them short of adopting the new id (forbidden
      — repo ids are load-bearing). af411_id now doubles as the
      acknowledgment: a non-manual figure whose af411_id equals a scraped
      candidate's id silently absorbs it (counted, not itemized). The
      rename report prints the exact acknowledgment instruction. Unifies
      with the v1.9 claim mechanism — af411_id is simply "AF411's current
      id for me" on any figure; the app already deep-links with it.

  v1.9.3 (2026-07-15) — the third instance of the v1.9.2 bug: a claim merge
      that never touches the pending queue was reported, then discarded.
    - v1.9.2 taught two call sites that a claim-driven DEQUEUE is a real
      change (claim_resolved_pending). It did not teach anything that a
      claim-driven MERGE is a real change. So the normal claim path — AF411
      lists a claimed product for the first time, or the claimed product is
      on the rejected list, and nothing else changed that run — merged the
      data into the manual entry in memory, printed "MANUAL CLAIMS MERGED:
      1 — updated: image, upc, retail, af411_id", then hit the
      "Everything is in sync!" early-return and exited 0 without ever
      writing figures.json. Every subsequent run repeated it identically:
      the merge could never converge, and v1.9.1's "claims trump the
      rejected list" was true in the report and false on disk. Only the
      in-queue case (the one v1.9.2 was found through) actually worked,
      because claim_resolved_pending happened to be non-empty there.
      Fix: claim_changed — the claim merges whose `changes` list is
      non-empty — is now a fourth reason the early-return must not fire.
      figures.json's write is unconditional past that point, so no
      write-guard change is needed. Claim merges that change nothing
      (every run after the first) still report "nothing (already
      complete)" and still take the early-return: no git churn.
      Verified by running main() --commit against fixture repos for all
      three claim shapes (in-pending / never-queued / rejected) and
      re-running each to confirm the second run is a clean no-op.

  v1.9.2 (2026-07-15) — two claim-merge/pending-queue bugs from the same root cause
    - Fix 1: KeyError crash when a claim resolves a pending figure.
      pending_refresh was computed earlier in the diff pass, before the
      claim-merge block dequeues resolved figures from `pending` —
      so it could still hold an id the dequeue had just removed. The
      later refresh loop's new_pending_by_id[fid] lookup then KeyError'd
      and crashed --commit after the report had already printed and
      images had already downloaded (run #125: 'tauraton-14049').
      pending_refresh now has claimed_ids subtracted alongside
      new_candidates, so a figure claimed and dequeued in the same run
      is no longer also treated as needing an in-queue refresh.
    - Fix 2: figures-pending.json on disk never updated for a claim-only
      run. With fix 1 in place, run #126 completed cleanly and reported
      "0 in pending queue" / "2 resolved from pending queue" — correct,
      in memory. But the file WRITE was still gated on
      `if new_for_pending or pending_refresh`, and a claim-only run (no
      brand-new figures, and — post fix 1 — the claimed ids no longer in
      pending_refresh either) satisfies neither. figures-pending.json on
      disk was therefore never rewritten, so `git add` in the workflow's
      commit step staged a byte-identical file, `git diff --cached
      --quiet` found nothing, and the commit/push (and the Pages
      rebuild it would trigger) never happened — despite the run log
      showing success and the correct dequeue count. The write guard now
      also fires on `claim_resolved_pending`, the third way `pending`
      can legitimately change.

  v1.9.1 (2026-07-15) — claims trump the pending queue
    - v1.9 matched claims only against new_candidates, which had already
      subtracted pending and rejected ids — so a claimed figure that hit
      the pending queue before the claim was set would never merge, and
      REJECTING the pending copy (the intuitive editor move) would have
      blocked the merge permanently via rejected_ids. Claims now match
      against ALL scraped ids; a claimed figure in the pending queue is
      merged and dropped from the queue automatically, reported as
      "[was in pending queue — removed]". Editor workflow for a claimed
      pending figure: do nothing — the next sync resolves it.

  v1.9 (2026-07-15) — manual-claim merge (opt-in af411 field)
    - A manual entry (id manual-*) may carry an integer `af411` field —
      set in the figures editor — meaning: "this AF411 product number IS
      this figure; when AF411 lists it, merge their data into me." When a
      scraped new candidate's trailing number matches a claim, it is NOT
      added as a new figure (no duplicate) and, as the one explicit
      exception to the never-modify policy (the claim itself is the
      user's written consent), the manual entry is updated in place:
      * fill-only-missing for identity fields (name, variant, faction,
        year, wave, series, group, image) — anything the user typed wins;
      * upc and retail always refresh when scraped (objective data, same
        rationale as the v1.6 upc backfill);
      * af411_id records the full scraped id (slug-num) so the app can
        deep-link the AF411 button for merged figures.
      Merges are reported loudly in the console and CI summary. The
      manual id stays canonical forever: collection entries and photos
      are keyed by it, so identity adoption would orphan user data.
    - Rename detection hardening: manual-* ids are excluded from the
      trailing-number map — a random manual code ending in a digit
      (…-mrfpdfy3 → "3") could previously collide with a genuine AF411
      number and misclassify it as a rename.

  v1.8 (2026-07-10) — AF411 rename detection
    - AF411 sometimes edits an existing product record in place; the URL
      name-slug (and therefore our slug-based id) changes but the trailing
      numeric id does not. Full-id matching treated the renamed record as
      brand-new and appended a duplicate (real case: 13924 shipped as both
      "Battle for Eternia" and "Grayskull and Snake Mountain Strongholds").
      "New" candidates whose trailing number already belongs to an existing
      or pending record are now classified as renames: suppressed from the
      new buckets, never queued, existing record untouched (never-modify
      policy), and reported loudly — in the console report and in the CI
      summary JSON — for the editor to reconcile manually.

  v1.7 (2026-06-21) — security/reliability audit
    - Atomic JSON writes. figures.json and figures-pending.json are now
      written via a temp file + os.replace() (see atomic_write_text), so a
      crash or CI-runner eviction mid-write can no longer leave a truncated
      file for the workflow's commit step to push.
    - Startup banner prints SCRIPT_VERSION for visual confirmation in CI logs.
    - Companion workflow bumped to v1.8: the commit/push and Discord steps
      gained a success() guard, and workflow_dispatch string inputs are now
      passed through env vars instead of being interpolated into the shell
      (script-injection hardening).

  v1.6 (2026-06-14)
    - UPC capture. New --upc flag fetches each figure's AF411 detail page and
      extracts its UPC barcode (the checklist pages used for normal scraping
      don't carry UPCs — only the per-figure detail pages do). Incremental:
      figures that already have a upc are skipped, so the first --upc run
      backfills the catalog and later runs only fetch genuinely new figures.
      --upc-limit N caps detail-page fetches per run for a gentle first pass.
      upc flows into new figures.json/pending records and is refreshed onto
      pending entries; the app (v6.83+) searches figure.upc, so a scanned or
      typed barcode jumps straight to the figure.

  v1.4 (2026-04-27)
    - Review queue. New figures route to figures-pending.json instead of
      figures.json. Existing figures still get metadata updates applied
      directly (only brand-new entries need review).
    - figures-rejected.json: optional list of slugs the editor has rejected.
      Skipped on every subsequent sync so they don't keep re-queueing.
    - --no-pending flag bypasses the queue (legacy behavior).
    - Companion: figures-editor.html — standalone web editor that reads
      the pending queue, lets you fix line/group/faction/loadout/etc., and
      downloads merged figures.json + loadouts.json + figures-rejected.json
      on approval.

  v1.3 (2026-04-27)
    - Line-override protection. Each scraped entry now also writes a
      `sourceLine` field equal to whatever AF411 said the line was. The
      active `line` field is whatever the user/maintainer set it to.
      If `line != sourceLine` on an existing entry, the script treats it
      as a manual override and never touches the `line` field again.
    - This solves: AF411 mis-categorizes Kids Core figures under
      "chronicles". Manually re-tagging them `line: "kids-core"` in
      figures.json now sticks across syncs.
    - Audit mode now reports every `line != sourceLine` entry — your
      master list of "what AF411 has wrong."
    - New chronicles entries are flagged in the audit report as
      potentially-Kids-Core, since AF411 buries them there with no
      structural marker.
    - One-time backfill: existing Kids Core figures need
      `sourceLine: "chronicles"` added so the protection kicks in. See
      MIGRATION section below.

  v1.2 (2026-04-27)
    - Kids Core line added to LINES (commented out — uncomment when AF411
      publishes the checklist page).
    - Group normalization: scraped group strings are passed through
      KIDS_CORE_GROUP_MAP before write, so AF411's labeling (likely
      "Kids Core Action Figures" etc.) maps to the canonical group names
      the app expects ("Action Figures", "Vehicles & Playsets", "Movie (2026)").
    - kids-core.json file is no longer maintained — Kids Core figures live
      in figures.json like every other line. App was updated in v6.16 to
      stop fetching the separate file.

  v1.5 (2026-05-01)
    - sourceGroup field. Parallel to sourceLine — tracks what AF411 says the
      group/subline is. If `group != sourceGroup` on an existing entry, the
      script treats it as a manual override and never overwrites `group` again.
      Fixes: a figure manually moved from "Chronicles" to "Exclusives" staying
      put across syncs even if AF411 still lists it under the old group.
    - Audit mode now reports group overrides alongside line overrides.
    - One-time backfill: existing figures with manual group corrections need
      `sourceGroup` added (same jq pattern as the sourceLine migration).


  For every Kids Core figure currently in figures.json that was originally
  scraped from AF411's chronicles page and hand-corrected to line:'kids-core',
  add `"sourceLine": "chronicles"` to the entry. After that, the script
  detects the line!=sourceLine mismatch and protects the entry forever.

  Quick way to find them all (jq):
    jq '[.[] | select(.line=="kids-core" and (has("sourceLine")|not))
        | .id]' figures.json

  Then bulk-add the field — example with jq:
    jq '(.[] | select(.line=="kids-core" and (has("sourceLine")|not)))
        |= . + {"sourceLine":"chronicles"}' figures.json > tmp.json \
        && mv tmp.json figures.json
"""

import argparse
import json
import os
import re
import sys
import time
import urllib.request
import urllib.error
from html.parser import HTMLParser
from pathlib import Path

# ─── Configuration ────────────────────────────────────────────────

# AUDIT FIX v1.7: bumped for visual confirmation in CI logs (printed in the
# startup banner below) and to ship atomic JSON writes — see atomic_write_text.
SCRIPT_VERSION = "v1.12.1"

BASE = "https://www.actionfigure411.com"
MOTU = "/masters-of-the-universe"


def atomic_write_text(path, text):
    """AUDIT FIX v1.7: write to a sibling temp file, fsync, then os.replace().

    The previous Path.write_text() was non-atomic: a process kill (or CI
    runner eviction) mid-write could leave a truncated figures.json on disk,
    which the workflow's commit step would then push. os.replace() is atomic
    on POSIX, so readers/committers only ever see the complete old file or the
    complete new file — never a partial one.
    """
    path = Path(path)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(text)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)

# Each line: (line_id for our app, AF411 checklist URL slug, AF411 series path segment)
LINES = [
    ("origins",         "origins-checklist.php",                    "origins"),
    ("masterverse",     "masterverse-checklist.php",                "masterverse"),
    ("chronicles",      "chronicles-checklist.php",                 "mattel-chronicles"),
    ("classics",        "mattel-classics-checklist.php",            "mattel-classics"),
    ("200x",            "mattel-200x-checklist.php",                "mattel-200x"),
    ("original",        "original-checklist.php",                   "original"),
    ("new-adventures",  "new-adventures-he-man-checklist.php",      "new-adventures-he-man"),
    ("mondo",           "mondo-checklist.php",                      "mondo"),
    ("super7",          "super7-checklist.php",                     "super7"),
    ("eternia-minis",   "eternia-minis-checklist.php",              "eternia-minis"),
    # v1.2: Kids Core. AF411 has not published a checklist page for this
    # line yet (line is too new). Uncomment when the page exists. The most
    # likely URL pattern based on AF411's other lines:
    # ("kids-core",       "kids-core-checklist.php",                  "kids-core"),
    # If AF411 uses a different slug, only this entry needs to change.
]

# v1.2: Kids Core group normalization.
# AF411 labels its bold-header groups verbosely (e.g. "Kids Core Action Figures").
# The MOTU Vault app's SUBLINES config recognizes shorter canonical names.
# This map normalizes the scraped group string before writing to figures.json,
# so each Kids Core figure lands in the right subline in the app.
#
# The app's recognized Kids Core groups (from state.js SUBLINES['kids-core']):
#   - "Action Figures"
#   - "Vehicles & Playsets"  (also accepts "Vehicles and Playsets")
#   - "Movie (2026)"         (also accepts "Movie")
#
# Any group string not matched here passes through unchanged.
KIDS_CORE_GROUP_MAP = {
    # Action figures — strip the "Kids Core" prefix
    "Kids Core Action Figures": "Action Figures",
    "Kids Core Figures": "Action Figures",
    "Action Figures": "Action Figures",
    # Vehicles & playsets — normalize all phrasings
    "Kids Core Vehicles & Playsets": "Vehicles & Playsets",
    "Kids Core Vehicles and Playsets": "Vehicles & Playsets",
    "Vehicles and Playsets": "Vehicles & Playsets",
    "Vehicles & Playsets": "Vehicles & Playsets",
    "Vehicles": "Vehicles & Playsets",
    "Playsets": "Vehicles & Playsets",
    # Movie line (the 2026 film tie-in figures)
    "Kids Core Movie": "Movie (2026)",
    "Kids Core Movie (2026)": "Movie (2026)",
    "Movie": "Movie (2026)",
    "Movie (2026)": "Movie (2026)",
    "2026 Movie": "Movie (2026)",
}

# v1.3: Chronicles group normalization.
# AF411 checklist bold headers (after stripping " Checklist" suffix):
#   "Movie Action Figures"  → "Movie"
#   "Core Action Figures"   → "Core (Non-Movie)"
#   "Action Figures"        → "Core (Non-Movie)"  (fallback)
# The canonical group names come from state.js SUBLINES['chronicles'].
CHRONICLES_GROUP_MAP = {
    "movie action figures": "Movie",
    "movie figures":        "Movie",
    "movie":                "Movie",
    "core action figures":  "Core (Non-Movie)",
    "core figures":         "Core (Non-Movie)",
    "action figures":       "Core (Non-Movie)",
}

def normalize_group(line_id, raw_group):
    """v1.2: Map AF411-scraped group strings to canonical app group names.
    v1.3: Chronicles group normalization added."""
    if not raw_group:
        return raw_group
    if line_id == "kids-core":
        return KIDS_CORE_GROUP_MAP.get(raw_group.strip(), raw_group.strip())
    if line_id == "chronicles":
        return CHRONICLES_GROUP_MAP.get(raw_group.strip().lower(), "Core (Non-Movie)")
    return raw_group

# Faction keywords to auto-classify (best-effort from name/group)
FACTION_KEYWORDS = {
    "Evil Horde":       ["hordak", "grizzlor", "leech", "mantenna", "modulok",
                         "multi-bot", "dragstor", "hurricane", "horde", "imp",
                         "catra", "entrapta", "scorpia", "shadow weaver"],
    "Snake Men":        ["king hiss", "king hsss", "kobra khan", "tung lashor",
                         "rattlor", "squeeze", "sssqueeze", "snake", "serpentine"],
    "Great Rebellion":  ["she-ra", "bow", "glimmer", "frosta", "perfuma",
                         "mermista", "castaspella", "flutterina", "angella",
                         "netossa", "spinnerella", "sweet bee", "peekablue",
                         "adora", "princess of power", "rebellion", "etheria"],
    "Evil Warriors":    ["skeletor", "beast man", "evil-lyn", "trap jaw",
                         "tri-klops", "mer-man", "faker", "clawful", "whiplash",
                         "jitsu", "webstor", "kobra", "ninjor", "scare glow",
                         "stinkor", "spikor", "two bad", "blast-attak",
                         "blade", "saurod"],
    "Heroic Warriors":  ["he-man", "man-at-arms", "teela", "orko", "ram man",
                         "stratos", "buzz-off", "man-e-faces", "mekaneck",
                         "fisto", "roboto", "sy-klone", "snout spout",
                         "rio blast", "extendar", "gwildor", "sorceress",
                         "zodac", "moss man", "clamp champ"],
}

REPO_ROOT = Path(__file__).resolve().parent.parent  # assumes scripts/ is one level down
FIGURES_JSON = REPO_ROOT / "figures.json"
PENDING_JSON = REPO_ROOT / "figures-pending.json"   # v1.4: review queue for new figures
REJECTED_JSON = REPO_ROOT / "figures-rejected.json" # v1.4: slugs the editor said no to
IMAGES_DIR = REPO_ROOT / "images"  # v1.3: images moved to images/ subdirectory

# v1.1: fields that the scraper KNOWS about. Anything else on an existing entry
# (overrides, app-specific flags, manual annotations) is preserved verbatim
# during merge. Keep this list narrow to be data-loss-safe.
SCRAPER_FIELDS = {"name", "line", "group", "wave", "year", "retail", "slug"}

# v1.10.0 (#81): MANUAL_PATCHES removed — see the changelog at the top.

# ─── HTML Parser for Checklist Pages ──────────────────────────────

class ChecklistParser(HTMLParser):
    """
    Parses an AF411 checklist page.
    Each figure row has a link like:
      /masters-of-the-universe/origins/origins-action-figures/he-man-2393.php
    And table cells: Name, Wave, Year, Retail
    The current group/subline is in a bold header row above each table.
    """

    def __init__(self):
        super().__init__()
        self.figures = []
        self.current_group = ""
        self._in_link = False
        self._in_bold = False
        self._in_td = False
        self._bold_text = ""
        self._current_fig = None
        self._row_cells = []
        self._cell_text = ""
        self._link_href = ""
        self._link_text = ""
        self._in_row = False
        self._in_header_row = False

    def handle_starttag(self, tag, attrs):
        attrs_d = dict(attrs)
        if tag == "tr":
            self._in_row = True
            self._row_cells = []
            self._current_fig = None
            self._in_header_row = False
        elif tag == "td":
            self._in_td = True
            self._cell_text = ""
        elif tag == "a" and self._in_td:
            href = attrs_d.get("href", "")
            if "/masters-of-the-universe/" in href and href.endswith(".php"):
                self._in_link = True
                self._link_href = href
                self._link_text = ""
        elif tag in ("b", "strong"):
            self._in_bold = True
            self._bold_text = ""

    def handle_data(self, data):
        if self._in_link:
            self._link_text += data
        if self._in_bold:
            self._bold_text += data
        if self._in_td:
            self._cell_text += data

    def handle_endtag(self, tag):
        if tag == "a" and self._in_link:
            self._in_link = False
        if tag in ("b", "strong") and self._in_bold:
            self._in_bold = False
            text = self._bold_text.strip()
            # v1.3: Strip trailing "Checklist" suffix — AF411 uses headers like
            # "Movie Action Figures Checklist" which the old filter excluded entirely.
            import re as _re
            text = _re.sub(r'\s*Checklist\s*$', '', text, flags=_re.I).strip()
            # Group headers are bold text inside table header-style rows
            # They look like "Movie Action Figures" or "Origins Action Figures" etc.
            if text and len(text) > 1:
                self._in_header_row = True
                self.current_group = text
        if tag == "td":
            self._in_td = False
            self._row_cells.append(self._cell_text.strip())
        if tag == "tr" and self._in_row:
            self._in_row = False
            if not self._in_header_row and self._link_href:
                self._extract_figure()

    def _extract_figure(self):
        """Build a figure dict from the collected row data."""
        # Extract AF411 ID and slug from URL
        # e.g. /masters-of-the-universe/origins/origins-action-figures/he-man-2393.php
        match = re.search(r'/([a-z0-9-]+)-(\d+)\.php$', self._link_href)
        if not match:
            return

        name_slug = match.group(1)
        af411_id = int(match.group(2))
        slug = f"{name_slug}-{af411_id}"
        name = self._link_text.strip()

        # Parse row cells: typically [checkbox, Name, Wave, Year, Retail]
        # but the structure varies — find wave/year/retail by pattern
        wave = ""
        year = None
        retail = None

        for cell in self._row_cells:
            cell = cell.strip()
            if not cell or cell == name:
                continue
            # Year: 4-digit number
            if re.match(r'^(19|20)\d{2}$', cell):
                year = int(cell)
            # Retail: starts with $ or is a decimal number
            elif cell.startswith('$'):
                try:
                    retail = float(cell.replace('$', '').replace(',', ''))
                except ValueError:
                    pass
            # Wave: small number or text like "1", "2", "SDCC"
            elif re.match(r'^\d{1,2}[a-z]?$', cell, re.I) and not year:
                wave = cell

        self.figures.append({
            "af411_id": af411_id,
            "slug": slug,
            "name": name,
            "group": self.current_group,
            "wave": wave,
            "year": year,
            "retail": retail,
            "af411_url": self._link_href,
        })

        # Reset for next row
        self._link_href = ""
        self._link_text = ""


def fetch_page(url, retries=3, delay=2):
    """Fetch a URL with retries and polite delay."""
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={
                "User-Agent": "MOTUVault-Sync/1.0 (catalog update bot)",
                "Accept": "text/html",
            })
            with urllib.request.urlopen(req, timeout=30) as resp:
                return resp.read().decode("utf-8", errors="replace")
        except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError) as e:
            print(f"  ⚠ Attempt {attempt+1} failed for {url}: {e}")
            if attempt < retries - 1:
                time.sleep(delay * (attempt + 1))
    return None


def scrape_line(line_id, checklist_slug, series_path):
    """Scrape all figures for one line from its AF411 checklist page."""
    url = f"{BASE}{MOTU}/{checklist_slug}"
    print(f"  Fetching {line_id}: {url}")

    html = fetch_page(url)
    if not html:
        print(f"  ✗ Could not fetch {line_id}")
        return []

    parser = ChecklistParser()
    parser.feed(html)

    # Attach line_id to each figure, normalize group strings
    for fig in parser.figures:
        fig["line"] = line_id
        fig["id"] = fig["slug"]  # Use slug as the app ID
        # v1.2: normalize group names per-line (Kids Core needs this)
        fig["group"] = normalize_group(line_id, fig.get("group", ""))

    print(f"  ✓ Found {len(parser.figures)} figures in {line_id}")
    return parser.figures


# ── v1.11.0: build-a-figure (BAF) titles ──────────────────────────────
_BAF_WORD = r"(?:baf|build[\s-]*a[\s-]*figure)"
_BAF_TOKEN_RE = re.compile(r"\b" + _BAF_WORD + r"\b", re.I)
_BAF_ENTRY_RE = re.compile(r"^(?P<base>.+?)\s*(?:\(\s*" + _BAF_WORD + r"\s*\)|[-\u2013:]?\s*" + _BAF_WORD + r")\s*$", re.I)
_BAF_ENTRY_PREFIX_RE = re.compile(r"^\s*" + _BAF_WORD + r"\s*[-\u2013:]?\s*(?P<base>.+?)\s*$", re.I)
_BAF_FILLER = {"w", "w/", "with", "includes", "including", "incl", "piece", "pieces", "part", "parts", "&", "+", "and", "-", "\u2013"}
_BAF_PART_WORDS = {"left", "right", "upper", "lower", "head", "torso", "chest", "body", "waist", "arm", "arms",
                   "leg", "legs", "foot", "feet", "hand", "hands", "wing", "wings", "tail", "back", "shoulder",
                   "shoulders", "weapon", "pack", "base", "helmet", "armor", "armour"}


def _baf_key(name):
    return re.sub(r"[^a-z0-9]", "", _BAF_TOKEN_RE.sub("", re.sub(r"\([^)]*\)", lambda m: m.group(0) if _BAF_TOKEN_RE.search(m.group(0)) else "", (name or "").lower())))


def split_baf_title(title):
    """Split an AF411 title into (clean_name, baf_name, part, is_entry).

    "Metal-Boto (BAF)" / "Metal-Boto BAF" / "Build-A-Figure Metal-Boto"
        -> ("Metal-Boto (BAF)", None, None, True)
    "Leonardo w/ Metal-Boto BAF Head" -> ("Leonardo", "Metal-Boto", "Head", False)
    "Raphael (BAF Piece)"             -> ("Raphael", None, None, False)
    A title with no BAF wording comes back unchanged."""
    t = re.sub(r"\s+", " ", (title or "").strip())
    if not _BAF_TOKEN_RE.search(t):
        return t, None, None, False
    m = _BAF_ENTRY_RE.match(t) or _BAF_ENTRY_PREFIX_RE.match(t)
    if m and not re.search(r"(?:\bw/|\bwith\b|\bpieces?\b|\bparts?\b|\(|\))", m.group("base"), re.I):
        return f"{m.group('base').strip(' -:')} (BAF)", None, None, True
    # Part figure: the name ends where the BAF qualifier starts — at a "(" that
    # holds the BAF word, at "w/" / "with" / " - " before it, or at the word itself.
    tok = _BAF_TOKEN_RE.search(t)
    starts = [tok.start()]
    for mm in re.finditer(r"\(|\bw/|\bwith\b|\s[-\u2013]\s", t, re.I):
        if mm.start() < tok.start():
            starts.append(mm.start())
    cut = min(st for st in starts if st > 0) if any(st > 0 for st in starts) else tok.start()
    # A "(...)" before the qualifier that does NOT hold the BAF word belongs to the name ("Leonardo (Reptile Wars) w/ BAF").
    for pm in re.finditer(r"\([^)]*\)", t):
        if pm.start() == cut and not _BAF_TOKEN_RE.search(pm.group(0)):
            nxt = [st for st in starts if st > pm.end() - 1]
            cut = min(nxt) if nxt else cut
    name = t[:cut].strip(" -\u2013:,(")
    qual = t[cut:]
    words = [w for w in re.split(r"[\s()]+", _BAF_TOKEN_RE.sub(" ", qual)) if w]
    words = [w for w in words if w.lower().strip(",.") not in _BAF_FILLER]
    part_words = []
    while words and words[-1].lower().strip(",.") in _BAF_PART_WORDS:
        part_words.insert(0, words.pop())
    if "of" in [w.lower() for w in words]:            # "Left Arm of Metal-Boto"
        i = [w.lower() for w in words].index("of")
        if all(w.lower() in _BAF_PART_WORDS for w in words[:i]):
            part_words, words = words[:i], words[i + 1:]
    baf_name = " ".join(words).strip(" -,") or None
    part = " ".join(part_words) or None
    return (name or t), baf_name, part, False


def apply_baf_titles(scraped, known):
    """Clean BAF wording out of scraped names (in place) and work out a
    suggested bafOf / bafPart for part figures. `known` = catalog + pending
    records, so a BAF entry already in either can be matched."""
    for s in scraped:
        raw = s.get("name", "")
        clean, baf_name, part, is_entry = split_baf_title(raw)
        if clean != raw:
            s["_sourceTitle"] = raw
            s["name"] = clean
        # A part figure is one whose title had BAF wording that wasn't its own name.
        s["_baf"] = (baf_name, part) if (not is_entry and clean != raw) else None
    entries = [f for f in list(known) + list(scraped) if re.search(r"\((?:baf|build[\s-]*a[\s-]*figure)\)", f.get("name", ""), re.I)]
    by_key = {}
    for e in entries:
        by_key.setdefault(_baf_key(e["name"]), e)
    for s in scraped:
        if not s.get("_baf"):
            continue
        baf_name, part = s["_baf"]
        hit = by_key.get(_baf_key(baf_name)) if baf_name else None
        if not hit and not baf_name:
            same = [e for e in entries if e.get("line") == s.get("line") and (e.get("group") or "") == (s.get("group") or "")
                    and e.get("year") == s.get("year") and e.get("id") != s.get("id")]
            if len({e["id"] for e in same}) == 1:
                hit = same[0]
        if hit and hit.get("id") != s.get("id"):
            s["_bafOfSuggested"] = hit["id"]
        if part:
            s["_bafPartSuggested"] = part


def guess_faction(name, group):
    """Best-effort faction classification from name and group."""
    combined = f"{name} {group}".lower()
    for faction, keywords in FACTION_KEYWORDS.items():
        for kw in keywords:
            if kw in combined:
                return faction
    return "Other"


JPEG_MAGIC = b"\xff\xd8\xff"   # v1.10.0 (#79)


def download_image(slug, af411_url):
    """
    Download the figure image from AF411.
    Image URL pattern: /masters-of-the-universe/images/{slug}.jpg
    """
    # Build image URL from the figure's page URL path
    img_url = f"{BASE}{MOTU}/images/{slug}.jpg"
    dest = IMAGES_DIR / f"{slug}.jpg"

    IMAGES_DIR.mkdir(exist_ok=True)  # v1.3: create images/ if it doesn't exist yet

    if dest.exists():
        # v1.10.0 (#79): an error page saved by an older run is not an image —
        # replace it instead of keeping it forever.
        try:
            with open(dest, "rb") as fh:
                if fh.read(3) == JPEG_MAGIC:
                    return True  # Already have it
        except OSError:
            return True
        print(f"    ⚠ {dest.name} is not a JPEG — downloading again")

    try:
        req = urllib.request.Request(img_url, headers={
            "User-Agent": "MOTUVault-Sync/1.0",
            "Referer": f"{BASE}{af411_url}",
        })
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = resp.read()
            ctype = (resp.headers.get("Content-Type") or "").lower()
            if len(data) < 1000:  # Probably a 404 placeholder
                print(f"    ⚠ Image too small for {slug}, likely missing")
                return False
            # v1.10.0 (#79): a Cloudflare challenge or HTML error page is
            # several KB with status 200 — check what it actually is.
            if data[:3] != JPEG_MAGIC or (ctype and not ctype.startswith("image/")):
                print(f"    ⚠ Not a JPEG for {slug} ({ctype or 'no content-type'}), skipped")
                if dest.exists() and dest.read_bytes()[:3] != JPEG_MAGIC:
                    dest.unlink()
                return False
            dest.write_bytes(data)
            return True
    except Exception as e:
        print(f"    ⚠ Image download failed for {slug}: {e}")
        return False


# ─── v1.6: UPC enrichment ─────────────────────────────────────────
# The checklist pages the scraper normally reads do NOT carry UPCs — those
# live on each figure's individual detail page, in a line that reads like:
#   <strong>UPC</strong>: 065616000011 <strong>Series:</strong> Original ...
# So UPC capture costs one extra request PER FIGURE. To keep that cost sane,
# enrichment is opt-in (--upc) and incremental: we only fetch the detail page
# for figures that don't already have a upc, so the first run backfills and
# later runs touch only genuinely new figures.
#
# v1.6.1: the detail-page HTML wraps the label in tags (<b>/<strong>) and uses
# &nbsp; entities, so a naive "UPC...digits" regex on raw HTML never matched
# (captured 0/50 on the first live run). We now strip tags + decode entities
# into plain text first, THEN match — the same clean-text form the format was
# verified against. The "12–14 digit number near a UPC label" pattern is the
# primary; a bare 12-digit fallback is intentionally NOT used (too many false
# positives from ASINs/DPCIs/prices).
import html as _html_mod

_TAG_RE = re.compile(r'<[^>]+>')
_UPC_LABEL_RE = re.compile(r'UPC\b[^0-9]{0,12}(\d{8,14})', re.I)

def _page_to_text(raw):
    """Strip HTML tags + decode entities + collapse whitespace → plain text."""
    txt = _TAG_RE.sub(' ', raw)
    txt = _html_mod.unescape(txt)
    txt = re.sub(r'\s+', ' ', txt)
    return txt

def extract_upc(raw_html):
    """Pull a UPC out of a detail page's raw HTML. Returns the digit string or
    None. Exposed separately from fetch so it's unit-testable without network."""
    if not raw_html:
        return None
    text = _page_to_text(raw_html)
    m = _UPC_LABEL_RE.search(text)
    return m.group(1) if m else None

def fetch_upc(af411_url, debug=False):
    """Fetch a figure's detail page and extract its UPC (8–14 digits).
    Returns the UPC string, or None if the page can't be read or has none.
    When debug=True and no UPC is found, prints a snippet around the first
    'UPC' occurrence so a format change is easy to diagnose from CI logs."""
    url = af411_url if af411_url.startswith("http") else f"{BASE}{af411_url}"
    raw = fetch_page(url)
    if not raw:
        return None
    upc = extract_upc(raw)
    if upc is None and debug:
        text = _page_to_text(raw)
        i = text.lower().find('upc')
        if i >= 0:
            print(f"      [debug] context: …{text[max(0,i-20):i+40]}…")
        else:
            print(f"      [debug] no 'UPC' substring on page ({len(text)} chars of text)")
    return upc


def enrich_upcs(figs, existing_by_id, delay, limit=None):
    """Populate `upc` on the given scraped figures. Skips any figure that
    already has a upc (on the scraped record or its existing figures.json
    counterpart). Polite delay between detail-page fetches. `limit` caps how
    many detail pages we'll fetch in one run (None = no cap)."""
    need = []
    for f in figs:
        if f.get("upc"):
            continue
        prior = existing_by_id.get(f["id"])
        if prior and prior.get("upc"):
            f["upc"] = prior["upc"]   # carry forward, no fetch needed
            continue
        if f.get("af411_url"):
            need.append(f)
    if limit is not None:
        need = need[:limit]
    if not need:
        print("  ✓ UPC: nothing to fetch (all figures already have one)")
        return 0
    print(f"  🏷  UPC: fetching {len(need)} detail page(s)…")
    got = 0
    misses = 0
    for i, f in enumerate(need):
        # Print page-context for the first few misses only, so a format change
        # is visible in CI logs without flooding them.
        upc = fetch_upc(f["af411_url"], debug=(misses < 5))
        if upc:
            f["upc"] = upc
            got += 1
            print(f"    + {f['id']}: {upc}")
        else:
            print(f"    – {f['id']}: no UPC found")
            misses += 1
        if i < len(need) - 1:
            time.sleep(delay)
    print(f"  ✓ UPC: captured {got}/{len(need)}")
    return got


def upc_key(upc):
    """The part of a barcode that names the product: the same for a UPC-12, an
    EAN-13 and a GTIN-14 (a carton's extra first digit changes the check digit)."""
    d = re.sub(r"\D", "", str(upc or ""))
    return d.zfill(14)[1:13] if 11 <= len(d) <= 14 else None


def claim_by_upc(scraped_by_id, fids, entries, delay, limit=40, fetch=None):
    """v1.12.0: a figure queued by sync_retail.py (or added by hand) exists before
    AF411 lists it. When AF411 then does, its barcode says they are the same: set
    the entry's `af411` number, exactly what the owner's "AF411 #" claim does, and
    the claim merge in main() takes it from there.

    Only entries with a barcode and no AF411 link yet can be claimed, and only by
    one AF411 figure each. The checklist has no barcodes, so each new figure's
    page is read once — a handful on an ordinary day. A figure whose page had no
    barcode is asked about again while it waits in the review queue. `fids` are
    taken in the order given. Returns [(fid, entry id)]."""
    open_ = {}
    for f in entries:
        k = upc_key(f.get("upc"))
        if k and str(f.get("id", "")).startswith("manual-") and not f.get("af411") and not f.get("af411_id"):
            open_.setdefault(k, []).append(f)
    if not open_:
        return []
    fetch = fetch or fetch_upc
    claims, fetched = [], 0
    for fid in fids:
        s = scraped_by_id[fid]
        num = re.search(r"(\d+)$", fid)
        if not num:
            continue
        if not s.get("upc") and s.get("af411_url") and fetched < limit:
            if fetched:
                time.sleep(delay)
            fetched += 1
            s["upc"] = fetch(s["af411_url"])
        hits = open_.get(upc_key(s.get("upc")), [])
        if len(hits) == 1 and not hits[0].get("af411"):
            hits[0]["af411"] = int(num.group(1))
            claims.append((fid, hits[0]["id"]))
        elif len(hits) > 1:
            print(f"  ⚠ {fid}: UPC {s['upc']} is on {len(hits)} entries ({', '.join(h['id'] for h in hits)}), not merged")
    return claims


# ─── Main ─────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="MOTU Vault AF411 Sync")
    parser.add_argument("--commit", action="store_true",
                        help="Actually update figures.json and download images")
    parser.add_argument("--audit", action="store_true",
                        help="Detailed comparison report only")
    parser.add_argument("--line", type=str, default=None,
                        help="Sync only this line (e.g. 'origins')")
    parser.add_argument("--delay", type=float, default=1.5,
                        help="Seconds between page fetches (be polite)")
    parser.add_argument("--no-pending", action="store_true",
                        help="v1.4: write new figures directly to figures.json "
                             "instead of routing them to the review queue.")
    parser.add_argument("--upc", action="store_true",
                        help="v1.6: also fetch each figure's detail page to capture "
                             "its UPC barcode. Incremental — skips figures that "
                             "already have a upc. Costs one request per new figure.")
    parser.add_argument("--upc-limit", type=int, default=None,
                        help="v1.6: cap how many UPC detail-pages to fetch this run "
                             "(useful for a gentle first backfill, e.g. --upc-limit 50).")
    args = parser.parse_args()

    print("═" * 60)
    print(f"  MOTU Vault — AF411 Catalog Sync  {SCRIPT_VERSION}")
    print("═" * 60)

    # Load existing figures.json
    existing = []
    if FIGURES_JSON.exists():
        try:
            existing = json.loads(FIGURES_JSON.read_text())
            print(f"\n📂 Loaded {len(existing)} existing figures from figures.json")
        except (json.JSONDecodeError, UnicodeDecodeError, OSError) as e:
            # v1.10.0 (#76): never "start fresh" — that wrote [] over the catalog.
            print(f"✗ Could not read figures.json ({e}). Nothing written; fix the file first.")
            sys.exit(2)
        if not isinstance(existing, list):
            print("✗ figures.json is not a list. Nothing written.")
            sys.exit(2)

    existing_by_id = {f["id"]: f for f in existing}
    existing_ids = set(existing_by_id.keys())

    # v1.4: Load review queue (figures awaiting editor approval)
    pending = []
    if PENDING_JSON.exists():
        try:
            pending = json.loads(PENDING_JSON.read_text())
            print(f"📋 Loaded {len(pending)} figures already in pending queue")
        except (json.JSONDecodeError, UnicodeDecodeError, OSError) as e:
            print(f"✗ Could not read figures-pending.json ({e}). Nothing written; fix the file first.")   # v1.10.0 (#76)
            sys.exit(2)
    pending_by_id = {f["id"]: f for f in pending}
    pending_ids = set(pending_by_id.keys())

    # v1.4: Load rejection list (slugs the editor has explicitly said no to).
    # Without this, every nightly run would re-queue rejected figures forever.
    rejected_ids = set()
    if REJECTED_JSON.exists():
        try:
            rj = json.loads(REJECTED_JSON.read_text())
            # Accept either ["slug",...] or {"rejected":["slug",...]}
            rejected_ids = set(rj if isinstance(rj, list) else rj.get("rejected", []))
            print(f"🚫 {len(rejected_ids)} figures permanently rejected (will be skipped)")
        except (json.JSONDecodeError, UnicodeDecodeError, OSError, AttributeError) as e:
            print(f"✗ Could not read figures-rejected.json ({e}). Nothing written; fix the file first.")   # v1.10.0 (#76)
            sys.exit(2)

    # Scrape AF411
    print(f"\n🔍 Scraping AF411...\n")
    all_scraped = []
    lines_to_scrape = LINES
    if args.line:
        lines_to_scrape = [(lid, cs, sp) for lid, cs, sp in LINES if lid == args.line]
        if not lines_to_scrape:
            print(f"✗ Unknown line '{args.line}'. Valid: {', '.join(l[0] for l in LINES)}")
            sys.exit(1)

    scrape_problems = []   # v1.10.0 (#78)
    for i, (line_id, checklist_slug, series_path) in enumerate(lines_to_scrape):
        figs = scrape_line(line_id, checklist_slug, series_path)
        all_scraped.extend(figs)
        # v1.10.0 (#78): a blocked or restructured page used to look like
        # "nothing new". Compare with what the catalog already has.
        have = sum(1 for f in existing if f.get("line") == line_id and f.get("source", "af411") in ("af411", None, ""))
        if not figs:
            scrape_problems.append(f"{line_id}: 0 figures scraped (catalog has {have})")
        elif have >= 10 and len(figs) < have * 0.5:
            scrape_problems.append(f"{line_id}: {len(figs)} figures scraped, catalog has {have}")
        if i < len(lines_to_scrape) - 1:
            time.sleep(args.delay)
    if scrape_problems:
        print("\n✗ The scrape looks incomplete — nothing written:")
        for pr in scrape_problems:
            print(f"    • {pr}")
        print("  (AF411 may be blocking the bot, or a page changed. Re-run later or check the page.)")
        sys.exit(3)

    # v1.6: optional UPC enrichment. Runs against everything just scraped,
    # but only fetches detail pages for figures that still lack a upc (new
    # ones, plus a one-time backfill of existing figures missing it).
    if args.upc:
        print(f"\n🏷  UPC enrichment…\n")
        enrich_upcs(all_scraped, existing_by_id, args.delay, limit=args.upc_limit)

    # v1.11.0: BAF wording out of names, suggested bafOf for part figures.
    apply_baf_titles(all_scraped, list(existing) + list(pending))

    scraped_by_id = {f["id"]: f for f in all_scraped}
    scraped_ids = set(scraped_by_id.keys())

    # ── Diff ──────────────────────────────────────────────────────
    # v1.4: bucket scraped figures into 4 categories:
    #   - skipped_rejected: editor said no, ignore forever
    #   - pending_refresh: already in queue, refresh metadata
    #   - new_for_pending: brand new, route to review queue
    #   - new_for_existing: with --no-pending, new figures bypass the queue
    # Existing-figure metadata diffs (figures.json) handled separately below.
    skipped_rejected = scraped_ids & rejected_ids
    pending_refresh = scraped_ids & pending_ids
    new_candidates = scraped_ids - existing_ids - pending_ids - rejected_ids

    # v1.8: AF411 rename detection. AF411 occasionally EDITS an existing
    # product record; the URL name-slug (and therefore our slug-based id)
    # changes while the trailing AF411 numeric id stays stable. Matching by
    # full id treated the renamed record as brand-new, producing a duplicate
    # entry for the same product. Real case: 13924 — our captured "Battle
    # for Eternia" was renamed by AF411 to "Grayskull and Snake Mountain
    # Strongholds"; the sync appended it as a second figure, and the dupe
    # shipped (caught later by the v7.41 share-link audit, where the two
    # colliding trailing ids broke want-list encoding). The numeric id is
    # the true identity: any "new" candidate whose trailing number already
    # belongs to an existing or pending record is a rename, not a new
    # figure. Per the never-modify policy the existing record is left
    # untouched — the rename is suppressed from the new buckets and
    # reported loudly for the editor to reconcile by hand (adopt the new
    # name/fields or keep the local ones; either way, no duplicate).
    def _af411_num(fid):
        m = re.search(r"(\d+)$", fid or "")
        return int(m.group(1)) if m else None

    # v1.12.0: barcode claims first, so they go through the same merge below.
    # Figures AF411 merely renamed aren't new; their pages aren't read again.
    _known_nums = {_af411_num(f.get("id")) for f in existing + pending if not str(f.get("id", "")).startswith("manual-")}
    _claimed_nums = {f.get("af411") for f in existing + pending}
    # A queued AF411 figure is checked too, after the new ones: its barcode may
    # not have been on its page the day it was queued. One it has saved is used as is.
    _queued = sorted(fid for fid in pending_refresh if not fid.startswith("manual-") and _af411_num(fid) not in _claimed_nums)
    for f in pending:
        if f.get("id") in _queued and f.get("upc") and not scraped_by_id[f["id"]].get("upc"):
            scraped_by_id[f["id"]]["upc"] = f["upc"]
    upc_claims = claim_by_upc(
        scraped_by_id,
        sorted(fid for fid in new_candidates if _af411_num(fid) not in _known_nums and _af411_num(fid) not in _claimed_nums) + _queued,
        existing + pending, args.delay)
    for fid, target_id in upc_claims:
        print(f"  ⇄ same barcode: '{fid}' is '{target_id}'")

    # v1.9: manual-claim merge. See header changelog for the policy.
    # v1.12.0: figures still in the review queue can hold a claim too.
    claimed_by_num = {}
    for f in existing + pending:
        if str(f.get("id", "")).startswith("manual-") and isinstance(f.get("af411"), int):
            claimed_by_num.setdefault(f["af411"], f)

    # NOTE: the final combined figure list later in main() is named
    # `merged` — this report list is deliberately `claim_merged` to
    # avoid shadowing it (caught in review: the collision would have
    # serialized these tuples into figures.json).
    # v1.9.1: claims are matched against ALL scraped ids, not just
    # new_candidates. new_candidates already subtracted pending and
    # rejected ids, so a claimed figure that reached the pending queue
    # (or was rejected) before the claim was set would NEVER merge —
    # and rejecting a pending copy would have blocked the merge
    # permanently. Claims trump the queue: the merge fires wherever the
    # number is found, and a pending copy is dropped from the queue
    # automatically (reported as such). The correct editor workflow for
    # a claimed figure sitting in pending is therefore: do nothing —
    # the next sync run resolves it.
    MERGE_FILL_ONLY = ("name", "variant", "faction", "year", "wave", "series", "group", "image")
    MERGE_ALWAYS = ("upc", "retail")
    claim_merged = []   # (scraped_id, manual_id, [changed fields])
    claim_resolved_pending = []   # scraped ids dropped from the pending queue by a claim
    for fid in sorted(scraped_ids):
        n = _af411_num(fid)
        if n is None or n not in claimed_by_num:
            continue
        target, sf, changes = claimed_by_num[n], scraped_by_id.get(fid, {}), []
        for k in MERGE_FILL_ONLY:
            if not target.get(k) and sf.get(k):
                target[k] = sf[k]; changes.append(k)
        for k in MERGE_ALWAYS:
            if sf.get(k) and target.get(k) != sf.get(k):
                target[k] = sf[k]; changes.append(k)
        if target.get("af411_id") != fid:
            target["af411_id"] = fid; changes.append("af411_id")
        claim_merged.append((fid, target["id"], changes))
        if fid in pending_ids:
            claim_resolved_pending.append(fid)
    claimed_ids = {fid for fid, _, _ in claim_merged}
    # v1.9.3: the claims that actually WROTE something into a manual entry.
    # claim_merged is non-empty on every run once a claim exists (the merge
    # is re-evaluated from scratch each time and is idempotent), so it can't
    # gate anything by itself — but a merge with a non-empty `changes` list
    # has just mutated a figures.json record in memory, and that is a real,
    # unwritten change. See the v1.9.3 changelog: without this, the
    # "Everything is in sync!" early-return threw those merges away.
    claim_changed = [fid for fid, _, changes in claim_merged if changes]
    # v1.12.0: …or into an entry of the review queue, which is its own file.
    claim_changed_pending = [fid for fid, mid, changes in claim_merged if changes and mid in pending_ids]
    new_candidates -= claimed_ids
    # v1.9.2: pending_refresh was computed (line ~720) before claims are
    # resolved, so it can still hold ids this block is about to drop from
    # `pending` below. Left uncorrected, the refresh loop's
    # new_pending_by_id[fid] lookup KeyErrors on any figure that was both
    # due a metadata refresh AND claim-merged in the same run (real case:
    # #14049/#14050 — pending entries claimed the same sync that would
    # have refreshed them). Same fix shape as new_candidates above.
    pending_refresh -= claimed_ids
    if claim_resolved_pending:
        # v1.9.1: dissolve claimed figures out of the pending queue — the
        # merge already carried their data into the manual entry.
        pending = [f for f in pending if f.get("id") not in claimed_ids]
        pending_ids -= claimed_ids

    known_by_num = {}
    for f in existing + pending:
        # v1.9: manual ids are excluded — their random code can end in a
        # digit ("…-mrfpdfy3" → 3) and pollute the number map, so a real
        # AF411 product with that number would misclassify as a rename.
        if str(f.get("id", "")).startswith("manual-"):
            continue
        n = _af411_num(f.get("id"))
        if n is not None and n not in known_by_num:
            known_by_num[n] = f["id"]

    # v1.9.4: rename ACKNOWLEDGMENT. af411_id already means "AF411's
    # current id for me" (claim merges set it on manual entries; the app
    # deep-links the AF411 button with it for any figure). A NON-manual
    # figure carrying af411_id equal to a scraped candidate's id is an
    # acknowledged rename: the editor has recorded AF411's new slug, the
    # repo id stays canonical (ids are load-bearing — collection/photos
    # key on them), and the candidate is skipped SILENTLY instead of
    # being re-reported on every run forever.
    ack_by_scraped = {}
    for f in existing:
        if not str(f.get("id", "")).startswith("manual-") and f.get("af411_id"):
            ack_by_scraped[f["af411_id"]] = f["id"]

    renamed = []   # (scraped_id, known_id)
    acknowledged = []   # (scraped_id, existing_id) — silent, counted only
    for fid in sorted(new_candidates):
        if fid in ack_by_scraped:
            acknowledged.append((fid, ack_by_scraped[fid]))
            continue
        n = _af411_num(fid)
        if n is not None and n in known_by_num:
            renamed.append((fid, known_by_num[n]))
    new_candidates -= {fid for fid, _ in renamed}
    new_candidates -= {fid for fid, _ in acknowledged}

    new_for_pending = set() if args.no_pending else new_candidates
    new_for_existing = new_candidates if args.no_pending else set()

    new_ids = new_for_existing  # legacy alias used in commit block below
    removed_ids = existing_ids - scraped_ids if not args.line else set()  # Only flag removals on full sync
    # v1.9: existing figures are NEVER modified. Once a figure is in
    # figures.json it belongs to the user. AF411 data for new figures only.
    # v1.6 exception: existing figures missing a `upc` that we just captured.
    # UPC is objective data with no override concept, so it's safe to backfill
    # (only when --upc is set, only onto records that lack one). Computed here
    # so the "Everything is in sync!" early-return below doesn't skip the write
    # when the ONLY change this run is a batch of UPCs.
    upc_pending = set()
    if args.upc:
        upc_pending = {
            fid for fid in (scraped_ids & existing_ids)
            if scraped_by_id[fid].get("upc")
            and not existing_by_id[fid].get("upc")
        }
    updated = []
    line_overrides = []
    group_overrides = []

    # ── Report ────────────────────────────────────────────────────
    print(f"\n{'═' * 60}")
    print(f"  SYNC REPORT")
    print(f"{'═' * 60}")
    print(f"  AF411 total:        {len(all_scraped)}")
    print(f"  In figures.json:    {len(existing)}")
    print(f"  In pending queue:   {len(pending)}")
    print(f"  Permanently rejected: {len(rejected_ids)}")
    print(f"  ─" * 30)
    print(f"  New → pending queue: {len(new_for_pending)}")
    if args.no_pending:
        print(f"  New → figures.json:  {len(new_for_existing)}")
    if renamed:
        print(f"  ⚠ AF411 RENAMES (suppressed, action needed): {len(renamed)}")
    if acknowledged:
        print(f"  ✓ acknowledged renames skipped: {len(acknowledged)}")
    if claim_merged:
        print(f"  ⇄ MANUAL CLAIMS MERGED (af411 field): {len(claim_merged)}"
              + (f" ({len(claim_resolved_pending)} resolved from pending queue)" if claim_resolved_pending else ""))
    print(f"  Existing updated:    {len(updated)}")
    if args.upc:
        print(f"  UPC backfill (existing): {len(upc_pending)}")
    print(f"  Pending refreshed:   {len(pending_refresh)}")
    print(f"  Skipped (rejected):  {len(skipped_rejected)}")
    if not args.line:
        print(f"  Removed:             {len(removed_ids)}")
    print()

    new_to_show = new_for_pending or new_for_existing
    if claim_merged:
        print(f"  ── MANUAL CLAIMS MERGED (v1.9 af411 field) ──")
        print(f"  (No duplicates created; the manual entry stays canonical and")
        print(f"   absorbed AF411's data per the claim the editor recorded.)")
        for scraped_id, manual_id, changes in claim_merged:
            frm = " [was in pending queue — removed]" if scraped_id in claim_resolved_pending else ""
            print(f"    ⇄ #{_af411_num(scraped_id)}: '{manual_id}' absorbed '{scraped_id}'"
                  f" — updated: {', '.join(changes) if changes else 'nothing (already complete)'}{frm}")
    if renamed:
        print(f"  ── AF411 RENAMES DETECTED (same numeric id, new slug) ──")
        print(f"  (NOT queued or added — the existing record is untouched.")
        print(f"   Reconcile manually: adopt AF411's new name/fields onto the")
        print(f"   existing entry, or keep the local ones. See v1.8 note.)")
        for scraped_id, known_id in renamed:
            s = scraped_by_id[scraped_id]
            print(f"    ↻ #{_af411_num(scraped_id)}: '{known_id}' → AF411 now calls it "
                  f"'{s['name']}' ({scraped_id})")
            print(f"       → to acknowledge: set AF411 current id = '{scraped_id}' on"
                  f" '{known_id}' in the figures editor. The repo id stays canonical,"
                  f" this report stops, and the AF411 button deep-links correctly.")
        print()
    if new_to_show:
        bucket = "PENDING QUEUE" if new_for_pending else "figures.json (no-pending)"
        print(f"  ── NEW FIGURES → {bucket} ──")
        for fid in sorted(new_to_show):
            f = scraped_by_id[fid]
            print(f"    + [{f['line']}] {f['name']} (W{f['wave']}, {f['year']}) — {fid}")
        print()

    if updated and args.audit:
        print("  ── UPDATED FIELDS ──")
        for fid, changes in updated:
            print(f"    ~ {fid}: {', '.join(changes)}")
        print()

    if args.audit and group_overrides:
        print("  ── GROUP OVERRIDES (manual group != AF411 group) ──")
        for fid, local_g, af411_g in group_overrides:
            print(f"    ⊙ {fid}: group='{local_g}' (AF411 says '{af411_g}')")
        print()

    name_overrides = [
        (fid, e.get("name"), scraped_by_id[fid]["name"])
        for fid in scraped_ids & existing_ids
        for e in [existing_by_id[fid]]
        if "sourceName" in e and e.get("name") != e.get("sourceName")
    ]
    if args.audit and name_overrides:
        print("  ── NAME OVERRIDES (manual name != AF411 name) ──")
        for fid, local_n, af411_n in name_overrides:
            print(f"    ✏ {fid}: name='{local_n}' (AF411 says '{af411_n}')")
        print()

    if removed_ids and args.audit:
        print("  ── IN figures.json BUT NOT ON AF411 ──")
        print("  (These may be custom/manual additions — NOT auto-removed)")
        for fid in sorted(removed_ids):
            f = existing_by_id[fid]
            print(f"    ? [{f.get('line','')}] {f.get('name',fid)}")
        print()

    # v1.9.3: claim_changed is the fourth reason this run has real work to
    # do. A claim merge that filled/refreshed fields on a manual entry must
    # reach the write below even when it added nothing to any queue —
    # that is the ordinary claim path, not an edge case.
    # v1.15 PLACEMENT FIX — this block MUST stay ABOVE the "Everything is in
    # sync" early return below. af411-paths.json is derived from the SCRAPE,
    # not from the diff, so it has to be rewritten on every full commit run
    # even when no figure changed. It was originally placed AFTER that return,
    # so it only regenerated on runs that happened to have catalog work to do.
    # The 05:49 run on 2026-09-23 had claim merges and wrote the file; every
    # quiet run after it returned at "Everything is in sync!" and skipped the
    # block entirely — so the v1.14 coverage fix looked inert across several
    # green 30-second runs. Do NOT move this back below the return.
    # ── v1.10: af411-paths.json ────────────────────────────────────────
    # The app deep-links a figure as
    #   /masters-of-the-universe/{series}/{group}/{slug}.php
    # It has {slug} (the figure id) but NOT {series}/{group}. Those are
    # AF411's OWN taxonomy and do NOT match our line/subline names — every
    # "Cartoon Collection" figure lives under origins/origins-action-figures,
    # and our series ids differ too (chronicles → mattel-chronicles). The app
    # used to guess via a hand-written AF411_GROUP_SLUG const, which covered
    # 46 of 61 line|group combos and left 339 figures with no working link.
    #
    # The scraper has always parsed the real href (af411_url) to pull the id
    # out of it and then discarded the rest. We now keep the two path
    # segments and emit them as a tiny generated map — ~40 entries, a couple
    # of KB — instead of ~30 bytes on every one of 1,100+ figures. It is
    # regenerated every run, so an AF411 reorganization self-heals.
    if args.commit and not args.line:
        # v1.14 COVERAGE FIX. The first version keyed this map by the SCRAPED
        # line|group — i.e. AF411's own group headers. But openAF411 looks up
        # `fig.line + '|' + fig.group`, which is the OWNER's taxonomy, and the
        # two only coincide by accident (200x|Action Figures matches;
        # origins|Origins Action Figures vs our origins|Action Figures does
        # not). Result: the first generated file covered 43% of the catalog
        # and missed the largest groups outright — the exact 339-figure gap
        # this file exists to close. sourceGroup does not bridge it either
        # (tested: 44%), because it is mostly empty or a copy of group.
        #
        # So emit BOTH keys for every figure: the scraped one AND the one the
        # catalog actually uses, resolved per-figure through existing_by_id.
        # They point at the same path, the map stays a few KB, and a lookup
        # from either taxonomy hits.
        paths = {}
        # v1.16: a MANUAL entry that claims an AF411 figure (af411_id ==
        # scraped id) has a manual- id, so existing_by_id never finds it and
        # its line|group key was never emitted — every claimed figure in a
        # group made only of manual entries (Vintage Card Back, Battle of
        # Subternia) fell through to the AF411 index. Index by af411_id too.
        by_af411 = {f["af411_id"]: f for f in existing if f.get("af411_id")}
        for s_ in all_scraped:
            href = s_.get("af411_url") or ""
            m = re.search(r'/masters-of-the-universe/([a-z0-9-]+)/([a-z0-9-]+)/[a-z0-9-]+-\d+\.php$', href)
            if not m:
                continue
            path_val = f"{m.group(1)}/{m.group(2)}"
            keys = {f'{s_["line"]}|{s_.get("group") or ""}'}
            cur = existing_by_id.get(s_["id"]) or by_af411.get(s_["id"])
            if cur:
                keys.add(f'{cur.get("line") or s_["line"]}|{cur.get("group") or ""}')
            for key in keys:
                paths.setdefault(key, path_val)
        # v1.10.0 (#78): merge into the existing map — a line missing from this
        # scrape keeps its paths instead of losing every deep link.
        old_paths_file = REPO_ROOT / "af411-paths.json"
        if paths and old_paths_file.exists():
            try:
                old = json.loads(old_paths_file.read_text(encoding="utf-8")).get("paths", {})
                if isinstance(old, dict):
                    paths = {**old, **paths}
            except (json.JSONDecodeError, OSError, AttributeError):
                pass
        if paths:
            atomic_write_text(
                REPO_ROOT / "af411-paths.json",
                json.dumps({"version": 1, "paths": dict(sorted(paths.items()))},
                           indent=2, ensure_ascii=False) + "\n",
            )
            print(f"  ✓ af411-paths.json — {len(paths)} line|group deep-link paths")

    if not new_for_pending and not new_for_existing and not updated and not pending_refresh \
       and not upc_pending and not claim_resolved_pending and not claim_changed:
        print("  ✓ Everything is in sync!\n")
        return

    if not args.commit:
        print("  ℹ Dry run — use --commit to apply changes\n")
        return

    # ── Apply Changes ─────────────────────────────────────────────
    print("  📝 Applying changes...\n")

    # Build new figures list: start with existing, merge updates, add new
    merged = list(existing)
    merged_by_id = {f["id"]: f for f in merged}

    def build_new_fig(s, for_pending):
        out = {
            "id": s["id"],
            "name": s["name"],
            "sourceName": s["name"],             # v1.6: track AF411's name
            "line": s["line"],
            "sourceLine": s["line"],   # v1.3: track AF411's classification
            "group": s["group"] or "",           # v1.1: ensure string, never None
            "sourceGroup": s["group"] or "",     # v1.5: track AF411's group
            "wave": s["wave"] or "",
            "year": s["year"],                   # may be None if not parsed
            "retail": s["retail"] or 0,          # v1.1: default to 0 instead of None
            "slug": s["slug"],
            "faction": guess_faction(s["name"], s["group"]),
            "source": "af411",                   # v1.1: tag every new fig as AF411-sourced
        }
        if s.get("upc"):
            out["upc"] = s["upc"]                 # v1.6: barcode for app search
        if for_pending:
            out["_addedToPending"] = int(time.time())  # editor can sort by date
            # v1.11.0: BAF — the raw AF411 title and the suggestion for the editor to confirm.
            for k in ("_sourceTitle", "_bafOfSuggested", "_bafPartSuggested"):
                if s.get(k):
                    out[k] = s[k]
        return out

    img_downloaded = 0
    img_failed = 0

    # v1.4: refresh metadata of pending entries (in case AF411 corrected
    # something). DON'T touch line/group/faction on pending entries — the
    # user may have already started editing them. Only refresh objective
    # AF411 facts: name/wave/year/retail.
    new_pending = list(pending)
    new_pending_by_id = {f["id"]: f for f in new_pending}
    for fid in pending_refresh:
        s = scraped_by_id[fid]
        p = new_pending_by_id[fid]
        if s["name"]: p["name"] = s["name"]
        if s["wave"]: p["wave"] = s["wave"]
        if s["year"]: p["year"] = s["year"]
        if s.get("upc") and not p.get("upc"): p["upc"] = s["upc"]  # v1.6: backfill barcode
        if s["retail"] is not None: p["retail"] = s["retail"]

    # v1.4: brand-new figures route to pending queue (default) or directly
    # to figures.json (--no-pending flag).
    for fid in sorted(new_for_pending):
        s = scraped_by_id[fid]
        new_pending.append(build_new_fig(s, for_pending=True))
        print(f"  📷 Downloading image: {s['slug']}")
        if download_image(s["slug"], s.get("af411_url", "")):
            img_downloaded += 1
        else:
            img_failed += 1
        time.sleep(0.5)  # Be polite

    for fid in sorted(new_for_existing):
        s = scraped_by_id[fid]
        merged.append(build_new_fig(s, for_pending=False))
        print(f"  📷 Downloading image: {s['slug']}")
        if download_image(s["slug"], s.get("af411_url", "")):
            img_downloaded += 1
        else:
            img_failed += 1
        time.sleep(0.5)

    # v1.6: UPC backfill onto EXISTING figures. The sync's core rule is that
    # existing records are never modified (v1.9) — that protects manual
    # line/group/name overrides. UPC is different: it's objective AF411 data
    # with no user-override concept, and it's the whole point of an --upc run.
    # So we make a narrow exception: write ONLY the `upc` field, ONLY onto
    # existing figures that don't already have one. An existing upc is never
    # overwritten, so a hand-corrected barcode survives future syncs.
    upc_backfilled = 0
    if args.upc:
        for fid in scraped_ids & existing_ids:
            s = scraped_by_id[fid]
            new_upc = s.get("upc")
            if not new_upc:
                continue
            tgt = merged_by_id.get(fid)
            if tgt is not None and not tgt.get("upc"):
                tgt["upc"] = new_upc
                upc_backfilled += 1
        if upc_backfilled:
            print(f"  🏷  UPC: backfilled {upc_backfilled} existing figure(s)")
        else:
            print(f"  🏷  UPC: no existing figures needed a backfill")

    # Sort by line then name for clean diffs
    line_order = {l[0]: i for i, l in enumerate(LINES)}
    merged.sort(key=lambda f: (line_order.get(f.get("line", ""), 99), f.get("name", "")))

    # Write figures.json (AUDIT FIX v1.7: atomic — temp file + os.replace)
    # v1.10.0 (#76): the catalog only grows here; a big drop means a bug.
    if existing and len(merged) < len(existing) * 0.9:
        print(f"✗ figures.json would shrink from {len(existing)} to {len(merged)} figures. Nothing written.")
        sys.exit(2)
    atomic_write_text(FIGURES_JSON, json.dumps(merged, indent=2, ensure_ascii=False))
    print(f"\n  ✓ Wrote {len(merged)} figures to figures.json")

    # v1.4: write pending queue (only if it changed). When no new figures
    # were added and no pending entries were refreshed, skip the write to
    # avoid spurious git churn.
    # v1.9.2: a claim merge can shrink `pending` (figures dequeued by
    # claim_resolved_pending, see above) without adding to new_for_pending
    # or pending_refresh — neither bucket describes "removed via claim."
    # Missing that case here left new_pending computed and reported
    # correctly (console + CI summary both showed the dequeue) while the
    # actual file on disk was never rewritten, so the claimed figures
    # stayed committed in figures-pending.json despite the run reporting
    # "0 in pending queue." Any of the three reasons the queue can change
    # must trigger the write.
    if new_for_pending or pending_refresh or claim_resolved_pending or claim_changed_pending:
        new_pending.sort(key=lambda f: (line_order.get(f.get("line", ""), 99), f.get("name", "")))
        atomic_write_text(PENDING_JSON, json.dumps(new_pending, indent=2, ensure_ascii=False))
        print(f"  ✓ Wrote {len(new_pending)} figures to figures-pending.json")

    print(f"  ✓ Downloaded {img_downloaded} images ({img_failed} failed)")
    if new_for_pending:
        print(f"\n  ▸ Open figures-editor.html to review {len(new_for_pending)} new figure(s)")
    print(f"{'═' * 60}\n")


    # v1.5: write a sync summary for the GitHub Actions workflow to read.
    # Used to post a Discord notification when new pending figures land.
    # Path is fixed and machine-readable. It is never committed because the
    # commit step below stages explicit paths only (figures*.json, images/*,
    # af411-paths.json) — there is no `git add -A` anywhere in the workflows.
    # v1.12 (DOC-05): this comment used to claim the file was in .gitignore.
    # The repository has no .gitignore; the path-scoped staging is what
    # actually keeps it out. If a blanket `git add` is ever introduced here,
    # this file (and __pycache__) WILL start getting committed.
    # Only written on a real (--commit) run; audit runs skip this entirely.
    if args.commit:
        try:
            summary_path = Path("/tmp/motu-sync-summary.json")
            new_pending_details = []
            for fid in sorted(new_for_pending):
                s = scraped_by_id[fid]
                new_pending_details.append({
                    "id": fid,
                    "name": s.get("name") or fid,
                    "line": s.get("line") or "",
                    # v1.10: fid IS AF411's slug-num id. Surfaced in the
                    # Discord embed as a code span so the owner can paste it
                    # straight into a manual entry they already added.
                    "af411_id": fid,
                })
            summary_path.write_text(json.dumps({
                "new_pending_count": len(new_for_pending),
                "new_pending":       new_pending_details,
                "pending_total":     len(new_pending),
                "figures_total":     len(merged),
                "renames_detected":  [
                    {"num": _af411_num(sid), "existing": kid,
                     "af411_now": scraped_by_id[sid]["name"], "af411_id": sid}
                    for sid, kid in renamed
                ],
                "images_downloaded": img_downloaded,
                "images_failed":     img_failed,
                "line_filter":       args.line or "",
            }, indent=2, ensure_ascii=False))
        except Exception as e:
            # Never let summary-write failure break the sync — print and move on.
            print(f"  ⚠ Could not write sync summary: {e}")


if __name__ == "__main__":
    main()
