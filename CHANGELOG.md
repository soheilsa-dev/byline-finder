# Changelog

## 2.0.2 — 27 December 2026

- **AI chats are no longer looked up.** Pages from ChatGPT, Claude, Gemini, Copilot and similar assistants are skipped, also in the Internet Archive ([#1](https://github.com/soheilsa-dev/byline-finder/issues/1)).
- **New setting: Sites to skip.** List sites, or parts of a site, that should never be looked up.
- The item pane no longer shows old archive notes for a skipped address.

## 2.0.1 — 27 December 2026

- **Installs and runs on Zotero 11.** Version 2.0.0 was refused by Zotero 11, because it was marked for Zotero 10 at most.
- **New side icon.** It is there for every item the plugin can look up. One click finds the author and date of an item that was not checked yet, and the icon moves while it is looking.
- Works in every Zotero 11 window and library tab.
- Fixed: no report was saved when the live page was gone.
- Fixed: with "Use an organisation as author when no person is named" switched off, a named organisation could still be used.
- Fixed: the item pane did not always refresh after a lookup.

## 2.0.0 — 25 December 2026

- **PDFs are identified online.** Reads the PDF, finds its record in Crossref, DataCite or OpenAlex, and shows who published it, when, and the link in the item pane. New setting to turn the title search off.
- **New webpage reader.** Collects all evidence first, then decides each field separately. 57% fewer errors in author, date, website title and title on 296 unseen pages ([benchmark](docs/BENCHMARK-V2.md)).
- Dates and names in many more languages, including the Persian calendar.
- Uses a site's own public data (WordPress, oEmbed, feeds).
- **Deep Webpage Recovery** for items you already have. It replaces *Open Publish Date Finder*.
- **Save Report…** exports why each value was used or rejected.
- Settings page in Zotero Settings.
- Up to four items are processed at once. A busy server no longer holds up the queue.
- Sends no cookies, and checks every redirect before following it.
- A PDF attached to a webpage item is used only if it is the same work.
- An item is created from a PDF only when its title is clear or a public record confirms it.
- Changes made by earlier versions can still be undone.

## 0.1.2 — 2026-11-28

- The project moved to https://github.com/soheilsa-dev/byline-finder. The update address and every link now use the new name. Older versions are redirected and update to this one automatically.
- Added a privacy and security page, SECURITY.md, and a sitemap for search engines.

## 0.1.1 — 2026-11-28

- Fixed: the **Byline Finder** section in the item pane showed only its title. The header's Fluent string was a plain value, which replaced the section's contents. It is now a `.label`, and a unit test guards against the same mistake.
- The item pane now uses Zotero's field names ("Date", "Report Number"). A parent item created from a PDF shows as "Parent item: created from this PDF" instead of an internal key.
- README rewritten with screenshots. Added `scripts/screenshot.mjs`.

## 0.1.0 — 2026-11-27

- First release: automatic author and date finding for webpages (snapshot, live page, Wayback Machine), PDF parent creation with OCR, provenance in the item pane, undo, and manual runs on older items.
