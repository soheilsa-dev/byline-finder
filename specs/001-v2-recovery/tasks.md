# Tasks
- [x] T01 Collect and hand-check benchmark; freeze v1 and measure it
- [x] T02 Audit, architecture, plan
- [x] T03 (code done; new unit tests still to write) dates.js: languages, calendars, scripts, names + tests
- [x] T04 (code done; new unit tests still to write) page.js, structured.js, visible.js, resolve.js, recover.js + tests
- [x] T05 extract.js wrapper, 26 v1 tests green
- [ ] T06 (rules written in acquire.js; engine does not use them yet) acquire.js: address policy, redirects, content type, charset + tests
- [ ] T07 engine: parallel queue, all sources, base-field mapping, retries
- [ ] T08 lookup.js + pdfmeta.js + tests
- [ ] T09 diagnostics.js, export, Deep Webpage Recovery, pane
- [ ] T10 Benchmark v2 vs v1 (web, PDF)
- [ ] T11 End-to-end in Zotero, upgrade and undo of v1 history, XPI
- [ ] T12 Security/privacy, benchmark and user reports, documentation

## State on 2026-12-25 (paused)
Missed + wrong + partial author, date and site fields:
| Pages | v1 | v2 | Change |
|---|---|---|---|
| Dev (347, rules tuned here) | 160 | 53 | -67% |
| Held-out (179) | 86 | 49 | -43%, target 43 or fewer NOT met |

- Held-out was scored once, totals only; its failures were not read. Keep it that way.
- Held-out site-name precision is 96.3% against 98.5% in v1, so SC2 is not met yet.
- `../corpus2` holds 268 readable new pages from other sites, not labelled. Plan: half to find general weaknesses, half as a final unseen test.
- PDF: 82 hand labels in `../corpus/pdf-labels.txt`, 101 papers with registry records in `../corpus/scholar.json`, Zotero's reading of all 183 in `../corpus/pdfdata`. v1 is not scored on them yet and pdfmeta.js is unchanged.
- The new modules are in bootstrap.js but have not been run inside Zotero.
