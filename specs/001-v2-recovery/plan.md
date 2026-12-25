# Architecture and implementation plan

## Data flow
```
item ─► acquire.js ─► document(s) ─► page.js ─► structured.js ┐
        snapshot, live, feed/API,      (blocked?            ├─► candidates ─► resolve.js ─► recovered fields ─► engine.js writes empty fields
        archive                         wrong page?)          │                    ▲
                                       visible.js ───────────┘        lookup.js (Crossref, DataCite, OpenAlex)
PDF  ─► Zotero PDF reader / XMP / OCR ─► pdfmeta.js ─► candidates ───┘
                                       every step ─► diagnostics.js
```
All modules except `acquire.js` request code and `engine.js` are plain JavaScript and run in Node tests.

## Modules
| File | Job |
|---|---|
| `dates.js` | dates (28 languages, Persian calendar, CJK, epoch) and personal names in any script |
| `page.js` | DOM helpers, blocked/wrong-page detection, page classifier |
| `structured.js` | JSON-LD, meta (Open Graph, Dublin Core, citation_*), microdata, RDFa, embedded app JSON, feeds, WordPress and oEmbed answers |
| `visible.js` | bylines, datelines, labels, publisher statements |
| `resolve.js` | one resolver per field: reject, group, rank, explain |
| `recover.js` | `recoverPage(document, options)`: runs the above |
| `extract.js` | v1 interface kept as a thin wrapper |
| `acquire.js` | public-address policy, request rules, redirect and content checks |
| `lookup.js` | registry adapters and match verification |
| `diagnostics.js` | per-item report, redaction, export |

## Candidate
`{field, value, role, source, selector, evidence, confidence, rejected}`. `role` separates author/editor/reviewer/organisation and first/online/print/modified/reviewed/event dates. `rejected` holds the reason; rejected candidates are kept for the report.

## Decision rules
- **Author**: a "By …" line at the headline outranks page data naming someone else (A1). An organisation is used only if no person is credited and it is the site or the issuing body.
- **Date**: "first published" > scholarly publication date > agreement of page data and visible date > page data > dateline > address. When page data and a labelled visible date disagree, an *earlier* visible date shows a migrated page and wins; a *later* one is an update and loses.
- **Identity**: a moved address is accepted only with a matching canonical address, title or article number.

## Order of work
1. P1 dates and names (A2–A5, D1–D4) → 2. candidates, resolver, site name (A1, A6, A7, D5, S1, S2) → 3. classifier and blocked pages (D6, E4) → 4. acquisition and engine (E1–E9) → 5. PDF and registries (P1–P8) → 6. diagnostics, Deep Recovery, pane (E10) → 7. benchmark, end-to-end, reports.

Each step ends with unit tests and a benchmark run on the dev pages. Held-out pages are scored at the end.
