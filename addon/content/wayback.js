/* Byline Finder: Internet Archive Wayback Machine fallback.
 * Uses the documented CDX API (https://github.com/internetarchive/wayback/tree/master/wayback-cdx-server)
 * and raw "id_" captures, which contain the original page without the archive toolbar.
 * Network and HTML parsing are injected so this runs in Zotero and under Node tests. */
var BylineWayback = (function () {
  'use strict';
  const D = (typeof BylineDates !== 'undefined') ? BylineDates : require('./dates.js');
  const X = (typeof BylineExtract !== 'undefined') ? BylineExtract : require('./extract.js');

  const CDX = 'https://web.archive.org/cdx/search/cdx';
  const MAX_CAPTURES = 4;

  function tsToDate(ts) { return D.parseDate(String(ts).slice(0, 8)); }

  /** Pick a few captures spread over time, oldest first (most likely to keep the original byline). */
  function sample(rows) {
    if (rows.length <= MAX_CAPTURES) return rows;
    let idx = [0, Math.floor(rows.length / 3), Math.floor(2 * rows.length / 3), rows.length - 1];
    return [...new Set(idx)].map(i => rows[i]);
  }

  /**
   * @param {string} url
   * @param {{fetchText:(u:string)=>Promise<string>, parse:(html:string)=>Document, itemTitle:string,
   *          need:{author:boolean,date:boolean}, corporateFallback?:boolean}} io
   * @returns {Promise<{author, date, knownExistedBy, capture, notes:string[]}>}
   */
  async function lookup(url, io) {
    let notes = [];
    let q = `${CDX}?url=${encodeURIComponent(url.replace(/#.*$/, ''))}&output=json&fl=timestamp,original,statuscode,mimetype&filter=statuscode:200&filter=mimetype:text/html&collapse=digest&limit=500`;
    let rows;
    try {
      let json = JSON.parse(await io.fetchText(q) || '[]');
      rows = json.slice(1).map(r => ({ timestamp: r[0], original: r[1] }));
    } catch (e) {
      return { author: null, date: null, knownExistedBy: null, capture: null, notes: [`Wayback CDX lookup failed: ${e.message}`], error: true };
    }
    if (!rows.length) return { author: null, date: null, knownExistedBy: null, capture: null, notes: ['No Wayback Machine captures of this exact URL'] };

    let result = { author: null, date: null, knownExistedBy: null, capture: null, notes };
    for (let row of sample(rows)) {
      let raw = `https://web.archive.org/web/${row.timestamp}id_/${row.original}`;
      let doc;
      try { doc = io.parse(await io.fetchText(raw)); }
      catch (e) { notes.push(`Capture ${row.timestamp} could not be read (${e.message})`); continue; }
      let captured = tsToDate(row.timestamp);
      if (!captured) continue;
      // "now" = capture day, so dates later than the capture are rejected as impossible
      let meta = X.extractWebMetadata(doc, { url: row.original, itemTitle: io.itemTitle, corporateFallback: io.corporateFallback !== false,
        now: new Date(Date.UTC(captured.y, captured.m - 1, captured.d)) });
      let sim = io.itemTitle ? X.titleSimilarity(meta.pageTitle, io.itemTitle) : 1;
      if (sim < 0.5) {
        notes.push(`Capture ${D.formatDate(captured)} has a different title ("${(meta.pageTitle || '').slice(0, 80)}"), so the URL may have been reused; ignored`);
        continue;
      }
      if (!result.knownExistedBy || D.compareDates(captured, result.knownExistedBy.date) < 0) {
        result.knownExistedBy = { value: D.formatDate(captured), date: captured, capture: raw };
      }
      if (io.need.author && !result.author && meta.author && meta.author.score >= 60) {
        result.author = { ...meta.author, source: `Wayback capture ${D.formatDate(captured)}: ${meta.author.source}`, capture: raw };
      }
      // A publication date cannot be later than the capture that shows it.
      if (io.need.date && !result.date && meta.date && D.compareDates(meta.date.date, captured) <= 0) {
        result.date = { ...meta.date, source: `Wayback capture ${D.formatDate(captured)}: ${meta.date.source}`, capture: raw };
      }
      if ((!io.need.author || result.author) && (!io.need.date || result.date)) break;
    }
    // A "publication" date later than the page's first known existence is a re-issue, not the original.
    if (result.date && result.knownExistedBy && D.compareDates(result.date.date, result.knownExistedBy.date) > 0) {
      notes.push(`Archived date ${result.date.value} (${result.date.source}) is later than the earliest capture of the same page (${result.knownExistedBy.value}), so it cannot be the original publication date; not used`);
      result.date = null;
    }
    if (io.need.date && !result.date && result.knownExistedBy) {
      notes.push(`No publication date in archived copies; the page is known to have existed by ${result.knownExistedBy.value} (earliest matching capture). Capture dates are not publication dates, so Date was left empty.`);
    }
    return result;
  }

  return { lookup, sample };
})();
if (typeof module === 'object' && module.exports) module.exports = BylineWayback;
