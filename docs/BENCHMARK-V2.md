# Version 2 benchmark

What changed between version 1 (0.1.2) and version 2 (2.0.0), measured on real webpages and PDFs. All numbers come from the scripts in `bench/corpus`.

**How to read it.** *Precision*: of the values filled in, how many were right. *Recall*: of the values that exist, how many were found. *Errors*: values that were missed, wrong or only partly right.

## Webpages

Pages come from citations in many language editions of Wikipedia. 781 pages were labelled; 643 were usable and 138 were error pages, bot checks or moved pages. Rules were tuned on 347 usable development pages only. The 296 unseen pages below were never used for tuning.

| 296 unseen pages | v1 precision / recall | v2 precision / recall |
|---|---|---|
| Author | 84.6% / 79.8% | **90.6% / 87.9%** |
| Date | 93.0% / 82.3% | **94.0% / 89.9%** |
| Website title | **97.7%** / 71.6% | 97.0% / **88.9%** |
| Title | 77.4% / 77.4% | **93.9% / 93.9%** |
| Errors in these four fields | 230 | **98 (57% fewer)** |

By kind of page (groups overlap):

| Group | Pages | v1 errors | v2 errors | Change |
|---|---|---|---|---|
| Well-known sites (large news, science and public bodies) | 60 | 31 | 17 | -45% |
| All other sites | 236 | 199 | 81 | -59% |
| Non-English | 162 | 135 | 58 | -57% |
| Challenging (no usable metadata, or not an article) | 134 | 150 | 81 | -46% |

The unseen pages are two sets:

| Set | v1 errors | v2 errors | Change |
|---|---|---|---|
| First held-out set, 179 pages, scored twice | 120 | 62 | -48% |
| Fresh set, 117 pages, labelled before v2 was run on it, scored once | 110 | 36 | -67% |

**Page type** (new in v2): exact type right on 178 of 296 pages; article or not an article right on 257 of 296.

**Speed of reading a page:** median 101-123 ms, about the same as v1. The slowest 5% took longer on the fresh set (1.3 s against 0.5 s).

### Where v2 is not better

- Website title precision is slightly lower (97.0% against 97.7%), because it fills in many more.
- On challenging pages, author precision is lower (76.3% against 80.6%).
- Of 66 error or moved pages, v2 filled in an author or date on 4, v1 on 2.
- On unseen papers in PDF, date precision is lower (90% against 100%) and so is title precision (82% against 88%), because v2 fills in many more.
- For reports and other PDFs without a public record, v2 creates fewer items (16 against 18 unseen, 18 against 29 in development), because it leaves out those with an unclear title.

## PDFs

183 PDFs were read with Zotero's own PDF engine: 82 reports and other documents labelled by hand, and 101 randomly chosen open-access works whose Crossref or OpenAlex record is the answer key. This table counts what each version **writes into Zotero**, including its decision not to create an item.

| 56 unseen PDFs | v1 | v2 |
|---|---|---|
| Papers identified in a public registry (of 25) | 8 | **17** |
| Fields filled correctly | 77 | **121 (57% more)** |
| Fields wrong or partly right | 33 | **22 (33% fewer)** |
| Author precision, papers / reports | 33% / 38% | **89% / 67%** |
| Date precision, papers / reports | **100% / 71%** | 90% / 70% |
| Title precision, papers / reports | **88%** / 76% | 82% / **87%** |

The unseen group is small, so a few files move these percentages a lot. Some "wrong" titles are the same work with its subtitle or in another of its languages.

The unseen PDFs were scored three times, and the table shows the last run:

1. The first run showed weaker date precision than v1. A general check was added using development PDFs only: a document cannot be older than the years it keeps mentioning.
2. Second run: 13 papers identified, 106 fields correct, 25 wrong or partly right.
3. Testing inside Zotero then showed that Crossref had refused every title search because of one invalid field name, so only OpenAlex had been answering. After that fix: the numbers above.

OpenAlex now gives users without an account only a small free daily allowance, and it had run out before the last run. Its answers from the earlier runs were reused. A check with OpenAlex blocked completely gave the same picture: 18 papers identified, 122 fields correct. The result does not depend on it.

## Limits of this benchmark

- **The labels were made by an AI assistant (Claude) from page evidence, not by an independent person.** The paper records come from Crossref and OpenAlex. Every test paper is therefore listed in at least one registry; for papers that are listed nowhere, the plugin will find fewer.
- Pages were read from saved copies. The live page, feeds and Internet Archive steps are covered by unit and end-to-end tests, not by these numbers.
- Third-party pages and PDFs are not included in the repository, for copyright reasons.

## Run it again

```sh
node bench/corpus/run.mjs <corpus> addon out.json test
node bench/corpus/score.mjs <corpus> test v2=out.json
node bench/corpus/pdflookup.mjs <corpus> <v1 addon folder> test
```
