# Version 2 security and privacy review

A review of the version 2 code by its author (an AI assistant, Claude). It is not an independent audit.

| Risk | What the code does | Checked by |
|---|---|---|
| Requests to local or private addresses | `acquire.js` refuses local names, private and special IP ranges (also written as numbers or hex), IPv6 literals, unusual ports, and addresses with sign-in details | Unit tests |
| A public page redirecting to a private address | `net.js` follows redirects itself and checks each target first | Unit test; real Zotero |
| Leaking sign-ins | Requests are anonymous: no cookies, no stored credentials | Real Zotero, against a local server that sets a cookie |
| Leaking private links | Addresses with tokens, signatures or session IDs, library proxies, sign-in pages and personal storage are never contacted | Unit tests; real Zotero |
| Running code from pages | Pages are parsed into inert documents. Embedded JSON is parsed, never evaluated | Code review |
| Injecting content into Zotero | Text is shown with `textContent`; links open only if they start with `http(s)` | Code review |
| Command injection through file names (OCR) | Fixed programs, arguments passed separately. Unchanged from version 1 | Code review |
| Private details in reports | Query values, e-mail addresses and secrets removed; private pages leave no address or text | Unit test; real Zotero |
| Wrong record attached to a document | A title match alone is refused; author, or journal and year, must match | Unit tests; benchmark |
| Overwriting the user's data | Only empty fields, re-checked in the same transaction as the write | Real Zotero |
| Overloading a site | One request at a time per host with a pause; web pages are not retried at once; a registry that answers "too many requests" is asked once more after 3 seconds | Unit test; real Zotero |

## What changed for privacy

Version 2 can send one new thing: the **title of an unidentified PDF and up to two author surnames**, to Crossref and, if it has no match, OpenAlex and DataCite. It is on by default, listed in [Privacy and security](PRIVACY.md), has its own switch, and is skipped for documents marked confidential or under embargo.

## Known limits

- A public host name that resolves to a private address is not detected.
- A page's size is checked after it is downloaded, not during.
- The confidentiality check looks for common phrases in a few languages. An unmarked draft would be searched by title.
