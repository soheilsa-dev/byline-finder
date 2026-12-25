/* Byline Finder: one page in, every field out. Collects all candidates first, then resolves each field independently. */
var BylineRecover = (function () {
  'use strict';
  const D = (typeof BylineDates !== 'undefined') ? BylineDates : require('./dates.js');
  const P = (typeof BylinePage !== 'undefined') ? BylinePage : require('./page.js');
  const S = (typeof BylineStructured !== 'undefined') ? BylineStructured : require('./structured.js');
  const V = (typeof BylineVisible !== 'undefined') ? BylineVisible : require('./visible.js');
  const R = (typeof BylineResolve !== 'undefined') ? BylineResolve : require('./resolve.js');

  // Text after such a heading describes other works
  const REFERENCES = /^(references|sources?|bibliography|citations?|links to the (science|headlines|research)|further reading|related (articles|stories|links|content|pages)|see also|more (on|from|stories)|you may also like|read more|recommended|most read|popular)\s*:?$/i;
  const cutRefs = (ls, get) => { let i = ls.findIndex(l => REFERENCES.test(get(l))); return i > 0 ? ls.slice(0, i) : ls; };

  /**
   * @param {Document} doc parsed page (scripts are data here, never run)
   * @param {{url?:string, requestedUrl?:string, itemTitle?:string, corporateFallback?:boolean, now?:Date, extra?:object[]}} opts
   *   extra: candidates from the page's own public endpoints (BylineStructured.fromEndpoint)
   */
  function recoverPage(doc, opts = {}) {
    let { url = '', requestedUrl = '', itemTitle = '', corporateFallback = true, now, extra = [] } = opts;
    if (!doc || !doc.documentElement || !doc.querySelector('body, title, meta')) return empty('Page was empty or could not be parsed');
    let why = P.rejectPage(doc, { url, requestedUrl, itemTitle });
    if (why) return empty(`Not used: ${why}`, why);

    let candidates = [], notes = [], meta = S.metaMap(doc), { main, h1 } = P.findMain(doc), docTitle = P.text(doc.querySelector('title'));
    let add = c => {
      let has = c.names ? c.names.length : c.value;
      if (has) candidates.push({ confidence: 50, role: c.field, evidence: typeof c.value === 'string' ? c.value : '', ...c });
    };
    let titles = [itemTitle, (meta['og:title'] || [])[0], P.text(h1), docTitle].filter(Boolean);
    let html = doc.documentElement, lang = html.getAttribute('lang') || html.getAttribute('xml:lang') || (meta['og:locale'] || meta['content-language'] || [''])[0];
    let body = doc.body || html, all = P.lineObjects(body);
    let ctx = { doc, url, meta, main, h1, titles, now, add, note: n => notes.push(n), scope: main, lang, order: D.orderFor(lang) || orderFromPage(all), doiLinks: [], ldTypes: [],
      lines: cutRefs(main === body ? all : P.lineObjects(main), l => l.t), allLines: cutRefs(all, l => l.t).map(l => l.t), elements: P.elements(main), bodyElements: P.elements(body) };
    S.collect(ctx);
    V.collect(ctx);
    extra.forEach(add);
    if (ctx.doiLinks.length === 1) add({ field: 'doi', value: ctx.doiLinks[0], source: 'DOI link on page', confidence: 60 });
    // Numeric meta dates use the page's day/month order too
    candidates.forEach(c => { if (c.field === 'date' && typeof c.value === 'string') c.order = ctx.order; });

    let classification = P.classify(doc, { url, meta, ldTypes: ctx.ldTypes, main, h1 });
    return decide(candidates, { url, host: P.hostOf(url), docTitle, h1: P.text(h1), classification, corporateFallback, now, notes, headText: R.key(ctx.headZone.head.concat(ctx.headZone.above).filter(l => l.t.length < 260).map(l => l.t).join(' ')) });
  }

  function decide(candidates, { url, host, docTitle, h1, classification, corporateFallback, now, notes, headText }) {
    let publisher = R.resolvePublisher(candidates);
    let container = R.resolvePlain(candidates, 'container');
    if (publisher && publisher.score >= 70) candidates.push({ field: 'site', role: 'site', value: publisher.value, source: publisher.source, confidence: 60 });
    let site = R.resolveSite(candidates, { host, h1 });
    let siteNames = [site && site.value, publisher && publisher.value, ...candidates.filter(c => c.field === 'site' && !c.rejected && c.confidence >= 74).map(c => c.value)].filter(Boolean);
    let home = /^https?:\/\/[^/]+\/?$/.test(url || '');
    let listing = classification.type === 'Listing page' && classification.confidence >= 56 || home, reference = /Reference|General/.test(classification.type);
    let a = R.resolveAuthor(candidates, { siteNames, publisher, site, host, corporateFallback, notes, listing, headText });
    let d = R.resolveDate(candidates, { now, listing, reference, general: /Reference|General|Unknown/.test(classification.type) });
    let lang = R.resolvePlain(candidates, 'language');
    return {
      rejectedPage: null, classification, candidates, notes,
      title: R.resolveTitle(candidates, { docTitle, siteNames }),
      author: a.author, authorReason: a.reason, reviewers: a.reviewers,
      date: d.date, dateReason: d.reason,
      otherDates: d.others.map(o => ({ kind: o.role, value: o.text, source: o.source })),
      websiteTitle: site, publisher, container,
      doi: R.resolveId(candidates, 'doi', R.cleanDOI), isbn: R.resolveId(candidates, 'isbn', R.cleanISBN),
      language: lang && { ...lang, value: lang.value.replace('_', '-').split(',')[0].trim() }
    };
  }

  /** 28.02.2022 anywhere on the page shows that 05.02.2022 is day-first as well. */
  function orderFromPage(lines) {
    let dmy = 0, mdy = 0;
    for (let l of lines) for (let m of D.latinDigits(l.t).matchAll(/(?<![\d/.-])(\d{1,2})([/.-])(\d{1,2})\2(?:19|20)\d{2}(?!\d)/g)) { if (+m[1] > 12) dmy++; else if (+m[3] > 12) mdy++; else if (m[2] === '.') dmy += 0.5; }
    return dmy && !mdy ? 'dmy' : mdy && !dmy ? 'mdy' : null;
  }

  function empty(reason, rejectedPage = null) {
    return { rejectedPage, classification: { type: 'Unknown', confidence: 0, evidence: [] }, candidates: [], notes: [], title: null, author: null, authorReason: reason, reviewers: [], date: null, dateReason: reason,
      otherDates: [], websiteTitle: null, publisher: null, container: null, doi: null, isbn: null, language: null };
  }

  return { recoverPage };
})();
if (typeof module === 'object' && module.exports) module.exports = BylineRecover;
