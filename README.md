# Byline Finder for Zotero

Save a webpage or drop in a PDF as usual. Byline Finder fills in the **author** and **publication date** that Zotero left blank, plus the site name and language, and shows where each value came from.

- Plugin ID: `byline-finder@zotero-plugins` · Version 0.1.0 · Zotero 8 to 10 (tested on 10.0.8)
- **Download:** [byline-finder-0.1.0.xpi](https://github.com/SoheilSaadatisdf/byline-finder/releases/download/v0.1.0/byline-finder-0.1.0.xpi) from [Releases](https://github.com/SoheilSaadatisdf/byline-finder/releases/latest), one file for Windows, macOS and Linux. SHA-256 `fa577b35869bd20d95500fb6f97ee3ec2ce361216959e442c4a5e0b29c57b0a4` (also in `build/byline-finder-0.1.0.xpi.sha256`). This is the exact file the tests in the report ran on.
- How it works and which problems it fixes: [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md)
- Test results: [docs/TEST-REPORT.md](docs/TEST-REPORT.md)

## What it does

**Webpages** (saved with the official Zotero Connector, no extra clicks)

1. Waits a few seconds for the Connector's snapshot, then reads the **saved snapshot**: visible byline, header/footer, "Written by" statements, JSON-LD `author`/`datePublished`, `citation_*`, Dublin Core, `<time>` elements, "From:" organisation lines (GOV.UK) and dated labels.
2. If that is not enough, reads the **public page** itself.
3. If still not enough, looks up the **exact URL in the Internet Archive** (documented CDX API + raw `id_` captures, so archive toolbar dates are never read). Archived copies must have a matching title (reused URLs are ignored), and a date later than the capture or than the page's first known existence is rejected. A capture date alone never becomes the publication date; the item records "known to exist by …" instead.

Rules it follows: "Reviewed by", "Edited by", "Published by" and "Contact" are not authors; names in related articles, comments, navigation and listing cards are ignored; review, update, effective, copyright and access dates are not publication dates; the precision the page gives is kept ("March 2021" stays `2021-03`). Organisations are saved as one creator. When no individual is credited, the publishing organisation is used as corporate author (setting `corporateFallback`, on by default). If nothing defensible is found, Author stays empty and the reason is shown.

**Publish Date Finder:** it has no documented API, so its methods (meta tags, JSON-LD, `<time>`, text patterns) are implemented locally. *Byline Finder → Open Publish Date Finder* opens the site with the URL on the clipboard for a manual check.

**PDFs** (dragged in, saved from the browser, synced, or attached later)

- Lets Zotero's own recognizer run first. If it creates a parent, Byline Finder only fills that parent's empty fields.
- Otherwise reads the PDF locally: XMP, document properties, cover, title, imprint and opening pages. Creates **at most one** parent of the right type (report, journal article, book, thesis, conference paper, document) with author, date, title, issuing organisation, publisher, journal/volume/issue/pages, DOI, ISBN, report number, edition and language where stated. The original file, its collections, notes and annotations stay as they are.
- Guards against: DOIs from the bibliography (only a title-page/XMP DOI is used, and only if its Crossref title matches the document), computer usernames in the Author property (used only if the name appears in the text), file creation/modification timestamps (never used), and meeting dates on report covers.
- Image-only PDFs: local OCR of the first 3 pages. **Windows 10/11:** built-in Windows OCR, no install (tested). **macOS/Linux:** uses `pdftoppm` (poppler) + `tesseract` if installed (not tested on a device). Encrypted or unreadable PDFs are skipped with a visible reason.

**Safety**

- Writes only into fields that are still empty at the moment of writing; your edits always win. Repeated notifications, sync and restarts never add authors twice or create a second parent.
- External lookups only for public URLs: private, intranet, signed (`X-Amz-Signature`, `token=`, …), proxy/login and cloud-document links stay local. Network or archive outages never affect the save; the item is retried later.
- Only items added in the last 14 days are processed automatically, and imports of more than 50 items at once are skipped (run them manually).
- Fields Zotero's translator already filled are never overwritten, even if a better value exists (see the test report).

**Seeing and undoing**

- Item pane → **Byline Finder** section: each value, its source and the evidence text, an archived-copy link, reasons for any blank, plus **Undo changes** and **Run again**.
- Right-click items → **Byline Finder** → *Find Missing Author and Date* (for older items), *Undo Byline Finder Changes*, *Open Publish Date Finder*.
- Undo restores empty fields only where the value is still the one Byline Finder wrote; a parent it created is moved to the Trash and the PDF goes back to its collections.

## Where processing happens (mobile and web saves)

All processing runs **in Zotero desktop** where the plugin is installed. Items saved on iPhone, iPad, Android or zotero.org reach the desktop through Zotero sync and are processed automatically on the next sync (or when the desktop next opens). The corrected fields then sync back, so mobile users see them after their app's next sync. A PDF that has not been downloaded yet is fetched (when file sync is on) or processed once it arrives. Nothing runs on the phone itself.

## Install

**Windows and macOS**

1. Download `byline-finder-0.1.0.xpi`. On macOS with Safari, if it is unpacked or renamed to .zip, Control-click the link and choose *Download Linked File*, then rename it back to `.xpi`.
2. In Zotero choose **Tools → Plugins**.
3. Click the gear icon → **Install Plugin From File…** → choose the XPI. Restart Zotero if asked.
4. Check: right-click any item; you should see **Byline Finder**.

**Linux:** same steps. For OCR of scanned PDFs, install poppler and tesseract (for example `sudo apt install poppler-utils tesseract-ocr`).

**Settings** (Zotero Settings → Advanced → Config Editor, prefix `extensions.bylinefinder.`): `enabled`, `useLive`, `useWayback`, `readPDFs`, `ocr`, `corporateFallback`, `fillSiteName` (all `true` by default).

## Build from source

```
node scripts/build.mjs
```

Needs Node 18+ and no packages. Writes `build/byline-finder-<version>.xpi` and its `.sha256`. The zip uses fixed timestamps and sorted entries, so the same source always gives the same checksum.

## Tests

```
npm install
node --test test/
```

Fixture tests cover dates, names, webpage rules, Wayback rules and PDF rules (including real Zotero recognizer output from a GOV.UK report). End-to-end tests (`test/e2e.mjs`) and the benchmark (`bench/`) drive a real Zotero in a separate test profile on port 23120 via `test/bridge/`, a test-only plugin that must never be installed in a real profile. Details in [docs/TEST-REPORT.md](docs/TEST-REPORT.md).

## Privacy

Public URLs are sent to the site itself, the Internet Archive (archive.org) and, for verified PDF DOIs, Crossref. Provenance is stored locally in `<Zotero data directory>/byline-finder/state.json` and is not synced. OCR runs on your computer.

## Licence

MIT
