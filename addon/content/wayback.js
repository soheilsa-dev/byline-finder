/* Byline Finder: Internet Archive Wayback Machine.
 * Uses the documented CDX API (https://github.com/internetarchive/wayback/tree/master/wayback-cdx-server)
 * and raw "id_" captures, which contain the original page without the archive toolbar.
 * Network and HTML parsing are injected so this runs in Zotero and under Node tests. */
var BylineWayback = (function () {
  'use strict';
  const D = (typeof BylineDates !== 'undefined') ? BylineDates : require('./dates.js');
  const P = (typeof BylinePage !== 'undefined') ? BylinePage : require('./page.js');
  const R = (typeof BylineRecover !== 'undefined') ? BylineRecover : require('./recover.js');

  const CDX = 'https://web.archive.org/cdx/search/cdx';

  /** A few captures spread over time, oldest first (most likely to keep the original byline). */
  function sample(rows, max = 4) {
    if (rows.length <= max) return rows;
    return [...new Set(Array.from({ length: max }, (_, i) => Math.floor(i * (rows.length - 1) / (max - 1))))].map(i => rows[i]);
  }

  async function captures(url, io) {
    let q = `${CDX}?url=${encodeURIComponent(url.replace(/#.*$/, ''))}&output=json&fl=timestamp,original,statuscode,mimetype&filter=statuscode:200&filter=mimetype:text/html&collapse=digest&limit=500`;
    return JSON.parse(await io.fetchText(q) || '[]').slice(1).map(r => ({ timestamp: r[0], original: r[1] }));
  }

  /** Read one capture; "now" is the capture day, so later dates are rejected as impossible. */
  async function readCapture(row, io, notes) {
    let captured = D.parseDate(String(row.timestamp).slice(0, 8)), raw = `https://web.archive.org/web/${row.timestamp}id_/${row.original}`;
    if (!captured) return null;
    let meta, doc;
    try {
      doc = io.parse(await io.fetchText(raw));
      meta = R.recoverPage(doc, { url: row.original, itemTitle: io.itemTitle, corporateFallback: io.corporateFallback !== false, now: new Date(Date.UTC(captured.y, captured.m - 1, captured.d)) });
    } catch (e) { notes.push(`Capture ${row.timestamp} could not be read (${e.message || e})`); return { failed: true }; }
    if (meta.rejectedPage) { notes.push(`Capture ${D.formatDate(captured)} not used: ${meta.rejectedPage}; the address may have been reused`); return null; }
    let names = [P.text(doc.querySelector('h1')), P.text(doc.querySelector('title')), meta.title && meta.title.value].filter(Boolean);
    if (io.itemTitle && names.length && Math.max(...names.map(n => P.titleSimilarity(n, io.itemTitle))) < 0.5) {
      notes.push(`Capture ${D.formatDate(captured)} has a different title ("${names[0].slice(0, 80)}"), so the address may have been reused; ignored`);
      return null;
    }
    return { captured, raw, meta };
  }

  /**
   * @param {string} url
   * @param {{fetchText:(u:string)=>Promise<string>, parse:(html:string)=>Document, itemTitle:string,
   *          need:{author:boolean,date:boolean}, corporateFallback?:boolean, max?:number}} io
   * @returns {Promise<{author, date, websiteTitle, knownExistedBy, notes:string[], error?:boolean, metas:object[]}>}
   */
  async function lookup(url, io) {
    let notes = [], out = { author: null, date: null, websiteTitle: null, knownExistedBy: null, notes, metas: [] }, rows;
    try { rows = await captures(url, io); }
    catch (e) { notes.push(`Wayback Machine could not be searched (${e.message || e})`); return { ...out, error: true }; }
    if (!rows.length) { notes.push('No Wayback Machine captures of this exact address'); return out; }

    let read = (await Promise.all(sample(rows, io.max).map(r => readCapture(r, io, notes))));
    let good = read.filter(c => c && c.meta), label = c => `Wayback capture ${D.formatDate(c.captured)}`;
    if (!good.length) return { ...out, error: read.some(c => c && c.failed) };
    let first = good[0]; // oldest first
    out.metas = good.map(c => ({ capture: c.raw, meta: c.meta }));
    out.knownExistedBy = { value: D.formatDate(first.captured), date: first.captured, capture: first.raw };
    let pick = f => { let c = good.find(x => x.meta[f] && !x.meta[f].corporate) || good.find(x => x.meta[f]); return c && { ...c.meta[f], source: `${label(c)}: ${c.meta[f].source}`, capture: c.raw }; };
    if (io.need.author) out.author = pick('author') || null;
    out.websiteTitle = pick('websiteTitle') || null;
    if (!io.need.date) return out;
    out.date = pick('date') || null;
    // A "publication" date later than the page's first known existence is a re-issue, not the original.
    if (out.date && D.compareDates(out.date.date, first.captured) > 0) {
      notes.push(`Archived date ${out.date.value} (${out.date.source}) is later than the earliest capture of the same page (${out.knownExistedBy.value}), so it cannot be the original publication date; not used`);
      out.date = null;
    }
    if (!out.date) notes.push(`No publication date in archived copies; the page is known to have existed by ${out.knownExistedBy.value} (earliest matching capture). Capture dates are not publication dates, so Date was left empty.`);
    return out;
  }

  return { lookup, sample };
})();
if (typeof module === 'object' && module.exports) module.exports = BylineWayback;
