# Tasks
- [x] T01 Collect and hand-check benchmark; freeze v1 and measure it
- [x] T02 Audit, architecture, plan
- [x] T03 dates.js: languages, calendars, scripts, names + tests
- [x] T04 page.js, structured.js, visible.js, resolve.js, recover.js + tests
- [x] T05 extract.js removed; its 26 tests now run against the new reader
- [x] T06 acquire.js: address policy, redirects, content type, charset + tests
- [x] T07 engine: parallel queue, all sources, base-field mapping, retries
- [x] T08 lookup.js + pdfmeta.js + tests
- [x] T09 diagnostics.js, export, Deep Webpage Recovery, pane
- [x] T10 Benchmark v2 vs v1 (web, PDF)
- [x] T11 End-to-end in Zotero, upgrade and undo of v1 history, XPI
- [x] T12 Security/privacy, benchmark and user reports, documentation

## State on 2026-12-25 (finished, not released)
- Results: `docs/BENCHMARK-V2.md`. Final report: `docs/REPORT-V2.md`.
- SC1 (43 or fewer author/date/site errors on the first held-out set): not met, 50 (v1: 86). On the fresh unseen set: 30 (v1: 77).
- SC2 (no field less precise than v1): met for author, date and title over all unseen pages; website title is 97.0% against 97.7%.
- Release needs the owner's approval: merge `v2` into `main`, tag, publish the XPI, `update.json`, website version.
