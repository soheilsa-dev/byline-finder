# Byline Finder for Zotero

A Zotero 8–11 plugin that fills in the **author** and **publication date** Zotero leaves blank when you save a webpage, and works out what an unidentified PDF is and who published it. It reads the saved snapshot, the live page, the site's own public data and the Internet Archive. Every value shows where it came from and can be undone.

[![Zotero Chinese · Listed](https://zotero-chinese.com/badges/listed.svg)](https://zotero-chinese.com/plugins/)

[Download v2.0.2](https://github.com/soheilsa-dev/byline-finder/releases/latest) · [How it works](docs/HOW-IT-WORKS.md) · [Privacy & security](docs/PRIVACY.md) · [Benchmark](docs/BENCHMARK-V2.md) · [Test report](docs/TEST-REPORT.md) · [Changelog](CHANGELOG.md) · [Website](https://soheilsa-dev.github.io/byline-finder/)

![An NHS news page that now returns "Gone": Byline Finder found the author and date in its 2017 archived copy](docs/images/webpage-archived.png)

The screenshots show a test library of public webpages and government reports. They contain no personal data.

## Features

- **Fills the gaps automatically.** Save a page with the Zotero Connector as usual. A few seconds later, the empty Author, Date, Website Title and Language fields are filled in. You don't need to click anything.
- **Finds the real author.** It reads bylines, "Written by" lines, structured data (JSON-LD, `citation_*`, Dublin Core) and GOV.UK "From:" lines. Reviewers, editors, "Published by", contacts and names from related articles are never saved as authors. When a page credits no person, the publishing organisation becomes the corporate author.
- **Finds the original publication date.** "First published" wins over "Last updated". Review, effective, copyright and access dates are never used. The precision the page gives is kept: "March 2021" stays `2021-03`.
- **Recovers deleted or changed pages.** If the page no longer shows the details, it checks Internet Archive copies of the exact URL. A copy with a different title (a reused URL) is ignored. An archive capture date is never used as the publication date.
- **Identifies PDFs online.** If Zotero's own recognizer can't identify a PDF, Byline Finder reads its first pages, finds the matching record in Crossref, DataCite or OpenAlex, and shows who published it, when, and the link. A title match alone is never accepted.
- **Turns PDFs into citations.** It creates **one** parent item of the right type (report, article, book, thesis…). That parent gets the author, date, issuing body, report number and ISBN. Scanned PDFs are read with local OCR.
- **Shows its evidence.** The item pane's **Byline Finder** section lists each value, its source and the text it came from, and links to any archived copy used.
- **Deep Webpage Recovery.** For items you already have: checks every source and tells you where they disagree with the item, without changing it.
- **Explains itself.** *Save Report…* exports what was read, what was rejected and why.
- **Never overwrites your work.** It writes only fields that are still empty. Undo restores them, keeping any edits you made since.
- **Works for mobile saves.** Items saved on iPhone, iPad, Android or zotero.org are filled in when they sync to your desktop Zotero.

## Screenshots

**PDF report → one typed parent item.** Zotero couldn't recognise this GOV.UK report. Byline Finder created a Report with the issuing organisation, date and report number. It ignored the "Karen Watts" document property (not found in the text) and the file timestamps.

![PDF report turned into a Report item with author, date and report number](docs/images/pdf-report.png)

**GOV.UK page.** Byline Finder used the original publication date (`first-published-at`), not the "last updated" date. The organisation is saved as a single corporate author.

![GOV.UK guidance page with organisation author and original publication date](docs/images/govuk-page.png)

## Install

1. Download `byline-finder-2.0.2.xpi` from [Releases](https://github.com/soheilsa-dev/byline-finder/releases/latest).
2. In Zotero, open **Tools → Plugins → gear menu → Install Plugin From File…**
3. Choose the downloaded XPI. Restart Zotero if asked.
4. Right-click any item. You should see a **Byline Finder** menu.

On macOS with Safari, Control-click the download link and choose *Download Linked File*, so Safari keeps it as `.xpi`.

**Supported:** Zotero 8 to 11 (manifest: 7.999–11.*) on Windows, macOS and Linux (one XPI). **Runtime tested:** Zotero 11.0 and 10.0.11 on Windows 11. macOS and Linux were checked at code level only.

## Using it

- New items are processed automatically. Older items: select one and click the Byline Finder icon on the right (this starts a lookup online), or select several, right-click → **Byline Finder → Find Missing Author and Date**.
- **Undo Byline Finder Changes** (right-click menu or the item-pane button) puts the empty fields back. A parent item created from a PDF goes to the Bin, and the PDF returns to its collections.
- **Deep Webpage Recovery** checks every source for the selected items.
- **Save Report…** exports the evidence for the selected items.

Settings are in **Zotero Settings → Byline Finder**. Everything is on by default.

## Privacy and security

- **Your data stays with you.** Byline Finder runs only inside Zotero desktop. It has no server, account, analytics or telemetry. It never uploads your library, notes, annotations, PDFs or files.
- **Only public lookups.** It sends a saved webpage's public URL to that website and to the Internet Archive, and a DOI, or an unidentified PDF's title with up to two author surnames, to Crossref, DataCite or OpenAlex. No cookies are sent. You can switch each one off.
- **Private links are never looked up.** It makes no outside request for intranet or local addresses, library proxy and login links, learning platforms, cloud documents (Google Drive, OneDrive, Dropbox, SharePoint), chats with AI assistants, sites you list in the settings, or links containing tokens, signatures or session IDs.
- **Local processing.** PDF reading and OCR happen on your computer. Webpages are parsed without running their scripts. No AI or cloud service is used.
- **Safe changes.** It fills only empty fields, never overwrites your edits, never deletes data, and every change can be undone. What it changed and why is kept in a local file that is not synced.
- **Verifiable download.** Each release lists the XPI's SHA-256 checksum, and the build is reproducible. The source is open (MIT).

Full details, including every network request, what is stored and how to turn each part off, are in [Privacy and security](docs/PRIVACY.md). To report a vulnerability privately, see [SECURITY.md](SECURITY.md).

## Data and limitations

- Fields Zotero's translator already filled are never changed, even if they are wrong (for example a GOV.UK "last updated" date). Fix those by hand.
- Only items added in the last 14 days are processed automatically. Imports of more than 50 items at once are skipped; run those manually.
- OCR on macOS and Linux needs `pdftoppm` (poppler) and `tesseract`. Windows 10/11 uses its built-in OCR.
- Provenance (`<Zotero data directory>/byline-finder/state.json`) is not synced between computers.
- Everything runs in Zotero desktop. Nothing runs on the phone.

## Development

There are no runtime dependencies. Building needs only Node 18+:

```sh
node scripts/build.mjs        # build/byline-finder-<version>.xpi + .sha256 (reproducible)
npm install && node --test test/
```

End-to-end tests (`test/e2e.mjs`) and the benchmark against stock Zotero and MyBib (`bench/`) drive a real Zotero in a separate test profile on port 23120. `scripts/screenshot.mjs` makes the README screenshots from that profile. Details are in the [test report](docs/TEST-REPORT.md).

Independent community plugin; not an official Zotero product. [MIT License](LICENSE).
