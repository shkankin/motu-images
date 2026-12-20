# MOTU Collector

A free, private app for tracking a Masters of the Universe action-figure
collection. It covers every line from 1980s Vintage to Origins, Masterverse,
Turtles of Grayskull, Mondo, Super7 and more: over 1,300 figures with
pictures, waves and years.

**Open it: [motucollector.app](https://motucollector.app)**

No account, no sign-up, no ads. Your collection stays on your phone.

<p>
  <img src="docs/screenshots/lines.jpg" width="200" alt="Every MOTU line with your progress">
  <img src="docs/screenshots/list.jpg" width="200" alt="Origins figures with Owned and Wishlist buttons">
  <img src="docs/screenshots/figure.jpg" width="200" alt="A figure's own page">
  <img src="docs/screenshots/stats.jpg" width="200" alt="Collection stats">
</p>

> Formerly known as *MOTU Vault*. Internal storage identifiers keep the old
> name on purpose — see [Data & privacy](#data--privacy).

## Why this instead of CLZ / hobbyDB / iCollect

- **Private.** Everything is stored on your device. There's no account,
  no server holding your data, and nothing to subscribe to. Backups are
  files you keep.
- **Built only for MOTU.** The catalog lists every line, subline and wave,
  so you can see exactly which figures you're missing.
- **Tracks each copy.** Record each copy's condition, price, date,
  location, photos and accessories, not just "owned".
- **Value tracking at no cost.** Optional market values from eBay sold
  listings, a collection-worth chart, and spending stats.
- **Scan in the store.** Scan a figure's barcode and see straight away
  whether you already own it.
- **Share your want list.** A link or QR code shows a trading partner
  your list. They don't need the app or an account.

## Quick start

1. Open **[motucollector.app](https://motucollector.app)** on your phone.
2. Add it to your home screen so it opens like an app and works offline
   (see [Install it](#install-it) below).
3. Open a line and tap **+ Own** on every figure you have.
4. Every so often, save a backup: **Menu → Backup & Restore**.

## How to

### Install it

The app runs in your browser, but it works best installed:

- **Android (Chrome):** open the site, tap the **⋮** menu, then
  **Install app** (or **Add to Home screen**).
- **iPhone / iPad (Safari):** open the site, tap **Share**, then
  **Add to Home Screen**.

Once installed it opens full-screen and works without a signal, which is
handy in stores and at conventions. When there's a new version, a banner
at the bottom says so. Tap it to restart into the new version.

### Mark what you own

<img src="docs/screenshots/list.jpg" width="220" align="right" alt="A list of figures with status buttons">

- **Lines** shows every toy line with your progress. Tap a line, then a
  subline such as *Action Figures*, to see its figures.
- Tap **+ Own** on a figure to mark it owned.
- Tap the button again to cycle its status: **Owned → Wishlist → Ordered →
  For Sale → cleared**. Each change pops up an **Undo**.
- **Swipe a row** for all the status choices at once, or **long-press** it
  for more options.
- To do lots at once, tap **Select**, tick the figures, and set them all
  together.
- Use the **list / grid** buttons to switch between a compact list and
  big pictures.

<br clear="right">

### Find a figure

- Type in **Search** at the top. It searches every line.
- The **filter** button narrows by status, faction, or complete / incomplete
  accessories. The button next to it changes the sort order (name, year,
  wave and more).
- The **barcode** button inside the search box opens the scanner. Point it
  at the barcode on a carded figure. The app finds the figure and shows
  whether you already have it.

### Record the details of a figure

<img src="docs/screenshots/copy.jpg" width="220" align="right" alt="A copy with condition, price paid and acquired date">

Tap any figure to open its page.

- The three buttons at the top set its status: **Owned**, **Wishlist**
  or **Ordered**.
- For a figure you own, fill in its **condition**, **price paid**, the
  month you got it, and where it's stored.
- **Accessories → + Add** records which accessories this copy has. The
  app then knows which of your figures are complete.
- Tap the **camera** button to add your own photos. The star chooses which
  photo shows in your lists.
- Own two? Tap **Add another copy** to record each one separately.
- Selling one? Tick **For sale**, or use **Mark Sold…** to log the sale
  price. Your sold history and profit are kept.
- If you've only ordered a figure, the bottom button says
  **Mark as received**. Tap it when the order arrives.

<br clear="right">

### See your collection and stats

- **Collection** (bottom bar) shows everything you own, have ordered or
  are selling, with the total you've spent.
- **Wishlist** shows what you're still hunting for.
- **Menu → Stats** shows completion per line, which waves you're close to
  finishing (tap one to see what's missing), spending by year, and your
  collection's value over time.
- **Menu → Missing Details** lists figures you own or have for sale that
  still need a condition, price, date or location.

### Share your want list

**Menu → Want List** makes a link and a QR code for your wishlist. Send the
link or let someone scan the code. They see your list in their browser
without needing the app. Lists that other people have shared with you are
saved there too.

### Back up and move to a new phone

**Your collection only lives on your device**, so back it up.

- In **Menu → Backup & Restore**, the **Back up** section saves a backup file. A full backup
  includes your photos. The menu shows how many changes you've made since
  your last backup.
- To move to a new phone, open the app there and use
  the **Restore** section of **Backup & Restore** with that file.
- **Restore** also reads a spreadsheet (CSV) from
  [ActionFigure411](https://www.actionfigure411.com/), so you can bring a
  collection you already track there.

### Use it on a computer

<img src="docs/screenshots/desktop.jpg" width="100%" alt="Table view on a computer">

Open the site in a desktop browser to get a table view: sortable columns,
a status dropdown on each row, and filters by line and status. It reads
and saves the same collection as the app in that browser. Click
**Open the app view →** for the phone-style app instead.

### Make it yours

- **Menu → Theme** switches between the app's colour themes.
- **Menu → Manage Collections** reorders your lines and hides the ones you
  don't collect.
- **Menu → Market values** turns on eBay sold-price lookups. This needs a
  small pricing service you set up yourself; see
  [`backend/README.md`](backend/README.md).

## Feature tour

<p>
  <img src="docs/screenshots/grid.jpg" width="200" alt="Grid view, three figures per row">
  <img src="docs/screenshots/collection.jpg" width="200" alt="Collection tab with total spent">
  <img src="docs/screenshots/share.jpg" width="200" alt="Want list with QR code">
  <img src="docs/screenshots/menu.jpg" width="200" alt="Menu">
</p>

- **Collection** — owned, ordered and for-sale figures with spending
  totals, a strip of recent changes, list or grid view, and rich sorting
  and filtering (notes, custom photos, build-a-figures, country of origin).
- **Lines** — progress for each line and subline; hide the lines you
  don't collect.
- **Stats** — completion, country of origin, spending by year, an
  activity timeline, a market-value dashboard, a collection-worth chart,
  and a list of missing details.
- **Pricing** — an optional self-hosted pricing service fetches eBay sold
  prices. Values are cached on your device and feed the stats and
  reports. Setup guide: [`backend/README.md`](backend/README.md).
- **Build-a-figures** — a figure that comes with a BAF piece links to the
  BAF, and the piece is listed with its accessories. The BAF's own page
  shows which pieces you have ("3 of 5 pieces").
- **Photos** — your own photos for each figure, assigned to a copy,
  stored on your device and exportable as a ZIP.
- **Barcode scanner** — scan a figure's barcode to look it up and see
  whether you own it.
- **Sharing** — short want-list links with a QR code that open a
  read-only view. Nobody needs an account.
- **Import/Export** — JSON backup and restore, CSV export (order details
  and notes included), CSV import (including ActionFigure411 format), and
  a settings-only transfer for new devices.
- **Desktop and tools** — `desktop.html` is a table view and editor for
  computers. Desktop browsers are sent there automatically; "Open the app
  view →" opts out, and the choice is remembered. `figures-editor.html`
  maintains the catalog and `deploy.html` is the release tool.
- **Catalog watch** — two daily jobs look for new releases.
  `scripts/sync_af411.py` reads ActionFigure411's checklists, and
  `scripts/sync_retail.py` reads Mattel's two public stores. New figures
  wait for review in `figures-pending.json`. Data the catalog is missing,
  such as a barcode or a price, waits in `figures-suggestions.json` and
  shows in the editor's Suggestions tab. Nothing enters the catalog until
  it's accepted there.

## Data & privacy

All collection data lives in your browser's IndexedDB under the database
name `motu-vault`. That's the app's original name, kept so no one's data
is orphaned by the rename. Storage keys, backup format identifiers
(`motu-vault-backup-v*`) and the installed app's start URL also keep their
original names for compatibility.

Nothing leaves your device except:
- requests for the figure catalog and its images;
- optional pricing lookups to a backend **you** set up;
- want-list links you choose to share.

Backups are plain JSON: readable, portable and yours.

## Development

A static site with no build step and no framework: vanilla ES modules plus
a service worker. CI runs three gates on every push: inline-handler and
action wiring, window-bridge integrity, and ESLint `no-undef`. Each one
exists because it would have caught a real bug that shipped.

**The versioned changelog lives at the top of `sw.js`** and is the single
record of what changed when. This README deliberately describes
*capabilities, not versions*, so it stays accurate between releases. If a
feature is added or removed, update the relevant section here in the same
release.

The screenshots in `docs/screenshots/` use a demo collection, not real
data.

## Credits

Catalog data and figure images come from
[ActionFigure411](https://www.actionfigure411.com/). Go browse their site;
this app links every figure back to its AF411 page. This is a
non-commercial fan project, not affiliated with Mattel or AF411.

The want-list QR encoder is adapted from Project Nayuki's
[QR Code generator library](https://www.nayuki.io/page/qr-code-generator-library)
(MIT License).

## License

[CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) — free to
use, share and adapt for non-commercial purposes, with credit. See
[LICENSE](LICENSE) for what it covers and what it doesn't (AF411 data and
images, Mattel trademarks).
