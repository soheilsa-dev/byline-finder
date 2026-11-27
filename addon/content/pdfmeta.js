/* Byline Finder: bibliographic details from a PDF's own evidence (front pages, XMP, document info).
 * Pure JavaScript. Input comes from Zotero.PDFWorker.getRecognizerData() (first 5 pages, with font sizes). */
var BylinePDF = (function () {
  'use strict';
  const D = (typeof BylineDates !== 'undefined') ? BylineDates : require('./dates.js');

  /** Recognizer data -> pages of {text, size, bold, y} lines. */
  function pagesFromRecognizer(data) {
    return (data.pages || []).map(page => {
      let out = [];
      let walk = (x) => {
        if (!Array.isArray(x)) return;
        // a line is an array of word arrays whose last element is the text
        if (x.length && Array.isArray(x[0]) && typeof x[0][13] === 'string') {
          let text = x.map(w => w[13] + (w[5] ? ' ' : '')).join('').replace(/\s+/g, ' ').trim();
          let size = Math.max(...x.map(w => w[4] || 0));
          if (text) out.push({ text, size, bold: x.every(w => w[9]), y: x[0][1] });
          return;
        }
        x.forEach(walk);
      };
      walk(page[2]);
      return out;
    });
  }

  function decodeXml(s) {
    return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
  }

  function parseXmp(xmp) {
    if (!xmp) return {};
    let list = (tag) => {
      let m = xmp.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
      if (!m) return [];
      let lis = [...m[1].matchAll(/<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/gi)].map(x => decodeXml(x[1].trim()));
      return lis.length ? lis : [decodeXml(m[1].trim())];
    };
    let one = (tag) => list(tag)[0] || (xmp.match(new RegExp(`${tag}="([^"]+)"`, 'i')) || [])[1];
    return {
      title: one('dc:title'), creators: list('dc:creator'), date: one('prism:publicationDate') || one('prism:coverDate'),
      dcDate: one('dc:date'), doi: one('prism:doi') || one('pdfx:doi') || one('crossmark:DOI'),
      language: one('dc:language'), publisher: one('dc:publisher'), journal: one('prism:publicationName'),
      volume: one('prism:volume'), issue: one('prism:number'), startPage: one('prism:startingPage'), endPage: one('prism:endingPage'),
      isbn: one('prism:isbn')
    };
  }

  const JUNK_TITLE = /^(microsoft (word|powerpoint)|untitled|document\d*$|presentation\d*$|slide \d+|.*\.(docx?|pptx?|pdf|indd|tex|qxd|rtf)$|^\d+$|^title$)/i;
  const AFFIL = /\b(university|universit[éeäà]|department|dept\.|school of|faculty|institute|college|hospital|centre for|center for|laboratory|lab\b|email|e-mail|@|correspond|affiliation|street|road|uk$|usa$)\b/i;
  const LOOKS_HEADER = /\b(journal|vol\.?|volume|issn|doi|www\.|https?:|©|copyright|page \d|downloaded|available online|contents lists|elsevier|springer|wiley|taylor & francis|sage|received|accepted)\b/i;

  function isbnValid(s) {
    let d = s.replace(/[^0-9X]/gi, '').toUpperCase();
    if (d.length === 10) {
      let sum = 0;
      for (let i = 0; i < 10; i++) sum += (d[i] === 'X' ? 10 : +d[i]) * (10 - i);
      return sum % 11 === 0 ? d : null;
    }
    if (d.length === 13 && /^\d+$/.test(d)) {
      let sum = 0;
      for (let i = 0; i < 13; i++) sum += +d[i] * (i % 2 ? 3 : 1);
      return sum % 10 === 0 ? d : null;
    }
    return null;
  }

  function cleanDoi(s) {
    return s.replace(/[.,;:)\]}>'"]+$/, '').replace(/\/(full|abstract|pdf|epdf)$/i, '');
  }

  function namesFromLine(line) {
    let s = line.replace(/[\d*†‡§¶]+(?=[,\s]|$)/g, ' ').replace(/\(\s*\d*\s*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s || AFFIL.test(s) || LOOKS_HEADER.test(s) || s.length > 200) return null;
    s = s.replace(/^(by|authors?:?)\s+/i, '');
    let pieces = D.splitNames(s);
    if (!pieces.length || pieces.length > 25) return null;
    let parsed = pieces.map(p => D.parseName(p));
    if (parsed.some(p => p.error || p.org || p.single)) return null; // all pieces must be personal names
    return parsed.map(p => ({ creatorType: 'author', firstName: p.firstName, lastName: p.lastName }));
  }

  function textHas(text, creator) {
    let t = text.toLowerCase();
    let last = (creator.lastName || creator.name || '').toLowerCase();
    return last.length > 1 && t.includes(last);
  }

  /**
   * @param {{pages: {text:string,size:number,bold?:boolean}[][], info?:Object, xmp?:string, fileName?:string, now?:Date}} input
   */
  function analyzePdf(input) {
    let pages = input.pages || [];
    let info = input.info || {};
    let xmp = parseXmp(input.xmp);
    let prov = {};      // field -> {source, evidence}
    let reasons = [];
    let notes = [];
    let fields = {};
    let set = (f, v, source, evidence) => {
      if (v === undefined || v === null || v === '' || fields[f]) return;
      fields[f] = typeof v === 'string' ? v.trim() : v;
      prov[f] = { source, evidence: String(evidence || v).slice(0, 200) };
    };

    let allLines = [];
    pages.forEach((p, pi) => p.forEach((l, li) => allLines.push({ ...l, page: pi, index: li })));
    let refIdx = allLines.findIndex(l => /^(references|bibliography|works cited|literature cited|reference list)\s*$/i.test(l.text));
    let front = refIdx >= 0 ? allLines.slice(0, refIdx) : allLines;
    let frontText = front.map(l => l.text).join('\n');
    let hasText = allLines.some(l => /\p{L}{3}/u.test(l.text));
    if (!hasText) {
      return { hasText: false, fields: {}, creators: [], prov: {}, reasons: ['PDF has no text layer (image-only); OCR needed'], notes, itemType: null };
    }
    let page1 = pages[0] || [];

    // ---- Title ----
    let body1 = page1.filter(l => !LOOKS_HEADER.test(l.text) && l.text.length > 2 && !/^\d+$/.test(l.text));
    let maxSize = Math.max(0, ...body1.map(l => l.size || 0));
    // OCR line heights vary with ascenders/descenders, so allow more slack for OCR text
    let tol = input.ocr ? maxSize * 0.3 : 0.6;
    let titleIdx = body1.findIndex(l => Math.abs((l.size || 0) - maxSize) < tol);
    let titleLines = [];
    for (let i = titleIdx; i >= 0 && i < body1.length && Math.abs((body1[i].size || 0) - maxSize) < tol; i++) titleLines.push(body1[i].text);
    let docTitle = titleLines.join(' ').replace(/\s+/g, ' ').trim();
    if (docTitle.length < 4 || docTitle.length > 300) docTitle = '';
    let infoTitle = !JUNK_TITLE.test(info.Title || '') ? (info.Title || '').trim() : '';
    let xmpTitle = !JUNK_TITLE.test(xmp.title || '') ? (xmp.title || '').trim() : '';
    let inText = (t) => t && frontText.toLowerCase().replace(/\s+/g, ' ').includes(t.toLowerCase().replace(/\s+/g, ' ').slice(0, 40));
    if (xmpTitle && inText(xmpTitle)) set('title', xmpTitle, 'XMP dc:title (found in document text)');
    else if (infoTitle && inText(infoTitle)) set('title', infoTitle, 'PDF document properties title (found in document text)');
    else if (docTitle) set('title', docTitle, 'largest text on first page');
    else if (infoTitle) set('title', infoTitle, 'PDF document properties title');
    if (info.Title && !fields.title?.includes(info.Title) && JUNK_TITLE.test(info.Title)) notes.push(`Ignored document-properties title "${info.Title}"`);

    // ---- Identifiers ----
    let doiSource = null, doi = null;
    if (xmp.doi) { doi = cleanDoi(xmp.doi.replace(/^doi:\s*/i, '')); doiSource = 'XMP metadata'; }
    if (!doi) {
      for (let l of front.filter(l => l.page === 0)) {
        let m = l.text.match(/\b(10\.\d{4,9}\/[^\s"<>]+)/);
        if (m) { doi = cleanDoi(m[1]); doiSource = 'first page'; break; }
      }
    }
    let allDois = [...new Set([...allLines.map(l => l.text).join(' ').matchAll(/\b(10\.\d{4,9}\/[^\s"<>]+)/g)].map(m => cleanDoi(m[1])))];
    if (!doi && allDois.length) notes.push(`DOI(s) found only away from the title page or in the bibliography (${allDois.slice(0, 3).join(', ')}); not used because they may identify cited works`);

    let isbn = xmp.isbn && isbnValid(xmp.isbn);
    if (!isbn) {
      let m = frontText.match(/ISBN(?:-1[03])?\s*(?:\(\w+\))?\s*:?\s*([0-9Xx][0-9Xx\s‐-]{8,17}[0-9Xx])/);
      if (m) isbn = isbnValid(m[1]);
    }
    if (isbn) set('ISBN', isbn, 'ISBN printed in document (checksum valid)');

    // ---- Organisation / publisher / report number ----
    let publisher = null, aboutOrg = null;
    for (let l of front.slice(0, 400)) {
      let m = l.text.match(/\b(?:published|issued)\s+by\s*:?\s+(?:the\s+)?([^.;,]{3,100})/i);
      if (m && !publisher) publisher = { name: D.cleanName(m[1].replace(/\s+(in|on)\s+\d.*$/, '')), evidence: l.text };
      let ab = l.text.match(/^About\s+(?:the\s+)?([\p{Lu}][^.:;]{2,80})$/u);
      // "About Public Health England" in a report's front matter describes the issuing body
      let abWords = ab && ab[1].trim().split(/\s+/);
      if (ab && !aboutOrg && abWords.length >= 2 && abWords.length <= 10 && abWords.every(w => /^[\p{Lu}&(]/u.test(w) || /^(of|for|and|the|in|on)$/.test(w))) {
        aboutOrg = { name: ab[1].trim(), evidence: l.text };
      }
      let r = l.text.match(/\b(?:report\s+(?:no\.?|number)|publications?\s+(?:reference|ref\.?|number)|(?:publications?\s+)?gateway\s+(?:reference|ref\.?|number)|document\s+(?:no\.?|number)|technical\s+report)\s*:?\s*([A-Z0-9][A-Za-z0-9\/._-]{1,30})/i);
      if (r && /\d/.test(r[1])) set('reportNumber', r[1], 'report/publication reference printed in document', l.text);
      let e = l.text.match(/\b((?:\d+(?:st|nd|rd|th))|first|second|third|fourth|fifth|sixth|revised|updated)\s+edition\b/i);
      if (e) set('edition', e[1], 'edition statement', l.text);
    }
    let copyright = null;
    for (let l of front) {
      let m = l.text.match(/(?:©|\(c\)|copyright)\s*((?:19|20)\d{2})?\s*,?\s*(?:the\s+)?([A-Z][^.;,©]{2,90}?)(?:\s*((?:19|20)\d{2}))?\s*(?:[.;,]|all rights|$)/i);
      if (m && !/crown/i.test(m[2])) { copyright = { org: D.cleanName(m[2]), year: m[1] || m[3], evidence: l.text }; break; }
      if (m && /crown/i.test(m[2])) { copyright = { org: null, year: m[1] || m[3], evidence: l.text }; break; }
    }

    // ---- Authors ----
    let creators = [], authorSource = null;
    let labelRe = /^(?:report\s+)?(?:authors?|written\s+by|prepared\s+by|produced\s+by|compiled\s+by|authored\s+by|by)\s*[:\-–]?\s*(.*)$/i;
    for (let i = 0; i < front.length && !creators.length; i++) {
      let m = front[i].text.match(labelRe);
      if (!m || front[i].text.length > 220) continue;
      let rest = m[1] || (front[i + 1] && front[i + 1].text) || '';
      let people = namesFromLine(rest);
      if (people) { creators = people; authorSource = { source: 'authorship statement in document', evidence: front[i].text + (m[1] ? '' : ' ' + rest) }; break; }
      let p = D.parseName(rest.replace(/\s+(?:for|on behalf of)\s+.*$/i, ''));
      if (!p.error && p.org) { creators = [{ creatorType: 'author', name: p.name }]; authorSource = { source: 'authorship statement in document (organisation)', evidence: front[i].text }; }
    }
    if (!creators.length && xmp.creators && xmp.creators.length) {
      let parsed = xmp.creators.map(c => D.parseName(c)).filter(p => !p.error)
        .map(p => p.name ? { creatorType: 'author', name: p.name } : { creatorType: 'author', firstName: p.firstName, lastName: p.lastName });
      let verified = parsed.filter(c => textHas(frontText, c));
      if (verified.length && verified.length === parsed.length) { creators = verified; authorSource = { source: 'XMP dc:creator (names found in document text)', evidence: xmp.creators.join('; ') }; }
      else if (parsed.length) notes.push(`XMP creator "${xmp.creators.join('; ')}" not found in document text; not used`);
    }
    if (!creators.length && titleLines.length) {
      let start = page1.findIndex(l => l.text === titleLines[titleLines.length - 1]);
      for (let l of page1.slice(start + 1, start + 5)) {
        let people = namesFromLine(l.text);
        if (people) { creators = people; authorSource = { source: 'author line below title', evidence: l.text }; break; }
      }
    }
    if (info.Author) {
      let p = D.parseName(info.Author);
      let c = !p.error && (p.name ? { creatorType: 'author', name: p.name } : { creatorType: 'author', firstName: p.firstName, lastName: p.lastName });
      let ok = c && !p.single && textHas(frontText, c);
      if (ok && !creators.length) { creators = [c]; authorSource = { source: 'PDF document properties author (found in document text)', evidence: info.Author }; }
      else if (!ok) notes.push(`Ignored document-properties author "${info.Author}" (${p.error || (p.single ? 'single word, probably an account name' : 'not found in document text')})`);
    }
    let issuer = publisher || aboutOrg || (copyright && copyright.org && D.looksLikeOrg(copyright.org) ? { name: copyright.org, evidence: copyright.evidence } : null);
    if (!creators.length && issuer && input.corporateFallback !== false) {
      creators = [{ creatorType: 'author', name: issuer.name }];
      authorSource = { source: 'issuing organisation named in document (no individual author credited)', evidence: issuer.evidence };
    }
    if (!creators.length) reasons.push('No author named in the document front matter');

    // ---- Date ----
    let dateCands = [];
    let other = [];
    if (xmp.date) { let d = D.parseDate(xmp.date); if (d) dateCands.push({ score: 85, date: d, source: 'XMP prism publication date', evidence: xmp.date }); }
    let frontLines = front.filter(l => l.page <= 4);
    frontLines.forEach((l, i) => {
      if (l.text.length > 220) return;
      let ctx = [frontLines[i - 1], frontLines[i - 2]].filter(Boolean).map(x => x.text).join(' ');
      for (let f of D.findDates(l.text)) {
        let before = l.text.slice(0, f.index);
        let label = null;
        if (/\b(first|originally)\s+published\b/i.test(before)) label = ['first', 92];
        else if (/\b(published|publication\s+date|date\s+of\s+(publication|issue)|issued|issue\s+date|release\s+date|date\s+published)\b/i.test(before)) label = ['published', 90];
        else if (/\b(received|accepted|submitted|revised)\b/i.test(before)) label = ['received', 0];
        else if (/\b(meeting|agenda|held|board|committee|conference|workshop|webinar|event)\b/i.test(before + ' ' + ctx)) label = ['meeting', 0];
        else if (/\b(review|next review|reviewed|updated|amended|effective|valid|expires?|due)\b/i.test(before)) label = ['review/update', 0];
        else if (/©|copyright|\(c\)/i.test(before)) label = ['copyright', 0];
        else if (/\b(accessed|retrieved|printed|downloaded)\b/i.test(before)) label = ['access', 0];
        if (label && label[1]) dateCands.push({ score: label[1], date: f, source: `"${label[0]}" date in document`, evidence: l.text });
        else if (label) other.push(`${D.formatDate(f)} (${label[0]}: "${l.text.slice(0, 80)}")`);
        else if (l.page === 0 && l.text.replace(f.raw, '').replace(/\b(version|v\.?)\s*[\d.]+|draft|final|[|,•·–-]/gi, '').trim().length < 4) {
          dateCands.push({ score: 70, date: f, source: 'stand-alone date on cover page', evidence: l.text });
        }
      }
    });
    if (copyright && copyright.year) {
      let d = D.parseDate(copyright.year);
      if (d) dateCands.push({ score: 60, date: d, source: 'copyright year in document', evidence: copyright.evidence });
    }
    for (let k of ['CreationDate', 'ModDate']) {
      if (info[k]) notes.push(`File ${k} ${String(info[k]).slice(2, 10)} ignored: file timestamps record when the PDF was made or scanned, not publication`);
    }
    dateCands.sort((a, b) => b.score - a.score);
    let best = dateCands[0] || null;
    // Among labelled publication dates, the earliest is the original publication.
    let labelled = dateCands.filter(c => c.score >= 85);
    if (labelled.length > 1) best = labelled.reduce((a, b) => (D.compareDates(b.date, a.date) < 0 ? b : a));
    if (best) {
      let precise = dateCands.find(c => c !== best && c.score >= 70 && D.consistent(c.date, best.date) &&
        ['year', 'month', 'day'].indexOf(c.date.precision) > ['year', 'month', 'day'].indexOf(best.date.precision));
      set('date', D.formatDate(precise ? precise.date : best.date), best.source, best.evidence);
    } else {
      reasons.push('No publication date stated in the document' + (other.length ? ` — other dates seen: ${other.slice(0, 3).join('; ')}` : ''));
    }

    // ---- Journal details ----
    let head = page1.slice(0, 12).concat(page1.slice(-6)).map(l => l.text).join(' \n ');
    let jm = head.match(/([A-Z][A-Za-z&,:\- ]{3,80}?)[,.]?\s+(?:Vol(?:ume)?\.?)\s*(\d+)(?:\s*[,(]?\s*(?:No\.?|Issue|Iss\.?|\()\s*(\d+)\)?)?(?:[^\n]*?\b(?:pp?\.?\s*)(\d+)\s*[-–]\s*(\d+))?/);
    if (xmp.journal) set('publicationTitle', xmp.journal, 'XMP prism:publicationName');
    else if (jm && /journal|review|bulletin|quarterly|annals|proceedings|letters|transactions|research|studies|science/i.test(jm[1])) set('publicationTitle', jm[1].replace(/\s+/g, ' ').trim(), 'journal header on first page', jm[0]);
    set('volume', xmp.volume || (jm && fields.publicationTitle && jm[2]), xmp.volume ? 'XMP prism:volume' : 'journal header on first page');
    set('issue', xmp.issue || (jm && fields.publicationTitle && jm[3]), xmp.issue ? 'XMP prism:number' : 'journal header on first page');
    if (xmp.startPage) set('pages', xmp.endPage ? `${xmp.startPage}-${xmp.endPage}` : xmp.startPage, 'XMP page range');
    else if (jm && fields.publicationTitle && jm[4]) set('pages', `${jm[4]}-${jm[5]}`, 'journal header on first page');
    if (xmp.language) set('language', xmp.language, 'XMP dc:language');

    // ---- Item type ----
    let lower = frontText.toLowerCase();
    let itemType;
    if (/\b(thesis|dissertation)\b/.test(lower) && /\b(submitted|in partial fulfil+ment|degree of|doctor of philosophy|master of|phd|msc|ma\b|mphil)\b/.test(lower)) {
      itemType = 'thesis';
      let u = front.find(l => /\buniversity\b|\bcollege\b|\binstitute of\b/i.test(l.text) && l.text.length < 120);
      if (u) set('university', u.text.replace(/^.*?\b(the\s+)?(university|college|institute)/i, (m0) => m0.replace(/^.*?(?=(the\s+)?(university|college|institute))/i, '')), 'awarding institution named on title page', u.text);
      let t = lower.match(/\b(doctor of philosophy|phd|master of \w+|msc|mphil|ma)\b/); if (t) set('thesisType', /doctor|phd/.test(t[1]) ? 'PhD thesis' : `${t[1].replace(/\b\w/g, c => c.toUpperCase())} thesis`, 'degree named on title page');
    } else if (/\b(proceedings of|conference on|symposium on|workshop on|in proceedings)\b/.test(lower)) {
      itemType = 'conferencePaper';
    } else if (fields.publicationTitle || (doi && /\b(abstract|keywords)\b/.test(lower) && /\bjournal\b/.test(lower))) {
      itemType = 'journalArticle';
    } else if (isbn && !/\b(report|guidance|briefing|strategy|policy paper|white paper)\b/.test(lower.slice(0, 3000))) {
      itemType = 'book';
    } else if (issuer || fields.reportNumber || /\b(report|guidance|briefing|strategy|framework|white paper|policy|review|evaluation|statistics|bulletin|plan)\b/.test(lower.slice(0, 2000))) {
      itemType = 'report';
    } else {
      itemType = 'document';
    }
    if (issuer) {
      if (itemType === 'report') set('institution', issuer.name, 'issuing organisation named in document', issuer.evidence);
      else if (['book', 'document', 'thesis'].includes(itemType) && itemType !== 'thesis') set('publisher', issuer.name, 'publisher named in document', issuer.evidence);
    }

    return {
      hasText: true, itemType, fields, creators, authorSource, prov, reasons, notes,
      doi: doi ? { value: doi, source: doiSource } : null,
      title: fields.title || ''
    };
  }

  /** Accept CrossRef data for a DOI only if its title matches the document's own title. */
  function verifyCrossref(work, analysis, similarity) {
    let crTitle = (work.title || [])[0] || '';
    let sim = similarity(crTitle, analysis.title || '');
    if (!analysis.title || sim < 0.7) return { ok: false, reason: `DOI metadata title "${crTitle.slice(0, 80)}" does not match the document title; DOI not used` };
    let typeMap = { 'journal-article': 'journalArticle', 'proceedings-article': 'conferencePaper', 'book': 'book', 'monograph': 'book', 'report': 'report', 'dissertation': 'thesis', 'book-chapter': 'bookSection', 'posted-content': 'preprint' };
    let parts = (work.issued && work.issued['date-parts'] && work.issued['date-parts'][0]) || [];
    let date = parts[0] ? D.formatDate({ y: parts[0], m: parts[1], d: parts[2], precision: parts[2] ? 'day' : parts[1] ? 'month' : 'year' }) : '';
    return {
      ok: true,
      itemType: typeMap[work.type] || analysis.itemType,
      creators: (work.author || []).map(a => a.family ? { creatorType: 'author', firstName: a.given || '', lastName: a.family } : a.name ? { creatorType: 'author', name: a.name } : null).filter(Boolean),
      fields: {
        title: crTitle, date, publicationTitle: (work['container-title'] || [])[0], volume: work.volume, issue: work.issue,
        pages: work.page, publisher: work.publisher, ISSN: (work.ISSN || [])[0], ISBN: (work.ISBN || [])[0], language: work.language, url: work.URL
      }
    };
  }

  return { analyzePdf, pagesFromRecognizer, parseXmp, verifyCrossref, isbnValid };
})();
if (typeof module === 'object' && module.exports) module.exports = BylinePDF;
