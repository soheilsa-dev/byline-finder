# Byline Finder for Zotero

A Zotero 7–10 plugin that fills in the **author** and **publication date** Zotero leaves blank when you save a webpage, and builds a proper citation from PDFs. It reads the saved snapshot, then the live page, then the Internet Archive. Every value shows where it came from and can be undone.

[Download v0.1.1](https://github.com/SoheilSaadatisdf/byline-finder/releases/latest) · [How it works](docs/HOW-IT-WORKS.md) · [Test report](docs/TEST-REPORT.md) · [Changelog](CHANGELOG.md) · [Website](https://soheilsaadatisdf.github.io/byline-finder/)

![An NHS news page that now returns "Gone": Byline Finder found the author and date in its 2017 archived copy](docs/images/webpage-archived.png)

The screenshots show a test library of public webpages and government reports. They contain no personal data.

## Features

- **Fills the gaps automatically.** Save a page with the Zotero Connector as usual. A few seconds later, the empty Author, Date, Website Title and Language fields are filled in. You don't need to click anything.
- **Finds the real author.** It reads bylines, "Written by" lines, structured data (JSON-LD, `citation_*`, Dublin Core) and GOV.UK "From:" lines. Reviewers, editors, "Published by", contacts and names from related articles are never saved as authors. When a page credits no person, the publishing organisation becomes the corporate author.
- **Finds the original publication date.** "First published" wins over "Last updated". Review, effective, copyright and access dates are never used. The precision the page gives is kept: "March 2021" stays `2021-03`.
- **Recovers deleted or changed pages.** If the page no longer shows the details, it checks Internet Archive copies of the exact URL. A copy with a different title (a reused URL) is ignored. An archive capture date is never used as the publication date.
- **Turns PDFs into citations.** If Zotero's own recognizer can't identify a PDF, Byline Finder reads the cover and imprint pages and creates **one** parent item of the right type (report, article, book, thesis…). That parent gets the author, date, issuing body, report number and ISBN. Scanned PDFs are read with local OCR.
- **Shows its evidence.** The item pane's **Byline Finder** section lists each value, its source and the text it came from, and links to any archived copy used.
- **Never overwrites your work.** It writes only fields that are still empty. Undo restores them, keeping any edits you made since.
- **Works for mobile saves.** Items saved on iPhone, iPad, Android or zotero.org are filled in when they sync to your desktop Zotero.

## Screenshots

**PDF report → one typed parent item.** Zotero couldn't recognise this GOV.UK report. Byline Finder created a Report with the issuing organisation, date and report number. It ignored the "Karen Watts" document property (not found in the text) and the file timestamps.

![PDF report turned into a Report item with author, date and report number](docs/images/pdf-report.png)

**GOV.UK page.** Byline Finder used the original publication date (`first-published-at`), not the "last updated" date. The organisation is saved as a single corporate author.

![GOV.UK guidance page with organisation author and original publication date](docs/images/govuk-page.png)

## Install

1. Download `byline-finder-0.1.1.xpi` from [Releases](https://github.com/SoheilSaadatisdf/byline-finder/releases/latest).
2. In Zotero, open **Tools → Plugins → gear menu → Install Plugin From File…**
3. Choose the downloaded XPI. Restart Zotero if asked.
4. Right-click any item. You should see a **Byline Finder** menu.

On macOS with Safari, Control-click the download link and choose *Download Linked File*, so Safari keeps it as `.xpi`.

**Supported:** Zotero 7.999 to 10.x on Windows, macOS and Linux (one XPI). **Runtime tested:** Zotero 10.0.8 on Windows 11. macOS and Linux were checked at code level only.

## Using it

- New items are processed automatically. Older items: select them, right-click → **Byline Finder → Find Missing Author and Date**.
- **Undo Byline Finder Changes** (right-click menu or the item-pane button) puts the empty fields back. A parent item created from a PDF goes to the Bin, and the PDF returns to its collections.
- **Open Publish Date Finder** copies the URL and opens that site if you want a second opinion.

Settings are in **Zotero Settings → Advanced → Config Editor**, under the `extensions.bylinefinder.` prefix: `enabled`, `useLive`, `useWayback`, `readPDFs`, `ocr`, `corporateFallback`, `fillSiteName` (all on by default).

## Data and limitations

- Fields Zotero's translator already filled are never changed, even if they are wrong (for example a GOV.UK "last updated" date). Fix those by hand.
- Only items added in the last 14 days are processed automatically. Imports of more than 50 items at once are skipped; run those manually.
- External lookups happen only for public URLs: the site itself, archive.org and, for a PDF's title-page DOI, Crossref. Private, intranet, signed, proxy and cloud-document links stay on your computer.
- OCR runs locally. Windows 10/11 uses built-in Windows OCR. macOS and Linux need `pdftoppm` (poppler) and `tesseract`.
- Provenance is stored in `<Zotero data directory>/byline-finder/state.json`. It is not synced between computers.
- Everything runs in Zotero desktop. Nothing runs on the phone.

## Development

There are no runtime dependencies. Building needs only Node 18+:

```sh
node scripts/build.mjs        # build/byline-finder-<version>.xpi + .sha256 (reproducible)
npm install && node --test test/
```

End-to-end tests (`test/e2e.mjs`) and the benchmark against stock Zotero and MyBib (`bench/`) drive a real Zotero in a separate test profile on port 23120. `scripts/screenshot.mjs` makes the README screenshots from that profile. Details are in the [test report](docs/TEST-REPORT.md).

Independent community plugin; not an official Zotero product. [MIT License](LICENSE).
