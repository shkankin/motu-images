// MOTU Collector — Service Worker (versions live in CACHE + the changelog below)
// HTML: network-first with cache fallback (always current version on load)
// figures.json: network-first
// Images: cache-first + time-bucketed background revalidation (v6.98)
//
// v9.01 changelog:
//   • CACHE bumped to v9.01. SHELL gains family.html, js/family.js, js/family-link.js and js/wantcards.js. Requests to another host's /family/ pass through untouched, like /pricing/.
//   • Shared lists say which version a figure is (owner: "it just appears as their name on the list"): line and subline right under the name, cards grouped by it, in the app's own list too. Cross-Brand & Collabs shows the maker ("Loyal Subjects"), and so does "Look this one up".
//   • Family link (Menu → Want List, needs worker v6.119): one link that always shows the current wishlist. Search by name or barcode number, "Got it" with Undo, and the last copy when there is no signal. The app shows how many are marked as bought, and which ones only when asked. Only the wishlist is sent; notes and target prices go with the existing switch.
//
// v9.00 changelog:
//   • CACHE bumped to v9.00. No service-worker logic change.
//   • Orko (Grayskull title tap, owner): he hovers and casts the bubble from his raised fingertip, no more turning side to side, and he vanishes in the same frame as the white flash. About 6 seconds, was 8.5.
//
// v8.99 changelog:
//   • CACHE bumped to v8.99. Service worker: desktop.html and js/desktop.js are stored with the app (SHELL), so the table view opens offline and always matches the app's version.
//   • FIX (owner): a status picked above a list no longer follows you to other lines and sublines. Back brings it back on the list it was picked for.
//   • The table view uses the catalog the app saved on the device when there is no connection, or after 4 seconds on a slow one.
//   • FIX (owner): Android's Back at the top closed the app without asking, right after opening it. It says "Press back again to exit", and the second Back closes it.
//
// v8.98 changelog:
//   • CACHE bumped to v8.98. No service-worker logic change.
//   • FIX: importing an ActionFigure411 file with "Replace existing entries" off replaced For Sale, Ordered and Wishlist figures: other copies, asking prices, order details and notes went. Off leaves every figure you track alone, as it says.
//   • FIX: importing your own spreadsheet again added an empty copy to a figure with a blank second copy, each time.
//   • FIX: prices and months as spreadsheets write them. "$24.99" was kept as text (and counted as nothing), "1,250.00" counted as $1, and Excel's "Apr-24" was dropped, which with Replace on erased the date. What can't be read is counted on the result screen.
//   • FIX: a row without a Status replaced an order's or a wish's notes, price and dates; it fills blanks now. A file with just an ID and what to fill works, and fills the copy you have.
//   • The result screen counts what changed, not every row.
//   • FIX: Merge restores. "Not sure" answers follow their own copy, your photos here keep their main one, and a figure whose first photo was its pack's picture keeps showing that.
//   • FIX: adding a pack again keeps a subline of yours whose figures were put there in Edit Info, and photos of yours that were shared with the pack.
//
// v8.97 changelog:
//   • CACHE bumped to v8.97. No service-worker logic change.
//   • FIX: the numbers in the menu above a list are the lengths of the lists they open. A variant you own of a figure you don't was missing from them.
//   • FIX: "$ spent" on the Collection and the printed checklist left out owned variants that are folded into their original.
//   • FIX: a printed figure never said where a copy was bought.
//   • FIX: "Overdue" stayed on a row after the order had arrived, and DEAL went away at the first change.
//   • FIX: opened-out variants lost their long press when the list was redrawn.
//   • FIX: Activity says how many copies it can't place because they have just a year. Menu → Orders leaves out hidden lines. Offline Images counts anew each time it's opened.
//   • FIX: eBay searches no longer ask for "MC Exclusive": sellers don't write it, so 26 Origins figures found next to nothing.
//   • FIX: a second price check on the same day without sold prices dropped that day's sold price from the trend.
//   • FIX: a replaced picture that can't be fetched without a signal falls back to the older one in the photo viewer and on paper too.
//   • FIX: She-Ra's drag handles were dark on dark. On an iPhone's home screen the figure's name stuck behind the clock.
//
// v8.96 changelog:
//   • CACHE bumped to v8.96. No service-worker logic change.
//   • FIX: Back right after a search closed the app, when the search was the first thing done after opening it. A search is a step of its own now: Back closes it and returns to where it began, inside a line too. Clearing it no longer adds steps.
//   • FIX: Back with a question open ("Sold price…", "Remove…?") changed the screen under it and left the question. It cancels the question, and nothing else.
//   • FIX: a variant opened from a figure's page takes that page's place, as swiping to another figure does. Back went past the figure, and the list or sheet it was opened from was lost.
//   • FIX: a list or figure opened from the menu while Lines was unlocked: Back locked Lines and stayed on the list.
//   • FIX: Back to a list you left by tapping a tab brings the status picked above it back too.
//   • FIX: Manage Collections opens at the top, where importing packs is. It kept the place Lines was scrolled to.
//   • FIX: the tour, started from the menu while selecting figures, ran out of sight; its bubble covered a figure's More menu.
//   • FIX: "All lines are hidden" stayed after showing a line again, and was missing after hiding the last one.
//   • FIX (since v8.95): in the detail questions, Back to a price answered with the Retail button, or to a shop, and then Next took the answer away.
//   • FIX: "Done" in select mode with a search typed meanwhile ends selecting and keeps the results.
//
// v8.95 changelog:
//   • CACHE bumped to v8.95. No service-worker logic change.
//   • FIX: an Ordered figure marked For Sale in batch edit, or in the table view, kept its price and shop on the order instead of on the copy.
//   • FIX: figures that already had a copy got this month as their date when they went from For Sale (or Wishlist) back to Owned. A date left blank stays blank; new figures and arrived orders still get this month.
//   • FIX: the next copy of a figure took over the number of a sold or removed one, and with it that copy's photos and "not sure" answers. A copy returned from Sold gets its own number back.
//   • FIX: returning a sale to a figure that's on order now hid the copy and dropped the order's price. It says to mark the order Owned first.
//   • FIX: "Add another copy" from a list's menu opened an empty form. A double tap in batch edit added two copies to each figure.
//   • FIX: a line's trophy came up before "Not yours yet?" was answered, and stayed when the answer was Ordered. In the tour, status changes on other figures had no Undo.
//   • FIX: where the keypad has a comma for the cents, 45,50 was saved as 4550.
//   • FIX: a month typed in front of a year scrambled the year, and a refused date went back to an older one than was saved. Emptying a price in the questions didn't remove it.
//   • FIX: another window saving the collection redrew a form while you typed in it, and the list behind a menu wasn't brought up to date.
//   • FIX: Done in the accessory list closed the form it was opened from. An opened-out variant's menu offered Select, which selected it out of sight.
//
// v8.94 changelog:
//   • CACHE bumped to v8.94. No service-worker logic change.
//   • FIX: a restored backup's lists (hidden lines, main photos, line and subline order, recent changes, celebrations) were kept in storage only, while the app went on with the ones it had read at launch. The next tap that saved one of them wrote the old list back over the restored one. They're read again right after a restore.
//   • FIX: a main photo follows its photo when a restore gives it another number. Merging adds the backup's main photos to yours; it skipped them all if you had chosen one.
//   • FIX: adding a pack again, or a newer version, keeps the figures you added to it and any you own or photographed. They were dropped without a word, and what you own of them was left without a figure.
//   • FIX: a pack figure's id that already names its pack is kept whole. Ids over 60 characters were cut each time the pack was read, so a restored backup no longer matched them.
//   • FIX: a pack's line keeps the place you gave it on Lines after a restart (state.js read the order before packs were added, and threw their ids out).
//   • FIX: restoring a backup from before v8.85 doesn't add a pack's pictures again as your own photos.
//   • FIX: a photo of yours that's the same picture as the pack's stays yours when the pack is added again (only packs from before v8.85 are tidied).
//   • FIX: the spreadsheet import finds the figures of packs. Sharing a pack no longer changes how many pictures the installed one says it came with. One file that can't be read doesn't stop the other packs. A variant showing a pack's picture has it right after a restore. A figure moved to a hidden line is hidden at once.
//   • Backups now carry the "ask for the details" switch and your "not sure" answers.
//   • Security: a figure id is escaped in a list row's status button, like everywhere else.
//
// v8.93 changelog:
//   • CACHE bumped to v8.93. No service-worker logic change.
//   • FIX: Fill in the blanks wrote a price (or a typed shop) confirmed with the keyboard's own Next key on the next figure as well, over what that one had. The field reports its change late, once it's taken away, and by then the next figure's question is up. A field now says whose it is (data-whose), and only that copy is written.
//   • FIX: the table view and shared want lists stayed on "Loading" in a browser whose update was still waiting for "tap to restart": the page itself comes fresh, state.js from the version in charge, which has no figPicURL before v8.92. desktop.js no longer names new things in its import.
//
// v8.92 changelog:
//   • CACHE bumped to v8.92. No service-worker logic change.
//   • A catalog picture that was replaced in the figures editor reaches phones that saved the old one. The editor (v1.51.0) stamps the figure in figures.json (`pic`), the stamp goes on the picture's address (figPicURL in state.js), and to this file a new address is a new picture: fetched once, kept like any other. Before, the saved one stayed until it was a week old. Nothing is asked of GitHub for pictures without a stamp.
//   • A stamp counts after ten minutes: GitHub can hand out the old picture for five, which the phone would then keep.
//   • With no signal, a replaced picture that isn't saved yet shows the one it replaced. Once the new one is saved the old one is removed.
//
// v8.91 changelog:
//   • CACHE bumped to v8.91. No service-worker logic change.
//   • 200X: a Busts subline for NECA's mini and micro busts. The catalog gets their 11 busts and 23 Stactions with this version.
//   • eBay searches for Stactions and busts say "neca" instead of "200x staction": eBay reads "staction" as "station", and few sellers write "200x".
//   • Lists say "SDCC", not "WSDCC", for a figure whose wave is a show or a shop.
//   • The other four community packs have a header picture too: Legends of Dragonore, Warriors of the Galaxy, Warrior Beasts and Lost World of the Warlord. It shows with any copy of the pack.
//
// v8.90 changelog:
//   • CACHE bumped to v8.90. No service-worker logic change.
//   • Manage Collections: importing community packs is the first thing on the screen now, with the link to Discord. It used to be below every line. The packs you have are still under the lines; "Your 3 packs" at the top takes you there.
//   • Manage Collections opens at the top of the screen, wherever you had scrolled to.
//
// v8.89 changelog:
//   • CACHE bumped to v8.89. No service-worker logic change.
//   • Golden Girl, Galaxy Warriors and Flip-Or show their header pictures whichever copy of the pack is installed, new or old: the app has them itself now (images/pack-*.webp, the owner's art). A header inside a pack still comes first.
//
// v8.88 changelog:
//   • CACHE bumped to v8.88. No service-worker logic change.
//   • She-Ra's theme has its own icon now (images/she-ra-icon.webp, the owner's picture) instead of the drawn one.
//   • Importing a pack says whether it brings a header picture, before and after, and Manage Collections shows "header" beside packs that have one. A pack imported on v8.86 or older lost its header without a word: import it again to get it.
//   • The question also says when a file is the version you already have, or an older one.
//
// v8.87 changelog:
//   • CACHE bumped to v8.87. No service-worker logic change.
//   • Line packs can bring their own header picture for the Lines screen, so they match the built-in lines. In the zip it's header.webp (4:1, about 1440 × 360) and badge.webp (square, shown when line art is off); .jpg and .png work too. Older versions of the app skip them.
//   • Updating, sharing and removing a pack takes its header along. A newer version without one leaves the header you have.
//   • A pack with no header shows a small picture of one of its figures. In the She-Ra theme it used to be white text fading into a white row.
//
// v8.86 changelog:
//   • CACHE bumped to v8.86. No service-worker logic change.
//   • Menu → Help has a new row, Join the Discord. It opens the MOTU Collector Discord outside the app.
//   • Manage Collections → Community Packs has a Get packs on Discord link where you import packs.
//
// v8.85 changelog:
//   • CACHE bumped to v8.85. No service-worker logic change.
//   • Pictures that come with a line pack are now that pack's catalog pictures. They used to be saved as your own photos: a camera badge on every figure, a place in every backup, and no way for a newer pack to replace them.
//   • If you already had a pack's picture saved as your own photo, adding the pack again moves it over. Photos you took, labelled or tied to a copy stay yours.
//   • Pick several pack files at once: one question for all of them. Files that aren't packs are named and skipped.
//   • Backups list your packs but not their pictures. After restoring on a new phone, Manage Collections says which packs to import again.
//   • Sharing a pack still includes its pictures. Import comes first under Community Packs, and each pack's buttons sit under its name.
//
// v8.84 changelog:
//   • CACHE bumped to v8.84. Service-worker logic change (owner approved).
//   • Tapping "tap to restart" now takes well under a second on any connection. It used to wait for every picture still downloading: 3 seconds on a mixed connection, 15 on a bad one, and for as long as it took if Offline Images was saving at the time.
//   • How: the banner sends the running worker LEAVE. It ends all of its downloads and starts no more, so the new version can take over at once. The banner used to cancel the page's own picture loads, which never reached the worker's downloads.
//   • Takes effect for the update AFTER this one: the version being replaced is the one that has to let go.
//
// v8.83 changelog:
//   • CACHE bumped to v8.83. No service-worker logic change.
//   • The menu now slides in from the left. Swipe right anywhere on a list and it follows your finger; swipe left, tap beside it or press Back to close it. The ☰ button is at the top left. The list behind stays exactly where it was.
//   • The menu is a plain list now, so more of it fits on the screen.
//   • Hold a status button (Owned, Wishlist, + Own, or the button on a grid card) to pick any status. A tap works as before: + Own marks it owned, a set status opens the same menu.
//   • Fixed: after holding a row, the next tap on a button in that row could be ignored.
//
// v8.82 changelog:
//   • CACHE bumped to v8.82. No service-worker logic change.
//   • The light theme is now She-Ra (was Eternia): pearl, gold and rose, with a winged tiara as its icon. If you had Eternia chosen, you have She-Ra now.
//   • She-Ra: pictures sit in a double inset frame, the names in the grid are plates set into the card, and the pills and counts carry the same trim. Status colours are unchanged.
//   • She-Ra: the line pictures are shaded in plum instead of washed out, so their names are easy to read.
//   • Grid: the + on a figure you don’t have was drawn in faint white and could hardly be seen on a light card. It now uses the text colour in every theme.
//   • Orko (tap the title in Grayskull): he no longer takes Cringer’s place in the header. He blows a bubble that floats up to the corner and closes around Cringer, who slowly turns in it until you close the app or change the theme.
//
// v8.81 changelog:
//   • CACHE bumped to v8.81. No service-worker logic change.
//   • iPhone (owner-reported): the right edge of the screen was cut off after using the search box. iPhones zoom the page in when a field with text under 16px is tapped, and stay zoomed. On iPhones all fields now use 16px text.
//   • Tour (owner-reported): each step asks for one thing and moves on when it is done. The Next button beside the instruction is gone; it only appears when there is nothing left to add.
//   • Tour: the questions about where you bought it no longer open while the tour runs; it says at the end of the edit step that the app asks them afterwards.
//   • Tour: tapping Edit on the figure's page is now part of the tour. He-Man stands on the edit sheet, points at Done, then at the back arrow, then at Collection.
//   • Tour: if you wander off, it says how to get back instead of repeating the step.
//   • He-Man stands a little lower, so his cut edge stays hidden as he sways.
//
// v8.80 changelog:
//   • CACHE bumped to v8.80. No service-worker logic change.
//   • He-Man guides the tour: he comes up from behind the tabs with a speech bubble in the opposite colours of the page, so it stands out in every theme. It was a dark card that blended in.
//   • A hand taps the spot, which also glows: the search box, + Own, the figure's name, the Collection tab. Both follow the list as it scrolls, step aside while you type, and let taps through.
//   • With reduced motion on, all of it stands still. If his picture can't load, the bubble takes the full width.
//
// v8.79 changelog:
//   • CACHE bumped to v8.79. No service-worker logic change.
//   • Figure page: the small photo beside the title only appears if the page scrolls far enough for the real photo to leave. On shorter pages it used to stop halfway, see-through and on top of the name.
//   • It also starts later, once most of the photo is gone, so it no longer covers the name on longer pages.
//
// v8.78 changelog:
//   • CACHE bumped to v8.78. No service-worker logic change.
//   • The tour opens with "Let's find Teela": tap the search box, then type the name, one line at a time. Next types it for you. Another name works too.
//   • Then it points at + Own on the first Teela you don't have. Its last card can take that figure out again (Remove, with Undo), and so can the message shown when you skip halfway.
//   • The questions after + Own say what they are during the tour.
//   • The tour's card follows what's on screen, stays above the keyboard, and in grid view talks about the + under the picture.
//
// v8.77 changelog:
//   • CACHE bumped to v8.77. No service-worker logic change.
//   • Sold… is in the menu of a figure's Owned or For Sale button: type the
//     price and it's logged, without opening the figure. With several copies it
//     stays under Edit, where you pick the one that sold.
//   • The sold price opens the number keyboard.
//
// v8.76 changelog:
//   • CACHE bumped to v8.76. No service-worker logic change.
//   • The tour is new. A small card says one thing to do and the app stays
//     usable: find a figure, tap + Own, open its page, see it in Collection.
//     What you add is yours to keep; nothing is made up or thrown away.
//   • New wording for the welcome box and the empty Collection and Wishlist.
//   • The welcome box goes away after the tour. The tour stays in the menu.
//   • FIX: tapping a tab after a search shows that tab. It kept the search
//     results, so the tap seemed to do nothing. Back returns to the results.
//
// v8.75 changelog:
//   • CACHE bumped to v8.75. No service-worker logic change.
//   • The count above a list ("1378 figures") is a button: tap it to show only
//     Unowned, Owned, Wishlist, Ordered or For Sale. It works in a line, a
//     subline and a search too, and each choice shows how many there are.
//   • Menu → Orders lists what's on the way.
//   • Switching tabs clears a status picked this way.
//   • The Collection tab shows the total spent without cutting it off; the
//     average is in Stats.
//
// v8.74 changelog:
//   • CACHE bumped to v8.74. No service-worker logic change.
//   • After + Own on a Vintage or New Adventures figure, the guide also asks
//     where it was made.
//   • Select → Edit sets Where Purchased and Country of Origin on many figures
//     at once. The country goes only on Vintage and New Adventures figures, and
//     an ordered figure gets the shop as its Ordered From.
//
// v8.73 changelog:
//   • CACHE bumped to v8.73. No service-worker logic change.
//   • Rearranging works on the list itself. The lock above Lines, or above a
//     line's sublines, gives each row a handle: drag it and the row follows your
//     finger, the others make room, and it settles where you let go. Hold it near
//     the top or bottom and the list scrolls along. Lock again, or press Back.
//   • The eye on an unlocked row hides it. Hidden rows stay in their place,
//     dimmed, while the list is unlocked.
//   • Tap a handle for Move to top, up, down or bottom.
//   • Menu → Manage Collections opens the same unlocked list, with the community
//     packs below it. The old screen and its Done button are gone.
//   • FIX: dragging to the edge never scrolled the list, so a row could only go
//     as far as the screen showed, and it jumped when let go.
//   • FIX: a message that had faded kept its place for 2 more seconds, and taps
//     there did nothing.
//
// v8.72 changelog:
//   • CACHE bumped to v8.72. No service-worker logic change.
//   • Menu → Missing Details: "Fill these in" asks for what's blank one question
//     at a time, copy after copy, with the figure's picture. Condition, shop,
//     date, country (Vintage and New Adventures) and price, for all lines or one,
//     or for a single detail. "Same as last time" answers everything but the
//     price in one tap. What you skip or aren't sure of is remembered, and
//     asked again only when you say so.
//   • Missing Details counts Where Purchased and Country of Origin too. Location
//     counts only once you use it: it was blank on every copy, so every copy was
//     listed as missing data.
//   • A date can be just a year (1985).
//   • FIX: deleting a date stopped at the slash, because the slash was put
//     straight back. The whole date now deletes as one line.
//   • The guide after + Own lists the shops you've used most for that line first.
//   • The spreadsheet of gaps has the shop and the country.
//
// v8.71 changelog:
//   • CACHE bumped to v8.71. No service-worker logic change.
//   • A figure's status button in a list or grid opens a small menu of the
//     statuses instead of stepping through them one by one. Stepping took an
//     order that had arrived through For Sale and then cleared it, losing its
//     price, shop and month before it reached Owned.
//   • Ordered → For Sale carries the order's price and shop into the copy, as
//     Ordered → Owned does.
//   • + Own is still one tap. The first question then also offers Wishlist and
//     Ordered, for a figure that isn't yours yet.
//   • Android's Back closes a figure's menu instead of the screen behind it, and
//     lifting the finger after holding a row can't press an item in it.
//   • In that menu the ticked status does nothing; it used to clear the figure.
//   • The tour's status step teaches the menu.
//
// v8.70 changelog:
//   • CACHE bumped to v8.70. No service-worker logic change.
//   • Marking a figure Owned or Ordered now asks for its details right away (owner's
//     idea and pick), one question at a time: condition, price, shop. For an order:
//     price, shop, expected month. Every answer is saved as it's tapped, Skip closes it
//     at any point, and Back returns to the question before. Adding a figure with all
//     three took 10 taps; it takes 5, or 4 with "Same as last time".
//   • "Same as last time" answers condition and shop (or shop and month) together. The
//     price is never carried over; the figure's retail price is one tap instead.
//   • Only what's blank is asked, so an order that arrives asks for the condition alone.
//     Not for several figures at once, For Sale, or during the tour. Menu → "Ask for
//     details when adding" turns it off.
//   • The tour describes the figure page as it is now, and mentions the questions.
//     A small white square in its third step is gone.
//
// v8.69 changelog:
//   • CACHE bumped to v8.69. No service-worker logic change.
//   • About: the Wing Kong Toy Exchange box says "Buying & selling vintage toys"
//     again (owner), not its web address. It still opens the site.
//
// v8.68 changelog:
//   • CACHE bumped to v8.68. No service-worker logic change.
//   • Variants in the lists (owner's pick, option C): "2 vars" with a dot per variant
//     in its status colour. Tapping it opens a line per variant with its own status
//     button. The grey name pills and the ⧉ symbol some phones can't draw are gone,
//     and every row is the same height until opened.
//   • A variant's own screen: "Variant of Evil-Lyn" above the name, each one's real
//     status in the strip, and the current one framed in white, not gold.
//   • No photo yet: a short strip with Camera and Gallery instead of a large letter.
//     A variant can use its original's catalog photo.
//   • Fix: a variant or figure you had deleted came back after restarting the app,
//     until the next catalog update.
//
// v8.67 changelog:
//   • CACHE bumped to v8.67. No service-worker logic change.
//   • The figure screen answers first (owner's pick from a mockup): a shorter photo
//     shown whole, then a card per copy saying what you have, what you paid and what
//     it's worth, then the eBay prices. Related figures moved below the prices.
//   • The copy form opens from the card's Edit button, in a sheet; so do For sale and
//     Mark Sold. "Add another copy" goes straight to it.
//   • The price tile your copy goes by is outlined, and a price seen on three days
//     shows its trend. Trends start fresh: older saved points mixed asking and sold.
//   • Fixes: a copy's photo opens when tapped (its small "make shared" button took the
//     tap); marking a variant owned shows on its strip at once; the swiped-to photo
//     stays after a redraw; a variant you made can be deleted from More.
//
// v8.66 changelog:
//   • CACHE bumped to v8.66. No service-worker logic change.
//   • FIX: pull down to update did nothing after switching tabs from a scrolled list.
//   • FIX: Back to Stats (or any sheet) from a figure or a filtered list moved the list behind it. Opening the lines in Filter sent it to the top. It keeps its place now.
//   • FIX: Has: Notes finds notes on Wishlist and Ordered figures too.
//   • FIX: a double tap on Print opened the print dialog twice.
//   • FIX: importing a CSV fills in blank asking prices, expected dates and target prices, as it does the other fields.
//   • FIX: prices. Listings that say "He-Man" or "She-Ra" were left out for 11 figures (Battle Cat, Swift Wind…). The price server gets the figure's name instead of guessing it from the id (needs worker v6.117).
//
// v8.65 changelog:
//   • CACHE bumped to v8.65. No service-worker logic change.
//   • FIX: opening or closing the Menu, Sort or any sheet, a background catalog refresh, and Back from a figure all lost your place in a long list. It now stays exactly where it was.
//   • FIX: scrolling jerk. The search row no longer folds while you scroll, sheets open over the list instead of redrawing it, and rows are skipped in blocks of 24 (one layout pass did 1,375 separate layouts, now 63).
//   • Print is in the header on every list screen, and "Print this figure" is in a figure's More menu.
//   • Tap the missing-accessories badge for the list, and tick pieces off there.
//   • Pull down at the top of a list to update the figures.
//   • eBay searches are "motu <line> <subline> <figure>", with On card and Loose links.
//   • The figure's photo shrinks into the title corner as you scroll down.
//   • 200X: Stactions subline. Wing Kong row shows its address.
//
// v8.64 changelog:
//   • CACHE bumped to v8.64. No service-worker logic change.
//   • Stats: Country of Origin replaces Waves in progress. Copies per country and how many are
//     not set; each row opens to its figures and can be shown as a list.
//   • Filter: Notes, Custom photo, 2+ copies, Build-a-figure (BAF) and Country of Origin.
//   • Sort: Country of Origin, with a heading per country in list view.
//   • Fixed: in long lists sorted by year, one year's heading was printed twice.
//
// v8.63 changelog:
//   • CACHE bumped to v8.63. No service-worker logic change.
//   • Country of Origin: USA added to the list (some Battle Armor Skeletors and a rare He-Man are
//     stamped USA).
//
// v8.62 changelog:
//   • CACHE bumped to v8.62. No service-worker logic change.
//   • Figure screen: eBay prices are on Sold | Asking tabs, with a tile each for Sealed and Loose.
//     Each tile also shows the other tab's price. Without sold prices there are no tabs, just the
//     asking prices and Check sold.
//
// v8.61 changelog:
//   • CACHE bumped to v8.61. No service-worker logic change.
//   • Figure screen: the line under the name is two lines — line, subline and faction, then year,
//     wave and retail — so it no longer wraps with a dot left at the end.
//   • "Other" isn't shown as a faction, Classics figures don't list theirs twice, and "Wave Hot
//     Topic" or "Wave SDCC" is just "Hot Topic" or "SDCC".
//
// v8.60 changelog:
//   • CACHE bumped to v8.60. No service-worker logic change.
//   • Figure screen: the eBay prices are a small card under Owned / Wishlist / Ordered (was two
//     cramped lines above them). Sold and Asking rows, Sealed and Loose columns, how many sales or
//     listings each price rests on, and links to both lists. While it loads it keeps its size.
//   • FIX: the status buttons jumped 50–60px when prices arrived, under your finger. They no longer move.
//   • Retail is in the line under the name, so it shows on figures you don't own too.
//   • A $ in front of Price Paid, Asking Price, Target Price and the order's price; hints that were
//     cut off are shorter; fields side by side line up.
//   • The star on a photo says "Main photo", and is gone when there's only one photo.
//   • FIX: the "Default" badge stayed over every photo you swiped to; tapping the main photo's star
//     cleared the choice but said it was set.
//   • FIX: Price Watch kept saying "No eBay price cached yet" beside a price that had just loaded.
//   • FIX: tapping a related figure opened it scrolled partway down.
//   • FIX: Back, Share, Camera and Gallery were near-black on dark in the Eternia theme.
//
// v8.59 changelog:
//   • CACHE bumped to v8.59. No service-worker logic change.
//   • FIX: notes written by the ActionFigure411 import ("From: BBTS", or your
//     own note with "| From: BBTS" after it) now move to Where Purchased, once,
//     the first time this version opens. v8.51 only moved "Ordered from: X".
//     Your own words stay in the notes. EE reads Entertainment Earth, and
//     Mattel reads Mattel Creations.
//   • FIX: that import no longer writes the shop into the notes.
//   • FIX: restoring an old backup tidies its notes before comparing copies, so
//     a photo stays linked to its copy.
//
// v8.58 changelog:
//   • CACHE bumped to v8.58. No service-worker logic change.
//   • Bugs found by simulated use of other recent areas (owner asked):
//   • FIX: Edit Figure Info and Edit Pack: typing in one field and tapping
//     straight into the next lost what you typed there. Saving a field
//     rebuilt the sheet under your finger.
//   • FIX: CSV export left out an Ordered figure's shop, price, date and
//     notes, the asking price and the target price. All are in the file now
//     and come back on import. A second copy with only a shop or country
//     filled in is no longer dropped on import, and copies keep their number.
//   • FIX: Edit Selected Figures: changes made there weren't in your history,
//     and "Add new copy" left new figures without a date, so Stats → Activity
//     missed them. It also offered Wishlist and Ordered, which hid the copy.
//   • FIX: Locations listed figures you no longer have.
//   • FIX: Missing Details skipped For Sale figures, counted figures as
//     copies, and included lines you've hidden.
//   • FIX: Price (low → high) started with the figures that have no price.
//   • Price Watch: a new target shows how it compares right away, and an
//     Ordered figure's target can be changed or cleared (its alert kept going).
//   • A picture that can't load shows the figure's letter in Locations, Price
//     Watch and the variant strip, not a broken-picture icon.
//   • FIX: Manage Collections: after editing a pack, Done closed the app.
//   • FIX: Want List link: "Include notes" left out every Wishlist note.
//   • FIX: Table view (desktop): marking an Ordered figure Owned lost its shop
//     and price, and changes made there weren't in your history.
//
// v8.57 changelog:
//   • CACHE bumped to v8.57. No service-worker logic change.
//   • Collection Stats, bugs found by simulated use (owner asked):
//   • FIX: Activity and Spend by year counted lines you've hidden; they now
//     cover the same figures as the cards, and say how much has no date.
//   • FIX: By shop read only a figure's first copy. Every copy now counts at
//     the shop it came from, and an open shop stays open if the order changes.
//   • FIX: 359 of 360 showed as a green 100%, and 1 of 229 as 0% (Lines tab
//     and sublines too). A line with only For Sale figures isn't "Not started".
//   • FIX: Worth over time read "+$0.00 in 1 day" after a month away, lost
//     yesterday's point if you opened the app again next morning, and missed
//     figures added today. Dates show the year when the chart spans two.
//   • FIX: Sold: typing a price then tapping the next field or Delete works
//     the first time.
//   • FIX: Back while still typing a price saves it before Stats is drawn.
//   • Waves in progress marks missing figures that are already on order.
//   • Activity shows from your first month, and not as twelve empty bars.
//
// v8.56 changelog:
//   • CACHE bumped to v8.56. No service-worker logic change.
//   • FIX: an empty answer from the price server (eBay down, too many lookups,
//     nothing listed) no longer replaces a saved eBay price. The old price
//     stays with its own date. "Couldn't load eBay prices · Retry" shows when
//     the server couldn't look; "No eBay listings found" only when it did.
//   • FIX: Fetch prices asks the figures it hasn't asked longest first. With
//     150+ figures eBay has nothing for, it never got past the same 150.
//   • FIX: Back from a list opened in Stats (Owned, a wave, a line) returns to
//     Stats at the same place, with your filters as they were.
//   • Edit Selected Figures says which filled-in fields a status won't save.
//   • Theme: the Line Art controls dim instead of disappearing, so the switch
//     stays under your thumb.
//   • Keyboard: the long-press menu takes focus and arrow keys; filter chips
//     keep focus when the sheet redraws.
//   • Dates in eBay Sales follow the phone's format; yearly and shop totals
//     have thousands commas; figure IDs with quotes no longer break selection.
//   • desktop.html v1.18: Clear filters is off when nothing is filtered; /
//     jumps to search.
//
// v8.55 changelog:
//   • CACHE bumped to v8.55. No service-worker logic change.
//   • Collection Stats redesigned (owner: "waaay too busy" meant the wall of
//     small text, which v8.42 had only folded away). Always shown: four cards
//     (Market value, Spent, Owned, On order), the status bar with its counts,
//     and one row about prices with the Fetch button. Details open below.
//   • FIX: gain "vs paid" counted a copy with no purchase price as all profit.
//     It now compares only copies with both prices, and says how many.
//   • Price fetch shows a progress bar, survives closing the sheet, and says
//     how many are left after its 150-figure limit.
//   • Worth over time is drawn to scale with dollar lines; touch it (or use
//     the arrow keys) to read a day. Activity bars show their counts.
//   • Open rows stay open after a fetch or Back; rows report aria-expanded.
//   • "Browse Lines", "Clear filters" and similar buttons: 4.5:1 text.
//
// v8.54 changelog:
//   • CACHE bumped to v8.54. No service-worker logic change.
//   • Fixes from the owner's 18 Dec audits, each checked in the app first.
//   • FIX "See listings" (v8.52) never appeared: _sanitize() dropped
//     asking.listings and asking.q from every fetched price. Prices saved
//     without them are re-read once, when their figure is next opened.
//   • Back (and a new ‹ button) steps from a sheet to the one it was opened
//     from, and from a figure to the sheet it was opened from (Price Watch,
//     Locations, Stats lists), where it was scrolled to. × closes them all.
//   • Stats: For Sale figures count in "spent" and the charts, as they do in
//     Collection Value; price age counts only the figures in the total.
//   • Filter sheet: "Show N figures" button; Reset keeps your search; 44px
//     chips. Sort button says "Expected". Clear pricing cache asks first.
//   • Long-press Clear uses applyStatusChange; Escape closes that menu and a
//     figure's More menu; missing-figure chips readable in every theme.
//
// v8.53 changelog:
//   • CACHE bumped to v8.53. No service-worker logic change.
//   • Price lookups send the figure's catalog variants (?x= / bulk "x") —
//     the extra words of same-line figures whose name contains this one,
//     e.g. Catra → "storm|scratchin sound|…|shower power" — so price server
//     v6.114+ leaves their listings out. Older servers ignore it.
//
// v8.52 changelog:
//   • CACHE bumped to v8.52. No service-worker logic change.
//   • See listings (owner: a vintage Netossa alert said $53 and the listing
//     couldn't be found — it was a sealed Classics Netossa): the figure
//     screen's eBay line links to the listings behind the Asking price. With
//     price server v6.113+ that's an eBay Listings sheet (title, sealed or
//     loose, price, a link to each); before that, "See on eBay" opens the
//     same Buy It Now search the server ran, cheapest first.
//   • Price Watch and Past alerts say "(1 listing)" when a price rests on one
//     listing, as the figure screen does.
//
// v8.51 changelog:
//   • CACHE bumped to v8.51. No service-worker logic change.
//   • The "Ordered from: X" lines older versions wrote into a copy's notes
//     (v8.16–v8.49) move into that copy's Where Purchased on load — when it's
//     blank or already names the same shop — and leave the notes. A line
//     naming a different shop than Where Purchased stays. A toast says how
//     many moved, once. Restoring an old backup tidies its lines the same way.
//
// v8.50 changelog:
//   • CACHE bumped to v8.50. No service-worker logic change.
//   • Price Watch (owner missed the "at or below your target price" alert
//     and couldn't find it again): Menu → Price Watch lists every Wishlist
//     or Ordered figure with a Target Price — the ones at or below it first,
//     with the price and the target — and the last 10 alerts as shown. The
//     alert's View opens it (it opened the whole Wishlist).
//   • Marking an Ordered figure Owned no longer writes "Ordered from: X"
//     into the copy's notes (owner: notes are personal). The shop still
//     goes to Where Purchased. Existing notes are left alone.
//   • Back on the All, Collection or Wishlist list returns to the screen you
//     came from, or to Lines — it offered "Press back again to exit" there.
//     Only Lines asks before exiting.
//   • FIX: tapping a figure in Locations didn't open it (closing the sheet
//     went back in history after the figure had opened, and closed it).
//   • figures-editor v1.49.0: the field you're typing in stays above the
//     phone keyboard.
//
// v8.49 changelog:
//   • CACHE bumped to v8.49. No service-worker logic change.
//   • FIX (owner screen recording, She-Ra list): scrolling back up a list
//     jumped ~37px at a time. Rows off screen skip drawing (v8.19) and hold
//     a size guess until drawn; the guess was 93px of CONTENT, and the
//     row's 20px padding is added on top, so an undrawn row held 113px
//     while a drawn one is 76px. Each row above shrank as it came into
//     view. The guess is now 56px (= 76px with padding). Returning to a
//     list after opening a figure also lands closer to where you were.
//   • figures-editor v1.48.0: lists sort by name (Loadouts went year →
//     wave → name); a figure's accessories open collapsed with Find ready;
//     picking a pill from a Find search clears the box for the next one.
//
// v8.48 changelog (code review of v8.38–v8.47):
//   • SERVICE-WORKER LOGIC: activate now deletes main-theme.mp3 from the
//     unversioned image cache. The About-sheet track was removed in v8.41,
//     but its 3.8 MB copy stayed on every phone that had played it.
//   • Stats → Fetch prices: the toast counts only figures that came back
//     with a real price. It used to count any figure with an old price, so
//     a worker outage still said "Priced 40 of 40". When the price server
//     doesn't answer, the toast now says so.
//   • Fetch prices no longer replaces an older price with an empty answer
//     (no app key, rate limited); the old price stays and is still offered
//     for refresh. Figures whose sold lookup is still running are asked
//     again automatically, as on the figure screen.
//   • Where Purchased (copy 1): the shop from the order is a hint
//     ("Ordered from BBTS") instead of a selected value that was never saved
//     and came back after clearing.
//   • Removing a copy that has only Where Purchased, Country of Origin or
//     Acquired now offers Undo.
//   • figures-editor v1.45.1: a ticked accessory spelled with different
//     capitals shows ticked and can be unticked.
//
// v8.47 changelog:
//   • CACHE bumped to v8.47. No service-worker logic change.
//   • REVERTED v8.46 (owner: misunderstood): the accessory picker lists
//     every name again for a figure with no loadout — standard and custom
//     together, as in v8.45. No collapsed "Other figures'" group.
//   • FIX (owner screenshot, Turtles of Grayskull): list thumbnails of
//     figures with 2+ copies spilled over the figure name. The stacked-card
//     look sets .fig-thumb overflow:visible, and the v8.32 1.75× zoom then
//     painted outside the box. The image is now clipped to the thumbnail
//     with a zoom-compensated clip-path; the stack slivers still show.
//
// v8.46 changelog:
//   • CACHE bumped to v8.46. No service-worker logic change.
//   • UX (owner: weapons "showing up" across characters/lines): for a
//     figure with no loadout, the accessory picker offered every custom
//     name in loadouts.json — one character's Bat Shield, Havoc Staff,
//     Four-pronged Battle Shield — mixed into the main list of every other
//     figure. The main list is now the standard names only; custom names
//     sit in a collapsed "Other figures' accessories (N)" group below.
//     Ticked ones still show at the top, Find searches the group too, and
//     figures with a loadout are unchanged.
//
// v8.45 changelog:
//   • CACHE bumped to v8.45. No app code or service-worker logic change.
//   • NEW (owner request): loadouts-checklist.html v1.0.0 — the owner's
//     data-entry to-do list for loadouts.json. Every catalog figure grouped
//     by line/subline with counts; a figure with a loadout in the file is
//     done on its own, ✓ ticks one off by hand, None marks a figure that
//     came with nothing. Ticks stay in that browser (localStorage). Read-only
//     against the repo; not part of the app shell or the SW cache.
//   • figures-editor.html v1.45.0: ?fig=<id> deep link (the checklist's Edit
//     button) opens Existing mode on that figure, accessories expanded.
//
// v8.44 changelog:
//   • CACHE bumped to v8.44. No service-worker logic change.
//   • FIX (owner: "the tour isn't aligned anymore"): the spotlight sat ~14px
//     below its target on steps 2 and 4 — the list settles after the tab
//     switch with no mutation, resize or scroll, so it was never re-placed.
//     tutorial.js startTracking now also re-checks four times a second
//     (bbox-signature compare, so a still layout costs one rect read).
//   • COPY: step 1 names all four tabs (Wishlist was missing — "Three main
//     views"); the cycle step says "button", not "circle" (it's the + Own
//     chip since v8.30); the last step says "+ Own".
//
// v8.43 changelog:
//   • CACHE bumped to v8.43. No service-worker logic change.
//   • UX (owner: "that screen is waaay too busy"): Collection Stats shows
//     the money first and always — collection value, unrealized/realized,
//     spent, on order — and every other section (Status, Worth over time,
//     By line, Waves in progress, Activity, Spend by year, By shop) is a
//     collapsible row with a one-line summary, closed by default. What's
//     open is kept for the session (stats.js _statsSec / toggleStatsSec).
//   • NEW (collector request): Country of Origin on each copy of a vintage
//     figure (Original, New Adventures) — a dropdown (Taiwan, Hong Kong,
//     Malaysia, China, Indonesia, Mexico, Spain, Italy, France, Brazil,
//     Argentina, Other), saved as cp.origin. Per copy because most vintage
//     figures were made in more than one country. CSV export/import carry a
//     'Country of Origin' column; backups carry it as a copy field.
//
// v8.42 changelog:
//   • CACHE bumped to v8.42. No service-worker logic change.
//   • EFFICIENCY (owner: "50% of KV" emails from the pricing worker): Stats →
//     Fetch prices sent one GET per figure (up to 150 a tap), and each keyed
//     GET also put the figure on the worker's hourly watched-sales list —
//     ~2 KV writes a figure against the free plan's 1,000 a day. It now uses
//     the worker's existing POST /pricing/bulk, 20 figures a request, one
//     line per request (pricing.js fetchPricingBulk). No worker redeploy.
//   • FIX (owner report): the Share sheet's QR code was a fixed-size square
//     (420px+ for a long want list) and ran off the side of a phone. It now
//     shrinks to fit the sheet (share.js renderQR, .qr-box).
//   • FIX (owner report): figure-screen chip strips (Built from / BAF piece /
//     Vintage / variants) showed the card header of carded figures — every
//     Turtles of Grayskull chip looked the same. Catalog art zooms onto the
//     figure, as the list thumbnails have since v8.32.
//   • UX (owner report): a set Wishlist status looked unpressed on the
//     Wishlist tab — outline heart on a faint tint. Set chips and active
//     status pills get a stronger wash and a solid border; the heart fills.
//
// v8.41 changelog:
//   • CACHE bumped to v8.41. No service-worker logic change.
//   • REMOVED (owner request): the About sheet's background theme track
//     (main-theme.mp3, 3.8 MB) and its Mute button; the file is gone from
//     the repo. 'motu-about-mute' is no longer backed up. The same-origin
//     media branch below still serves the other sound files.
//
// v8.40 changelog:
//   • CACHE bumped to v8.40. No service-worker logic change.
//   • FIX (owner report): swiping sideways on the figure screen's chip
//     strips (variant family, Vintage original / Origins versions,
//     Build-A-Figure piece / Built from) flipped to the next figure instead
//     of scrolling the strip. They now get the same exemption as the photo
//     carousel (eggs.js initDetailSwipe), plus overscroll containment.
//
// v8.39 changelog:
//   • CACHE bumped to v8.39. No service-worker logic change.
//   • NEW (owner request): "Where Purchased" on every copy card (Owned and
//     For Sale) — the same shop dropdown as Ordered From, "Other (type it)…"
//     for anything else. Stored per copy as purchasedFrom. Copy 1 shows the
//     shop the order came from (or the old "Ordered from: X" note) until you
//     pick one; receiving an order now fills it in. Stats → By shop reads it
//     first; CSV export gains a Where Purchased column; AF411 CSV import
//     fills it from their Where Purchased column (still noted as before).
//
// v8.38 changelog:
//   • CACHE bumped to v8.38. No service-worker logic change.
//   • Accessory picker: a 🔍 Find button opens a filter box above the list
//     (both the normal picker and Edit Loadout). Items that don't match are
//     hidden, not removed, so ticks are untouched; the query survives a tap
//     and resets when the picker is reopened. "No match" hint when empty.
//   • Data: Shadow Beast (BAF) entry added (Vintage Card Back); He-Man,
//     Battle Armor Man-at-Arms and Beast Man link to it. The 4 Turtles of
//     Grayskull deluxe figures link to Metal-Boto (BAF) with their parts.
//   • Repo: loadouts-suggested.json removed (unused since editor v1.28;
//     now gitignored) — loadouts.json is the one master loadouts file.
//   • Editor v1.42.0: the same 🔍 Find toggle on every accessory panel.
//
// v8.37 changelog:
//   • CACHE bumped to v8.37. No service-worker logic change.
//   • NEW (owner request): three more small icons after a figure's name, list and grid —
//     camera (you've added your own photo), box (a copy is Mint in Box / Mint on Card /
//     New/Sealed), puzzle piece (the figure comes with a build-a-figure piece; green and filled
//     once a copy has the piece ticked). Quieter than the note icon; drawn by extraBadges().
// v8.36 changelog:
//   • CACHE bumped to v8.36. No service-worker logic change.
//   • FIX (owner-reported): Collection tab in grid view showed one tile per row at the top — the
//     "Recently changed" cards had no grid around them, so each filled the width.
//   • NEW: note indicator — a small post-it after a figure's name (list and grid) when the figure
//     or any of its copies has a note. --note token: yellow on dark themes, amber on light.
//   • Row badges always show: only the name truncates (a long name used to hide ×N and the rest);
//     grid cards carry their badges on the year line.
//   • FIX: a status tap redrew the name with only ×N, dropping the variant count and loadout
//     badge until the next full render. Rows, cards and the in-place patch now share one badge
//     builder (rowNameBadges / cardNameBadges).
// v8.35 changelog:
//   • CACHE bumped to v8.35. No service-worker logic change.
//   • NEW: build-a-figure (BAF) tracking. Catalog fields bafOf (the BAF entry's id) and bafPart
//     ("left arm"), set in the figures editor (v1.41.0). A part figure's screen links to its BAF,
//     and the piece ("Metal-Boto left arm (BAF)") is one of its accessories: ticked per copy and
//     counted toward completeness, never stored in the loadout itself. The BAF entry lists the
//     figures it's built from, owned ones ticked, with "N of M pieces". Search finds a part figure
//     by its BAF's name (not in name-only search). sync_af411.py v1.11.0 strips BAF wording from
//     new AF411 titles and suggests bafOf for the editor to confirm.
//   • The v8.21 vintage strip's chip is now a shared helper (relatedChip), used by both strips.
// v8.34 changelog:
//   • CACHE bumped to v8.34. Service-worker logic change.
//   • FIX (owner-reported): tapping the update banner did nothing, and closing and reopening the
//     app stayed on the old version. Chrome won't let a new version take over while the old one
//     still has a download open, and the worker's downloads had no time limit — one stalled
//     image kept every update parked. Every download the worker makes now has a limit
//     (fetchT: 15 s images, 30 s data, 2 min audio; a timed-out image isn't retried), and ends early if the page that asked for it
//     goes away. Takes effect for the update AFTER this one (the version being replaced is the
//     one whose downloads have to end).
// v8.33 changelog:
//   • CACHE bumped to v8.33. No service-worker logic change. Owner feedback on the figure screen.
//   • The "I have it" / "Not yet" captions are gone: one plain row of three equal status buttons.
//   • A figure you don't own yet has a main button beside More: "Mark as received" for an order,
//     "Mark as owned" otherwise (More used to sit alone). The bar now refreshes with the status
//     (renderDetailActionBar), so its main button can't go stale after a status tap.
//   • The photo star's "Main" word (v8.31) overflowed its round button; the meaning stays in its
//     tooltip and screen-reader label.
// v8.32 changelog:
//   • CACHE bumped to v8.32. No service-worker logic change. Owner-approved UI review #8 and #9.
//   • #8 List thumbnails of catalog card art zoom onto the figure in its bubble (your own photos
//     are untouched).
//   • #9 Grid: square tiles on a dark ground, three a row on phones, a two-line name and just
//     the year; catalog art centred on the figure (own photos not zoomed).
//   • FIX found while testing: the 3/4/5-column rules for wide screens sat before the base
//     two-column rule and lost to it — desktop showed two huge tiles a row. Restated after it.
// v8.31 changelog:
//   • CACHE bumped to v8.31. No service-worker logic change.
//   • FIX (owner-reported): the figure screen's More menu showed as soon as the screen opened
//     and could not be closed — its display:grid beat the [hidden] attribute.
//   • FIX (owner-reported): bottom tabs looked unevenly spaced with four of them. Each tab is now
//     icon over label with the count as a badge on the icon, so all four share one centred
//     shape; Collection has its own shelf icon (it had none).
//   • UI review #14 onboarding banner: × pinned top-right; the He-Man picture no longer covers text.
//   • #15 open-ended years read "2026–present"; line progress bar 4 px on a visible track.
//   • #16 every subline card has the chevron (only "All Figures" had one).
//   • #17 Year sort: within a year, wave order, then name.
//   • #18 icons: printer for Print, heart for Want List, map pin for Locations; the photo star
//     says "Main" / "Make this the main photo".
//   • #19 "Pricing Backend — Advanced" is now "Market values", with a one-line description.
// v8.30 changelog:
//   • CACHE bumped to v8.30. No service-worker logic change.
//   • UI review #3 (owner chose "soft tint"): list rows show one fixed-size status chip (92×44)
//     instead of a "+" circle and an unexplained dot — a quiet dashed "+ Own", or the status's
//     icon and name on a wash of its colour. Text ≥ 5.9:1 in all four themes. Tapping is
//     unchanged (one tap owns, tapping a status cycles). Tour wording now says "status button".
// v8.29 changelog:
//   • CACHE bumped to v8.29. No service-worker logic change. Owner-approved UI review items.
//   • #11 (option A) "Update figure catalog" is a Menu row that says when the catalog last
//     updated; the unlabeled header refresh icon (read as "sync my collection") is gone — the
//     header shows that icon only while offline, as the offline indicator.
//   • #12 Wishlist tab: a fourth bottom tab with its count; the list has a Share button and its
//     own empty state. Onboarding / empty-state text points to it instead of Menu → Want List.
//   • #5 Figure screen: status buttons grouped as "I have it" (Owned) and "Not yet" (Wishlist,
//     Ordered). For Sale is a switch in the Owned card beside Mark Sold… (first copy only — it is
//     the figure's status). Row taps still cycle all four statuses.
//   • #6 Figure screen bottom bar: one main "Add another copy" (when owned) and "More", a menu
//     with Edit catalog info, View on AF411 ↗, Add a variant (and Delete for custom figures).
// v8.28 changelog:
//   • CACHE bumped to v8.28. No service-worker logic change. From the UI/UX review (its numbers).
//   • #1 Marking a figure from a list updates every count at once: the header "N Owned", the
//     Collection badge and the All badge (which used to show the owned count — 1363 → 1).
//   • #2 A search typo that wipes out the results offers the fix: "did you mean skeletor (23)?",
//     counted with the list's own filters; tap to apply.
//   • #10 Backup reminder: a neutral "N changes since backup" until it is due; red, the menu dot
//     and the reminder toast only after 25 changes or 14 days (was: one change, if never backed up).
//   • #20 Rows inside a subline no longer repeat its name.
//   • #7 Copy card: hints are dim italic ("retail 19.99 — not saved"); an empty Condition reads
//     "Not set" in dim text instead of a bold "Select…".
//   • #4 Desktop browsers go to the table view only at 1024 px wide or more; desktop.html v1.17
//     pins the Status column in narrow windows. #13 It says "Table view" (no separate version),
//     links to "Open the app view", has brighter/larger small text and a Clear filters button
//     when nothing matches.
//   • state.js: AF411 "Original Vehicles and Playsets" maps to "Vehicles & Playsets" (one spelling;
//     figures.json fixed in the same cycle).
// v8.27 changelog:
//   • CACHE bumped to v8.27. No service-worker logic change.
//   • #25 Community-pack images: only raw.githubusercontent.com URLs are kept (on import and for
//     packs already installed) — any other host would see who opens those figures.
//   • #26 Offline Images: before a download that would leave under ~50 MB of this app's storage,
//     say how much it needs and how much is left, and ask. (The picture cache itself is bounded
//     by the catalog, ~92 MB for everything, so no eviction was added.)
//   • #82 A price taken from a single eBay listing or sale says "(1 listing)" / "(1 sale)".
//   • Contrast (handoff11 list, measured in all four themes, now ≥ 4.5:1 each): active tab
//     (light 4.1, Grayskull 4.2), tour button (light 3.8), Owned pill (light 1.6), Add Copy
//     (light 2.3 — hard-coded #a78bfa), Add Variant (light 4.35, Grayskull 3.9).
// v8.26 changelog:
//   • CACHE bumped to v8.26. Service worker, from the hostile review (numbers are its findings).
//   • #1 Install is all-or-nothing: every SHELL file must arrive before any is written; a failed
//     install keeps the working version (it used to skip failures, skipWaiting, and let activate
//     delete the complete old cache — an app that couldn't start offline).
//   • #1 The shell is served cache-first from that one versioned cache, so a page never mixes
//     modules from two versions (network-first per file with a 2.5 s deadline could). No more
//     skipWaiting on install: the new version waits; the app's update banner activates it
//     (SKIP_WAITING) and reloads, and closing every app window activates it too. The banner now
//     also appears as soon as a new version has finished installing.
//   • #39 Same-origin audio: range requests are answered from one cached copy of the whole file
//     (a 206 can't be cached, so the theme track was re-downloaded on every play).
//   • #40 Navigations outside the shell are cached once, without their query string.
//   • Unchanged: the share-target POST branch and motu-share-inbox, IMG_CACHE, the .webp and
//     figures/af411-paths/loadouts.json rules, UPDATE_AVAILABLE on activate.
// v8.25 changelog:
//   • CACHE bumped to v8.25. Performance, from the hostile review (numbers are its findings).
//   • #14 Grid list: a re-render while the rest of the grid was still being added (search, filter,
//     sync) let the old render keep appending cards — duplicates (2,326 in a test). Each list
//     render now has a generation number and older ones stop.
//   • #15 The accessory map is kept in memory instead of read + parsed from localStorage for every
//     owned row (626 reads per Collection render in a test → 1).
//   • #80 Stats looks figures up by id instead of scanning the catalog for each item.
//   • #58 Boot no longer serializes the whole collection twice to see if migration changed it.
//   • #49 The one-time photo migrations stop scanning storage once they have nothing left to do;
//     photo files are opened in parallel at launch.
//   • #64 The row-swipe touchmove listener is attached to the touched row for that touch only, not
//     to the whole document (which held up every scroll behind main-thread work).
//   • #83 Sounds load the first time they play, not at every launch.
//   • #65 Price cache and price history saves are coalesced (25 fetches: 25 writes → 1) and
//     flushed when the app is hidden.
//   • #72/#73 The back-button debug log is kept in memory; the dead localStorage catalog writer is
//     gone, and leftover localStorage copies (navlog, the pre-IndexedDB catalog) are removed.
// v8.24 changelog:
//   • CACHE bumped to v8.24. Storage and backup, from the hostile review (numbers are its findings).
//   • #2/#47 Several tabs/windows at once: every collection save sends only the entries that
//     changed and applies them inside one IndexedDB transaction (idb-store bigPatch), so two
//     contexts no longer erase each other's edits. Other contexts hear about it (BroadcastChannel)
//     and pull the change in. Writes carry sequence numbers; each context has its own crash
//     journal (motu-c2-journal:<ctx>, changed entries only) and boot folds in only journals and
//     rescue copies NEWER than the stored collection. desktop.html v1.15 uses the same path.
//   • #10 Backup format v7: + prefs (status history, value history, viewed want lists, local Kids
//     Core figures, accessory lists, default photos, hidden lines, line/subline order, theme and
//     other preferences) and any quarantined values. Still restores v1–v6. No secrets, no caches.
//   • #46 A localStorage value that can't be parsed is no longer treated as empty: its text is kept
//     as '<key>.corrupt', writes to it are refused, and the app asks before starting it fresh.
//     A sale that can't be saved says so.
//   • #45 Where OPFS can't write (older iPhones), photos go to IndexedDB as Blobs instead of
//     localStorage; existing localStorage photos move over at launch.
//   • #21/#50 Restoring a backup skips photos the figure already has (content hash) and rewrites
//     photo→copy links through the new photo slots and copy ids; the phone's own links stay.
//   • #24 Orphan delete: refused until the catalog has been downloaded this session (shows how old
//     the saved catalog is, with a Refresh button), asks first, and offers Undo.
// v8.23 changelog:
//   • CACHE bumped to v8.23. Untrusted input, from the hostile review (numbers are its findings).
//   • #63 Want-list QR codes scan now. The hand-written encoder is replaced by a port of Project
//     Nayuki's MIT QR generator, inline in share.js (byte mode, level M, versions 1–25, best mask).
//   • #7 Installing a NEW community pack asks first (name, author, figure and photo counts) — a pack
//     can arrive through the share target from any web page.
//   • #8/#36 Restored backups, custom figures, overrides and the sold log are coerced on import
//     (known statuses only, integer copy ids, numeric year/retail, no stray nested objects), and
//     the unescaped sinks are escaped: status classes, copy-id attributes, pack line years, figure
//     years (rows, year headers, insurance report).
//   • #27 Settings import asks first and never takes the pricing backend from a file (it is no
//     longer exported either — re-enter it in Pricing settings on a new device).
//   • #11 Pack bundles: size, entry-count and inflated-size caps (streamed, aborted when exceeded),
//     offset bounds checks, and only pack.json / photos.json / photos/*.jpg are read.
//   • #32 CSV exports neutralise cells starting with = + - @ (leading '); import strips it again.
//   • #4 Gap-fill CSV: a row's Copy # (now the copy id in both exports) patches that copy's blank
//     fields instead of being skipped or appended as a duplicate copy.
//   • #9 Figure edits (overrides) remember the catalog values they replace: clearing a field or
//     "Revert to original" now reverts at once, the catalog cache stores catalog values only, and
//     sorted lists refresh after an edit.
// v8.22 changelog:
//   • CACHE bumped to v8.22. Data-loss blockers from the hostile review (numbers are its findings).
//   • #59 desktop.html v1.14: opening a shared want-list link and closing the tab no longer writes
//     an empty collection over the real one. The page writes only after a clean load, a failed
//     read makes it read-only, each change patches just its own entry onto what is stored now (the
//     app's changes in another tab survive), and the journal is written only after a change.
//   • #75 Tour: its demo edits (an owned copy, the status-dot cycle) are never saved. Saving is
//     suspended for the tour; killing the app mid-tour leaves the collection as it was.
//   • #3 IndexedDB that won't open (on a phone that has used it) is a failed read, not "empty":
//     the read-failed banner shows and nothing is saved over the real collection.
//   • #18 A confirmed write now clears the rescue marker (bigFlush never did), with per-write
//     sequence numbers so an older failed write can't outrank a newer saved one.
//   • #62 One status change for the detail pills, the list dot and batch select
//     (data.js applyStatusChange): the dot now logs history, stamps the acquired date and drops
//     empty copies on clear. Batch status changes (incl. Clear) get Undo.
//   • #5 Background renders (sync, online/offline) wait until focus leaves a text field.
//   • #19 One debounce registry (data.js debounceSave); closing the app flushes all of it —
//     Wishlist/Ordered notes and history events typed just before closing were lost.
//   • #77 The boot-failure rescue file copies an allow-list of keys: no GitHub tokens, no pricing
//     backend.
// v8.21 changelog:
//   • CACHE bumped to v8.21.
//   • Origins ↔ vintage links: an Origins figure's screen shows its "Vintage original"; a vintage
//     figure's screen shows its "Origins versions". Matched by name at runtime (data.js
//     vintageOriginalOf / originsVersionsOf) with a small override table for names that differ.
//   • Printable checklist: a Print button on any line's figure list prints what the list shows
//     (subline, filters, sort), grouped by subline for "All Figures", owned boxes ticked.
//     Uses the browser print dialog (Save as PDF); print CSS hides the rest of the app.
// v8.20 changelog:
//   • CACHE bumped to v8.20.
//   • Packs ⇄ Discord. (1) manifest share_target + the POST branch below: on Android, sharing a
//     pack file (.json, bundle .zip, or the .txt the app now shares) to MOTU Collector parks it
//     in the 'motu-share-inbox' cache and reopens the app at ?action=import-shared, which runs
//     the normal pack import. (2) Pack → Share sends a photo-less pack to the share sheet as
//     plain text (Chrome refuses .json/.zip in navigator.share); with photos, or if the device
//     refuses, the bundle downloads as before. The inbox cache is kept across version bumps.
// v8.19 changelog:
//   • CACHE bumped to v8.19. CUMULATIVE with v8.18 (not deployed when this was built — deploy
//     this zip alone). Fixes from the v8.17 audit; pricing worker v6.111 ships in the same zip.
//   • A1 Storage: a failed save is no longer silent. The change is kept in a rescue copy, a banner
//     and toast say the device is low on storage, and the next launch reads the rescue copy back
//     (before, the older saved value won and the change was lost).
//   • C1 Un-owning a figure no longer leaves an empty copy behind, so owning it again later stamps
//     the new date instead of keeping the old one. Copies with any detail or a linked photo stay.
//   • B1 Lines hero art (.webp) is cached like other images, so it shows offline.
//     B2 loadouts.json is cached once by path (was one extra cached copy per sync).
//   • B5 Removed the unused splash-logo preload and the frame-ancestors CSP entry that browsers
//     ignore in a meta tag (it logged an error on every load).
//   • F1 Contrast: dim text, tab badges and the Eternia orange now meet 4.5:1 in all four themes;
//     the smallest text size is 12px (badges and chart ticks stay 10px).
//   • E  Off-screen list rows skip layout and paint (content-visibility) — faster All/Collection tabs.
//   • G3 Want List sheet no longer says "scan the code above" when the list is too long for a QR code.
//     G4 Theme sheet shows a short description instead of hex codes.
//   • D1 Pricing: with the worker's APP_KEY set, a missing or wrong key shows one clear toast, and
//     "Save & test" says when the key doesn't match. D2 is worker-side (see pricing-worker.js).
// v8.18 changelog:
//   • CACHE bumped to v8.18.
//   • Figure screen eBay line shows Sold over Asking (two rows) instead of one or the other.
//     Sold = sales the pricing backend (v6.110) watched end on eBay — auctions and Buy It Now,
//     AF411-style — merged with any "Check sold" (Apify) lookups, duplicates dropped, last 90 days.
//     Asking = current Buy It Now listings. Never averaged together.
//   • "See sales" opens an eBay Sales sheet: every sale behind the price, newest first, with date,
//     auction/Buy It Now, sealed/loose and days listed; Best Offer sales shown gray and not counted.
//   • Copy-card value, collection value and price history use the Sold price when there is one.
//   • Works with older backends (falls back to the single sold-or-asking price).
// v8.17 changelog:
//   • CACHE bumped to v8.17. No app code changes — this release ships figures-editor.html v1.38.0:
//     ✂ photo crop tool (trims the plain white border, drag to adjust, pads back to a square so the
//     app's square list thumbnails don't cut feet off), and figures still saved under the old subline
//     name 'Battle for Subternia' are moved to 'Battle of Subternia' on load (commit to save) — the
//     app lists print the saved name, which is why v8.16's rename didn't show there.
// v8.16 changelog:
//   • CACHE bumped to v8.16.
//   • Ordered → Owned → Ordered no longer wipes the order details (migrateOrderedToOwned keeps them
//     on the entry; its note/price copies are added once, never twice).
//   • "Ordered From" is a dropdown of shops (presets + shops already used + "Other (type it)…"),
//     on the figure screen and in batch edit. New Stats → By shop list (on order / received / paid).
//   • Accessories ("Comes with") and Notes now show on the Wishlist, Ordered and no-status tabs.
//     Notes live on the entry (entryNotes) until a copy exists, then they are copy 1's notes.
//   • Batch edit: Status = Ordered (or all selected already Ordered) shows the order fields —
//     Ordered From, Expected Date (future allowed), Price Paid, Notes — and never promotes to Owned.
//     Setting a condition in batch edit now ticks the accessories like the single-copy field does.
//   • Kids Core subline renamed "Battle of Subternia" (old group name still matches).
// v8.15 changelog:
//   • CACHE bumped to v8.15. CUMULATIVE with v8.14 (not deployed when this was built — deploy
//     this zip alone). Adds state.js + figures-editor.html (EDITOR_VERSION v1.36.0).
//   • New sublines: Kids Core → Battle for Subternia; Origins → Vintage Card Back;
//     Chronicles → Vehicles & Playsets. A figure lands in one by setting its subline
//     (group) to that exact name in the editor. The editor's fallback list matches.

// v8.14 changelog:
//   • CACHE bumped to v8.14. SHELL: handlers.js + idb-store.js + app.js + render.js + photos.js +
//     motu-vault.html. Ships backend/pricing-worker.js v6.109 (paste into Cloudflare).
//     Blockers from the 2026-10-29 pre-launch review:
//   • Mark Sold… did nothing: the copy id arrived as text and was compared to a number. Fixed.
//   • A failed IndexedDB read at startup looked like "no collection yet", and the next tab-hide
//     saved the empty stand-in over the real collection. Reads are now retried once; if the
//     collection still can't be read, nothing is saved that session and a banner says to reopen.
//   • iPhones on iOS before 26 couldn't save photos (no OPFS createWritable). Photos now fall back
//     to the older storage, with no empty file left behind to hide them after a restart.
//   • Backend v6.109: the cached eBay token could be read via /pricing/__ebay_token__ (ids must now
//     start with a letter/digit, internal keys moved to an "int:" prefix); ?line= is checked
//     against known lines; upstream error text is logged, not returned.

// v8.13 changelog:
//   • CACHE bumped to v8.13. SHELL: pricing.js + render.js + share.js + stats.js + ui-sheets.js +
//     delegate-handlers.js + vault.css + motu-vault.html. (Heuristic pass over v8.01–v8.12.)
//   • eBay prices on the figure screen no longer sit on "Loading…" forever with no signal: a failed
//     lookup says "No connection — no saved eBay price" (or "Couldn't load") with a Retry button.
//   • Sharing a For Sale figure says "For sale:" (it said "Check out:" — the code compared the
//     status against 'forsale', not 'for-sale') and adds the asking price when a copy has one.
//   • Mark Sold… now shows on Owned copies too, not only For Sale — one step when selling at a show.
//   • Offline Images also saves the free eBay prices for My figures (collection + want list), so
//     prices show with no signal. It never starts a paid sold lookup.
//   • Collection Stats value line says how many prices are sold vs asking.
//   • Sold and Offline Images sheets use shared styles (sheet-intro/-summary/-note, field-input,
//     choice, progress) instead of inline ones; same look.

// v8.12 changelog:
//   • CACHE bumped to v8.12. SHELL: pricing.js + render.js + vault.css + motu-vault.html.
//   • Figure screen eBay prices restyled (owner pick from three mockups): a quiet line right
//     under the figure's name — "Sealed $x · Loose $y" with a small caption — instead of a card
//     below the variants. "Check sold" is a small pill; once sold prices exist it becomes a round
//     update button, which spins while a lookup runs.

// v8.11 changelog:
//   • CACHE bumped to v8.11. SHELL: pricing.js + render.js + delegate-handlers.js + vault.css +
//     motu-vault.html. Ships backend/pricing-worker.js v6.108 + wrangler.toml (paste the worker
//     into Cloudflare BEFORE deploying this, so opening figures can never start paid lookups).
//   • Figure screen: an eBay line on EVERY figure (was For Sale only), sealed and loose side by
//     side — for buying and trading at shows. It fills in from free data (asking prices, or a sold
//     price already looked up). "Check sold" starts the paid eBay sold lookup on purpose; the
//     result shows in ~20–30 s (re-asks at 20 s, then every 15–30 s) and is kept by the backend.
//     A Check sold that hits the daily limit keeps any sold price already saved.
//   • The For Sale copy box no longer repeats the eBay price (it lives in the line above).

// v8.10 changelog:
//   • CACHE bumped to v8.10. SHELL: stats.js + render.js + motu-vault.html.
//   • Collection Stats → "Refresh N older than a week" now actually refreshes them. Since v7.91
//     the fetch skipped any figure that already had a price, however old, so week-old prices
//     stayed forever (and asking prices would never have been replaced by sold ones).

// v8.09 changelog:
//   • CACHE bumped to v8.09. SHELL: pricing.js + render.js + stats.js + motu-vault.html.
//     Also ships backend/pricing-worker.js v6.106 (repo copy; paste into Cloudflare).
//   • eBay sold prices (with pricing backend v6.106 + Apify): the price line says "eBay Sold"
//     for sold prices (last 90 days) and "eBay Asking" for active listings; Price Watch says
//     "Selling for" vs "Asking" to match.
//   • While a sold lookup runs (~20 s), the backend answers with asking prices marked pending.
//     The app no longer keeps that placeholder for 24 h: it re-asks by itself after 45 s and
//     redraws the price when the sold result arrives. Stats → fetch prices also re-asks them.

// v8.08 changelog:
//   • CACHE bumped to v8.08. SHELL: handlers.js + render.js + motu-vault.html.
//   • Long-press menu: no longer pops up while scrolling (owner report: after closing it and
//     scrolling the All tab, a menu opened for a row the finger had left, then jumped to another
//     row). A press now only opens the menu while that same finger is still down on the same row
//     and the list hasn't moved; a touch that stops a fling never counts as a long press; and
//     Chrome's own touch long-press event no longer opens a second menu (right-click still works).

// v8.07 changelog:
//   • CACHE bumped to v8.07. SHELL: render.js + vault.css + motu-vault.html.
//   • List screens: after scrolling hides the header and bottom menu, they now come back after
//     10 s of no activity (was 2.5 s). Scrolling up or reaching the top/bottom still shows them
//     right away.
//   • Header: "N Figures · N Owned · version" is back on one line (it wrapped after v8.05 raised
//     its size to 10px; the letter spacing is now tighter instead).

// v8.06 changelog:
//   • CACHE bumped to v8.06. SHELL: ui-sheets.js + delegate-handlers.js + data.js + handlers.js +
//     render.js + state.js + motu-vault.html.
//   • About → "Check for updates": checks right away instead of waiting for the next resume or
//     30-minute check. A new version shows the usual restart bar; otherwise a toast says you're
//     current (and that a fresh release can take ~10 minutes to appear) or that the check failed.
//   • Cleanup: removed the unused totalCopyCount() (it would also have counted wishlist copies)
//     and dropped the dead pull-to-refresh key from settings backups. The stored key is left alone.

// v8.05 changelog:
//   • CACHE bumped to v8.05. Cumulative with v8.04 (not yet deployed when this was built).
//     SHELL: render.js + data.js + stats.js + ui-sheets.js + share.js + handlers.js + vault.css + motu-vault.html.
//   • Visual consistency, first pass: one text-size / spacing / radius scale (--fs-*, --sp-*, --r-*
//     in vault.css) and shared button classes (.btn, -block, -sm, -primary, -soft, -danger,
//     -destructive, -quiet, .btn-row). Confirm/prompt dialogs, empty-state buttons, maintenance
//     buttons, Want List share, Sold, Offline Images and the Stats summary lines use them.
//   • Small text: running text is now at least 11px (field hints, line-card year/stats, grid-card
//     meta, swipe-action labels, Complete badge, wave counts, "viewed" ages); uppercase badges and
//     chart ticks at least 10px (were 9px: nav badge, header subtitle, NEW, edited, chart labels).

// v8.04 changelog:
//   • CACHE bumped to v8.04. SHELL: app.js + data.js + render.js + stats.js + ui-sheets.js +
//     delegate-handlers.js + vault.css + motu-vault.html.
//   • Orders: the Expected Date from Order Details now shows on the figure's row ("Due Nov 2026",
//     red "Overdue · Sep 2026" once the month has passed). Stats has an "N on order · $ paid ·
//     next due · N overdue" line that opens the Ordered list. New sort: Expected date — orders
//     first (offered once something is on order).
//   • Offline Images (Menu → Settings): save catalog pictures ahead of time — My figures
//     (collection + want list) or Everything — with progress, Stop, a mobile-data hint, and how
//     much space the app uses. Saved into the same image cache the app already keeps.
//   • FIX: choosing Wave sort no longer resets to Year every time the app opens.

// v8.03 changelog:
//   • CACHE bumped to v8.03. SHELL: app.js + data.js + handlers.js + delegate-handlers.js + render.js +
//     ui-sheets.js + stats.js + share.js + photos.js + state.js + route.js + vault.css + motu-vault.html.
//   • Search: matches word by word and ignores spaces/punctuation — "he man" finds He-Man (was 0),
//     "man at arms" 37 (was 1), "skeletor origins" / "battle cat 200x" / "hollywood hulk" all work.
//   • Sold: Mark sold has Undo. Stats → the "N sold" line opens a Sold list — edit price/date in
//     place, open the figure, Return to collection (with the copy's details for new sales), Delete;
//     every action undoable. Sales now keep the sold copy on the log record.
//   • Want List: its count opens your wishlist; help text points to Menu → Want List.
//   • Undo instead of "Are you sure?": removing a copy, removing a photo (restored to its slot,
//     label, copy and default), deleting a viewed wishlist.
//   • Toasts: one style — ✓ / ✗ / ⚠ drawn from the message kind and coloured; errors and warnings
//     stay up long enough to read. Offline is a warning, not an error. Photo-limit wording unified.
//   • Startup safety net: if the app can't start (or is still blank after 15 s) you get Try again
//     and Save my data (a backup file Restore can import) instead of a black screen.
//   • First launch fetches the catalog straight away (was a 1 s wait). State screens use icons.

// v8.02 changelog:
//   • CACHE bumped to v8.02. SHELL: share.js + render.js + handlers.js + delegate-handlers.js + vault.css + motu-vault.html.
//   • Share a single figure: Share button top-right on the detail photo, and "Share…" in the
//     long-press menu. Opens Android's share sheet with "Looking for: Name (Line, Year)" and
//     a want-list link carrying just that figure (the existing desktop.html viewer). Notes and
//     target prices are never included. Falls back to copying the text + link.

// v8.01 changelog:
//   • CACHE bumped to v8.01. SHELL: handlers.js + delegate-handlers.js + vault.css + render.js + motu-vault.html.
//   • Search: clearing it (X, or backspacing to empty) returns you to the tab you started on
//     (it dropped you on All) and keeps the cursor in the field, ready for the next entry.
//   • Search bar: a few px more room above it — its focus ring was clipped by the header.

// v8.00 changelog:
//   • CACHE bumped to v8.00. Cumulative with v7.96–99 (heuristic-review release).
//   • Accessibility: every visible field label now names its input for TalkBack (auto-linked);
//     tappable variant chips / photo slides expose button semantics; switches expose on/off.
//   • Photo limit: the greyed camera control now says why ("Photo limit reached").
//   • Disconnecting the pricing backend asks first (it also wipes the price cache).
//   • Missing Details / wave lists: same-named figures show their year (and line) so you can tell them apart.
//   • Larger hit area on the copy-photo unlink control; roomier "+ missing accessory" pills.
//   • Lines tab: Filter and Sort are hidden (they did nothing there); search widens to fill the row.
//   • Manage Lines / sublines: Move up / Move down buttons beside the drag handle.
//   • Sort button shows direction (Year ↑ / Name ↓).
//   • Want List: count, list and link now all mean "Wishlist" (the link never carried Ordered
//     figures, but the sheet counted them; an Ordered-only list showed a dead QR). Over-long
//     lists say so. A want-list link that can't be read, or whose figures aren't in your
//     catalog, now tells you instead of silently doing nothing.
//   • Collection Value "Fetch prices": checks you're online and stops with "Connection lost".
//   • Contrast: Lines art text is white-on-dark in every theme (was dark-on-dark in the light
//     theme), chevrons visible, light-theme select-bar status text, visible select checkboxes.
//   • Rows: unowned quick-own button shows + (a check read as "owned"); status dot announces its status.

// v7.99 changelog:
//   • CACHE bumped to v7.99. SHELL: handlers.js + ui-sheets.js + data.js + photos.js + delegate-handlers.js + render.js + state.js + vault.css + motu-vault.html.
//   • Batch Edit: ONE Undo toast now reverses the whole batch (update and add-copy).
//     "Add new copy" no longer flips a For Sale figure to Owned — status only changes
//     when you pick one (new "Keep current" option); the footer buttons are pinned so
//     Apply stays reachable with the keyboard open.
//   • Restore: "Replace" mode now asks for confirmation (it overwrote entries, local
//     figure edits and the sold log with no prompt). The toggle is a real switch kept in
//     state (it was a CSS class that reset on re-render) with wording that says what it does.
//   • Drop zone reads "Choose a file" (was desktop "Drop … here" copy).
//   • autocomplete="off" on form fields so Android's key/card/address strip stops
//     eating the space above the keyboard.
//   • Header menu button shows a red dot when a backup is due. Menu icons: Stats = chart,
//     Missing Details = question mark, Pricing = dollar (were heart / tag / tag).

// v7.98 changelog:
//   • CACHE bumped to v7.98. SHELL: photos.js + render.js + vault.css + motu-vault.html.
//   • FIX: tapping a full-screen photo closed the viewer AND the detail screen
//     (zoom handlers were wired twice per open; since v7.95 each fired history.back()).
//     The same double wiring made a swipe skip a photo. Handlers now wire once.
//   • Photo viewer: a tap while zoomed no longer exits; closing it keeps the hero
//     carousel on the photo you were viewing (it used to jump back to #1).
//   • Viewer: dialog role + labelled Close/Previous/Next; alt text falls back to the
//     figure name. Catalog image is called "Catalog photo" in both the hero and the
//     viewer (it was "Default" / the figure name); star says "Set as default".
//   • Toast sits 12px higher so it clears the detail bottom bar.

// v7.97 changelog:
//   • CACHE bumped to v7.97. SHELL: render.js + data.js + motu-vault.html.
//   • Detail screen: clearing a status (tapping the active pill) now shows an Undo
//     toast. For Wishlist/Ordered figures that tap deleted the whole entry
//     (target price, order details) with no way back. Undo also restores entries
//     that kept copies but had no status, and refreshes the detail view.
//   • Detail bottom bar: AF411 uses the link-out icon; back/camera aria-labels.

// v7.96 changelog:
//   • CACHE bumped to v7.96. SHELL: render.js + handlers.js + state.js + vault.css + motu-vault.html.
//   • Long-press menu: Android's Copy/Select all toolbar no longer opens over it
//     (user-select was only set on list rows, not the menu).
//   • Filter button only shows its active dot for real filters, not for a typed search.
//   • Long-press menu icons now match their labels (+ / link-out / chevron / pencil).
//   • Lines tab: an "All lines are hidden" empty state with a Manage lines button.
//   • Onboarding / empty-collection copy no longer says Wishlist figures appear in Collection.
//   • aria-labels on Filter, Menu, Clear search, Dismiss, list/grid toggles, search field.
//   • Search placeholder shortened so it is no longer cut off mid-word.

// v7.95 changelog:
//   • CACHE bumped to v7.95. SHELL: photos.js + render.js/motu-vault.html.
//   • Photo viewer: a single tap on the image closes it (standard practice);
//     double tap still zooms. Single taps wait 300ms to rule out a double tap,
//     and any pinch/pan/swipe suppresses its trailing click.

// v7.94 changelog:
//   • CACHE bumped to v7.94. SHELL: app.js + render.js + motu-vault.html.
//   • UPDATE PROMPT, modelled on musclemen.app (audit BUG-05). Three gaps:
//     (1) activate never posted UPDATE_AVAILABLE, so the existing banner could
//     never show — it now does, on upgrades only (not a first install);
//     (2) nothing checked for a new version while the app stayed open — the
//     browser only re-checks sw.js on a page LOAD, and an installed PWA
//     brought back from the background just resumes. app.js now calls
//     registration.update() on every return to the foreground and every 30
//     min while visible; (3) the old fallback reloaded the app the next time
//     it was hidden, and the OS camera / file picker hide the page, so it
//     could have restarted mid-photo. Removed: the banner's tap is the only
//     reload.

// v7.93 changelog:
//   • CACHE bumped to v7.93. SHELL: stats.js + render.js/motu-vault.html.
//   • Fix: v7.92 made the Activity bars tappable (role="button"), which pulled
//     in the global 44x44 touch-target rule — the chart overflowed, the Stats
//     sheet scrolled sideways, and the month letters misaligned. Bars now
//     override min-width/min-height inline.

// v7.92 changelog:
//   • CACHE bumped to v7.92. SHELL: data.js + stats.js + share.js + ui-sheets.js
//     + render.js/motu-vault.html (stamps). Owner-requested review of every
//     menu screen for numbers and lists that couldn't be opened.
//   • Missing Details: each count expands to its figures (tap to open and
//     fill in). The only route used to be a CSV round-trip through a
//     spreadsheet — unworkable on a phone. New data.js getGapFigures(field).
//   • Want List: full list, every row opens the figure, the redundant
//     "Wishlist" label is gone (status shown only when it's something else),
//     no dead-end "+N more", and the raw share URL wall replaced by a line
//     pointing at the QR code and Copy button.
//   • Stats: By Line rows open their line; never-started lines fold into
//     "Not started (N)". Header says "wishlist / ordered / for sale"; the
//     "unowned" count (the rest of the catalog) is dropped. Activity months
//     are tappable and list what was added.
//   • Backup & Restore: Full Backup first; seven CSV buttons collapsed into one
//     row of status chips (Unowned dropped); "Settings Only" export removed — it
//     wrote the pricing API key into a shareable file (audit SEC-08).
//   • Pricing Backend description rewritten in plain language and corrected.

// v7.91 changelog:
//   • CACHE bumped to v7.91. SHELL: pricing.js + stats.js + delegate-handlers.js
//     + eggs.js + handlers.js + render.js + motu-vault.html (stamp).
//   • Stats prices no longer vanish after 7 days. getCachedPricing returned
//     null past STALE_TTL, so Collection Value lost every price a week after
//     fetching. Display now uses { anyAge }, shows "Prices as of <date>" and
//     how many are over a week old, and the fetch button offers to refresh
//     them. Fetch logic keeps stale = missing, which is what refreshes them.
//   • Value chart: "N daily snapshots" (a count with nothing behind it)
//     replaced by tracking-since date, high and low.
//   • Waves in Progress: was the first 14 waves (in practice Origins only)
//     plus an un-tappable "+N more". Now grouped by line, each collapsible.
//   • Manage Collections explains itself, and the phone's Back button works:
//     out of a line's sublines to the line list, then out entirely. The menu's
//     history entry is reused (closed in place), drilling in pushes one, and
//     Done unwinds them so no dead Back presses remain. Edits already save on
//     every drop/hide, so Back loses nothing.

// v7.90 changelog:
//   • CACHE bumped to v7.90. SHELL: data.js + stats.js + delegate-handlers.js
//     + ui-sheets.js + render.js/motu-vault.html (stamps).
//   • Main CSV export gains an 'Acquired' column (after Paid). It was missing
//     entirely, so a typo'd acquired date (2056) could not be found from any
//     export. Import maps columns BY NAME, so old exports still import and
//     new ones now round-trip dates.
//   • Acquired dates must be MM/YYYY and not in the future (shared
//     acquiredIsValid in data.js), enforced on the copy field — which
//     restores the previous value rather than showing an unsaved one — and on
//     batch edit.
//   • Stats → Spend by Year: each year expands to the copies behind it
//     (figure · date · price, tap to open), and a future year is flagged as a
//     likely typo. Reuses toggleWaveExpand; no new handler.

// v7.89 changelog:
//   • CACHE bumped to v7.89. SHELL: state.js + render.js + delegate-handlers.js
//     + ui-sheets.js + stats.js + data.js + eggs.js + motu-vault.html (stamp);
//     js/identify.js DROPPED from SHELL. Menu redesign (owner-approved) plus
//     two removals.
//   • MENU REDESIGN. "Settings" was mostly not settings (2 of ~12 entries), a
//     flat ungrouped list that RESHUFFLED as data changed: Locations spliced in
//     at position 3 once you had one, Viewed Wishlists appeared at the bottom
//     once non-empty. Now "Menu", fixed sections, fixed order, nothing appears
//     or vanishes: My Collection (Stats · Want List · Locations · Manage
//     Collections · Missing Details), Backup (Backup & Restore), Settings
//     (Theme · Pricing Backend as Advanced), Help (Tour · About).
//     Import + Export merged into Backup & Restore; Share Want List + Viewed
//     Wishlists merged into Want List. The old sheet ids ('export','import',
//     'wishlistHistory') still route — the backup nag opens 'export' — so no
//     entry point broke. delete-wishlist-entry only re-rendered when
//     S.sheet === 'wishlistHistory'; widened to 'share', or deleting a viewed
//     list inside Want List would have left it on screen.
//   • WAVES IN PROGRESS FIXED. It grouped by line+wave with NO series. On the
//     live catalog 52 of 99 buckets mixed 2+ unrelated series ("Original ·
//     Wave 1" = She-Ra + Commemorative + Vehicles + Action Figures). Now keyed
//     by line + SERIES + wave, the series resolved through SUBLINES — the
//     series as the app presents it — so aliases the subline config already
//     merges (Original's 'Vehicles and Playsets' / 'Vehicles & Playsets') stay
//     one series. "View whole wave" had the same pooling bug; it now passes
//     the series, and a new S.filterSeries narrows the list, mirroring
//     filterWave at all six set/clear/memo sites so it can never stick on.
//   • Data completeness moved out of Stats into Menu → Missing Details (same
//     data, same gap-CSV export; it's a to-do list, not a statistic).
//   • PULL-TO-REFRESH REMOVED (owner request). Not just the toggle: removing
//     only the toggle would have trapped anyone who'd already switched it on,
//     with no way to turn it off. bindPTR, ptrEnabled and the handler are
//     gone; listeners were re-bound per render, so none survive a reload.
//   • IDENTIFY BY PHOTO REMOVED (owner: "never worked well"). Sheet, menu
//     entry, 7 handlers, the ui-sheets import and the SHELL entry. js/identify.js
//     and workers/identify-worker.js remain in the repo, unreferenced and
//     inert, so check_deployable stays green; delete them together with their
//     PATH_MAP entries in one later step.

// v7.88 changelog:
//   • CACHE bumped to v7.88. SHELL: delegate.js + render.js + eggs.js +
//     handlers.js + ui-sheets.js + vault.css + motu-vault.html (stamp).
//     Audit A11Y-02 and A11Y-03.
//   • A11Y-02 (HIGH) keyboard-operable figure rows and cards. The app's core
//     navigation control was a bare <div data-action="open-fig">: no role, no
//     tabindex, and delegation listened for click only — not one role="button"
//     or tabindex existed anywhere in the templates. Keyboard, switch-access
//     and many screen-reader users could not open a figure at all (WCAG 2.1.1,
//     4.1.2). Rows/cards now carry role="button" tabindex="0" and an
//     aria-label naming the figure, line, wave, status and the action (plus
//     aria-pressed in select mode). delegate.js turns Enter/Space into a click
//     for role="button" elements ONLY — native controls are skipped so nothing
//     double-fires, and Space in a text field is never hijacked.
//     The global :focus-visible outline sits 2px OUTSIDE the element and both
//     would have clipped it to nothing (.fig-row-wrap overflow-x:hidden for the
//     swipe panel; .fig-card overflow:hidden + contain:content), so these two
//     get an INSET ring (outline-offset:-2px).
//   • A11Y-03 (HIGH) dialog semantics and focus management. Sheets had none:
//     focus stayed behind them, and handlers.js did `if (S.sheet) return;` on
//     every key on the assumption sheets "have their own dismissal flow" —
//     which was a close button and a backdrop TAP, so keyboard users had no
//     way out. The photo viewer carried the identical false comment until
//     v6.30. Sheets now have role="dialog" aria-modal aria-labelledby, focus
//     moves into the panel on open, Tab/Shift+Tab are trapped, Escape closes,
//     and focus returns to the opener on close. render() rebuilds the DOM, so
//     the opener is remembered as a selector, not a node that would go stale.
//     appConfirm/appPromptText share a _wireModal helper: role="alertdialog",
//     labelled by their message, Escape cancels, focus restored. A DANGEROUS
//     confirm focuses Cancel, so a stray Enter cannot delete anything. The
//     helper stopPropagation()s Escape/Tab deliberately — these dialogs open ON
//     TOP OF sheets, and one Escape would otherwise cancel the confirm AND
//     close the sheet underneath.

// v7.87 changelog:
//   • CACHE bumped to v7.87. SHELL: motu-vault.html + photos.js + render.js +
//     sw.js. Fixes from the external audit of 5d3d7bc (v7.85), verified
//     against live main before each change.
//   • REL-01 (CRITICAL) photo reads no longer depend on CSP AT ALL. v7.84
//     shipped the connect-src blob:/data: fix and it NEVER REACHED
//     PRODUCTION: that release's sw.js and data.js deployed, motu-vault.html
//     did not, so the changelog described a fix users never received while
//     Prune stayed armed to delete healthy photos. The policy is fixed again
//     here, but photos.js v7.87 also removes the dependency: readPhotoBlob()
//     takes OPFS bytes straight off getFileHandle().getFile() and decodes
//     data: URLs in-process. _readable, getAllAsBlobs, exportAllAsDataURLs,
//     importPhotos and migrateLegacyLS no longer call fetch(). One meta tag
//     is no longer a single point of failure for the user's photo library.
//   • BUG-01 (HIGH) grid status button. patchFigRow set an inline onclick,
//     blocked by script-src since v7.00, and left data-action stale — so the
//     second tap on a newly owned card called setStatus(id,'owned') again,
//     which is treated as a repeat and toggles ownership OFF. Now sets
//     dataset.action/dataset.figId. lint_handlers.mjs gained a check for
//     runtime inline-handler assignment, narrowed to the STRING forms only
//     (el.onclick = fn is legal under CSP; toastUndo/toastAction rely on it).
//   • PERF-01 (HIGH) main-theme.mp3 (3.8 MB) out of the versioned SHELL —
//     ~45 releases since July meant ~170 MB re-downloaded per active user.
//     NOTE ui-sheets.js sets a RELATIVE src, so the existing .mp3 branch
//     (gated on raw.githubusercontent.com) never saw it; a same-origin media
//     branch into the unversioned IMG_CACHE was added, otherwise removing it
//     from SHELL would have changed nothing.
//   • A11Y-01 (HIGH) user-scalable=no removed — pinch zoom works again.
//   • BUG-07 SHELL asked for 'masters_logo.png'; the file is in images/, so
//     install 404'd silently and the logo was missing offline.
//   • BUG-02 appConfirm/appPromptText hard-coded #fff on var(--acc); in the
//     He-Man theme that is 1.48:1. Now var(--btn-t), which every theme sets.
//   • PERF-02 refinements: cache:'no-cache' (cheap 304) instead of 'reload'
//     (full re-transfer), and ignoreSearch on navigations so ?action=/?m=
//     links resolve from cache offline.
//   • REL-02 af411-paths.json was generated by five scheduled syncs and
//     staged by none — the v7.85 AF411 deep-link fix has been inert in
//     production. The workflow now git-adds it. Added the .gitignore
//     sync_af411.py has referenced since v1.5 (DOC-05) and untracked
//     scripts/__pycache__.
//   • PROC-01 scripts/check_version_stamps.mjs asserts every shell file's
//     stamp matches CACHE in sw.js, and is wired into lint.yml. This is the
//     check that would have caught REL-01: check_deployable proves a file
//     made it into the zip, not that it reached production.
//   • Docs: DOC-01 (README called desktop.html read-only; it writes),
//     DOC-03 (backend README overstated CORS), DOC-04 (manifest shortcut).

// v7.86 changelog:
//   • CACHE bumped to v7.86. SHELL: sw.js + render.js. Two owner-reported
//     offline/performance faults, both in the service worker.
//   • IMAGE CACHING HAS BEEN BROKEN SINCE v7.09. That release added
//     `if (res.ok)` before the IMG_CACHE put, to stop 404s being cached
//     forever — right intent, but figure images live on
//     raw.githubusercontent.com and <img> carries no crossorigin attribute,
//     so these are no-cors requests whose responses are OPAQUE: status 0,
//     ok === false. Every image failed that gate and NOTHING was written to
//     IMG_CACHE for seventeen versions. Only images cached before v7.09
//     survived, which is exactly why a weak connection showed some figures
//     and not others. The SW now re-issues the image as an explicit CORS
//     request: raw.githubusercontent.com sends access-control-allow-origin:*
//     on both 200 and 404 (verified), so the status is readable — caching
//     works again AND v7.09's 404 protection is kept. An opaque response
//     could never give both. If the cors attempt fails, we fall back to the
//     plain request and serve it uncached.
//   • SLOW COLD START ON A WEAK CONNECTION. The navigation handler and the
//     catch-all asset handler were both a bare fetch().catch(cache), so the
//     cache was only reached after the network FAILED OUTRIGHT — not after a
//     reasonable wait. The whole shell (html + ~15 modules + css) therefore
//     sat on its own round-trip before anything rendered. New
//     networkFirstWithDeadline() races the network against NET_TIMEOUT
//     (2500ms): fast network is unchanged; slow network with a cached copy
//     serves cache at the deadline and finishes the fetch in waitUntil so
//     the cache is fresh next launch; slow network with no cached copy keeps
//     waiting, there being nothing else to serve. The v6.16 intent (app code
//     updates without a CACHE bump) is preserved — on a bad connection it
//     simply lands one launch later.
//   • Repo hygiene: js/pricing-worker.js deleted — a 14KB orphan differing
//     from the 35KB backend/pricing-worker.js and referenced nowhere (every
//     hit was backend/, wrangler.toml's relative main, or the file itself).
//     scripts/check_deployable.mjs is now wired into lint.yml; it exits 0.

// v7.85 changelog:
//   • CACHE bumped to v7.85. SHELL: state.js + data.js + app.js + eggs.js +
//     render.js + stats.js + vault.css. Four owner-reported items.
//   • AF411 DEEP LINKS REBUILT. openAF411 guessed the {series}/{group} URL
//     segments from a hand-written AF411_GROUP_SLUG const covering 46 of 61
//     line|group combos — 339 figures (222 AF411-sourced with valid ids)
//     silently fell through to the index, and kids-core/custom hit a bare
//     `return` so the button did nothing at all. Those segments are AF411's
//     OWN taxonomy and cannot be derived from ours: every "Cartoon
//     Collection" figure lives under origins/origins-action-figures, and
//     chronicles is their mattel-chronicles. A live page confirms the
//     canonical URL has no short form that omits the group, so the pair must
//     come from AF411. sync_af411.py v1.10 now emits af411-paths.json from
//     the hrefs it ALREADY parsed and threw away (~40 entries, a couple of
//     KB — cheaper than ~30 bytes on 1,100+ figures, and figures.json must
//     stay a flat array anyway). Tier 1 = that generated map, tier 2 = the
//     legacy const kept ONLY as a bridge so nothing regresses before the
//     first sync (do not extend it), tier 3 = the MOTU landing page, which
//     is now the owner-specified fallback for manual/pack/custom figures.
//     Fetched next to loadouts.json (optional, 404-tolerant) and cached in
//     IDB so it works on an offline boot. `af411` (bare int) is gone —
//     af411_id (the slug-num string) is the single field.
//   • RETURN HIGHLIGHT FIXED (two defects). (a) A bare [data-fig-id]
//     selector matched .fig-row-wrap first, and the wrapper has no
//     background while its .fig-row child is deliberately opaque — the
//     background-based flash painted BEHIND the row, so the only yellow
//     that escaped was the wrapper's border strip: "a yellow line underlines
//     the figure". Now targets .fig-row/.fig-card, and the flash is an inset
//     box-shadow no child can mask. (b) It was gated on `S.savedScroll &&`,
//     but ui-sheets.js only records savedScroll when scrollTop > 0, so
//     returning to a list already at the top produced no highlight at all.
//   • MILESTONES REMOVED (v7.42 → gone) at the owner's direction. The Stats
//     trophy panel and the count-threshold celebrations are out; the owned
//     figure count and celebrateCompletion (confetti + sound on completing a
//     line or subline) are deliberately KEPT. Stored ms:<n> keys are left
//     alone, just never read.
//   • Discord sync notification now appends the AF411 id in a backtick code
//     span (tap-to-copy) so it can be pasted into an existing manual entry.
//   • render.js PTR comment corrected: it claimed fetchFigs runs on page load
//     and every visibilitychange. Boot is TTL-gated and no such handler
//     exists — with PTR off the header sync button is the only manual path.

// v7.84 changelog:
//   • CACHE bumped to v7.84. SHELL: motu-vault.html + data.js.
//     PHOTO EXPORT HOTFIX — owner-reported, and a data-loss trap.
//   • ROOT CAUSE: the v7.00 strict CSP lists blob: under img-src but NOT
//     under connect-src. Photos live in OPFS as blob: object URLs (with a
//     localStorage data: fallback), and every read-back path is fetch(url):
//     photoStore.getAllAsBlobs (all photo/bundle/backup exports) and
//     photoStore._readable (the reconcile scan). fetch() is policed by
//     connect-src, not img-src — so photos DISPLAYED fine while every
//     export silently produced zero and Scan branded every photo
//     "indexed but unreadable". Prune then offered to delete the OPFS
//     files of six perfectly intact photos. connect-src now allows
//     blob: and data:.
//   • The v7.73 report that prompted the reconcile tool ("export counted 1
//     photo, ZIP said none found") was this same bug, misdiagnosed as
//     storage corruption. reconcileIndex stays — it is still the right
//     tool for genuinely zero-byte files — but it was reporting a false
//     positive for EVERY photo on EVERY device.
//   • exportPackBundle no longer records a photos.json `default` for a
//     photo it did not actually write (that mismatch — defaults naming a
//     photo with no photos/ dir in the zip — is what exposed the bug),
//     and now counts indexed-but-unreadable photos and says so in the
//     toast instead of reporting the reduced count as success.

// v7.83 changelog:
//   • CACHE bumped to v7.83. SHELL: state.js. App v7.83 — two new
//     catalog sublines. NO app-logic change; SUBLINES is a const in
//     state.js, so the bump is what gets the new sublines to existing
//     installs. figures.json is network-first, so an approved catalog
//     batch reaches users without a further bump.
//   • super7 gains a "ReAction" subline (key `reaction`, between Vintage
//     and Classics) — Super7's 3.75" retro-Kenner MOTU line. Placed under
//     super7 rather than cross-brand because it IS a Super7 product.
//     AF411's super7 checklist has no ReAction section, so every figure
//     in it is a manual-* entry; sync_af411.py never modifies existing
//     figures and only reports removed_ids, so they are safe and will
//     just appear in `--audit` as "not on AF411".
//   • cross-brand gains a "Little People" subline (key `little-people`,
//     after Loyal Subjects) — Fisher-Price Little People Collector MOTU
//     sets, one entry per SET, matching the Hot Wheels 5-pack row.
//   • Both were mirrored into figures-editor.html's SUBLINES (v1.35.0) —
//     the two lists MUST stay identical or the editor's group picker
//     silently drops the new option.

// v7.82 changelog:
//   • CACHE bumped to v7.82. SHELL: data.js + render.js + ui-sheets.js +
//     delegate-handlers.js. App v7.82 — pack bundles + in-app pack editing.
//   • Share now exports a BUNDLE zip: pack.json + this device's photos
//     for the pack's figures (photos/photo-<figId>-<n>.jpg) + a
//     photos.json of labels/default assignments — the owner's beta
//     direction: photos travel side by side with the json, no repo
//     hosting. Import accepts .json OR bundle .zip through the same
//     picker (detected by PK magic bytes, not extension). Bundle photos
//     are non-clobber: only figures with NO photos receive them.
//     parseZip reads our stored-entry zips and, when the platform has
//     DecompressionStream, deflate entries from re-zipped bundles.
//   • Edit Pack sheet (Community Packs → Edit): pack/line meta,
//     sublines (add/remove; none = flat figure list), figure add (name
//     prompt; details via the figure's normal Edit Info) and remove
//     (orphan warning when a collection entry exists). Per-FIGURE
//     editing deliberately reuses the existing overrides Edit-Info
//     sheet — overrides re-apply inside rebuildFigIndex, so they land
//     on pack figures — and Share BAKES those overrides
//     (name/group/wave/year/retail/notes/upc; never line/faction,
//     which stay device-local) into the exported pack.json.
//   • Version discipline: edits mark the pack _edited; Share bumps the
//     version once IF content actually changed since last export, and
//     writes the baked snapshot back as the stored pack. Figure ids
//     remain immutable through all of it.
//
// v7.81 changelog:
//   • CACHE bumped to v7.81. SHELL: eggs.js + render.js + photos.js +
//     delegate-handlers.js. App v7.81 — two owner-reported bug fixes.
//   • Detail-screen photo swipe no longer flips to the next figure: the
//     v6.40 detail-swipe handler on #app now ignores gestures starting
//     inside #photoCarousel (the carousel owns its own horizontal
//     scroll). The v6.84 CSS fix only stopped scroll hijacking; the JS
//     touchend still fired figure navigation on top of the photo swipe.
//   • User-photo thumbnails no longer vanish: S.imgErrors is keyed by
//     the FAILING URL, not the figure id. The fig-keyed flag meant a
//     broken catalog image (e.g. pack repo art not uploaded yet)
//     suppressed the figure's valid user-photo thumbnail; adding a
//     photo cleared the flag, the next detail render re-404'd the stock
//     slide and re-tripped it — thumbnails appeared only after a
//     close/reopen, then "randomly" disappeared. Rows now suppress only
//     when the exact src they'd render is known-bad. img-error passes
//     el.currentSrc; readers in render.js (rows, cards, detail stock
//     slide, identify matcher) and photos.js (slide viewer) updated.
//     The fig-keyed resets in photos.js add-paths are now inert writes.
//
// v7.80 changelog:
//   • CACHE bumped to v7.80. SHELL: data.js + render.js. App v7.80 —
//     pack semantics + repo art (owner feedback on v7.79).
//   • Pack figures no longer carry variantOf/variantName — "variant"
//     means the COLLECTOR sense here (factory error / unintended /
//     limited run, personal, attached on-device via Add-Variant), not
//     distinct retail releases, which are standalone pack entries.
//     sanitizePack drops the fields; applyPacks also strips them at
//     merge time so v7.79-era installed packs self-heal without a
//     re-import (the variants filter stays clean).
//   • Curated pack art: a pack figure may carry a namespaced slug
//     ('pack-<packId>-…', enforced) and its art resolves as
//     images/<slug>.jpg from the image repo — the exact pipeline and
//     SW image cache official figures use. Explicit https imageUrl
//     still wins; neither present = placeholder as before. Missing
//     repo files degrade through the normal img-error fallback.
//
// v7.79 changelog:
//   • CACHE bumped to v7.79. SHELL: state.js + data.js + app.js +
//     render.js + delegate-handlers.js. App v7.79 — Community Line Packs.
//   • Users can import community-made lines (line + sublines + figures)
//     from a JSON pack file, shared via Discord — no backend. Manage
//     Collections gains a Community Packs section: Import / Share /
//     Remove per pack. Packs live in IDB ('motu-line-packs', hydrated
//     at boot) and merge clear-then-merge into LINES / SUBLINES /
//     S.figs (markers _pack / _packSrc / source 'pack:<id>'), so
//     removal needs no reload and stale cached rows self-heal at boot.
//   • Namespacing is enforced on import: line id 'pack-<packId>',
//     figure ids 'pack-<packId>-…' — collision-proof against repo /
//     manual-* / custom-* ids. Figure ids stay stable across pack
//     versions (they are load-bearing: collection/copies/photos).
//   • Removing a pack warns with the count of collection entries that
//     would be orphaned; the v7.70 orphan scan can clean them, and
//     re-importing the pack restores them.
//   • Backup format v5 → v6: + linePacks. v6 import restores packs
//     (installed packs win; every candidate re-sanitized).
//
// v7.78 changelog (backfilled — shipped 2026-07-22 without a block):
//   • CACHE bumped to v7.78 — and the CACHE number aligned with the app
//     version from here on (v7.51 numbering ends at the entry below).
//   • Bulk-edit: status 'ordered' + paid no longer drops the price or
//     silently promotes to Owned; the price lands on entry-level
//     orderedPaid (handlers.js).
//
// v7.51 changelog:
//   • CACHE bumped to v7.51. SHELL: delegate-handlers.js + render.js.
//     App v7.77 — Identify capture input fixed (user report: taking a
//     photo did nothing, straight back to the idle sheet).
//   • The delegate registry is PER EVENT TYPE; 'identify-photo' shipped
//     in a click-typed registerAll block while the input fires
//     data-change-action — the change dispatch found no handler and
//     warned silently. Moved into the 'change'-typed block beside
//     handle-photo.
//   • Two gates hardened so this class can't ship again:
//     scripts/lint_handlers.mjs v1.2 checks each data-<evt>-action
//     against the registration TYPE (brace-balanced registerAll walk;
//     the pre-fix repo now fails with "referenced as 'change' but
//     registered under 'click'"), and identify_harness drives the REAL
//     delegate dispatch with a bubbling change event instead of calling
//     the handler directly.
//
// v7.50 changelog:
//   • CACHE bumped to v7.50. SHELL: + js/identify.js (new) + ui-sheets.js
//     + delegate-handlers.js + render.js. App v7.76 — Identify by Photo.
//   • New Settings-menu sheet: photo → the owner-deployed identify
//     worker (workers/identify-worker.js, NOT part of the PWA shell —
//     deployed separately on Cloudflare like the pricing worker) → vision
//     model returns {character, ranked line ids, variant hints} → LOCAL
//     fuzzy match against S.figs → top candidates with thumbs, user
//     confirms by tap (opens the figure). Never auto-adds: line and
//     variant calls stay human decisions.
//   • Backend config mirrors pricing.js: motu-identify-backend
//     {url, secret?}; the worker enforces an optional shared secret
//     (owner-only mode), CORS pinned to motucollector.app, 2.5MB size
//     cap, and a daily budget cap (KV-backed when bound). Photos
//     downscale to 768px JPEG client-side before upload.
//
// v7.49 changelog:
//   • CACHE bumped to v7.49. SHELL: photos.js + render.js. App v7.75 —
//     the self-regenerating "copy · photo #0" phantom is dead (user
//     report: reconcile prune removed it but it returned every app
//     open).
//   • Root cause: migrateLegacyLS runs every boot and its filter
//     ("motu-photo-* without trailing digits") also matched the RESERVED
//     bookkeeping keys motu-photo-copy (photo→copy assignment map) and
//     motu-photo-labels. It fetched the map's JSON as a relative URL
//     (→ 404 junk), wrote photo-copy-0.jpg, and deleted the map. The
//     prune then re-armed it: photoStore.remove → setPhotoCopy(null) →
//     savePhotoCopyMap rewrites motu-photo-copy → next boot re-mints the
//     phantom. Remove → resurrect, forever.
//   • Fixes: reserved keys excluded by name; only values that look like
//     photo payloads (data:) are migrated — anything else is left in
//     place, never consumed or deleted; boot one-shot-deletes
//     photo-copy-0.jpg / photo-labels-0.jpg ('copy'/'labels' can never
//     be real fig ids — verified against the catalog), so affected
//     devices self-heal with no manual prune needed.
//
// v7.48 changelog:
//   • CACHE bumped to v7.48. SHELL: state.js + render.js + ui-sheets.js
//     + delegate-handlers.js. App v7.74 — pull-to-refresh toggle fixed +
//     About page additions (user requests).
//   • PTR stuck-toggle (user: "turned it on and now i can't turn it
//     off"): the v5.00 toggle wrote the STRINGS 'true'/'false', and
//     'false' is truthy at every read site, so once on the flag read as
//     on forever. New ptrEnabled() (state.js) normalizes booleans AND
//     the legacy strings — stuck devices self-heal on update, no
//     migration. Toggle now writes real booleans.
//   • Second latent bug fixed: the listener unbind lived inside the
//     enabled-branch, so turning PTR off left live touch listeners on
//     #contentArea until reload. bindPTR() (extracted from renderMain)
//     now unbinds unconditionally, then rebinds only if enabled.
//   • The toggle no longer calls a full render() (that was the "screen
//     just refreshes" the user saw) — it rebinds via window.bindPTR and
//     flips the pill with refreshSheetBody.
//   • About sheet: GitHub Repository card now links to the actual repo
//     (github.com/shkankin/motu-images; it pointed at motucollector.app);
//     new Support section (Buy Me a Coffee, buymeacoffee.com/btring);
//     Links gains Wing Kong Toy Exchange (buying & selling vintage
//     toys); Credits gains "Database — curated & maintained by
//     Brand-or" and a Reference row for Figure Realm + He-Man.org.
//
// v7.47 changelog:
//   • CACHE bumped to v7.47. SHELL: photos.js + data.js +
//     delegate-handlers.js + render.js. App v7.73 — "Scan Photo Index"
//     maintenance action (user report: export sheet counted 1 photo,
//     photos-ZIP said none found).
//   • Root cause class: loadAll() indexes whatever storage artifacts
//     EXIST (OPFS files, motu-photo-* fallback values) without testing
//     readability, while every export path fetch()es each photo and
//     silently skips failures — so a zero-byte file or empty/corrupt
//     fallback value is counted but never exported.
//   • photoStore.reconcileIndex() re-runs the export-path fetch per
//     indexed row (blob.size>0); pruneDeadPhotos() re-verifies each row
//     at delete time (never deletes a readable photo) and routes
//     removal through photoStore.remove() so all artifacts go together
//     and the next loadAll() cannot resurrect the row
//     (harness-proven). Export-sheet Maintenance section gains the
//     scan → findings → Remove/Cancel flow, same lifecycle as v7.70's
//     orphan scan.
//
// v7.46 changelog:
//   • CACHE bumped to v7.46. SHELL: state.js + eggs.js + render.js +
//     delegate-handlers.js + vault.css. App v7.72 — theme lineup cut to
//     four (user request): Eternia (light), Grayskull (dark), Skeletor,
//     He-Man.
//   • The green "Grayskull" theme is retired, commented out in parallel
//     across THEMES (state.js), [data-theme="grayskull"] (vault.css),
//     its castle egg + powerGrayskull sound preload (eggs.js), the
//     title-tap-grayskull dispatch branch (render.js) and handler
//     (delegate-handlers.js).
//   • The dark theme keyed `eternia` is re-displayed as "Grayskull"
//     (second display rename for this slot; key frozen per the v6.97
//     precedent). Its Orko title-tap egg is untouched and still fires.
//   • Saved motu-theme 'grayskull' values migrate automatically: the
//     v6.75 THEMES[t] fallback on S.theme init resolves them to
//     'eternia' — the new Grayskull — with no stored-value rewrite.
//
// v7.45 changelog:
//   • CACHE bumped to v7.45. SHELL: render.js + vault.css (comment-only).
//     App v7.71 — line thumbnails switch from {id}.jpg to the new
//     {id}.webp art the owner produced (all 14 verified present, valid
//     webp, square except super7 at 256x240 — object-fit:cover absorbs
//     it). One-line src flip; the old .jpg files are unreferenced after
//     this and can be deleted from the repo once this version has been
//     live long enough for cached clients to update.
//
// v7.44 changelog:
//   • CACHE bumped to v7.44. SHELL: data.js + delegate-handlers.js +
//     render.js. App v7.70 — "Scan for Orphaned Entries" maintenance
//     action in the Export sheet (user request, prompted by a real
//     orphan: a collection entry keyed to a pre-rename figure id that
//     no UI could reach or remove).
//   • findOrphanedEntries (read-only scan: coll ids with no figById
//     resolution) + cleanOrphanedEntries (confirmed delete, S.coll
//     only). BOTH refuse to run unless S.figs is populated AND
//     S._collLoaded — a failed figures.json fetch must never flag or
//     delete the whole collection (harness-enforced). Delete re-checks
//     each id at delete time, saveColl+flushSaveColl persists
//     immediately. Sheet flow: scan → itemized findings (id, status,
//     copies, condition/paid/notes) → Delete N / Cancel, refreshed via
//     refreshSheetBody (v7.60 idiom).
//
// v7.43 changelog:
//   • CACHE bumped to v7.43. SHELL: data.js + render.js. App v7.69 —
//     alphabetical accessory picker (user request with screenshot: the
//     thematic order made items hard to find).
//   • renderAccessoryPickerSheet sorts at DISPLAY time in all three
//     branches: the normal full-list offer, loadout-active offers, and
//     Edit Loadout admin mode. Custom items stay pinned on top (now
//     alphabetical among themselves); 'Other' pins last. The ACCESSORIES
//     constant keeps its thematic order — display-only change. slice()
//     before sort everywhere: getLoadout() can return stored arrays by
//     reference and display order must never mutate stored data
//     (harness-verified).
//
// v7.42 changelog:
//   • CACHE bumped to v7.42. SHELL: render.js + ui-sheets.js + vault.css.
//     App v7.68 — Lines-tab legibility + art-off thumbnails (user report
//     with screenshot).
//   • Legibility over art: the meta line (years · counts · %) was
//     tertiary-dim 11px text — "mostly unreadable across the board". On
//     art rows it is now --t1 at 12px/600 with a text halo; the name
//     keeps its size but gains the same halo. All halos (including the
//     v7.66 no-scrim set) are now theme-aware — color-mix on --bg, the
//     same derivation as the scrim — replacing hardcoded black shadows
//     that were wrong for the light theme. The no-scrim meta selector
//     now targets .line-row-meta directly instead of
//     .line-row-info > div:not(.line-row-name), which also matched the
//     textless progress-bar div. Non-art rows keep the quiet --t3 meta.
//   • Art off = classic thumbnails back (user request: rows were too
//     bare): the {id}.jpg badge removed in v7.63 is restored to every
//     row's markup, lazy-loaded. CSS hides it on art rows (hidden boxes
//     never intersect → loading=lazy never fetches, so art-on still
//     costs zero thumb requests); body.no-line-art (the v7.66 live-flip
//     mechanism) or rendering with the pref off shows it. Theme-sheet
//     art-toggle sub-copy updated to say so. v7.62's "art off = no <img>
//     at all" promise is retired by design.
//   • Row height (--line-h min-height) now applies only while art is
//     showing — body:not(.no-line-art) .line-row.has-art — so art-off
//     rows return to true pre-v7.62 content-height thumbnail rows
//     instead of tall empty ones. The sheet already hides the height
//     buttons when art is off.
//   • sw.js header comment no longer claims a version ("v7.15" had
//     rotted since v7.15; handoff6 flagged it) — versions live in CACHE
//     and this changelog.
//
// v7.41 changelog:
//   • CACHE bumped to v7.41. SHELL: eggs.js + render.js. App v7.67. Also
//     ships figures-editor.html v1.31.0 and scripts/sync_af411.py v1.9.
//   • Manual↔AF411 claim merge (user-designed, and their instinct was
//     the right architecture): a manual entry may claim an AF411 product
//     number via a new editor field. When AF411 later lists that number,
//     sync v1.9 creates NO duplicate — it merges AF411's data into the
//     manual entry (fill-only for identity fields so user-typed values
//     win; upc/retail always refreshed as objective data; af411_id
//     records the full AF411 id) and reports loudly. The manual id stays
//     canonical FOREVER because collection entries and OPFS photos are
//     keyed by it — adopting AF411's identity would orphan user data
//     (the same physics behind the v7.41 battle-for-eternia decision).
//   • openAF411 deep-links merged manual figures via af411_id instead of
//     falling back to the group index.
//   • sync v1.9 also hardens rename detection: manual-* ids are excluded
//     from the trailing-number map (a random manual code ending in a
//     digit could collide with a real AF411 number). Review also caught
//     and fixed a variable collision where the merge-report list
//     shadowed the script's final `merged` figures list — which would
//     have written report tuples into figures.json.
//
// v7.40 changelog:
//   • CACHE bumped to v7.40. SHELL: render.js + delegate-handlers.js +
//     app.js + vault.css. App v7.66. Two Line-Art refinements (user
//     requests):
//   • Scrim-off legibility: with the scrim disabled, white text sank
//     into bright art. no-scrim mode now applies a heavy text halo —
//     tight dark core + wide soft bloom on the line name, a lighter
//     version on the meta line — art rows only, via body.no-art-scrim.
//   • The "awkward refresh" on Theme-sheet Line-Art controls is gone:
//     handlers no longer call render(). Scrim and art visibility are
//     body classes, row height is the --line-h var — all pure CSS
//     flips, instant behind the sheet — and refreshSheetBody() repaints
//     just the sheet's own controls. The scrim div is now always
//     emitted on art rows (visibility is CSS's decision); the art pref
//     still gates the <img> so art-off keeps its zero-request promise
//     on natural renders (a live art-ON flip completes on the next
//     render, e.g. closing the sheet). Boot applies the body classes
//     from the store so state always matches.
//
// v7.39 changelog:
//   • CACHE bumped to v7.39. SHELL: render.js. App v7.65.
//   • Hidden sublines now disappear from the line browse screen entirely
//     (user request, completing v7.64's button removal) — no "(hidden)"
//     placeholder rows. Manage Collections remains the one place that
//     lists every subline, hidden included, and toggles them.
//
// v7.38 changelog:
//   • CACHE bumped to v7.38. SHELL: render.js. App v7.64.
//   • Per-subline Hide/Show button removed from the subline headers on
//     the line browse screen (user request): hiding is managed solely in
//     Manage Collections now, which kept its Show/Hide controls (same
//     toggle-subline-hidden handler, still live for that sheet). Hidden
//     sublines still render on the browse screen with their "(hidden)"
//     label so they remain discoverable; unhiding is a Manage
//     Collections action.
//
// v7.37 changelog:
//   • CACHE bumped to v7.37. SHELL: render.js + delegate-handlers.js.
//     App v7.63 — Lines tab decluttered for the hero art (user request
//     with annotated screenshot).
//   • Lines tab is LIST-ONLY now: the v5.04 header ("N Lines" count +
//     list/grid toggle) is removed, the entire grid branch and its
//     'set-lines-view' handler are deleted, and the motu-lines-view
//     pref is retired (harmless if present in old stores; nothing reads
//     it). Rows start directly under the search bar.
//   • The square badge thumbnail is removed from each row — with the
//     v7.62 hero art carrying the line's identity, the badge was
//     covering the art's left third. The {id}.jpg badges remain in use
//     elsewhere (subline headers etc.); only the Lines rows drop them.
//
// v7.36 changelog:
//   • CACHE bumped to v7.36. SHELL: render.js + ui-sheets.js +
//     delegate-handlers.js + app.js + vault.css. App v7.62 — the line-art
//     release, graduated from the art-preview sandbox after user
//     approval of the actual art.
//   • Lines tab (list view): each line row renders {id}-hero.webp from
//     the image repo as an absolutely positioned background layer under
//     a theme-aware scrim (color-mix on the active theme's --bg — every
//     theme darkens in its own palette; the sandbox's hardcoded rgba
//     generalized). Missing art 404s into the v7.09 img-hide delegation:
//     flat row, zero layout shift, coverage grows line by line. Art
//     assets ride IMG_CACHE like all catalog images. Wordmark gets a
//     text-shadow seatbelt on art rows.
//   • Theme sheet gains a "Line Art" section (user request — sandbox
//     controls promoted to real settings): background art on/off (off =
//     no <img> rendered at all, zero requests), darkening scrim on/off,
//     and Compact/Standard/Tall row height (82/95/110px, persisted,
//     applied pre-paint at boot). Controls full-render live so the
//     Lines tab updates behind the sheet as you tap. Sandbox width
//     presets intentionally NOT promoted — real devices provide their
//     own width.
//
// v7.35 changelog:
//   • CACHE bumped to v7.35. SHELL: ui-sheets.js + render.js. App v7.61.
//     Also ships desktop.html v1.13. A REVERSAL release, and rightly so.
//   • User verdict on the v1.12 mobile→app share handoff after real use:
//     the app's recipient sheet was uglier than desktop.html's shared
//     view (which also has the per-figure Google search link the sheet
//     never gained), and background-refresh artifacts persisted. Rather
//     than a fourth round of polishing the sheet, the handoff is
//     REVERTED: all recipients land on desktop.html again, and
//     scan-to-verify was PORTED THERE (v1.13, self-contained
//     BarcodeDetector overlay with continuous ✓/✗ verdicts and
//     camera-recovery instructions). Phones lose nothing; the liked
//     view returns unchanged with its Google links, big cards, notes,
//     prices, UPCs, and lightbox. The app's own shared sheet remains
//     functional for direct #wl= visits to the app page but is no
//     longer the recipient path.
//   • "Past want lists" removed from the shared-view footer (user
//     request); the history sheet stays reachable from Settings.
//
// v7.34 changelog:
//   • CACHE bumped to v7.34. SHELL: ui-sheets.js + share.js +
//     delegate-handlers.js + photos.js + render.js. App v7.60. Recipient
//     shared-view polish round (five user reports from real phone use):
//   • FIX "clicking [found] refreshes the whole page / resets to top" +
//     "motu-vault flashes in the background": the found-toggle (and the
//     extras toggle) triggered FULL app renders — everything behind the
//     translucent overlay repainted (the flash) and the sheet was
//     rebuilt wholesale (scroll lost). ui-sheets gains buildSheetBody()
//     (extracted from renderSheet) + refreshSheetBody(): in-place,
//     scroll-preserving body refresh for the open sheet, bridged to
//     window; both toggles now use it.
//   • Recipient cards enlarged — 72px catalog thumbnails (tap to zoom),
//     15px names, roomier padding, 30px found circles; parity in
//     information density with the old desktop cards the user preferred.
//   • Camera-denied toast is now actionable (lock icon → Permissions →
//     Camera → Allow) — a browser visitor on the new origin has no
//     camera grant and one mis-tap on Block previously dead-ended.
//   • Want-list footer regains its links (user request): "Track your own
//     collection — free" (closes the sheet into the full app the visitor
//     is already running), "Past want lists" (the existing
//     wishlistHistory sheet), and the AF411 catalog link.
//
// v7.33 changelog:
//   • CACHE bumped to v7.33. SHELL: share.js + delegate-handlers.js +
//     render.js. App v7.59. Also ships desktop.html v1.12 and lint.yml.
//   • FIX (user-reported): v7.58 share links "loaded indefinitely".
//     desktop.html v1.11's sharedCardHTML gained a `price` PARAMETER
//     colliding with the function's existing `const price` — a
//     SyntaxError, so the ENTIRE module failed to parse and the page
//     never booted past its static loading state. Renamed to
//     targetPrice. Two process failures fixed with it: the release-time
//     "syntax check" piped node --check through head, reading head's
//     exit code (always 0); and the tool pages' inline <script> blocks
//     were invisible to every CI gate. New CI step extracts each HTML
//     page's inline scripts and node --checks them for real.
//   • FIX (user-reported): the v7.57 scan-to-verify button was invisible
//     because share links have ALWAYS opened desktop.html — including on
//     phones — so the app's richer recipient view was unreachable.
//     desktop.html v1.12 hands mobile/coarse-pointer visitors with a
//     #wl= hash to motu-vault.html (hash intact), where scan-to-verify
//     and the found-it checklist live. Loop-safe with route.js.
//   • Shared-view thumbnails (user request): in-app recipient cards now
//     show the CATALOG image for catalog figures (custom figures keep
//     f.image), and tapping any thumbnail opens a full-size overlay
//     (DOM-built — the app page's CSP forbids inline handlers).
//     desktop.html cards get a click lightbox too.
//
// v7.32 changelog:
//   • CACHE bumped to v7.32. SHELL: share.js + delegate-handlers.js +
//     render.js. App v7.58. Also ships desktop.html v1.11.
//   • Share-link extras (user request, all three ideas from v7.57's
//     notes): the wl= encoding gains two optional per-figure tokens —
//     0x02 note (utf8, sender's copy notes trimmed to 120 chars) and
//     0x03 target price (2 bytes, whole dollars, from targetPrice).
//     OPT-IN via a persisted "Include notes & target prices" toggle in
//     the share sheet (default OFF — notes are private annotations and
//     must not leak into a link by surprise); the sheet shows how many
//     figures carry extras and re-mints URL+QR live when toggled. Both
//     decoders (app + desktop v1.11) now return { t, note?, price? }
//     items; recipient views render the note (💬 italic) and "Try to
//     pay ≤ $X". Old links decode identically; the legacy text format
//     still falls through; unknown future token types still stop the
//     read. Round-trip tested incl. unicode notes and extras-off.
//   • Recipient "found it" checklist (in-app shared view): tap the
//     circle on each item to tick it off while working the list across
//     stores — local-only (motu-shared-found, keyed per link, capped at
//     20 remembered lists), never sent anywhere, invisible to the
//     sender. Shows "✓ N of M found".
//
// v7.31 changelog:
//   • CACHE bumped to v7.31. SHELL: share.js + photos.js +
//     delegate-handlers.js + render.js. App v7.57. Also ships
//     desktop.html v1.10.
//   • Shared want list, buyer-protection release (user request): the
//     person holding a shared list is often buying FOR a collector and
//     can't tell releases apart, so the list now carries every
//     disambiguator the catalog has. In-app recipient view: line + wave +
//     year + MSRP per figure, the UPC printed in monospace (eyeball it
//     against the box even without a scanner), and a "Scan a barcode to
//     verify" button — reuses the search scanner in a new verify mode
//     (S._scanVerifyIds) whose verdict is list-membership: "✓ ON THE
//     LIST — <name>", "✗ NOT on the list — this is '<other figure>'", or
//     no-match. One-shot per tap, feature-gated on BarcodeDetector with a
//     graceful hint otherwise, never runs onSearch (the viewer stays on
//     the list). desktop.html v1.10 prints the UPC on each shared card.
//     986 of 1290 catalog figures carry a UPC today; the view says how
//     many of THIS list are scan-verifiable.
//
// v7.30 changelog:
//   • CACHE bumped to v7.30. SHELL: + js/route.js (new); motu-vault.html
//     changed. App v7.56.
//   • FIX (user-reported): the v7.53 desktop router never redirected in
//     ANY browser — it shipped as an inline <script>, and motu-vault.html's
//     own strict CSP (script-src 'self', no 'unsafe-inline'; the v7.00
//     hardening) silently refused to execute it. CSP violations don't
//     surface to users, and the root index.html forwarder DID work (no
//     CSP on the stub), which masked it until real desktop testing. The
//     router now lives in js/route.js, loaded via <script src> — permitted
//     by 'self', logic byte-identical, hardening untouched. Lesson filed
//     in the route.js header: this page allows no inline scripts, ever.
//
// v7.29 changelog:
//   • CACHE bumped to v7.29. SHELL: + index.html (new). App v7.55.
//   • FIX (user-reported during migration): motucollector.app/ returned
//     404 — Pages serves index.html at the root and the repo never had
//     one, since the entry point has always been motu-vault.html (kept —
//     it is every installed PWA's start_url). New root index.html
//     forwards instantly to motu-vault.html preserving search + hash
//     (bare-domain #wl= share links land correctly; the app's v7.53
//     router then handles desktop → desktop.html). Meta-refresh no-JS
//     fallback. Added to SHELL so an offline visit to the bare root
//     also resolves.
//
// v7.28 changelog:
//   • CACHE bumped to v7.28. SHELL: ui-sheets.js + render.js. App v7.54 —
//     THE DOMAIN MIGRATION RELEASE. Also ships manifest.json, CNAME (new),
//     deploy.html v1.14, README.md.
//   • Origin move: shkankin.github.io/motu-images → motucollector.app.
//     manifest start_url/scope/id and all four shortcut URLs now point at
//     the new origin at root (a Pages custom domain serves the project at
//     /, so the /motu-images path prefix disappears; every in-app asset
//     reference was already relative). The CNAME file is the switch —
//     deploying it activates the domain and github.io URLs begin 301ing.
//     About sheet self-link updated. DELIBERATELY UNCHANGED: the catalog
//     ROOT (raw.githubusercontent.com — the repo, not Pages, so the move
//     doesn't touch it), the deploy/editor GitHub API repo targets, and
//     every internal storage identifier per the v7.26 policy.
//   • Post-deploy checklist lives in the release notes: DNS A records,
//     cert wait (.app is HSTS-preloaded — HTTPS only), one-time backup
//     export/import to move the sole existing collection across origins,
//     pricing-worker ALLOWED_ORIGINS addition.
//
// v7.27 changelog:
//   • CACHE bumped to v7.27. SHELL: render.js (+ motu-vault.html, which is
//     network-first). App v7.53. Also ships desktop.html v1.9,
//     deploy.html v1.13, backend/README.md (new), README.md (updated).
//   • Desktop routing: plain desktop-browser visits to motu-vault.html now
//     redirect to desktop.html via an inline head script. Capability-based
//     (fine pointer + hover + ≥700px shorter screen edge), with hard
//     guards: installed apps (standalone display / navigator.standalone)
//     are NEVER redirected away from their start_url; mobile UAs and
//     coarse-pointer devices (iPads masquerading as Macs) stay; ?m=1 opts
//     out stickily (localStorage motu-prefer-full; ?m=0 forgets); search
//     and hash are preserved so #wl= share links land on desktop.html's
//     shared view. desktop.html gains a "Use the full app →" header link
//     and never auto-redirects, so loops are impossible. Neither the
//     manifest nor the SW does this: the manifest can't branch, and the
//     SW doesn't control first visits (and only sees UA hints on
//     Chromium) — the inline script runs everywhere including offline,
//     since the page itself is SW-cached.
//   • backend/README.md: user-facing deploy guide for the pricing worker —
//     routes, provider chain, 15-minute Cloudflare setup (KV, secrets,
//     ALLOWED_ORIGINS), caching/rate-limit behavior, security posture.
//     Version-agnostic like the root README.
//
// v7.26 changelog:
//   • CACHE bumped to v7.26. SHELL: data.js + eggs.js + photos.js +
//     stats.js + render.js. App v7.52. Also ships README.md (new),
//     desktop.html v1.8, deploy.html v1.12, figures-editor v1.30.0,
//     lint.yml (README freshness step).
//   • Rebrand: all USER-VISIBLE "MOTU Vault" became "MOTU Collector" —
//     desktop/deploy/editor titles and headers, the shared-want-list
//     headers, download filenames (motu-collector-backup.json,
//     -inventory-*.html, -photos-*.zip, -settings-*.json, .csv, repo
//     zip), the milestone toast ("figures in your collection!"), the
//     scan verdict ("ALREADY IN YOUR COLLECTION"), and the stats label
//     ("Collection Worth over time"). INTERNAL identifiers deliberately
//     keep the old name — IndexedDB database 'motu-vault', every
//     motu-* storage key, this cache-name prefix, backup/settings
//     format strings (motu-vault-backup-v*, motu-vault-settings-v1),
//     and the motu-vault.html filename (every installed PWA's
//     start_url) — because renaming any of them risks orphaning user
//     data or breaking installed apps for zero visible gain. Import
//     paths match on file CONTENT, not filename, so old backups with
//     old filenames restore fine.
//   • README.md added: purpose, differentiators, quick start, feature
//     tour, data/privacy policy, dev notes. Written version-agnostic
//     (capabilities, not versions; sw.js remains the changelog of
//     record) and guarded by a new CI step that fails if required
//     sections disappear or a version string sneaks in.
//
// v7.25 changelog:
//   • CACHE bumped to v7.25. SHELL: data.js + app.js + render.js +
//     share.js + state.js. App v7.51. Also ships deploy.html v1.11,
//     eslint.config.mjs (new), lint.yml (new CI step).
//   • FIX (user-reported with screenshot — the v7.50 error toast working
//     as designed): both report buttons failed with "getCachedAskingPrice
//     is not defined". buildInsuranceReport (v6.69) called it without
//     importing it from pricing.js — the report has thrown on its first
//     market-value lookup since the day it shipped; pre-v7.50 that was a
//     silent unhandled rejection.
//   • That's the SECOND shipped bare-identifier ReferenceError (after
//     v7.45's sourceName), so the promised permanent gate is now in:
//     eslint no-undef in CI (single-rule config, eslint.config.mjs). Its
//     first run found FOUR more: two real crashes — app.js journal
//     recovery called bigSet unimported inside a silent catch{}, so
//     recovered journal changes were applied in-memory but never
//     persisted and the journal was then deleted (quiet data-loss path);
//     render.js's Kids Core admin sheet used KIDS_CORE_KEY unimported and
//     crashed on open — and two working-by-luck bare references to
//     window-assigned functions (data.js handleCSV, share.js qrEncode)
//     plus state.js's quota-warning toast, all made explicit window.*
//     calls. ESLint now passes clean on all 15 modules + sw.js.
//
// v7.24 changelog:
//   • CACHE bumped to v7.24. SHELL: data.js + render.js. App v7.50.
//   • FIX (user-reported): Itemized Report (HTML) — "without photos"
//     failed instantly, "with photos" silently did nothing for 10+
//     minutes. Two root causes:
//     (1) Delivery: the report revoked its blob object-URL synchronously
//     after a.click(). The click only QUEUES the download — Android's
//     download manager fetches the blob URL afterwards, and a revoked
//     URL fails the download on the spot. Small files (JSON backup)
//     usually won the race; the larger HTML report lost it. New
//     _downloadBlobSafe() helper revokes after 60s; ALL six blob
//     download sites converted (report, JSON backup, both CSVs, photo
//     ZIP, settings) so the race is dead app-wide.
//     (2) Scale: with-photos embedded each photo's FULL-SIZE data URL
//     and grew the document by quadratic string concatenation — a
//     multi-hundred-MB string build that ground silently. Photos are
//     now canvas-downscaled to 320px JPEG (~20–40KB each) via
//     _shrinkForReport(), the document assembles as an array of parts
//     handed straight to the Blob, a progress toast ticks every 100
//     figures, and the whole build is try/caught with a visible error
//     toast (previously an unhandled rejection with zero feedback). The
//     success toast now reports the file size.
//
// v7.23 changelog:
//   • CACHE bumped to v7.23. SHELL: render.js. App v7.49.
//   • Removed the v7.46 status chip row from the Collection tab (user
//     feedback with screenshot): every option it offered (All / Owned /
//     Ordered / Want List / For Sale) already exists as a Status chip in
//     the filter sheet, so the row was redundant UI occupying prime list
//     space. The v7.46 semantics stay: wishlist remains excluded from the
//     default Collection view and reachable via the filter sheet; the
//     Recently-changed fix and the aligned nav badge are untouched.
//
// v7.22 changelog:
//   • CACHE bumped to v7.22. SHELL: eggs.js + render.js. App v7.48.
//   • FIX round 2 (user-reported with screenshot): AF411 still blocked by
//     Cloudflare from inside the PWA after v7.47. The screenshot confirmed
//     v7.47 did produce a real Custom Tab — but AF411's WAF serves the
//     hard "Attention Required" block for it anyway. A Custom Tab
//     launched from an installed web app is still distinguishable from
//     plain Chrome (app-origin Referer; X-Requested-With package header
//     on many versions) and web code cannot strip either. openExternal()
//     now escapes the Custom Tab entirely: on Android in standalone
//     display mode it navigates to an intent:// URL, which Android
//     resolves to the DEFAULT BROWSER APP — the exact context the user
//     confirmed works — with S.browser_fallback_url preserving the old
//     behavior anywhere intents don't resolve. Non-standalone and
//     non-Android contexts keep the anchor path, now with noreferrer so
//     the PWA origin is never sent as a Referer.
//
// v7.21 changelog:
//   • CACHE bumped to v7.21. SHELL: eggs.js + render.js. App v7.47.
//   • FIX (user-reported): the AF411 button on the figure detail screen
//     opened a "blocked by Cloudflare" page from inside the installed PWA
//     while the same URL opened fine in Chrome. openAF411 used
//     window.open(url, '_blank', 'noopener') — a window-FEATURES string as
//     the third argument makes the call a POPUP, and from a standalone
//     PWA on Android that popup gets a stripped browsing context
//     (partitioned cookies, popup disposition) that fails Cloudflare's
//     bot challenge. All three AF411 open paths (figure deep link, group
//     index, all-figures fallback) now go through a new openExternal()
//     helper that synthesizes a real anchor click — normal navigation
//     semantics, so Android hands the URL to a full Chrome Custom Tab
//     with first-party cookies, matching Chrome-app behavior. These were
//     the only three window.open call sites in the app; the static
//     external links in the About/onboarding sheets were already real
//     <a target="_blank"> anchors and were never affected.
//
// v7.20 changelog:
//   • CACHE bumped to v7.20. SHELL: render.js + data.js. App v7.46.
//   • FIX (user-reported with screenshot): "Recently changed" on the
//     Collection tab kept showing a figure whose status change had been
//     UNDONE (accidental "owned" tap, reverted). The pinned strip rendered
//     the recent ids with no status check, so a figure that was no longer
//     in the collection stayed pinned on the collection page. The strip
//     now pins only figures whose current status is part of the
//     collection view; the id stays in the recent ring so re-statusing a
//     figure brings it back.
//   • Collection tab semantics (user feedback): the tab now means
//     "figures in or on the way into your possession" — owned, for-sale,
//     and ordered. Wishlist is out of the DEFAULT view (a want list is a
//     shopping list, not a collection; ordered stays because it's
//     paid-for and incoming) but one tap away via a new status chip row
//     on the tab: All · Owned · Ordered · Want List · For Sale, with live
//     counts. Chips reuse the existing filterStatus plumbing, so the
//     filter sheet and "Reset all filters" stay in sync. The bottom-nav
//     Collection badge now counts owned + ordered + for-sale to match
//     what the default view actually shows (previously owned only, while
//     the list displayed every status including wishlist).
//
// v7.19 changelog:
//   • CACHE bumped to v7.19. SHELL: ui-sheets.js + render.js. App v7.45.
//   • FIX (user-reported with screenshot): tapping Edit on the figure
//     detail screen crashed to the error boundary with "sourceName is not
//     defined". ui-sheets.js's edit sheet Name row referenced a bare
//     `sourceName` identifier — a ReferenceError thrown the moment the
//     sheet rendered, for EVERY figure, since the line landed. (Bare
//     identifiers in template literals are valid syntax, so node --check
//     and the handler lint can't see this class; it only explodes at
//     render time.) Now `f.sourceName && !ov.name`, the same source-hint
//     pattern as the group/wave/year/retail rows beside it. A heuristic
//     sweep of all 15 modules for the same bug class (bare identifiers in
//     ${...} with no declaration in scope) found no other genuine
//     instance — every other hit resolved to a declared local or
//     parameter on inspection.
//
// v7.18 changelog:
//   • CACHE bumped to v7.18. SHELL: pricing.js + app.js + render.js. App
//     version v7.44.
//   • FIX (user-reported): bulk-fetched prices vanished "hours later" —
//     i.e. on the next launch. Root cause: pricing.js persisted the whole
//     cache as ONE localStorage blob via store.set(), which catches
//     QuotaExceededError and returns false, and _saveCache() never checked
//     the return. On a large collection sharing localStorage's ~5MB with
//     the collection journal, photo labels, etc., the write silently
//     failed; the in-memory copy kept working all session (everything
//     looked fine), then the next boot loaded the last blob that DID fit —
//     stale or empty. motu-pricing-cache and motu-pricing-history now live
//     in the IndexedDB big-value store (idb-store.js), same engine as the
//     collection: synchronous memory mirror, background IDB writes
//     (hundreds-of-MB quota), localStorage only as a fallback. Both keys
//     are hydrated at boot; hydrate()'s native migration adopts any legacy
//     localStorage copy into IDB and frees the old key after a CONFIRMED
//     write — which also returns that quota to everything still in
//     localStorage. Reads are guarded against memoizing a pre-hydration
//     fallback (which could otherwise shadow and later overwrite the real
//     persisted cache). If persistence genuinely can't happen (no IDB AND
//     localStorage broken), a loud one-time toast says so instead of the
//     old silent loss. Verified with a full-lifecycle simulation:
//     legacy-migration boot → 600-figure bulk fetch → fresh launch, cache
//     intact.
//
// v7.17 changelog:
//   • CACHE bumped to v7.17. SHELL: eggs.js + render.js. App version v7.43.
//   • Milestone ladder: 666 → 600. User-reported: at 588 owned, the next
//     unlock displayed as 666, which reads as anything but celebratory.
//     Orphaned ms:666 keys (none should exist) are ignored harmlessly —
//     getMilestoneDates() only surfaces thresholds present in MILESTONES.
//
// v7.16 changelog:
//   • CACHE bumped to v7.16. SHELL: stats.js + eggs.js + photos.js + app.js
//     + render.js. App version v7.42 — feature release after a competitive
//     audit of hobbyDB, CLZ, and iCollect Everything.
//   • Vault Worth over time (stats.js): one compact local snapshot per day
//     {ts, owned, copies, paid, est. value} recorded on boot (deferred 3s,
//     throttled to ~20h, same-day refresh when value moves >1% so a bulk
//     price-fetch shows immediately), capped at 730 entries under
//     motu-value-history. Stats sheet gains a dual-line SVG trend chart
//     (market value vs cumulative paid) with a 30-day delta. Per-copy value
//     precedence matches the insurance report: cached asking price →
//     retail → paid. This is hobbyDB's flagship paid feature, here local
//     and free.
//   • Scan-to-verdict (photos.js): the barcode scanner now announces the
//     ownership verdict at the shelf instead of echoing digits — "⚠
//     ALREADY IN YOUR VAULT — <name> (N copies)" / on your want list /
//     already ordered / found-but-unowned. UPC matching strips leading
//     zeros on both sides so UPC-A scans match EAN-13 stored codes and
//     vice versa. Kills the duplicate-purchase story every competitor's
//     marketing opens with.
//   • Collection milestones (eggs.js): crossing 10/25/50/…/2000 owned
//     figures fires the existing confetti+horn celebration once (a bulk
//     import that jumps several thresholds celebrates only the highest;
//     the skipped ones are still marked achieved). Achievement DATES are
//     recorded (Date.now() in the same motu-celebrated store; legacy
//     line/subline booleans untouched). Stats sheet gains a Milestones
//     section: achieved trophy chips with dates + a progress bar to the
//     next threshold. Milestone check runs before line/subline completion
//     so one action produces at most one celebration.
//
// v7.15 changelog:
//   • CACHE bumped to v7.15. SHELL: data.js + render.js + delegate-handlers.js
//     + share.js. App version v7.41. Also ships desktop.html v1.7 and
//     lint_handlers.mjs v1.1 (neither is SHELL-cached).
//   • share.js: want-list encoding no longer assumes catalog trailing
//     numbers are unique — a real collision exists in the live catalog
//     (13924: "Battle for Eternia" vs "Grayskull and Snake Mountain
//     Strongholds", both kids-core), the same silent-substitution failure
//     v7.35 fixed for manual figures, found by round-tripping the entire
//     catalog through encode→decode→resolve. Ambiguous figures now encode
//     by FULL id inside the existing 0x01 string-token type (no new type
//     byte — old links and old decoders unaffected); resolution in both
//     checkShareLink and desktop.html tries the manual-code map, then a
//     new full-id map. Verified: all 1291 catalog figures round-trip
//     exactly, zero shadowing between manual codes and full ids.
//   • Follow-up: the 13924 "collision" turned out to be one product, not
//     two — AF411 edited record 13924 in place (renamed "Battle for
//     Eternia" → "Grayskull and Snake Mountain Strongholds"), and
//     sync_af411 (which matches by full slug-based id) saw the new slug as
//     a brand-new figure and appended a duplicate. Three-part fix:
//     (1) figures.json: duplicate removed; the original entry keeps its
//     user-stable id and slug/image and adopts AF411's updated name and
//     retail (manual line/group protections preserved). Catalog back to
//     zero trailing-number collisions. (2) sync_af411.py v1.8: "new"
//     candidates whose trailing AF411 number already belongs to an
//     existing or pending record are classified as renames — suppressed,
//     never queued, existing record untouched, reported loudly in the
//     console and CI summary for manual reconciliation. (3) data.js:
//     FIG_ID_ALIASES remap in migrateColl() — user data saved against the
//     duplicate id migrates to the canonical id on load, merging copies
//     with re-issued ids if data exists under both. The share-encoding
//     ambiguity guard above stays as defense in depth for any future
//     rename that slips through.
//   • The deliberate window-bridge sweep (handoff §1),
//     done proactively this time:
//       – delegate-handlers.js: removed a dead block registering the five
//         'title-tap-*' actions against window.titleTap* functions that were
//         never defined anywhere — the block was silently overwritten by the
//         later (correct) registrations mapping to eggs.js's trigger*Egg
//         bridges, while emitting five '[delegate] re-registering' console
//         warnings at every boot;
//       – 'title-tap-skeletor' pointed at window.triggerSkeletorEgg, which
//         does not exist (Skeletor's egg is the title-cycle path) — now a
//         documented render() fallback, same as the light theme;
//       – lint_handlers.mjs v1.1 adds a third check that makes this whole
//         bug class a CI failure: every window.X read/call in a window-only
//         module must have a window.X assignment somewhere in the app.
//     data.js: _mergeCustomSublines() is now a true clear-then-merge sync
//     (merged entries carry a _custom marker, stripped before each merge) —
//     fixes the documented trap where stale custom sublines persisted in an
//     open tab's memory after loadouts.json was corrected, until a full
//     reload — and the merge call site now runs unconditionally with a {}
//     fallback, so deleting the customSublines key entirely (its current
//     state in the live file) syncs the same way as emptying it. Also
//     removed the dead PER_COPY_FIELDS const/export and its
//     unused import in render.js (flagged in v7.28, confirmed no consumers).
//
// v7.14 changelog:
//   • Both the HTML/navigate fetch and the "everything else" (JS/CSS/etc.)
//     fetch were already coded network-first (v6.16), but neither set an
//     explicit cache mode on the fetch() call — meaning the browser's own
//     HTTP cache (not this SW's Cache API, a separate layer) could still
//     satisfy the request without a real round-trip, serving a stale
//     response the SW would have no way to detect. Reported symptom: v7.13
//     didn't show up in a normal window, only a private one (which had no
//     prior HTTP cache entries to serve stale). Added {cache:'reload'} to
//     both fetch() calls — bypasses the local HTTP cache, still allows the
//     server/CDN to answer 304-not-modified, still populates the SW cache
//     for offline fallback. Also bumped CACHE below to match, so the SW
//     script's own bytes change and the browser's SW-update check (which
//     only fires on a byte diff) actually triggers an activate cycle
//     instead of the old worker just running forever unnoticed.
//
// v7.11 changelog:
//   • state.js SUBLINES: pruned 8 sublines that match zero figures in the
//     current catalog — origins Deluxe, classics Filmation + Other, kids-core
//     Vehicles & Playsets, chronicles Core (Non-Movie), new-adventures Vehicles
//     + Playsets (superseded by the combined entry), cross-brand minis-games.
//
// v7.10 changelog:
//   • state.js SUBLINES: rebuilt the per-line subline definitions that had
//     lived in local storage and were lost — origins (+6), chronicles (+1),
//     new-adventures (+1), cross-brand (+1 Loyal Subjects), and a new
//     mighty-masters entry. Group strings verified against figures.json.
//
// v7.09 changelog:
//   • Finished the v7.00 CSP migration: the long-press context menu and a
//     handful of image onerror fallbacks were still inline handlers (blocked
//     by script-src 'self') — now delegated. getThemeSounds() now resolves
//     theme audio against ROOT (was IMG), fixing the Skeletor title sounds.
//   • Image/sound fetch now caches only res.ok responses (was caching 404s).
//
// v7.08 changelog:
//   • Critical fix: IMG constant pointed to images/ subdir, breaking
//     figures.json, loadouts.json, kids-core.json, and audio file fetches.
//     Split into ROOT (repo root) and IMG (images/ subdir). Data files
//     and audio now use ROOT; figure thumbnails still use IMG.
//   • Removed FigureRealm scraper (sync_figurerealm.py, sync-figurerealm.yml,
//     scripts/fr_cache/, download_fr_images.ps1) — scraping abandoned.
//   • Deploy tool: FigureRealm entries removed from PATH_MAP; Pages status
//     now shows green for non-web commits that do not trigger a Pages rebuild.
//   • IMG path updated: images now served from /images/ subdirectory
//     in the motu-images repo (was repo root). One-line change to the
//     IMG constant in state.js — all figure thumbnails, line cards,
//     theme icons, and photo references inherit this automatically.
//
//     and Accessory Picker were all broken by the v7.00 strict CSP —
//     inline onclick handlers in data.js, stats.js, and share.js were
//     missed in the original migration and silently blocked by
//     script-src 'self'. All migrated to data-action delegation.
//     152 registered actions total (was 131).
//   • deploy.html v1.3: Pages status card added; deploy button restored
//     (was accidentally dropped when Pages card was inserted).
//
//     – New line: MOTU Giants (id: motu-giants, 2014, Mattel, 12")
//     – Mighty Masters year corrected: — → 2026
//     – "Mattel Classics" renamed to "Classics" (id unchanged)
//     – "Mattel 200x" renamed to "200x" (id unchanged)
//     – SERIES_MAP updated with new aliases; legacy names kept for import compat
//     – motu-giants added to pricing worker term maps
//
//   • CACHE bumped to v6.102. Multi-select batch editing reworked: the action
//     bar's button is now "Batch Edit…" and its sheet has a mode toggle —
//     "Update existing" (default) writes the filled-in fields (status,
//     condition, price, date acquired, location, notes) onto each selected
//     figure's existing copy with NO duplicate copies, vs "Add new copy" which
//     keeps the old append behavior. So condition/price/date/etc. can be set on
//     the current selection directly, not only by adding a copy.
//
// v6.101 changelog:
//   • CACHE bumped to v6.101. Three detail/multi-select improvements:
//     – Multi-select batch editor (Add Copy…) now also sets Date Acquired and
//       Location, not just status/condition/price/notes.
//     – Detail Price Paid prepopulates with the figure's Original Retail and
//       selects-all on focus, so it's a one-tap default that's easy to override.
//     – Acquired (MM/YYYY) editing fixed: backspacing a month digit no longer
//       cascades the year or jumps the caret to the end (formatAcquired now
//       respects the slash boundary and preserves caret position).
//
// v6.100 changelog:
//   • CACHE bumped to v6.100. render.js: the deferred remainder of a large
//     figure grid (everything past the first 80) now renders in frame-sized
//     chunks instead of one big innerHTML, so opening a big line no longer
//     hitches on a single long frame. No data/shell-list change otherwise.
//
// v6.99 changelog:
//   • CACHE bumped to v6.99. Catalog data-model update in state.js (and mirrored
//     in figures-editor.html): the "Original" line is renamed "Vintage" (display
//     name only — id stays 'original', so all figures keep working); two new
//     sublines, Meteorbs and Commemorative Series, are added under it; and a new
//     "Mighty Masters" line is added (appended for users with a saved line
//     order). render.js version stamp bumped to v6.99.
//
// v6.98 changelog:
//   • CACHE bumped to v6.98. Image cache revalidation (fixes the "corrected art
//     never propagates" gap): figure images are still served cache-first and
//     instantly, but a cached entry older than 7 days now triggers a BACKGROUND
//     refresh, so a re-uploaded image (same slug, new bytes) eventually reaches
//     users who already cached the old one. Last-fetch times are tracked in a
//     small SW-owned IndexedDB store (image responses are opaque); revalidation
//     re-fetches with CORS and only replaces the cache on a real 200, so a
//     transient error can't clobber a good image. Fails safe + bandwidth-bounded
//     (each image refreshes at most weekly, only when actually viewed). No SHELL
//     change; render.js version stamp bumped to v6.98.
//
// v6.97 changelog:
//   • CACHE bumped to v6.97. SHELL: state.js + vault.css + eggs.js + render.js
//     updated. Theme reshuffle + a scroll fix:
//       – The dark default theme (key `eternia`) is renamed "Snake Mountain"
//         with a new purple/blue palette (snake.html); its Orko title-tap egg
//         is now the Snake Mountain egg. The light theme (key `light`) is
//         renamed "Eternia" with a Filmation-Sorceress sky-blue/orange palette
//         (sorcespreview.html). Theme KEYS are unchanged, so saved preferences
//         keep working with no migration.
//       – Lines tab now preserves scroll position when popping back out of a
//         subline (per-scope scroll memory in render.js); previously only the
//         flat tabs held position because the drill-down changed the scope key.
//
// v6.96 changelog:
//   • CACHE bumped to v6.96. SHELL: app.js + data.js + render.js updated.
//     Storage headroom (phase 2): the COLLECTION (motu-c2) now persists to
//     IndexedDB instead of localStorage — the blob that actually grows over
//     time. The in-memory S.coll stays the live source of truth and mirrors to
//     IndexedDB on every (debounced) change; on tab-hide a synchronous
//     localStorage "journal" snapshot is written as a crash-safety net (an
//     async IDB write started in pagehide may not commit before the page is
//     killed) and reconciled on the next boot, so the last change can't be
//     lost. The journal is cleared on resume and only used when IndexedDB is
//     the active backend; localStorage-fallback behavior is unchanged. A
//     one-time migration moves any existing motu-c2 out of localStorage on
//     first boot. The _collLoaded wipe-guard is preserved.
//
// v6.95 changelog:
//   • CACHE bumped to v6.95. SHELL gains js/idb-store.js, and app.js + data.js
//     + ui-sheets.js updated. Storage headroom (phase 1): the catalog cache
//     (motu-figs-cache, ~1,200 figures) and its loadouts companion
//     (motu-loadouts-cache) now persist in IndexedDB instead of localStorage,
//     relieving the ~5 MB localStorage ceiling. A one-time migration moves any
//     existing copy out of localStorage on first boot; if IndexedDB is
//     unavailable the app falls back to localStorage transparently. (The
//     collection itself, motu-c2, is a separate phase — see idb-store.js.)
//
// v6.94 changelog:
//   • CACHE bumped to v6.94. SHELL: vault.css + state.js + ui-sheets.js +
//     eggs.js + app.js + render.js. Adds the first LIGHT theme ("Daylight"):
//       – New [data-theme="light"] palette in vault.css (token-driven; status
//         + accent colors deepened one step to clear WCAG AA on light surfaces).
//       – THEMES gains the light entry plus per-theme fg/fg2 text colors so the
//         theme picker renders every option legibly regardless of active theme.
//       – setTheme + boot now sync <meta name="theme-color"> to the active
//         theme so the mobile browser chrome matches (esp. in light mode).
//
// v6.93 changelog:
//   • CACHE bumped to v6.93. SHELL: render.js + vault.css + pricing.js.
//       – Accessory chips: render classes reverted to .acc-chip/.acc-chips/
//         .acc-add with the exact v6.80 sizing, fully decoupled from the
//         generic .chip rule that was inflating them (min-height:44).
//       – eBay Asking now renders next to Original Retail INSIDE the For Sale
//         copy databox (removed the orphaned header slot that wasn't showing).
//       – Status pills no longer "bounce": patchDetailStatus preserves and
//         restores the detail-scroll position across the state swap.
//       – Removed the redundant "↳ Variant of …" text line above the variant
//         strip (the strip already shows the family).
//
// v6.92 changelog:
//   • CACHE bumped to v6.92. SHELL: render.js + vault.css + pricing.js.
//       – The eBay-derived market price line is renamed "eBay Asking" (to
//         distinguish it from the user's editable per-copy Asking Price) and
//         now renders ONLY on the For Sale screen, not above the status pills
//         on every status.
//       – Reverted the prior echo of the editable Asking onto the Original
//         Retail line; that field stays in the copy grid only.
//
// v6.91 changelog:
//   • CACHE bumped to v6.91. SHELL: render.js + vault.css. "Showcase"
//     detail-screen redesign, plus refinements:
//       – Accessory chips: scoped to `.chips .chip` so the filter-sheet
//         `.chip` rule (min-height 44) stops inflating them; back to compact.
//       – Wishlist "Price Watch" title rendered in the wishlist blue.
//       – Price Watch removed from the Ordered state (wishlist-only now).
//       – For Sale copy grid drops Acquired and pairs Asking with Location;
//         Asking Price is echoed next to Original Retail at the top.
//       – Add Copy button styled purple in the action bar.
//       – Extra spacing between "More details…" and the Mark Sold button.
//       – Variant figures: per-card trash removed; Delete now lives in the
//         databox header (and is dropped from the bottom action bar for them).
//       – Add Copy moved into the bottom action bar beside Add Variant; bar
//         goes 4-up and stacks icon-over-label when it carries four actions.
//       – Location inline with Acquired (owned); hero centered; hero carousel
//         allows pan-y so vertical drags scroll; "More details…" trimmed.
//
// v6.90 changelog:
//   • CACHE bumped to v6.90. SHELL: vault.css only. Detail-screen polish:
//       – Fix: "Add a copy" button was left-aligned/content-width; now fills
//         the 16px gutters to sit centered under the data box.
//       – Add :hover state for the add-copy button (desktop/secure-context
//         testing parity).
//       – Per-copy delete (trash) button now carries a faint resting red
//         tint so it reads as interactive before being pressed.
//       – Add-copy "+" glyph optically recentered against the label.
//
// v6.64 changelog:
//   • CACHE bumped to v6.89. SHELL: render.js + vault.css. Detail-screen
//     remodel (collection-management-first layout):
//       – New order: name + metadata subtitle → photo → variant strip →
//         STATUS (compact 2x2) → status-tinted DATA BOX (Collection Details /
//         Price Watch / Order Details, colored green/blue/orange/red) →
//         Add-a-copy button → AF411/Edit/Delete at the bottom.
//       – Detail title drops Cinzel for the UI sans (only this screen); the
//         floating metadata pill band is replaced by a one-line subtitle
//         under the name (line · wave · year · faction, middot-joined).
//       – Original Retail moved into the owned data box as a single anchor
//         line (figure-level, shown once) above per-copy Price Paid.
//       – "Add Variant" removed from the action bar (was redundant with the
//         variant strip's "+"); the strip now always renders so solo figures
//         still have an Add-variant entry point.
//     v6.89.1 corrections (same release, pre-deploy):
//       – Variant strip hides again for solo figures (the always-on version
//         looked wrong); Add Variant returns to the bottom action bar (gold).
//       – Bottom action buttons: icon + label on one inline row (were stacked
//         column, too tall + mismatched). Compact uniform height.
//   • CACHE bumped to v6.88. SHELL: render.js + data.js + pricing.js. The
//     pricing-backend URL (motu-pricing-backend) was never in the settings
//     backup, so a browser-storage clear wiped it permanently and silently
//     removed the market-value section from Collection Stats (the feature
//     code was always intact — it just gates on isPricingConfigured()). Added
//     the key to SETTINGS_KEYS so it rides settings export/import, plus a
//     reloadBackend() helper to refresh the in-memory cache after restore.
//   • CACHE bumped to v6.87. SHELL: render.js + vault.css. Fixes the v6.86
//     scan button: it was a normal-flow element inside the relatively-
//     positioned .search-wrap, so it dropped onto its own line below the
//     field. Now absolutely positioned at the right edge (right:10px); the
//     clear-X shifts to right:42px and the input gains right padding so both
//     sit inline. (Workflow sync-af411.yml also gained rebase-and-retry on
//     push to fix non-fast-forward rejections — not part of the app shell.)
//   • CACHE bumped to v6.86. SHELL: render.js + photos.js + vault.css.
//     Barcode CAMERA scanning (Android). A scan button in the search bar
//     opens a live camera overlay using the native BarcodeDetector API (no
//     library, no new dependency). On decode it strips to digits and feeds
//     the existing search via onSearch — which already matches figure.upc,
//     so a scan jumps straight to the figure. Defensive: clear messages when
//     BarcodeDetector is unsupported (iOS/old browsers), camera is missing,
//     or permission is denied; self-contained overlay with full teardown
//     (stops camera tracks + cancels RAF) on hit, close, or hardware-back.
//     Targets UPC-A/E + EAN-13/8 (retail toy packaging).
//   • CACHE bumped to v6.85. SHELL: render.js + vault.css. Photo fixes:
//       – STAR/DEFAULT BUG (root cause): the fullscreen viewer computed
//         "is this the default?" by strict equality on the explicit
//         S.defaultPhoto entry only, so the IMPLICIT default (first user
//         photo, no explicit entry) was wrongly shown as "Set as default."
//         Tapping it wrote a redundant entry that fought the implicit
//         fallback and broke list-thumbnail behavior. Viewer now resolves
//         the same EFFECTIVE default the carousel does (?? first user photo).
//       – Carousel swipe: touch-action:pan-x pinch-zoom so a rightward swipe
//         starting near the left screen edge no longer triggers the OS back
//         gesture and loads the previous figure. Pairs with the v6.84
//         overscroll-behavior fix (which only handled the left direction).
//   • CACHE bumped to v6.84. SHELL: render.js + vault.css. SW image-cache
//     architecture fix + photo/editor polish:
//       – IMAGE CACHE FIX (important): figure images + sounds now live in a
//         separate, UNVERSIONED cache (motu-vault-images). They previously
//         shared the versioned shell cache, so the activate cleanup wiped
//         every downloaded image on EVERY version bump — they then silently
//         re-fetched from GitHub as figures were re-viewed. Images are
//         immutable (slug-addressed), so they now persist across updates.
//         activate handler keeps both CACHE and IMG_CACHE.
//       – Photo carousel: overscroll-behavior-x:contain so swiping past the
//         first/last photo no longer chains to the browser back/forward
//         gesture (which was jumping to the prev/next figure).
//       – figures-editor: red "missing fields" badges on cards with catalog
//         gaps, so the Incomplete-data filter shows AT A GLANCE what's absent.
//   • CACHE bumped to v6.83. SHELL: render.js + data.js. Collection
//     data-completeness + UPC feature set (figures-editor.html also updated
//     but is not part of the runtime shell):
//       – Photo regression fix: "Add photo" split into Camera (capture) +
//         Gallery (no capture) buttons so BOTH are available again.
//       – Fill Missing Data round-trip: exportGaps() emits owned copies
//         missing condition/acquired/paid/location with a stable ID column;
//         doImportVault now matches by ID first, reads Acquired (MM/YYYY),
//         and lets blank-status gap rows patch existing owned figures.
//       – Data Completeness panel in Collection Stats with per-field missing
//         counts + one-tap "Export gaps to CSV".
//       – figures-editor: "Incomplete data only" filter (catalog gaps) in
//         both modes; UPC/barcode field captured on manual-add and edits,
//         persisted to figures.json.
//       – App search: all-digit queries (>=3) match against figure.upc, so a
//         typed/scanned barcode jumps straight to the figure.
//   • CACHE bumped to v6.82. SHELL: render.js + eggs.js + data.js +
//     ui-sheets.js. Six-item fix batch (no new module):
//       #1 variant figs in Recently Changed / New-to-Catalog no longer
//          render with the orphaned variant-nested indent (standalone flag
//          on renderFigRow/Card/Item);
//       #3 duplicate "2026" year header — grouping now normalizes year type
//          (string vs int), and applyOverrides coerces year/retail to Number;
//       #4 Add-photo input drops capture="environment" so the OS offers
//          gallery + files, not camera-only;
//       #5 "Recently Added" sort (added-desc) backed by a durable
//          motu-fig-added timestamp map (stamped on AF411 sync, survives
//          backup v5 via new figAdded field) so freshly captured figures
//          pin to the top regardless of release year;
//       #6 missing-wave chip in Collection Stats now dismisses the sheet
//          (openFig clears S.sheet) so the figure opens in front, not behind.
//   • CACHE bumped to v6.81. SHELL gains js/share.js. Want-List share
//     layer (buildShareURL/decodeShareURL, QR encoder, renderShareSheet,
//     copy/native/trade-list share actions, PWA shortcut dispatch, and
//     checkShareLink + renderWantListViewSheet, ~430 lines) extracted from
//     render.js into its own module. render.js 2288→1859 lines. One-way
//     import (share→render for toast); render()/openSheet() via window.*.
//   • CACHE bumped to v6.80. SHELL gains js/stats.js. Collection Stats
//     sheet (renderStatsSheet + fetchAllOwnedPricing + toggleWaveExpand,
//     ~330 lines) extracted from render.js into its own module. render.js
//     2616→2289 lines. No behavior change except the activity chart now
//     reads the event log directly (was a defensive always-empty guard).
//   • CACHE bumped to v6.79. SHELL: render.js + eggs.js + vault.css.
//     Dead-code cleanup (no behavior change): removed orphaned
//     .market-value-block CSS (~69 lines), retired .fig-var-badge rules,
//     deleted unused window.searchCharacter, trimmed render.js export
//     list to externally-consumed names only.
//   • CACHE bumped to v6.78. SHELL: render.js + vault.css. Waves in
//     Progress rows now expand (toggleWaveExpand) to list the specific
//     missing figures as deep-link chips + 'View whole wave' button.
//   • CACHE bumped to v6.77. SHELL: render.js + vault.css. Variant chips:
//     removed redundant 'Standard' pill (parent keeps its normal circular
//     status dot), chips now list only variants and are smaller (10px).
//   • CACHE bumped to v6.76. SHELL: render.js + vault.css. REGRESSION FIX:
//     v6.74 CSS cleanup regex deleted the detail-screen variant-tour,
//     action-bar, and mark-sold styles by accident — all restored. Chips
//     refined (smaller, top margin) + right-side dot hidden on parents
//     with variants (chips own the state).
//   • CACHE bumped to v6.75. SHELL: app.js + data.js + render.js +
//     state.js + ui-sheets.js + vault.css + manifest.json + motu-vault.html.
//     CRITICAL: custom variants lost on cold start — boot now re-merges
//     CUSTOM_FIGS_KEY over cached rows (+ cache refresh on add/delete).
//     App renamed MOTU Vault → MOTU Collector (manifest + about + shares).
//     Snake Mountain theme removed (saved theme sanitized). Variant rows
//     replaced by inline owned-aware chips on the parent row.
//   • CACHE bumped to v6.74. SHELL: handlers.js + render.js + vault.css.
//     Long-press fix round 2: fire-time validation (touched node must
//     still be in the DOM — kills the rapid-cycle race that survived
//     v6.73's cancel hooks). Text-selection suppressed on rows/cards;
//     stray selection cleared when the menu opens.
//   • CACHE bumped to v6.73. SHELL: handlers.js + render.js + vault.css.
//     BUG FIX: long-press menu firing after first status-cycle from
//     cleared (mid-touch DOM rebuild orphaned the timer cancel — global
//     cancelLongPress + document-level nets). Undo button slimmed.
//   • CACHE bumped to v6.72. SHELL: app.js + data.js + render.js +
//     state.js + vault.css. Text-only view REVERTED (persisted 'text'
//     viewMode sanitized back to list). CRITICAL FIX: collection writes
//     (saveColl/flushSaveColl) gated behind S._collLoaded so a failed
//     boot can never overwrite motu-c2 with the empty initial state on
//     pagehide/visibilitychange — the suspected wipe mechanism.
//   • CACHE bumped to v6.71. SHELL: render.js + handlers.js + vault.css.
//     Text-only view mode (3rd toggle), BUG FIX: stale immersive-hide
//     header after root-level back press (popstate now reconciles DOM
//     classes directly, not just S.barsHidden flags).
//   • CACHE bumped to v6.70. SHELL: data.js + render.js + vault.css updated.
//     UI polish round: detail action bar rebuilt as uniform grid (All
//     versions removed), per-copy Variant field legacy-only, Mark Sold
//     gated to for-sale, appPromptText top-anchored (keyboard fix),
//     nested variant rows restyled (curved connector, chips/VAR removed),
//     Has-variants filter repurposed to structured model.
//   • CACHE bumped to v6.69. SHELL: app.js + data.js + render.js +
//     pricing.js + vault.css updated. Price-watch (targetPrice + DEAL
//     badges + daily deal toast), price-history sparklines on detail,
//     trade-list text share, printable insurance report (HTML export).
//   • CACHE bumped to v6.68. SHELL: data.js + render.js + ui-sheets.js +
//     eggs.js updated. Backup schema v5 (soldLog + customFigs in export/
//     import), Waves-in-Progress checklist in Stats (goToWave + filterWave),
//     Locations browser sheet (Settings → Locations).
//   • CACHE bumped to v6.67. SHELL: app.js + data.js + render.js + handlers.js
//     + ui-sheets.js + pricing.js + vault.css updated. Backup nag (changes
//     counter + menu badge + boot toast), collection-value dashboard with
//     bulk price fetch, for-sale lifecycle (per-copy asking, Mark Sold,
//     sold log, realized gains in stats).
//   • CACHE bumped to v6.66. SHELL: handlers.js + render.js + vault.css updated.
//     In-app variant creation (Add Variant button / long-press / + chip),
//     appPromptText modal, deleteCustomFig for user-added figures.
//   • CACHE bumped to v6.65. SHELL: data.js + render.js + vault.css updated.
//     Variant nesting (variantOf/variantName) + detail-screen variant tour.
//   • CACHE bumped to v6.64. SHELL: pricing.js + render.js + vault.css updated.
//   • Market Value: replaced the big condition-split block with a single
//     inline "Asking" number rendered next to "Original Retail". Modern
//     lines use the sealed-bucket median; vintage (Original, New Adventures)
//     use loose. Low-sample data renders dimmed. No condition rows, no
//     source labels, no refresh button, no stale indicator — the worker's
//     keyword/junk/line filtering still runs underneath; we just stopped
//     showing the kitchen sink in the UI.
//   • Retail label renamed to "Original Retail".
//
// v6.63 changelog:
//   • CACHE bumped to v6.63. SHELL: handlers.js + render.js updated.
//   • Acquired date field (figure detail) auto-formats MM/YYYY as the user
//     types. The mobile numeric keyboard has no slash key, so typing
//     "042026" now becomes "04/2026" live. Backspace, paste, and existing
//     dates all behave naturally.
//
// v6.62 changelog:
//   • CACHE bumped to v6.62. SHELL: state.js + ui-sheets.js updated.
//   • Manage Collection: newly-added lines (e.g. cross-brand from v6.61)
//     are now mergeable into the stored line-order array on load, so the
//     up/down arrows can actually move them. Also strips stale ids from
//     the stored order (renamed/removed lines).
//   • Edit Figure Info: Group pills now use the EFFECTIVE line (override-
//     aware) instead of the source line, and fall back to canonical
//     SUBLINES groups when no figures yet exist in the target line.
//     Previously, moving a figure into a new/empty line showed zero pills.
//
// v6.61 changelog:
//   • CACHE bumped to v6.61. SHELL: state.js updated.
//   • New main line "Cross-Brand & Collabs" with four sublines: Designer &
//     Artist Collaborations, Fashion & Collector Dolls, Hot Wheels & Die-
//     Cast, Mini Figures/Building Sets/Games. Inserted in LINES between
//     Chronicles and Classics so the modern-Mattel cluster stays together.
//   • Worker: cross-brand and chronicles added to isModernLine list so
//     untagged listings classify as sealed (correct for modern packaging).
//     No required/negative line filters defined for cross-brand — the
//     category is too heterogeneous for keyword filtering; rely on per-
//     figure naming and manual community entries instead.
//
// v6.60 changelog:
//   • CACHE bumped to v6.60. SHELL: vault.css updated.
//   • Search bar: suppressed native browser clear-X (the input type="search"
//     added in v6.57 caused two X's). Custom .search-clear remains.
//   • Worker: substantial accuracy work consolidated through fix1..fix6 —
//     filter order swapped (required-line check runs before negative so
//     reissues mentioning vintage years are still accepted); expanded
//     SEALED_RE with MOSC / "in package" / "complete in card" / "still
//     sealed"; new LOOSE_RE with explicit loose markers; SEALED_HINT_RE
//     (bare "new" / "unpunched") only counts for modern lines; untagged
//     listings now rejected as ambig instead of force-bucketed; multi-
//     figure bundle detector via MOTU character names with separator-
//     context regex; "retro play" added to Origins required terms; ?debug=1
//     returns sample kept/rejected titles for tuning; ?fresh=1 bypasses
//     worker KV cache.
//
// v6.59 changelog:
//   • CACHE bumped to v6.59.
//   • No SHELL changes. Bumping CACHE forces eviction of v6.58 entries
//     so users pick up: strict per-line required-keyword filter on eBay
//     results (toss ambiguous unlabeled listings entirely) and a
//     force-fresh query param so the Refresh button bypasses the worker
//     KV cache instead of just the client cache.
//
// v6.58 changelog:
//   • CACHE bumped to v6.58.
//   • No SHELL changes. Bumping CACHE forces eviction of v6.57 entries
//     so users pick up: median-based headline pricing (was avg, easily
//     skewed), trimmed-mean stats, junk-listing filter (lots, customs,
//     repros, parts-only), per-line negative-keyword filter to reject
//     cross-line contamination (Origins query no longer pulls vintage),
//     and $5 price floor on eBay results.
//
// v6.57 changelog:
//   • CACHE bumped to v6.57.
//   • No SHELL changes. Bumping CACHE forces eviction of v6.56 entries
//     so users pick up: live MV-block re-render after pricing fetch,
//     refresh button on the loading placeholder, search Enter-dismisses
//     keyboard, scope-aware scroll preservation (no more line-list scroll
//     bleed from subline screens), and the $0/$0 range render fix.
//
// v6.56 changelog:
//   • CACHE bumped to v6.56.
//   • No SHELL changes. Bumping CACHE forces eviction of v6.38 entries
//     so users pick up updated pricing.js / render.js / vault.css with
//     honest source labels (ebay-active vs ebay-sold), confidence badges
//     for low-sample buckets, and matching backend chain support.
//
// v6.38 changelog:
//   • CACHE bumped to v6.38.
//   • No SHELL changes. Earlier intermediate bumps consolidated here.
//
// v6.33 changelog:
//
// v6.32 changelog:
//   • CACHE bumped to v6.32.
//   • SHELL gains main-theme.mp3 — background music for the About sheet,
//     pre-cached so it works offline. Also keeps the file out of the
//     stale-while-revalidate path the catalog uses.
//
// v6.31 changelog:
//   • CACHE bumped to v6.31.
//   • No SHELL changes. Bumping CACHE forces eviction of v6.30 entries
//     so users pick up data.js / render.js / ui-sheets.js / handlers.js /
//     delegate-handlers.js updates (stat history, wishlist history, About).
//
// v6.30 changelog:
//   • CACHE bumped to v6.30.
//   • No SHELL changes — modules unchanged. Bumping CACHE forces eviction
//     of the v6.29 entries so users pick up render.js / data.js / state.js
//     hardening fixes.
//
// v6.29 changelog:
//   • CACHE bumped to v6.29.
//   • SHELL gains js/delegate.js + js/delegate-handlers.js — new event
//     delegation infrastructure that replaces inline onclick="…" handlers
//     with data-action attributes resolved through a single document-level
//     dispatcher. First step toward strict CSP (drop 'unsafe-inline').
//
// v6.28 changelog:
//   • CACHE bumped to v6.28.
//   • SHELL gains js/pricing.js — new client-side pricing layer that
//     talks to a configurable backend for eBay sold-listing averages.
//   • New pass-through rule for the pricing backend itself: any URL
//     ending in /pricing/<id> or /health bypasses the SW entirely.
//     pricing.js has its own 24h cache with stale-while-revalidate;
//     a second SW layer would hide stale data and break the manual
//     refresh button.
//
// v6.19 baseline below.
//
// v6.00 changelog:
//   • CACHE bumped to v6.00.
//   • Major architecture change: monolithic motu-vault.html (8204
//     lines) split into a slim shell + vault.css + js/ ES modules
//     (app, state, photos, data, render, handlers, ui-sheets, eggs).
//   • SHELL precache list expanded to include vault.css and all 8
//     module files. Single-file install gives way to multi-file
//     install; install handler still tolerates 404s gracefully.
//   • No behavior changes intended. All inline `onclick=` window-
//     callable functions remain mirrored. Schema, storage keys,
//     theme palettes, and rendering model all unchanged from v5.06.
//   • 4 functions that previously relied on classic-script auto-
//     globalization (setStatus, fetchFigs, exportCSV,
//     dismissContextMenu) now have explicit window.* mirrors so they
//     remain reachable from inline-onclick handlers in module mode.
//

// v5.06 changelog:
//   • CACHE bumped to v5.06.
//   • Default theme palette swap: Obsidian base (#09090b/#121217/#1c1c24)
//     with violet accent (#7c3aed) and Power-Sword gold (#facc15). Named
//     themes (skeletor/heman/grayskull/snake) keep their identities.
//   • Radius bumped 14→16px (sm 10→12) for a more premium feel.
//   • Cards: plastic-edge inset highlight + deeper layered shadows. Status
//     variants get tinted inset rings (the rim "catches light").
//   • Status buttons now have per-status icons (check / heart / box / tag)
//     in addition to color, for visual redundancy.
//   • Status-pop spring animation when a status becomes active.
//   • Tap targets: .icon-btn 38→44px, .chip min-height 44px.
//   • t3 lifted #71717a → #8a8d9a for WCAG AA contrast on bg2/bg3.
//   • Inputs gain a 3px focus ring (was 1px border shift, easy to miss).
//   • Buttons get :focus-visible outline for keyboard nav.
//   • Section header weight bumped 700→800, color t3→t2 for legibility.
//
// v5.05 changelog:
//   • CACHE bumped to v5.05.
//   • Back-at-root: no longer closes app on first press. Shows
//     "Press back again to exit" toast; second back within 2.5s exits.
//   • Custom figures: year coerced to Number on load so they merge into
//     the same year-grouped section as AF411 entries (was creating a
//     duplicate "2026" section because string!==number under ===).
//
// v5.04 changelog:
//   • CACHE bumped to v5.04.
//   • Stagger entrance animation restored, gated to navigation only
//     (data-stagger attribute set on #app). Status toggles and in-place
//     patches no longer replay it.
//   • Lines view toggle restyled into a proper section header — line
//     count on left, segmented toggle on right, breathing room above.
//   • Custom figures: app now loads motu-custom-figs from localStorage
//     at sync time, IDs auto-prefixed with 'custom-' to avoid AF411
//     collision when official entries arrive. Use the standalone
//     custom-figs-editor.html to add/edit/delete.
//
// v5.03 changelog:
//   • CACHE bumped to v5.03.
//   • Per-figure accessory availability list. Tap "⚙ Limit list" in the
//     accessory picker to choose which accessories are even offered for
//     that figure (e.g. Battle Armor He-Man → just Sword, Battle Axe,
//     mini comic). Stored under motu-acc-avail (per-figure-id list).
//     Empty/unset = full ACCESSORIES catalog as before. Custom-added
//     accessories on a copy still show even if not in the limited list.
//
// v5.02 changelog:
//   • CACHE bumped to v5.02. v5.01 was amended in place (same CACHE
//     constant) so existing SW didn't re-activate, leaving stale assets
//     cached. Bumping forces a clean install.
//
// v5.01 changelog:
//   • CACHE bumped to v5.01.
//   • Empty Collection state: clearer prompt with CTAs to Lines / All
//     when user lands on Collection tab with nothing tracked yet.
//   • Lines screen now has list/grid view toggle (separate setting from
//     the figures-list view; key: motu-lines-view).
//   • Filter chip flicker fixed: chip taps now patch only the sheet body
//     in place via patchFilter() instead of a full app re-render.
//   • Splash screen markup commented out (per user request).
//   • Bars auto-reappear after 3.5s of scroll idle so you never get
//     stranded without nav after stopping to read.
//
// v5.00 changelog:
//   • CACHE bumped to v5.00.
//   • Bars reappear when scrolled to the bottom of the figures list (was
//     left in whatever state on entry — sometimes hidden, blocking nav).
//   • Pull-to-refresh now opt-in (default OFF). Threshold raised 80→120px.
//     Toggle in Menu → Sync section. Some touchscreens were sensitive
//     enough to fire PTR during normal upward scrolling.
//   • Removed the inline "Add Figure" button on the Kids Core line —
//     adding figures is now via the standalone kids-core-editor.html.
//     Existing entries can still be edited via the per-figure Edit flow.
//   • PWA app-icon shortcuts: long-press the installed icon for quick
//     actions (Share Want List, Stats, Sync, Settings). Requires the
//     updated manifest.json — see /mnt/user-data/outputs/manifest.json.
//
// v4.99 changelog:
//   • CACHE bumped to v4.99.
//   • Settings export/import: theme, sort, view mode, line order, hidden
//     items, recent changes, default photo, onboarding flag, celebrated
//     flags. NOT collection data or photos. Format detection on import
//     auto-routes the JSON to the right handler.
//
// v4.98 changelog:
//   • CACHE bumped to v4.98.
//   • AF411 button: removed source==='af411' gate (many figures are
//     AF411-sourced but just missing that field in figures.json).
//     Tiered fallback: deep link if id matches AF411's <slug>-<NNNNN>
//     pattern; else group's index page; else all-figures index.
//
// v4.97 changelog:
//   • CACHE bumped to v4.97.
//   • AF411 group slugs fixed against real URLs from the all-figures
//     index: 'origins|Exclusives' was 'exclusives' (now 'origins-
//     exclusives'); 'origins|Vehicles & Playsets' was 'vehicles-playsets'
//     (now 'origins-beasts-vehicles-and-playsets'); 'origins|WWE' was
//     'wwe' (now 'masters-of-the-wwe-universe-action-figures'); added
//     entries for Stranger Things, Thundercats, and Transformers crossovers.
//   • AF411 fallback no longer points at the broken WP search endpoint;
//     opens the all-action-figures index instead so Ctrl+F finds the
//     figure even when its source field is missing.
//
// v4.96 changelog:
//   • CACHE bumped to v4.96.
//   • AF411 URL fix: Origins Deluxe slug was 'deluxe', actual path is
//     'origins-deluxe'. Affected all Origins Deluxe figures (Beast Man
//     Deluxe, etc.).
//   • AF411 search fallback now strips "(Deluxe)"/"(Variant)" parens
//     from the figure name and appends the line name so the search
//     query is tighter and less likely to land on a homepage.
//
// v4.95 changelog:
//   • CACHE bumped to v4.95.
//   • AF411 button now shows on detail screen for any non-Kids-Core,
//     non-custom figure (was gated on source==='af411'); falls back to
//     AF411 site search when no group slug. Same in context menu.
//   • Header flash on scroll: 200ms hysteresis lockout + threshold
//     bumped 4→8px so small overshoot/correction motions during fast
//     scrolling no longer flap the bars on/off.
//   • Multi-copy CSV import: rows after the first are now appended as
//     additional copies (was: silently skipped). Round-trip tested.
//   • Grid card stack offsets bumped 5→8px and 10→16px with depth
//     shadow so the back card reads as a separate object instead of
//     a thick border.
//
// v4.94 changelog:
//   • CACHE bumped to v4.94.
//   • Audit fixes: orderedPaid===0 now migrates correctly (was falsy);
//     search input right padding 36→44px (long queries no longer overlap
//     the X clear button); .acc-chip-x tap target expanded via
//     padding+negative margin (visually identical, ~28×28 hit area);
//     deleteKidsCoreAdminFig now also clears overrides + photos.
//   • Stacked grid card visual: layered box-shadows give a clear depth
//     cue (was missing entirely; list-view stack offsets bumped 3→5px
//     and 6→10px with subtle shadows so the slivers read as cards
//     rather than a thick border).
//
// v4.93 changelog:
//   • CACHE bumped to v4.93 — activate() wipes old entries.
//   • Fixes:
//     - "Lines" breadcrumb now correctly returns to the lines grid. Was
//       broken since v4.91: crumbToLines reset activeLine but not S.tab,
//       which goToLine had set to 'all'. So clicking "Lines" dumped users
//       into the flat catalog list instead of the lines grid (giving the
//       "disappears, not functional" symptom).
//     - Kids Core admin: Faction is now a dropdown using the canonical
//       FACTIONS list, not free text. Prevents typos that would split
//       the Faction filter into unmergeable buckets.
//
// v4.92 changelog:
//   • Stacked-thumbnail visual on list rows for figures with multiple
//     copies. Pure CSS via ::before/::after — no extra DOM, no extra
//     image fetches. ::before peeks at copies≥2; ::after revealed at
//     copies≥3. patchFigRow preserves the .has-stack/.has-stack-3plus
//     classes when re-applying status on quick-tap.
//
// v4.91 changelog:
//   • Multiple bug fixes (cycle-dot ordered→owned migration, accessory
//     picker tap-off, location datalist refresh, breadcrumb crumb nav,
//     scroll-position carryover between tabs).
//   • Cycle-from-ordered now jumps directly to owned (matches "received
//     my order" intent and preserves the orderedFrom→notes migration).
//   • New "N NEW" badge on Lines and Sublines screens — see at a glance
//     which sections have recently-added figures.
//   • CSS-only addition for the new badge; the cache bump is otherwise
//     a soft formality.
//
// v5.06 changelog:
//   • CACHE bumped to v5.06.
//   • Default theme palette swap: Obsidian base (#09090b/#121217/#1c1c24)
//     with violet accent (#7c3aed) and Power-Sword gold (#facc15). Named
//     themes (skeletor/heman/grayskull/snake) keep their identities.
//   • Radius bumped 14→16px (sm 10→12) for a more premium feel.
//   • Cards: plastic-edge inset highlight + deeper layered shadows. Status
//     variants get tinted inset rings (the rim "catches light").
//   • Status buttons now have per-status icons (check / heart / box / tag)
//     in addition to color, for visual redundancy.
//   • Status-pop spring animation when a status becomes active.
//   • Tap targets: .icon-btn 38→44px, .chip min-height 44px.
//   • t3 lifted #71717a → #8a8d9a for WCAG AA contrast on bg2/bg3.
//   • Inputs gain a 3px focus ring (was 1px border shift, easy to miss).
//   • Buttons get :focus-visible outline for keyboard nav.
//   • Section header weight bumped 700→800, color t3→t2 for legibility.
//
// v5.05 changelog:
//   • CACHE bumped to v5.05.
//   • Back-at-root: no longer closes app on first press. Shows
//     "Press back again to exit" toast; second back within 2.5s exits.
//   • Custom figures: year coerced to Number on load so they merge into
//     the same year-grouped section as AF411 entries (was creating a
//     duplicate "2026" section because string!==number under ===).
//
// v5.04 changelog:
//   • CACHE bumped to v5.04.
//   • Stagger entrance animation restored, gated to navigation only
//     (data-stagger attribute set on #app). Status toggles and in-place
//     patches no longer replay it.
//   • Lines view toggle restyled into a proper section header — line
//     count on left, segmented toggle on right, breathing room above.
//   • Custom figures: app now loads motu-custom-figs from localStorage
//     at sync time, IDs auto-prefixed with 'custom-' to avoid AF411
//     collision when official entries arrive. Use the standalone
//     custom-figs-editor.html to add/edit/delete.
//
// v5.03 changelog:
//   • CACHE bumped to v5.03.
//   • Per-figure accessory availability list. Tap "⚙ Limit list" in the
//     accessory picker to choose which accessories are even offered for
//     that figure (e.g. Battle Armor He-Man → just Sword, Battle Axe,
//     mini comic). Stored under motu-acc-avail (per-figure-id list).
//     Empty/unset = full ACCESSORIES catalog as before. Custom-added
//     accessories on a copy still show even if not in the limited list.
//
// v5.02 changelog:
//   • CACHE bumped to v5.02. v5.01 was amended in place (same CACHE
//     constant) so existing SW didn't re-activate, leaving stale assets
//     cached. Bumping forces a clean install.
//
// v5.01 changelog:
//   • CACHE bumped to v5.01.
//   • Empty Collection state: clearer prompt with CTAs to Lines / All
//     when user lands on Collection tab with nothing tracked yet.
//   • Lines screen now has list/grid view toggle (separate setting from
//     the figures-list view; key: motu-lines-view).
//   • Filter chip flicker fixed: chip taps now patch only the sheet body
//     in place via patchFilter() instead of a full app re-render.
//   • Splash screen markup commented out (per user request).
//   • Bars auto-reappear after 3.5s of scroll idle so you never get
//     stranded without nav after stopping to read.
//
// v5.00 changelog:
//   • CACHE bumped to v5.00.
//   • Bars reappear when scrolled to the bottom of the figures list (was
//     left in whatever state on entry — sometimes hidden, blocking nav).
//   • Pull-to-refresh now opt-in (default OFF). Threshold raised 80→120px.
//     Toggle in Menu → Sync section. Some touchscreens were sensitive
//     enough to fire PTR during normal upward scrolling.
//   • Removed the inline "Add Figure" button on the Kids Core line —
//     adding figures is now via the standalone kids-core-editor.html.
//     Existing entries can still be edited via the per-figure Edit flow.
//   • PWA app-icon shortcuts: long-press the installed icon for quick
//     actions (Share Want List, Stats, Sync, Settings). Requires the
//     updated manifest.json — see /mnt/user-data/outputs/manifest.json.
//
// v4.99 changelog:
//   • CACHE bumped to v4.99.
//   • Settings export/import: theme, sort, view mode, line order, hidden
//     items, recent changes, default photo, onboarding flag, celebrated
//     flags. NOT collection data or photos. Format detection on import
//     auto-routes the JSON to the right handler.
//
// v4.98 changelog:
//   • CACHE bumped to v4.98.
//   • AF411 button: removed source==='af411' gate (many figures are
//     AF411-sourced but just missing that field in figures.json).
//     Tiered fallback: deep link if id matches AF411's <slug>-<NNNNN>
//     pattern; else group's index page; else all-figures index.
//
// v4.97 changelog:
//   • CACHE bumped to v4.97.
//   • AF411 group slugs fixed against real URLs from the all-figures
//     index: 'origins|Exclusives' was 'exclusives' (now 'origins-
//     exclusives'); 'origins|Vehicles & Playsets' was 'vehicles-playsets'
//     (now 'origins-beasts-vehicles-and-playsets'); 'origins|WWE' was
//     'wwe' (now 'masters-of-the-wwe-universe-action-figures'); added
//     entries for Stranger Things, Thundercats, and Transformers crossovers.
//   • AF411 fallback no longer points at the broken WP search endpoint;
//     opens the all-action-figures index instead so Ctrl+F finds the
//     figure even when its source field is missing.
//
// v4.96 changelog:
//   • CACHE bumped to v4.96.
//   • AF411 URL fix: Origins Deluxe slug was 'deluxe', actual path is
//     'origins-deluxe'. Affected all Origins Deluxe figures (Beast Man
//     Deluxe, etc.).
//   • AF411 search fallback now strips "(Deluxe)"/"(Variant)" parens
//     from the figure name and appends the line name so the search
//     query is tighter and less likely to land on a homepage.
//
// v4.95 changelog:
//   • CACHE bumped to v4.95.
//   • AF411 button now shows on detail screen for any non-Kids-Core,
//     non-custom figure (was gated on source==='af411'); falls back to
//     AF411 site search when no group slug. Same in context menu.
//   • Header flash on scroll: 200ms hysteresis lockout + threshold
//     bumped 4→8px so small overshoot/correction motions during fast
//     scrolling no longer flap the bars on/off.
//   • Multi-copy CSV import: rows after the first are now appended as
//     additional copies (was: silently skipped). Round-trip tested.
//   • Grid card stack offsets bumped 5→8px and 10→16px with depth
//     shadow so the back card reads as a separate object instead of
//     a thick border.
//
// v4.94 changelog:
//   • CACHE bumped to v4.94.
//   • Audit fixes: orderedPaid===0 now migrates correctly (was falsy);
//     search input right padding 36→44px (long queries no longer overlap
//     the X clear button); .acc-chip-x tap target expanded via
//     padding+negative margin (visually identical, ~28×28 hit area);
//     deleteKidsCoreAdminFig now also clears overrides + photos.
//   • Stacked grid card visual: layered box-shadows give a clear depth
//     cue (was missing entirely; list-view stack offsets bumped 3→5px
//     and 6→10px with subtle shadows so the slivers read as cards
//     rather than a thick border).
//
// v4.93 changelog:
//   • CACHE bumped to v4.93 — activate() wipes old entries.
//   • Fixes:
//     - "Lines" breadcrumb now correctly returns to the lines grid. Was
//       broken since v4.91: crumbToLines reset activeLine but not S.tab,
//       which goToLine had set to 'all'. So clicking "Lines" dumped users
//       into the flat catalog list instead of the lines grid (giving the
//       "disappears, not functional" symptom).
//     - Kids Core admin: Faction is now a dropdown using the canonical
//       FACTIONS list, not free text. Prevents typos that would split
//       the Faction filter into unmergeable buckets.
//
// v4.92 changelog:
//   • Stacked-thumbnail visual on list rows for figures with multiple
//     copies. Pure CSS via ::before/::after — no extra DOM, no extra
//     image fetches. ::before peeks at copies≥2; ::after revealed at
//     copies≥3. patchFigRow preserves the .has-stack/.has-stack-3plus
//     classes when re-applying status on quick-tap.
//
// v4.91 changelog:
//   • CACHE bumped to v4.91 — activate() wipes old entries. Required because
//     HTML adds .new-count-badge / .has-new CSS rules and crumb-link nav.
//   • Bug fixes:
//     - cycle-status dot from 'ordered' now jumps directly to 'owned' so the
//       ordered→owned migration of orderedFrom/orderedPaid actually fires
//       (previous cycle path went ordered→for-sale, never owned)
//     - accessory picker: tap to remove now refreshes the picker sheet
//       immediately (previously only the underlying detail was refreshed)
//     - location datalist now refreshes when locations change (so a value
//       typed in copy #1 appears as a suggestion in copy #2)
//     - breadcrumb "Lines" and the line-name crumb now use explicit nav
//       handlers instead of history.back(), and the line crumb is now
//       clickable even when no subline is active
//     - tab nav (Lines/Collection/All) no longer carries scroll position
//       from the previous tab onto the new tab
//   • Feature: NEW figure count badges on Lines and Sublines screens so
//     you can see at a glance which sections have figures added since the
//     last sync.
//
// v4.90 changelog:
//   • setStatus now auto-populates copies[0] for owned/for-sale, matching
//     the behavior of batchSetStatus and batchAddCopy. Previously the
//     detail-screen renderer was defensively creating copy #1 for display
//     only — operations that touched cp.copies[0] directly (accessory
//     picker, location input) would silently no-op on newly-owned figures
//     until the user had typed into Condition/Paid/Notes/Variant.
//   • No new CSS or UI — data-layer only. Cache bump is a soft
//     formality since there's no HTML API change, but keeps clients
//     on matching versions.
//
// v4.89 changelog:
//   • CACHE bumped to v4.89 — activate() wipes old entries. Required for
//     the responsive tablet/desktop layout: new CSS media queries at 768px,
//     1024px, and 1440px that widen the figure grid to 3/4/5 columns and
//     cap content width. Pure CSS change; no JS behavior changes.
//
// v4.88 changelog:
//   • CACHE bumped to v4.88 — activate() wipes old entries so users get a
//     clean slate. Required because HTML ships the inline copy-count pill
//     and its accompanying CSS.
//
// v4.87 changelog:
//   • CACHE bumped to v4.87 — activate() wipes the old v4.74 bucket so users
//     stuck on the previous SW get a clean slate. This also forces re-fetch
//     of motu-vault.html, which is required since the HTML ships the new
//     accessories/location UI and bug fixes (ordered→owned migration on
//     the quick-tap dot, duplicate pinning in the list).
//   • No behavior changes to the fetch/install/activate logic itself.
//
// v4.70 changelog:
//   • Cache name bumped — activate() wipes old v4.69 entries so users stuck
//     on the broken build get a clean slate.
//   • Install uses fetch({cache:'reload'}) so the shell isn't seeded from
//     the browser's HTTP cache.
//   • figures.json is now cached under its pathname (query stripped) so the
//     offline fallback actually matches and the cache stops growing one
//     entry per `?t=<timestamp>` fetch.
//   • Stale-while-revalidate HTML path now clones the response TWICE up
//     front. Previously the code called `clone.clone()` after
//     `cache.put(clone)` had already consumed the body — which threw
//     "Response body is already used" and silently killed the
//     UPDATE_AVAILABLE postMessage. Fixing it is what lets deployed
//     updates actually propagate to users.

const SHARE_INBOX = 'motu-share-inbox';
const CACHE = 'motu-vault-v9.01';   // cache PREFIX stays motu-vault (internal identifier; see v7.26 note)
// v6.84: figure images + sounds live in their OWN cache, deliberately NOT
// version-stamped. Previously they shared the versioned shell CACHE, so the
// activate-handler cleanup (which deletes every cache != CACHE) wiped every
// downloaded image on EVERY version bump — they then silently re-downloaded
// from GitHub one-by-one as figures were re-viewed. Images are immutable
// (content-addressed by slug on raw.githubusercontent.com), so they never
// need eviction on app updates. Keeping them here makes them survive bumps.
const IMG_CACHE = 'motu-vault-images';

// v7.86: network-first WITH A DEADLINE. Both the navigation handler and the
// catch-all asset handler used to be a bare fetch().catch(cache), so the
// cache was only ever reached after the network FAILED outright. On a weak
// connection that meant the whole shell — html + ~15 JS modules + css —
// each sat waiting on its own round-trip before anything rendered, which is
// the "long delay opening the app, like it's doing something on the
// internet" the owner reported. It was: it was doing ~15 of them, serially
// blocked on the slowest.
//
// Now the network races a deadline. Fast network → fresh bytes, cache
// updated, unchanged behaviour. Slow network with a cached copy → serve the
// cache at NET_TIMEOUT and let the fetch finish in the background so the
// cache is fresh for next launch (the v6.16 "updates arrive without a CACHE
// bump" intent is preserved, just one launch later on a bad connection).
// Slow network with NO cached copy → keep waiting, since there is nothing
// else to serve.
const NET_TIMEOUT = 2500;

// v8.34: every download the worker makes on a page's behalf has to END. Chrome
// won't let a waiting version take over while the active one still has a fetch
// open (its events stay pending), so one stalled image download made the update
// banner a no-op and kept users on the old version across restarts. fetchT
// aborts after `ms`. The timer is left to run: aborting a finished response
// does nothing, and it also covers a body that stalls after the headers arrive.
// v8.84: and all of them at once when the banner is tapped (LEAVE, below). The
// banner used to cancel the page's own loads instead, but that never reached
// these: a restart waited for the slowest picture, 15 s on a bad connection.
const _open = new Set();   // the downloads still allowed to run
let _leaving = false;      // the banner was tapped: start no more
const IMG_LIMIT = 15000;   // a figure image is tens of KB; 15 s without it is a dead connection
function fetchT(input, init = {}, ms = 30000) {
  const ac = new AbortController();
  if (_leaving) ac.abort();
  _open.add(ac);
  setTimeout(() => { ac.abort(); _open.delete(ac); }, ms);
  const own = input instanceof Request ? input.signal : null;
  if (own) { if (own.aborted) ac.abort(); else own.addEventListener('abort', () => ac.abort(), { once: true }); }
  return fetch(input, { ...init, signal: ac.signal });
}
function networkFirstWithDeadline(e, cacheName) {
  const req = e.request;
  // v7.87: 'no-cache' (revalidate, allow a cheap 304) instead of 'reload'
  // (always re-transfer the full body). Same freshness, far less data.
  // v8.26 (review #40): a navigation is stored once, without its query
  // string (?m=1, ?action=…) — it used to be one cache entry per variant.
  const putKey = req.mode === 'navigate' ? (u => u.origin + u.pathname)(new URL(req.url)) : req;
  const net = fetchT(req, { cache: 'no-cache' }).then(res => {
    if (res.ok && req.method === 'GET') {
      const clone = res.clone();
      caches.open(cacheName).then(c => c.put(putKey, clone)).catch(() => {});
    }
    return res;
  });
  // v7.87: ignoreSearch so ?action=/?m= navigations match the cached shell
  // offline instead of missing on the query string.
  const lookup = () => caches.match(req, { ignoreSearch: req.mode === 'navigate' });
  return lookup().then(cached => {
    if (!cached) return net.catch(() => lookup());
    return new Promise(resolve => {
      let settled = false;
      const done = v => { if (!settled) { settled = true; resolve(v); } };
      const timer = setTimeout(() => { e.waitUntil(net.catch(() => {})); done(cached); }, NET_TIMEOUT);
      net.then(res => { clearTimeout(timer); done(res); })
         .catch(() => { clearTimeout(timer); done(cached); });
    });
  });
}


// ─── Image freshness (v6.98) ──────────────────────────────────────────
// Images are cached cache-first in the unversioned IMG_CACHE so they survive
// app updates (above). But slugs are name-based, not content-hashed, so a
// CORRECTED re-upload (same slug, new bytes) would never reach a user who
// already cached the old image. Fix: time-bucketed revalidation. When a cached
// image is served, we kick off a BACKGROUND refresh if its entry is older than
// IMG_MAX_AGE. The cached image is always served instantly — revalidation never
// blocks the response and fails safe (a failed/again-stale refresh just keeps
// the existing entry). Image responses are opaque (the <img> request is
// no-cors), so we can't read their headers; instead we track each image's last
// fetch time in a tiny SW-owned IndexedDB store. We deliberately use a SEPARATE
// database from the window's idb-store ('motu-vault') so the two never collide
// on version upgrades.
const IMG_TS_DB = 'motu-vault-img';
const IMG_TS_STORE = 'ts';
const IMG_MAX_AGE = 7 * 24 * 60 * 60 * 1000;   // 7 days

let _imgTsDbPromise = null;
function _imgTsDb() {
  if (_imgTsDbPromise) return _imgTsDbPromise;
  _imgTsDbPromise = new Promise(resolve => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    let req;
    try { req = indexedDB.open(IMG_TS_DB, 1); } catch { resolve(null); return; }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IMG_TS_STORE)) db.createObjectStore(IMG_TS_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  return _imgTsDbPromise;
}
// Resolves to the last-fetch timestamp (ms), 0 if untracked, or -1 if IndexedDB
// is unavailable (so the caller can skip revalidation rather than hammer it).
function _imgTsGet(url) {
  return _imgTsDb().then(db => {
    if (!db) return -1;
    return new Promise(res => {
      let tx; try { tx = db.transaction(IMG_TS_STORE, 'readonly'); } catch { res(0); return; }
      const r = tx.objectStore(IMG_TS_STORE).get(url);
      r.onsuccess = () => res(r.result || 0);
      r.onerror = () => res(0);
    });
  });
}
function _imgTsSet(url) {
  return _imgTsDb().then(db => {
    if (!db) return;
    try { db.transaction(IMG_TS_STORE, 'readwrite').objectStore(IMG_TS_STORE).put(Date.now(), url); } catch {}
  });
}
// Re-fetch with CORS so we can read the real status (the cached <img> request
// is no-cors/opaque, status hidden). raw.githubusercontent.com sends ACAO — the
// app fetches figures.json from it the same way — so this succeeds; if it ever
// didn't, the fetch rejects and we keep the existing cached image. Only a real
// 200 replaces the cache entry, so a transient 404/error can't clobber a good
// image. cache:'no-cache' forces a fresh conditional fetch past the HTTP cache.
function _revalidateImage(request) {
  return fetchT(request.url, { mode: 'cors', cache: 'no-cache' }, IMG_LIMIT).then(res => {
    if (!res || res.status !== 200) return;
    return caches.open(IMG_CACHE).then(c => c.put(request, res)).then(() => _imgTsSet(request.url));
  }).catch(() => {});
}

const SHELL = [
  'motu-vault.html',
  'index.html',            // v7.29: root forwarder (motucollector.app/ → app)
  'desktop.html',          // v8.99: the table view opens offline too
  'js/desktop.js',
  'family.html',           // v9.01: the family link, for stores with no signal
  'js/family.js',
  'js/wantcards.js',
  'js/route.js',           // v7.30: desktop router (external — page CSP blocks inline scripts)
  'manifest.json',
  'images/masters_logo.png',   // v7.87 BUG-07: was 'masters_logo.png'; the file has always lived in images/, so this SHELL entry 404'd on every install and the error was swallowed — the logo was missing offline until first viewed online.
  // v7.87 PERF-01: main-theme.mp3 (3.8 MB) REMOVED from the versioned shell.
  // It was fetched with cache:'reload' on every install and dropped with the
  // old cache on activate, so each active user re-downloaded it on all 45+
  // sw.js releases since July — roughly 170 MB of mobile data for a track
  // that plays in one sheet. It now loads on demand and lands in the
  // unversioned media cache by the SAME-ORIGIN branch added below. NOTE the
  // existing .mp3 branch is gated on raw.githubusercontent.com, and
  // ui-sheets.js sets a RELATIVE src ('main-theme.mp3'), so that branch
  // never sees it — without the same-origin route it would land straight
  // back in the versioned CACHE and be re-downloaded every release anyway.
  // Do NOT put it back in SHELL.
  'vault.css',
  'js/app.js',
  'js/state.js',
  'js/idb-store.js',
  'js/photos.js',
  'js/data.js',
  'js/render.js',
  'js/handlers.js',
  'js/ui-sheets.js',
  'js/eggs.js',
  'js/tutorial.js',
  'js/pricing.js',
  // v7.89: 'js/identify.js' removed — Identify by Photo is gone.
  'js/stats.js',
  'js/share.js',
  'js/family-link.js',
  'js/delegate.js',
  'js/delegate-handlers.js',
];

// v8.26 (review #1): install is all-or-nothing. It used to swallow every
// failed fetch and then skipWaiting(), and activate deleted the old cache —
// one dropped request left a shell cache missing a module, the complete old
// one gone, and an app that could not start offline. Now every SHELL file is
// fetched first; only if ALL arrive are they written, and a failure rejects
// the install so the browser keeps the working version and retries later.
// No skipWaiting: the new version waits until the user taps the update
// banner (the app sends SKIP_WAITING) or every app window has closed, so a
// running page never gets modules from two versions.
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    // {cache:'reload'} bypasses the HTTP cache so the shell is seeded from the network.
    const responses = await Promise.all(SHELL.map(async url => {
      const res = await fetch(url, { cache: 'reload' });
      if (!res.ok) throw new Error(`install: ${url} → ${res.status}`);
      return [url, res];
    }));
    const c = await caches.open(CACHE);
    await Promise.all(responses.map(([url, res]) => c.put(url, res)));
  })());
});

self.addEventListener('message', e => {
  // v8.84: this version is about to be replaced. End every download, and take on
  // no new ones, so nothing holds the next version up. The page reloads into it
  // and asks again. If it never takes over, this one goes back to work.
  if (e.data && e.data.type === 'LEAVE') {
    _leaving = true;
    for (const ac of _open) ac.abort();
    _open.clear();
    setTimeout(() => { _leaving = false; }, 20000);
  }
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();   // v8.26: the update banner was tapped
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    // v7.94: an older versioned shell cache means this activation is an
    // UPGRADE, not a first install — only then is "update ready" true.
    const isUpgrade = keys.some(k => k !== CACHE && k !== IMG_CACHE && k.startsWith('motu-vault-v'));
    // v6.84: keep BOTH the current shell cache and the unversioned image
    // cache. Only stale versioned shell caches are evicted now, so figure
    // images persist across app updates instead of being wiped each bump.
    await Promise.all(keys.filter(k => k !== CACHE && k !== IMG_CACHE && k !== SHARE_INBOX).map(k => caches.delete(k)));
    // v8.48 (review): the About-sheet theme track was removed in v8.41, but its
    // 3.8 MB copy stayed in the unversioned image cache, which is never
    // cleared. Drop it (a no-op once gone).
    await caches.open(IMG_CACHE).then(c => c.delete(new URL('main-theme.mp3', self.registration.scope).href)).catch(() => {});
    await self.clients.claim();
    // v7.94 (audit BUG-05): tell open windows a new version is live. The app
    // has listened for this and had a banner since long before, but nothing
    // ever SENT it, so the banner could never appear. Mirrors musclemen.app.
    if (isUpgrade) {
      const wins = await self.clients.matchAll({ type: 'window' });
      for (const w of wins) w.postMessage({ type: 'UPDATE_AVAILABLE', version: CACHE.replace('motu-vault-', '') });
    }
  })());
});

// v8.26 (review #1): the shell is served CACHE-FIRST from the one versioned
// cache the install filled completely. It used to be network-first per file
// with a 2.5 s deadline, so one slow launch could load render.js fresh and
// data.js stale — modules from two versions in one page — and every
// network answer was written back into the cache file by file. Updates now
// arrive as a new service worker (every release changes CACHE), installed in
// full, then activated from the update banner.
const SHELL_PATHS = new Set(SHELL.map(u => new URL(u, self.location).pathname));
const SCOPE_PATH = new URL('./', self.location).pathname;
function shellKey(url) {
  if (url.origin !== self.location.origin) return null;
  const p = url.pathname === SCOPE_PATH ? SCOPE_PATH + 'index.html' : url.pathname;
  return SHELL_PATHS.has(p) ? new URL(p, self.location).href : null;
}

// v8.26 (review #39): audio elements ask for byte ranges, and a 206 can't be
// put in a cache — the theme track was re-downloaded on every play. Fetch
// and cache the whole file once; answer range requests from it.
async function _rangeFrom(req, res) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (!m) return res;
  const buf = await res.arrayBuffer();
  const size = buf.byteLength;
  let start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
  let end = (m[1] !== '' && m[2] !== '') ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(buf.slice(start, end + 1), { status: 206, headers: {
    'Content-Type': res.headers.get('content-type') || 'audio/mpeg',
    'Content-Range': `bytes ${start}-${end}/${size}`,
    'Content-Length': String(end - start + 1),
    'Accept-Ranges': 'bytes',
  } });
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);

  // v8.20: Web Share Target — a pack file shared to the app from the Android
  // share sheet. Park it for the page and bounce to the import action.
  if (e.request.method === 'POST' && url.origin === self.location.origin && url.searchParams.get('share-target') === 'pack') {
    e.respondWith((async () => {
      try {
        const fd = await e.request.formData();
        const f = fd.get('pack');
        if (f && typeof f !== 'string' && f.size > 0 && f.size <= 60 * 1024 * 1024) {
          const c = await caches.open(SHARE_INBOX);
          await c.put('/__shared-pack', new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream' } }));
        }
      } catch {}
      return Response.redirect('motu-vault.html?action=import-shared', 303);
    })());
    return;
  }

  // v6.28: pricing backend (configurable per-user). Pass through untouched
  // — pricing.js has its own application-level cache with stale-while-
  // revalidate, force-refresh, and TTL eviction. A second SW cache layer
  // here would hide stale data and confuse the refresh button. Identified
  // by URL path so we don't need to know which host the user configured.
  if (/\/pricing\/[^/]+$/.test(url.pathname) || url.pathname.endsWith('/health') || (url.origin !== self.location.origin && url.pathname.startsWith('/family/'))) {
    return;
  }

  // figures.json — network first, fall back to cache.
  // The app cache-busts this URL with ?t=<timestamp>. Matching the raw
  // request means every new fetch writes a new cache entry (slow bloat)
  // and `caches.match` never finds a previous entry when offline (broken
  // fallback). Normalize to the bare URL so there's one entry, and
  // `match` actually works when the network is down.
  // v7.85: af411-paths.json gets the same network-first + normalized-key
  // treatment as figures.json — the app cache-busts it with ?t=, and it must
  // still resolve from cache offline so the AF411 button keeps working.
  // v8.19 (audit B2): loadouts.json joins this branch. It is fetched as
  // loadouts.json?t=<now>, and the generic handler below stored every one of
  // those under its own URL — one more cached copy per sync until the next
  // release cleared the cache. Here it is cached once, by path.
  if (url.pathname.endsWith('figures.json') || url.pathname.endsWith('af411-paths.json') || url.pathname.endsWith('/loadouts.json')) {
    const cacheKey = url.origin + url.pathname;
    e.respondWith(
      fetchT(e.request)
        .then(res => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE).then(c => c.put(cacheKey, clone));
          }
          return res;
        })
        .catch(() => caches.match(cacheKey))
    );
    return;
  }

  // v7.87 PERF-01: same-origin media (the About-sheet theme track and the
  // egg sounds) — cache-first into the UNVERSIONED media cache so it
  // survives activate(), which deletes every cache except CACHE and
  // IMG_CACHE. Must sit ABOVE the catch-all network-first branch.
  if (url.origin === location.origin && /\.(mp3|ogg|m4a)$/.test(url.pathname)) {
    const key = url.origin + url.pathname;   // v8.26 (#39): one entry, whole file
    e.respondWith((async () => {
      let res = await caches.match(key);
      if (!res) {
        const full = await fetchT(key, {}, 120000);       // no Range header → 200 with the whole file
        if (!full.ok) return full;
        const clone = full.clone();
        e.waitUntil(caches.open(IMG_CACHE).then(c => c.put(key, clone)).catch(() => {}));
        res = full;
      }
      return e.request.headers.has('range') ? _rangeFrom(e.request, res) : res;
    })());
    return;
  }

  // Figure images & sounds — cache first, network fallback. Stored in the
  // unversioned IMG_CACHE so they survive app version bumps (v6.84). v6.98: a
  // cached image is served instantly, then revalidated in the background if its
  // entry is older than IMG_MAX_AGE (so corrected re-uploads eventually reach
  // everyone) — see the image-freshness helpers above.
  if (url.hostname === 'raw.githubusercontent.com' && (url.pathname.endsWith('.jpg') || url.pathname.endsWith('.png') || url.pathname.endsWith('.webp') || url.pathname.endsWith('.mp3'))) {
    e.respondWith(
      caches.match(e.request).then(cached => {
        if (cached) {
          // Serve the cache now; check freshness + refresh off the response path.
          e.waitUntil(_imgTsGet(e.request.url).then(ts => {
            if (ts >= 0 && Date.now() - ts > IMG_MAX_AGE) return _revalidateImage(e.request);
          }));
          return cached;
        }
        // v7.86 CRITICAL FIX. v7.09 added `if (res.ok)` here to stop 404s
        // being cached forever. Correct intent, but it silently disabled
        // image caching ENTIRELY: images live on raw.githubusercontent.com
        // and <img> has no crossorigin attribute, so these are no-cors
        // requests whose responses are OPAQUE — status 0, ok === false,
        // body unreadable. Every figure image therefore failed that gate
        // and was never written to IMG_CACHE. Only images cached BEFORE
        // v7.09 survived, which is why a poor connection showed some
        // figures and not others. Owner-reported v7.85.
        //
        // Re-issuing as an explicit CORS request is what makes this
        // fixable rather than a trade-off: raw.githubusercontent.com sends
        // `access-control-allow-origin: *` on BOTH 200 and 404, so a cors
        // fetch gives us a real, readable status — caching works again AND
        // v7.09's 404 protection is kept. An opaque response could never
        // give us both. If the cors attempt fails (headers withdrawn, odd
        // proxy), fall back to the plain request and serve it WITHOUT
        // caching, which is exactly the v7.09-era behaviour.
        const corsReq = new Request(e.request.url, { mode: 'cors', credentials: 'omit' });
        return fetchT(corsReq, {}, IMG_LIMIT).then(res => {
          if (res.ok) {
            const clone = res.clone();
            e.waitUntil(caches.open(IMG_CACHE).then(c => c.put(e.request, clone)).then(() => _imgTsSet(e.request.url)));
          }
          return res;
        }).catch(err => {
          if (err && err.name === 'AbortError') throw err;   // v8.34: timed out — don't wait all over again
          return fetchT(e.request, {}, IMG_LIMIT);
        });
      })
    );
    return;
  }

  // HTML & app shell — network-first with cache fallback
  // Always try the network so users get the current version immediately on
  // each load. The stale-while-revalidate strategy was causing update lag:
  // users saw the old cached HTML on first load after a deploy, requiring a
  // second reload to get the new version even when the new SW had activated.
  // Network-first means a brief extra round-trip on each navigation, but for
  // a PWA installed on-device this is negligible, and the cache still
  // provides full offline support when the network is unavailable.
  // v8.26 (review #1): app shell — cache-first from the complete versioned
  // cache (navigations match without their query string, #40).
  const sk = e.request.method === 'GET' ? shellKey(url) : null;
  if (sk) {
    e.respondWith(caches.open(CACHE).then(c => c.match(sk)).then(hit => hit || fetchT(e.request)));
    return;
  }

  if (e.request.mode === 'navigate' || url.pathname.endsWith('.html')) {
    e.respondWith(networkFirstWithDeadline(e, CACHE));
    return;
  }

  // Everything else (JS modules, CSS, fonts, etc.) — network first.
  // v6.16: switched from cache-first to network-first so app code updates
  // reach users on the next page load without requiring a CACHE bump and
  // SW reinstall. Cache is still populated and used as the offline fallback.
  // Trade-off: one network round-trip per asset when online; for a small
  // app this is invisible, and it eliminates the "bump CACHE every patch"
  // tax that was making iteration painful.
  e.respondWith(networkFirstWithDeadline(e, CACHE));
});
