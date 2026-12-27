# Privacy and security

Byline Finder runs inside Zotero desktop on your own computer. It has no server, no account, no analytics and no telemetry. It never sends your library, your notes, your PDFs or your files anywhere. This page lists everything it sends, stores and runs, and explains how it protects you. Back to the [README](../README.md).

## In short

| | |
|---|---|
| Your library, notes, annotations, PDFs | Stay on your computer. Never uploaded by Byline Finder. |
| Accounts, sign-ups, API keys | None. |
| Analytics, tracking, telemetry, ads | None. |
| PDF text and OCR | Read and processed locally. |
| What leaves your computer | A saved webpage's **public URL**, a **DOI**, or an unidentified PDF's **title and up to two author surnames**, sent to the services below. Never the file or its text. |
| What it stores | Two small local files: what it changed and why, and a report on the last 200 items. Not synced. |

## What is sent over the internet, and to whom

Byline Finder makes only these requests. Each goes through Zotero's own networking, in the same way as Zotero's built-in metadata lookups.

| When | Sent to | What is sent |
|---|---|---|
| A saved webpage still lacks an author or date after the snapshot is read | The website itself (for example `www.nhs.uk`) | A normal request for that public page, the same as opening it |
| The page and snapshot still lack details | Internet Archive (`web.archive.org`) | The page's URL, to look up archived copies |
| The page links to its own public data (WordPress post data, oEmbed, site feed) and details are still missing | The same website | A normal request for that public address |
| A PDF or page shows a DOI or arXiv number | Crossref (`api.crossref.org`), then DataCite (`api.datacite.org`) | The identifier only |
| A PDF has no usable identifier, or its record does not match | Crossref; if it has no match, OpenAlex (`api.openalex.org`) and DataCite | The PDF's title (up to two readings of it) and up to two author surnames |
| Zotero checks for plugin updates | GitHub (`raw.githubusercontent.com`) | Zotero's standard update check. No personal data. |

Like any web request, the sites above can see your IP address. Byline Finder adds no identifiers, tracking parameters or personal headers, and **sends no cookies**, so sites do not see you as signed in.

**Unpublished work:** the title search would send the title of a draft or manuscript PDF you add. PDFs marked confidential, embargoed or not for distribution are not searched. To never send titles, turn off *Search public registries for unidentified PDFs* in **Zotero Settings → Byline Finder**.

### Links that never leave your computer

Before any outside request, and again at every redirect, the URL is checked. Byline Finder makes **no** request for links that could be private or reveal who you are:

- private and local networks: `localhost`, intranet names, `10.x`, `192.168.x`, `172.16–31.x`, IPv6 local addresses
- chats with AI assistants, private or shared: ChatGPT, Claude, Gemini, Copilot, Perplexity searches, Grok, DeepSeek and others
- every site you list under **Zotero Settings → Byline Finder → Sites to skip**
- university or library proxy and login links (EZproxy, OpenAthens, Shibboleth, SSO, login or account portals), and learning platforms such as Moodle, Blackboard and Canvas
- cloud documents and personal storage: Google Docs and Drive, OneDrive, Dropbox, SharePoint, Teams, webmail
- signed or personal links containing tokens, signatures, session IDs, API keys or passwords (`token=`, `X-Amz-Signature=`, `sessionid=`, …)
- URLs with a username or password in them

For these items Byline Finder only reads what Zotero already saved, such as the snapshot and the PDF, and says so in the item pane.

## What is processed locally

- **Saved snapshots and PDFs** are read on your computer. Webpage HTML is parsed as plain data, so **scripts on the page never run**.
- **OCR for scanned PDFs** runs on your computer. Windows uses its built-in Windows OCR. macOS and Linux use `pdftoppm` and `tesseract` if you installed them. Page images go to a temporary folder that is deleted straight afterwards, even if OCR fails.
- **No AI service or cloud model** is used.

## What is stored

- **Your Zotero items:** only fields that were empty are filled, such as Author, Date, Website Title and Language. A PDF can also get one new parent item. These are ordinary Zotero changes, so they sync wherever your Zotero library already syncs (zotero.org, your phone), as any edit would.
- **Provenance file:** `<Zotero data directory>/byline-finder/state.json` records, for each item, what was changed, the source and the short evidence text (for example "Analysis by Bazian"). This powers the item-pane explanation and **Undo**. It stays on your computer, is never uploaded and is not synced. Delete it at any time. You lose only the explanations and Undo.
- **Report file:** `reports.json` in the same folder holds, for the last 200 items, which sources were read, what each one said, and why values were used or rejected. Web addresses are stored without their query values, e-mail addresses are removed, and for private addresses the address and page text are left out. *Save Report…* writes it to a file only where you choose.
- When you erase an item for good, its records are removed as well.
- **Nothing else.** No logs are sent, and no copies of pages or PDFs are kept. The only errors recorded go to Zotero's own local error log.

## Your control

- Each feature can be switched off in **Zotero Settings → Byline Finder**. The same settings in the Config Editor:
  - `extensions.bylinefinder.enabled`: turn off automatic processing
  - `useLive`: never fetch the live webpage, and never contact Crossref, DataCite or OpenAlex
  - `searchPDFs`: never search registries by a PDF's title
  - `useWayback`: never contact the Internet Archive
  - `readPDFs`: never read PDFs
  - `ocr`: never run OCR
- With `useLive` and `useWayback` off, Byline Finder makes no network requests at all.
- **Undo** reverses Byline Finder's changes item by item, and keeps any edits you made since.
- **Uninstalling** removes all code. Delete the `byline-finder` folder in the Zotero data directory to remove its records too.

## Security design

- **Minimal reach.** The plugin only reads items, fills empty fields, and creates at most one parent per PDF. It never deletes your data. Undo moves a parent it created to Zotero's Bin, where you can restore it.
- **Your edits always win.** Fields are re-checked immediately before writing. Anything you or Zotero filled is never overwritten.
- **Checked connections.** Redirects are followed one step at a time and each target is checked, so a public page cannot send the plugin to an address on your network. Known limit: a public name that secretly points to a private address is not detected; the request would carry no cookies, and its answer is used only if it is the page you saved.
- **Untrusted content stays data.** Webpages, archived copies and PDFs are parsed without running their scripts. Text from them is inserted into the item pane as plain text, never as HTML.
- **Safe local commands.** OCR starts only fixed, known programs: Windows PowerShell running the plugin's own script, or `pdftoppm` and `tesseract`. File paths are passed as separate arguments, never through a shell, so a crafted file name cannot run commands. `-ExecutionPolicy Bypass` applies only to that single process running the plugin's bundled OCR script. It does not change your system's PowerShell settings.
- **No secrets.** The plugin holds no passwords, keys or tokens and asks for none.
- **Verifiable download.** Each release lists the XPI's SHA-256 checksum. The build is reproducible: building the same source gives byte-for-byte the same file. Zotero's automatic updates check that checksum before installing.
- **Open source.** All code is in this repository under the MIT licence.

## Reporting a security problem

Please report privately, not in a public issue. See [SECURITY.md](../SECURITY.md).
