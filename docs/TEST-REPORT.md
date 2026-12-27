# Byline Finder 2.0.2: test report

Date: 27 December 2026. Zotero 11.0 and Zotero 10.0.11 on Windows 11, in separate test profiles. Zotero 8 and 9, macOS and Linux were not run.

| Test | Result |
| --- | --- |
| Full scenario (`test/full-scenario.mjs`), now with an AI chat and a site on the skip list: no request is made | Zotero 11.0: 36 of 36. Zotero 10.0.11, upgraded from 2.0.1: 36 of 36 |
| Windows and library tabs (`test/ui-zotero11.mjs`) | 12 of 12 |
| Module tests | 77 of 77 |

## Version 2.0.1

Date: 27 December 2026. XPI tested: `build/byline-finder-2.0.1.xpi` (SHA-256 in `build/byline-finder-2.0.1.xpi.sha256`). Zotero 11.0 and Zotero 10.0.11 on Windows 11, in separate test profiles. Zotero 8 and 9, macOS and Linux were not run.

| Test | Result |
| --- | --- |
| Installation with Zotero's own installer (`test/install-check.mjs`): 2.0.0 is refused by Zotero 11, 2.0.1 installs and runs without a restart | Passed |
| Full scenario (`test/full-scenario.mjs`): side icon, automatic work, every menu entry, every button, each of the eight switches, safety, switching the plugin off and on, reinstalling | Zotero 11.0: 34 of 34. Zotero 10.0.11, upgraded from 2.0.0: 34 of 34 |
| Zotero 11 windows and library tabs (`test/ui-zotero11.mjs`) | 12 of 12 |
| Module tests (`node --test test/*.test.mjs`) | 74 of 74 |
| Automatic update from the published release (`test/update-check.mjs`): from 2.0.0 on Zotero 10.0.11, and from a switched-off 2.0.0 on Zotero 11.0 | Passed |
| Installed by hand in a normal Zotero 11 profile next to another plugin: side icon, item menu and a lookup, with real mouse clicks | Passed |

## Version 2.0.0

Date: 25 December 2026. XPI tested: `build/byline-finder-2.0.0.xpi` (SHA-256 in `build/byline-finder-2.0.0.xpi.sha256`; two builds gave the same file). Zotero 10.0.11 on Windows 11, in a separate test profile. Zotero 8, Zotero 9, macOS and Linux were not run.

| Check | Result |
|---|---|
| Module tests (`node --test test/*.test.mjs`) | 70 of 70; 96% of lines in the tested modules. The Zotero-only files (`engine`, `net`, `pane`, `pdfread`, `ocr`) are covered by the tests below, not by this figure |
| The scenarios from version 1 (`test/e2e.mjs`) | 12 of 12 |
| The same data after a restart | 5 of 5 |
| New in version 2 (`test/e2e-v2.mjs`): PDF found online with link, undo, search switch, deep recovery, reports, parallel work, private address, menu, settings page, and no request at all with the live and archive switches off | 14 of 14 |
| Network (`test/net-check.mjs`): no cookies, redirects checked, no hammering, local addresses refused | 5 of 5 |
| Real Crossref, OpenAlex and DataCite queries (`test/live-check.mjs`) | Passed; OpenAlex answered "daily limit reached", which the plugin handles |
| Upgrade from 0.1.2 in place, and undo of a change made by 0.1.2 | Passed |

Not tested: a click in the *Save Report…* file dialog (the report data and the dialog's availability were checked), a real browser's Connector button, a real phone.

Accuracy: [benchmark](BENCHMARK-V2.md). The version 1 report follows.

---

## Byline Finder 0.1.1: test report

Date: 28 November 2026 (0.1.1 re-run: end-to-end 12/12 and 5/5 after restart). XPI tested: `build/byline-finder-0.1.1.xpi` (SHA-256 in `build/byline-finder-0.1.1.xpi.sha256`). Back to [README](../README.md).

## Platforms

| Platform | What was done | Result |
|---|---|---|
| Windows 11 Home (10.0.26300), x86_64, Zotero 10.0.8 | **Real installation**: XPI installed in a separate Zotero test profile; end-to-end tests, restart test, benchmark, OCR | Passed (details below) |
| macOS (any) incl. Safari Connector | **Code-level only**: portable Zotero APIs only (no OS calls except OCR); OCR path uses poppler + tesseract if installed | Not installed or run on a Mac |
| Linux | **Code-level only**: same as macOS | Not installed or run on Linux |
| iPhone / iPad / Android / zotero.org | **Code path tested on Windows**: items injected through Zotero's own sync processing (`Zotero.Sync.Data.Local.processObjectsFromJSON`) + sync-finished notification | No real device or Zotero account used; no on-device processing exists |

"Real installation" here means Zotero 10.0.8 started with its own test profile and data directory (your normal library and sync were never touched), the XPI placed in that profile, and results read back from Zotero's database through a test-only bridge plugin.

## 1. Fixture tests (`node --test test/`)

25 of 25 pass. They cover date parsing and precision, personal/corporate/single/accented/particle names, byline vs reviewer vs publisher, related-article and comment exclusion, listing pages, GOV.UK "From:", publication vs review/update/copyright dates, dates in prose, private/signed URLs, Wayback (byline and date from an archived copy, capture-date-only, reused URL), PDFs (username in Author property, file timestamps, meeting date on a cover, bibliography DOI, XMP check, ISBN checksum, thesis typing, image-only PDF, Crossref title check, OCR output) and real Zotero recognizer output from a GOV.UK report PDF.

## 2. End-to-end in Zotero 10.0.8 (`test/e2e.mjs`)

Saves go through the same local endpoints the official Zotero Connector calls (`/connector/saveItems`, `/connector/saveSnapshot`, `/connector/saveSingleFile`); PDFs are imported the way drag-and-drop does (`Zotero.Attachments.importFromFile` + `RecognizeDocument.autoRecognizeItems`). Each result is read from the stored Zotero record.

| # | Check (required outcome in bold) | Result |
|---|---|---|
| 1 | **Webpage missing only its author** (GOV.UK Eatwell Guide, date "2016" pre-filled) gains corporate author *Office for Health Improvement and Disparities*; date stays "2016" | Pass |
| 2 | **Publication vs review date**: NHS Asthma page gets 2017-10-20, not the 2025 review/modified dates | Pass |
| 3a | **Archived byline/date**: removed NHS news page (live URL returns HTTP 410) gets author *Bazian* ("Analysis by Bazian") and 2017-03-03 from the 2017 Wayback capture | Pass |
| 3b | **Capture date alone**: old NHS Choices asthma URL; Date stays empty, "known to exist by 2009-04-10" recorded; a 2011 "issued" date was rejected because the page was already archived in 2009 | Pass |
| 4 | **Standalone report PDF without DOI** (PHE *From Plate to Guide*, 2016): Zotero's recognizer found nothing; Byline Finder created exactly one *Report* parent: author *Public Health England*, date 2016-11, report no. 2016451, collection kept, original file still attached. Document-properties author "Karen Watts" ignored (not in the text) | Pass |
| 4b | Second GOV.UK report PDF: parent *Government Dietary Recommendations*, 2016-08, author *Nutrition Science Team, Public Health England* | Pass |
| 5 | **Mobile-origin item via sync** (desktop receives it through sync processing): enriched with author and date, and marked unsynced so the corrections upload | Pass (code path only, see Platforms) |
| 6 | Repeated add/modify/sync notifications: still one creator | Pass |
| 7 | Date typed by the user right after saving is preserved; author still filled | Pass |
| 8 | Undo restores the empty fields | Pass |
| 9 | Image-only PDF (scan-style): Windows OCR → parent with title, both authors, 2019-04 | Pass |
| 10 | Older item is not auto-processed; *Find Missing Author and Date* on the selection fills it | Pass |
| R1–R5 | After restarting Zotero: values persisted, still exactly one PDF parent, no duplicate creators | Pass |

The item-pane section and context menu were checked through Zotero's DOM (section text, buttons, menu labels resolved from the plugin's strings); no screenshots were taken.

Not demonstrated end-to-end: a click on the Connector button in a real browser (the same endpoints were driven directly), a real phone/zotero.org account round trip, macOS/Linux installs.

## 3. Benchmark: stock Zotero vs Zotero + Byline Finder vs MyBib

**Method.** 19 held-out webpages not used during development (NHS ×4, GOV.UK ×3, universities ×3, Nature journal/news ×3, think-tank reports ×3, the Guardian ×3). Expected authors and dates were written to `bench/ground-truth.json` from the pages' visible text (and the page's own publication metadata where no date is shown) **before** any tool was run. Review/update dates never count as publication.

- *Stock Zotero*: Zotero's hidden browser renders the page; the translator the Connector would choose runs on it (`bench/run-zotero.mjs`).
- *Zotero + Byline Finder*: that translator item is saved with a SingleFile snapshot, exactly as a Connector save, and the plugin runs automatically. It never overwrites fields the translator filled.
- *MyBib*: mybib.com web page, MLA 9 style, first result, read through the browser (`bench/run-mybib.sh`); its API is disallowed for robots, so it was not used.
- Scoring (`bench/score.mjs`): correct / incorrect / missed (blank although the page states it) / justified blank / year only (right year, but the page gives month or day).

**Author (19 pages)**

| Tool | Correct | Justified blank | Incorrect | Missed | Not run |
|---|---|---|---|---|---|
| Stock Zotero | 4 | 1 | 1 | 11 | 2 |
| Zotero + Byline Finder | 16 | 2 | 1 | 0 | 0 |
| MyBib | 13 | 1 | 1 | 4 | 0 |

**Publication date (19 pages)**

| Tool | Correct | Year only | Justified blank | Incorrect | Missed | Not run |
|---|---|---|---|---|---|---|
| Stock Zotero | 9 | 0 | 1 | 1 | 6 | 2 |
| Zotero + Byline Finder | 17 | 0 | 0 | 2 | 0 | 0 |
| MyBib | 3 | 7 | 0 | 7 | 2 | 0 |

On this sample Byline Finder (with Zotero) exceeded MyBib on authors (18 vs 14 right, counting justified blanks) and on dates (17 exact vs 3 exact + 7 year-only). The sample is small (19 pages, mostly UK health, government and news sites), so treat these numbers as indicative, not general.

**Representative failures**

- *Byline Finder, inherited from the translator*: Guardian item 18 has the author twice ("Andrew Gregory" and "Andrew Gregory Health editor") from Zotero's Guardian translator; GOV.UK item 5 got the *last updated* date (2023-01-10) from the Embedded Metadata translator instead of 2022-12-01. Byline Finder does not overwrite fields that are already filled, by design.
- *Byline Finder*: King's Fund project hub (16) got date 2026-07-08 from the page's own JSON-LD `datePublished`; the ground truth (recorded before running) said "no date". Arguably defensible, scored as incorrect.
- *MyBib*: used NHS "page last reviewed" dates as publication dates (items 2, 3), gave years that match neither publication nor review (1, 4), returned an older author and date for the King's Fund nutshell (15), and left GOV.UK organisations as "Anon" (5–7).
- *Stock Zotero*: no author for NHS, GOV.UK, university and report pages; the Nature translator failed on two articles (network call to a Springer citation service).
- *Harness*: the two Cambridge pages timed out in Zotero's hidden browser; Byline Finder was measured on them through the Connector's no-translator path, and stock Zotero is listed as "not run".

Raw data: `bench/results-zotero.json`, `bench/results-mybib.tsv`, `bench/scores.json`.

## How to rerun

1. Create a separate Zotero profile, set `extensions.zotero.httpServer.port` to 23120 and a separate data directory, and put `build/byline-finder-0.1.1.xpi` and `build/byline-test-bridge.xpi` in its `extensions` folder (file names = plugin IDs).
2. `powershell -File scripts/ztest-restart.ps1 -Profile <profile>` starts it (it only ever stops the Zotero started with that profile).
3. `node test/e2e.mjs <folder with the test PDFs>`, then restart and `node test/e2e.mjs x verify`.
4. `node bench/run-zotero.mjs`, `bash bench/run-mybib.sh` (needs `agent-browser`), `node bench/score.mjs`.
