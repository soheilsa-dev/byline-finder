/* Byline Finder: public registries (Crossref, DataCite, OpenAlex). Finds who published a document and when.
 * Only an identifier, or a title with author surnames, is sent. A record is accepted only when the document itself
 * confirms it: the title AND an author, or the title AND container and year. Requests are injected, so this runs in Node tests. */
var BylineLookup = (function () {
  'use strict';
  const D = (typeof BylineDates !== 'undefined') ? BylineDates : require('./dates.js');
  const P = (typeof BylinePage !== 'undefined') ? BylinePage : require('./page.js');

  const TYPES = { 'journal-article': 'journalArticle', article: 'journalArticle', 'proceedings-article': 'conferencePaper', 'conference-paper': 'conferencePaper', book: 'book', monograph: 'book', 'edited-book': 'book', 'reference-book': 'book',
    report: 'report', 'report-component': 'report', dissertation: 'thesis', 'book-chapter': 'bookSection', 'posted-content': 'preprint', preprint: 'preprint', 'peer-review': 'document', standard: 'standard', dataset: 'dataset', review: 'journalArticle', letter: 'journalArticle', editorial: 'journalArticle' };
  const DATACITE_TYPES = { JournalArticle: 'journalArticle', Preprint: 'preprint', Dissertation: 'thesis', Report: 'report', Book: 'book', BookChapter: 'bookSection', ConferencePaper: 'conferencePaper', ConferenceProceeding: 'conferencePaper', Text: 'document', Dataset: 'dataset', Software: 'computerProgram' };

  const strip = s => String(s || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
  const fold = s => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ı/g, 'i').replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/ß/g, 'ss').replace(/ð/g, 'd').replace(/æ/g, 'ae');
  const key = s => fold(s).replace(/[^\p{L}\p{N}]+/gu, '');
  const dateOf = parts => (parts && parts[0] ? D.formatDate({ y: parts[0], m: parts[1] || null, d: parts[2] || null, precision: parts[2] ? 'day' : parts[1] ? 'month' : 'year' }) : '');
  const calm = s => (/^[^\p{Ll}]+$/u.test(s) && s.length > 3 ? s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : s);

  /** One shape for every registry. `dates` keeps each date with its meaning; `date` is the one to cite. */
  function fromCrossref(w) {
    let get = k => dateOf(w[k] && w[k]['date-parts'] && w[k]['date-parts'][0]);
    let dates = { print: get('published-print'), online: get('published-online'), issued: get('issued'), posted: get('posted'), created: get('created') };
    let same = [dates.print, dates.online].filter(x => x && dates.issued && x.startsWith(dates.issued.slice(0, 4))).sort((a, b) => b.length - a.length)[0];
    let title = strip((w.title || [])[0]), sub = strip((w.subtitle || [])[0]);
    return { registry: 'Crossref', doi: w.DOI, url: w.URL || `https://doi.org/${w.DOI}`, title: sub && !key(title).includes(key(sub)) ? `${title}: ${sub}` : title, mainTitle: title,
      creators: people((w.author || []).map(a => (a.family ? { given: a.given, family: a.family } : { name: a.name }))), editors: people((w.editor || []).map(a => (a.family ? { given: a.given, family: a.family } : { name: a.name })), 'editor'),
      date: dates.issued && dates.issued.length < 10 && same && same.startsWith(dates.issued) ? same : dates.issued || dates.print || dates.online || dates.posted, dates,
      container: strip((w['container-title'] || [])[0]), publisher: w.publisher || (w.institution && w.institution[0] && w.institution[0].name) || '', volume: w.volume, issue: w.issue, pages: w.page, ISSN: (w.ISSN || [])[0], ISBN: ((w.ISBN || [])[0] || '').replace(/^.*\//, ''), language: w.language, itemType: TYPES[w.type] || 'document' };
  }

  function fromDataCite(d) {
    let a = d.attributes || {}, issued = (a.dates || []).find(x => x.dateType === 'Issued'), available = (a.dates || []).find(x => x.dateType === 'Available' || x.dateType === 'Submitted');
    let year = a.publicationYear ? String(a.publicationYear) : '', pick = [issued, available].map(x => x && D.parseDate(x.date)).find(x => x && (!year || String(x.y) === year));
    return { registry: 'DataCite', doi: a.doi, url: `https://doi.org/${a.doi}`, title: strip((a.titles || [{}])[0].title), mainTitle: strip((a.titles || [{}])[0].title), creators: people((a.creators || []).map(c => (c.familyName ? { given: c.givenName, family: c.familyName } : { name: c.name, person: c.nameType !== 'Organizational' }))), editors: [],
      date: pick ? D.formatDate(pick) : year, dates: { issued: issued && issued.date || year }, container: a.container && a.container.title || '', publisher: typeof a.publisher === 'string' ? a.publisher : a.publisher && a.publisher.name || '', language: a.language, itemType: DATACITE_TYPES[(a.types || {}).resourceTypeGeneral] || 'document' };
  }

  function fromOpenAlex(w) {
    let src = w.primary_location && w.primary_location.source || {}, doi = (w.doi || '').replace(/^https?:\/\/doi\.org\//, '');
    let b = w.biblio || {}, exact = w.publication_date && !/-01-01$/.test(w.publication_date) ? w.publication_date : String(w.publication_year || '');
    return { registry: 'OpenAlex', doi, url: w.doi || (w.primary_location && w.primary_location.landing_page_url) || w.id, title: strip(w.title || w.display_name), mainTitle: strip(w.title || w.display_name),
      creators: people((w.authorships || []).map(a => ({ name: a.raw_author_name || (a.author && a.author.display_name), person: true }))), editors: [], date: exact, dates: { issued: exact }, container: src.type === 'repository' ? '' : src.display_name || '', publisher: src.type === 'repository' ? src.display_name : src.host_organization_name || '',
      volume: b.volume, issue: b.issue, pages: b.first_page ? (b.last_page && b.last_page !== b.first_page ? `${b.first_page}-${b.last_page}` : b.first_page) : '', ISSN: src.issn_l, language: w.language, itemType: TYPES[w.type] || 'document' };
  }

  function people(list, creatorType = 'author') {
    let out = [];
    for (let a of list) {
      let c = null;
      if (a.family) c = { creatorType, firstName: calm(strip(a.given).replace(/,$/, '')), lastName: calm(strip(a.family).replace(/,$/, '')) };
      else if (a.name) { let n = D.parseName(a.name, { forceOrg: false }); c = a.person && n.lastName ? { creatorType, firstName: n.firstName, lastName: n.lastName } : { creatorType, name: strip(a.name) }; }
      if (c && !out.some(o => key((o.firstName || '') + (o.lastName || o.name)) === key((c.firstName || '') + (c.lastName || c.name)))) out.push(c);
    }
    return out;
  }

  // ---------------- does the document confirm the record? ----------------

  /**
   * @param {object} rec a normalised record
   * @param {{titles:string[], frontText:string, creators?:object[], date?:string, pageCount?:number}} doc evidence from the PDF or page
   * @returns {{ok:boolean, score:number, why:string[], reason?:string}}
   */
  function verify(rec, doc) {
    let text = key(doc.frontText || ''), raw = fold(doc.frontText || ''), why = [], t = key(rec.mainTitle || rec.title), words = P.words(rec.mainTitle || rec.title).length;
    if (!t || t.length < 6) return { ok: false, score: 0, why, reason: 'record has no usable title' };
    let sim = Math.max(0, ...(doc.titles || []).map(x => Math.max(P.titleSimilarity(rec.title, x), P.titleSimilarity(rec.mainTitle, x))));
    let printed = t.length >= 12 && text.includes(t), close = sim >= 0.86;
    if (!printed && !close) return { ok: false, score: sim, why, reason: `title differs ("${(rec.title || '').slice(0, 70)}")` };
    why.push(printed ? 'title is printed in the document' : 'title matches');
    // A review prints the title of the book it discusses
    if (/^(book|thesis)$/.test(rec.itemType) && doc.pageCount && doc.pageCount < 25 && /\b(rezension|review of|book review|reseña|recensione|compte rendu|isbn|coords?\.|buchbesprechung\w*)\b/i.test(raw.slice(0, 2500))) return { ok: false, score: 0.4, why, reason: 'the document looks like a review of this work' };
    let surnames = (rec.creators || []).map(c => fold(c.lastName || c.name)).filter(s => s.length > 1);
    let seen = surnames.filter(s => new RegExp(`(?<!\\p{L})${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?!\\p{L}{2})`, 'u').test(raw) || (s.length > 5 && text.includes(key(s))));
    let docNames = (doc.creators || []).map(c => fold(c.lastName || c.name)), clash = docNames.length > 0 && surnames.length > 0 && !docNames.some(n => surnames.some(s => s.includes(n) || n.includes(s)));
    let author = seen.length > 0 && seen.length >= Math.min(2, surnames.length);
    if (author) why.push(`author ${rec.creators.find(c => fold(c.lastName || c.name) === seen[0]).lastName || seen[0]} is named in the document`);
    let year = (rec.date || '').slice(0, 4), docYear = (doc.date || '').slice(0, 4), yearSeen = !!year && (docYear ? Math.abs(docYear - year) <= 1 : raw.includes(year));
    if (yearSeen) why.push('year agrees');
    let container = key(rec.container).length > 5 && text.includes(key(rec.container)); if (container) why.push('journal or series is named in the document');
    if (docYear && year && Math.abs(docYear - year) > 3 && !container) return { ok: false, score: 0.5, why, reason: `year differs (${year} in the registry, ${docYear} in the document)` };
    if (clash && !author) return { ok: false, score: 0.5, why, reason: 'authors differ' };
    let long = words >= 5 || t.length >= 28;
    let ok = author ? long || yearSeen || container : (container && yearSeen && long);
    let score = (printed ? 0.5 : 0.35) + (author ? 0.3 : 0) + (yearSeen ? 0.1 : 0) + (container ? 0.1 : 0);
    return { ok, score, why, reason: ok ? undefined : 'title alone is not enough proof' };
  }

  // ---------------- requests ----------------

  const API = { crossref: 'https://api.crossref.org/works', datacite: 'https://api.datacite.org/dois', openalex: 'https://api.openalex.org/works' };
  const enc = encodeURIComponent;

  /** Record for a DOI: Crossref, then DataCite (theses, reports, arXiv, Zenodo). */
  async function byDOI(doi, { fetchJSON, log = () => {} }) {
    let sources = /^10\.(48550|5281|17877|34626)\//.test(doi) ? ['datacite', 'crossref'] : ['crossref', 'datacite'];
    for (let s of sources) {
      try {
        let j = await fetchJSON(`${API[s]}/${enc(doi)}`), r = s === 'crossref' ? j && j.message && fromCrossref(j.message) : j && j.data && fromDataCite(j.data);
        if (r && r.title) { log(`${r.registry}: record for DOI ${doi}`); return r; }
      } catch (e) { log(`${s}: ${/404/.test(e.message || '') || e.status === 404 ? 'DOI not registered here' : e.message || e}`); if (e.offline) throw e; }
    }
    return null;
  }

  /**
   * Title searches, in the order they are tried. Crossref first: it covers most papers and has no daily limit.
   * OpenAlex allows only a small free daily number without an account, so it is asked only when Crossref has no match.
   */
  const SEARCH = [
    [['Crossref', (q, names) => `${API.crossref}?query.bibliographic=${enc(`${q} ${names}`.trim())}&rows=5&select=DOI,URL,title,subtitle,author,editor,issued,published-print,published-online,posted,container-title,publisher,volume,issue,page,ISSN,ISBN,type`, j => ((j.message || {}).items || []).map(fromCrossref)]],
    [['OpenAlex', q => `${API.openalex}?filter=title.search:${enc(q.replace(/[,|:]/g, ' '))}&per-page=5&select=id,doi,title,display_name,publication_date,publication_year,type,language,authorships,primary_location,biblio`, j => (j.results || []).map(fromOpenAlex)],
      ['DataCite', q => `${API.datacite}?query=${enc(`titles.title:(${q.split(' ').map(w => `"${w}"`).join(' AND ')})`)}&page[size]=5`, j => (j.data || []).map(fromDataCite)]]
  ];

  /** Records whose title resembles the given one, from one group of registries. */
  async function search(group, title, surnames, { fetchJSON, log = () => {} }) {
    let q = title.replace(/[^\p{L}\p{N}\s'’-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 220), names = surnames.slice(0, 2).join(' ');
    let all = await Promise.all(group.map(async ([name, url, map]) => {
      try { let out = map(await fetchJSON(url(q, names))) || []; log(`${name}: ${out.length} result(s)`); return out; }
      catch (e) { log(`${name}: ${e.message || e}`); if (e.offline) throw e; return []; }
    }));
    let seen = new Set();
    return all.flat().filter(r => { let k = r.doi || r.url; if (seen.has(k)) return false; seen.add(k); return true; });
  }

  /**
   * Identify a document. Identifier first; title search only when allowed.
   * @param {{doi?:string, titles:string[], creators?:object[], date?:string, frontText:string, pageCount?:number}} doc
   * @returns {Promise<{record:object|null, why:string[], how:string, log:string[], rejected:object[]}>}
   */
  async function identify(doc, { fetchJSON, allowSearch = true } = {}) {
    let lines = [], log = s => lines.push(s), rejected = [], io = { fetchJSON, log }, fail = (r, v) => rejected.push({ title: r.title, doi: r.doi, registry: r.registry, reason: v.reason });
    if (doc.doi) {
      let r = await byDOI(doc.doi, io);
      if (r) { let v = verify(r, doc); if (v.ok || (v.score >= 0.5 && v.why.length > 0 && !v.reason?.includes('differ') && !v.reason?.includes('review'))) return { record: r, why: ['DOI is printed in the document', ...v.why], how: 'identifier', log: lines, rejected }; fail(r, v); }
    }
    if (!allowSearch) return { record: null, why: [], how: '', log: lines, rejected };
    let surnames = (doc.creators || []).map(c => c.lastName).filter(Boolean);
    let titles = (doc.titles || []).filter(x => P.words(x).length >= 3 || key(x).length >= 14).slice(0, 2);
    // The published version comes before a preprint or repository copy of the same work
    let rank = x => x.v.score + (x.r.registry === 'Crossref' ? 0.06 : 0) - (/preprint|document|dataset/.test(x.r.itemType) ? 0.08 : 0) + (x.r.container ? 0.03 : 0);
    for (let group of SEARCH) for (let t of titles) {
      let ok = [];
      for (let r of await search(group, t, surnames, io)) { let v = verify(r, doc); if (v.ok) ok.push({ r, v }); else fail(r, v); }
      ok.sort((x, y) => rank(y) - rank(x));
      if (ok[0]) return { record: ok[0].r, why: ok[0].v.why, how: 'title search', log: lines, rejected };
    }
    return { record: null, why: [], how: '', log: lines, rejected };
  }

  return { identify, byDOI, verify, fromCrossref, fromDataCite, fromOpenAlex, API };
})();
if (typeof module === 'object' && module.exports) module.exports = BylineLookup;
