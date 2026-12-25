# Technical audit of v0.1.2

Method: every source file read, then the unchanged v1 extractor run on 639 saved pages (526 usable, 113 blocked, dead or redirected elsewhere) with hand-checked answers. Counts below are the 347 dev pages. The held-out pages were scored but their failures were not read.

## Baseline
| Field | Dev precision / recall | Held-out precision / recall |
|---|---|---|
| Author | 83.0% / 77.6% | 83.2% / 79.0% |
| Date | 96.2% / 87.1% | 93.9% / 87.9% |
| Website title | 96.5% / 80.3% | 98.5% / 75.4% |

The older 19-page benchmark (84% and 89% correct) was mostly NHS, GOV.UK, Nature and the Guardian and could not show these failures.

## Why fields are missed or wrong
| # | Cause | Where | Evidence |
|---|---|---|---|
| A1 | Site editor or uploader in JSON-LD/meta beats the visible "By …" line | `extract.js` scores 90 vs 80–84 | theconversation-style reposts, atlanticcouncil.org, bvinews.com, kyivpost.com |
| A2 | Names that do not start with an upper-case letter are rejected: Persian, Arabic, Korean, Japanese, Chinese, Hebrew | `dates.js` `validToken` | independentpersian.com, mydaily.co.kr, elwatannews.com, realsound.jp |
| A3 | Role words stay in the name, or make the whole name be dropped ("김진석 기자", "Bertrand Garret (CLP)", "X in San Francisco") | `parseName`, `bylineNames` | theregister.com, lavoixdunord.fr |
| A4 | Text of neighbouring elements is glued ("HOPPERJuly", "BostonFollow") | `text(el)` ignores element breaks | abcnews.go.com, scholarworks.umb.edu |
| A5 | Dateline read as an author ("Sunday", "January") | class `*byline*` holds a date | odt.co.nz, npr.org, abc13.com |
| A6 | Unmarked bylines ("RICARDO AGUILERA", "Name / date" under the headline) are not recognised | only `^By` | elmundo.es, seance.ru |
| A7 | "Published by …" matched inside legal prose becomes the publisher and then the author | `pubLine` regex | legislation.gov.uk, copyright.gov.in |
| D1 | Month names in English only; no Persian calendar, no Japanese/Chinese dates, no Arabic/Persian digits | `dates.js` `PATTERNS` | haiti.un.org is English but unlabelled; isee.mn, kbsworld, doorblog.jp |
| D2 | A date under the headline needs to be alone on its line and in English | `chooseDate` dateline rule | un.org, powiatlancut.pl, sportsnet.ca |
| D3 | Dates before 1991 are dropped | `addDate` | elpais.com 1978, secularhumanism.org 1982 |
| D4 | 28.02.2022 is read, 05.02.2022 is reduced to the year even when the page language settles the order | `dmyOrNull` | presse-service.de |
| D5 | Migration date in JSON-LD beats the printed date | earliest/strongest rule | airandspaceforces.com 1999 shown as 2008 |
| D6 | Date of a listing page's first entry is used | no page classifier | muninn.net, gov.uk topic pages |
| S1 | Site name read only from `og:site_name`, `isPartOf`, publisher | `siteName` | 58 of 68 site-name failures |
| S2 | Department or law database shown as site name | publisher fallback | irishstatutebook.ie, legislation.gov.uk |

## Engine findings (code reading)
| # | Finding | Effect |
|---|---|---|
| E1 | `wellSupported()` stops once author and date score 60 | the live page is never compared, conflicts stay unseen |
| E2 | `needs().any` looks at author and date only | an item with both never gets site name, DOI, ISBN or publisher |
| E3 | `take()` keeps one candidate per stage | nothing to compare or explain later |
| E4 | `samePage()` ignores the query string (`?id=1` = `?id=2`) and rejects every moved page | wrong page accepted, right page refused |
| E5 | Only the first address is checked before a request, not the one after redirects | a public address could lead to a private one |
| E6 | No content-type check; charset in `<meta>` ignored; response headers lost | PDFs parsed as HTML, garbled text |
| E7 | One serial queue, up to four 30 s archive requests per item | one slow item blocks the rest |
| E8 | `websiteTitle` checked without base-field mapping | blog posts, news and magazine articles never get a site name |
| E9 | 403/429/5xx are not retried | temporary refusals become final |
| E10 | No record of what was tried | "why is it blank?" cannot be answered |

## PDF findings (code reading, numbers in the benchmark report)
| # | Finding |
|---|---|
| P1 | Title falls back to the largest text on page 1, which may be a logo, volume number or letterhead |
| P2 | DOI taken from XMP or page 1 only; no arXiv, PMID or ISSN; only the first ISBN is tried |
| P3 | Only the first 5 pages are read, never the last page or colophon |
| P4 | No search when the PDF has no DOI, so an unknown PDF stays unknown |
| P5 | Registry lookup is Crossref only |
| P6 | XMP is found only when it is stored uncompressed; up to 60 MB is read into one string |
| P7 | Labels and author lines are English only |
| P8 | The words "review", "plan" or "policy" anywhere on the first pages make the item a report |

## What works and stays
JSON-LD article choice, exclusion of related/comment regions, reviewer handling, empty-fields-only writing, provenance, undo, single-parent guard, retry when offline, reproducible build. The 26 unit tests stay as regression tests.
