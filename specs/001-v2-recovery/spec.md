# Specification: Byline Finder v2 metadata recovery

## Users and goals
People who save webpages and PDFs in Zotero and need author, publication date, website title, publisher and identifiers that are right by academic standards, without leaving Zotero.

## User stories
1. **Webpage (P1).** I save a page that Zotero stored without author, date or site name. The empty fields are filled, each with a source I can read.
2. **PDF (P1).** I add a PDF that Zotero cannot identify. The plugin reads it, searches public registries, and shows who published it, when, and a link, inside the Byline Finder pane.
3. **Deep recovery (P2).** On an existing item I choose "Deep Webpage Recovery". Every source is tried again and a full report is shown.
4. **Why is it blank? (P2)** For any field I can see what was found, what was rejected and why, and export that report.

## Requirements
- FR1 Collect all candidates for every field before choosing any. Finding an author never ends the search for a date.
- FR2 Hard rejection and page-identity checks come before confidence ranking.
- FR3 Separate roles: author, editor, reviewer, contributor, organisation; first published, online, print/issue, modified, reviewed, copyright, event, archive capture.
- FR4 Keep the precision that was given. Never guess a day, or the order of an ambiguous 03/04/2021.
- FR5 Classify the page with a confidence and evidence; `Unknown` is allowed. The item type of an existing item is never changed, only suggested.
- FR6 External registries: use an identifier first. A title search is accepted only when title **and** at least one of author, year or container agree.
- FR7 Requests go only to public addresses; the final address after redirects is checked too. No cookies are sent.
- FR8 One PDF never gets two parent items.
- FR9 Diagnostics hold no cookies, credentials, page text or sensitive URL parameters.
- FR10 v1 history stays undoable after the upgrade.

## Success criteria
- SC1 On held-out pages, at least 50% fewer missed or wrong author/date/site fields than v1 (v1: 86, target: 43 or fewer).
- SC2 On held-out pages, precision per field is not lower than v1.
- SC3 The same comparison is reported for the PDF set, whatever the outcome.
- SC4 End-to-end tests pass in a real Zotero.

## Decisions taken by default
| Question | Default |
|---|---|
| Title search sends a PDF's title to Crossref/OpenAlex | On, with its own switch, documented in PRIVACY |
| Rendering a page with its scripts | Not included: it would run arbitrary page scripts |
| Site name when the page states none | Left blank automatically |
