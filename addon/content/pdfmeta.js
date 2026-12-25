/* Byline Finder: bibliographic details from a PDF's own evidence (front pages, XMP, document info).
 * Pure JavaScript. Input comes from Zotero.PDFWorker.getRecognizerData() (first 5 pages, with font sizes). */
var BylinePDF = (function () {
  'use strict';
  const D = (typeof BylineDates !== 'undefined') ? BylineDates : require('./dates.js');
  const F = (typeof BylineFront !== 'undefined') ? BylineFront : require('./pdffront.js');

  /** Recognizer data -> pages of {text, size, bold, y} lines. */
  function pagesFromRecognizer(data) {
    return (data.pages || []).map(page => {
      let out = [];
      let walk = (x) => {
        if (!Array.isArray(x)) return;
        // a line is an array of word arrays whose last element is the text
        if (x.length && Array.isArray(x[0]) && typeof x[0][13] === 'string') {
          let text = x.map(w => w[13] + (w[5] ? ' ' : '')).join('').replace(/\s+/g, ' ').trim();
          text = F.tidy(text);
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

  const isbnValid = F.isbnValid, cleanDoi = F.cleanDoi;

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

  function sameStart(a, b) {
    let k = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''), x = k(a), y = k(b), n = Math.min(x.length, y.length, 24);
    return n > 5 && (x.slice(0, n) === y.slice(0, n) || x.includes(y) || y.includes(x));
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
    let ranked = F.titles(pages, { ocr: input.ocr }), top = ranked[0] || null;
    let docTitle = top && top.score >= 30 && top.text.length >= 4 ? top.text : '';
    let infoTitle = !JUNK_TITLE.test(info.Title || '') ? (info.Title || '').trim() : '';
    let xmpTitle = !JUNK_TITLE.test(xmp.title || '') ? (xmp.title || '').trim() : '';
    let inText = (t) => t && frontText.toLowerCase().replace(/\s+/g, ' ').includes(t.toLowerCase().replace(/\s+/g, ' ').slice(0, 40));
    let words = t => (t.match(/[\p{L}\p{N}]+/gu) || []).length;
    // Document properties often hold the journal or a template name: they must agree with the page or be a full title
    let trusted = t => t && inText(t) && words(t) >= 3 && !F.FURNITURE.test(t) && !(F.PERIODICAL.test(t) && words(t) < 9) && (!docTitle || top.score < 60 || sameStart(t, docTitle) || words(t) >= 6);
    if (trusted(xmpTitle)) set('title', xmpTitle, 'XMP dc:title (found in document text)');
    else if (trusted(infoTitle)) set('title', infoTitle, 'PDF document properties title (found in document text)');
    else if (docTitle) set('title', docTitle, 'title block on first page');
    else if (infoTitle && words(infoTitle) >= 3) set('title', infoTitle, 'PDF document properties title');
    if (info.Title && !fields.title?.includes(info.Title) && JUNK_TITLE.test(info.Title)) notes.push(`Ignored document-properties title "${info.Title}"`);

    // ---- Identifiers ----
    let ids = F.identifiers(pages, input.fullText ? input.fullText.slice(0, 60000) + '\n' + input.fullText.slice(-6000) : ''), doi = null, doiSource = null;
    if (xmp.doi) { doi = cleanDoi(xmp.doi.replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '')); doiSource = 'XMP metadata'; }
    if (!doi && ids.doi) { doi = ids.doi; doiSource = 'front pages'; }
    if (!doi && ids.arxiv) { doi = `10.48550/arXiv.${ids.arxiv}`; doiSource = 'arXiv number on first page'; }
    let allDois = [...new Set([...allLines.map(l => l.text).join(' ').matchAll(/\b(10\.\d{4,9}\/[^\s"<>]+)/g)].map(m => cleanDoi(m[1])))];
    if (!doi && allDois.length) notes.push(`DOI(s) found only away from the title page or in the bibliography (${allDois.slice(0, 3).join(', ')}); not used because they may identify cited works`);
    if (ids.issn) set('ISSN', ids.issn, 'ISSN printed on front page');

    let isbn = xmp.isbn && isbnValid(xmp.isbn);
    if (!isbn) {
isbn = ids.isbns[0];
    }
    if (isbn) set('ISBN', isbn, 'ISBN printed in document (checksum valid)');

    // ---- Organisation / publisher / report number ----
    let publisher = null, aboutOrg = null;
    for (let l of front.slice(0, 400)) {
      let m = l.text.match(/\b(?:published|publisher|issued)(?:\s+by|\s*:)\s*:?\s*(?:the\s+)?(\p{Lu}[^.;,]{2,90})/iu);
      if (m && !publisher && l.text.length < 140 && /^\p{Lu}/u.test(m[1]) && m[1].split(/\s+/).length <= 9 && !/\b(in relation|under|pursuant|shall|which|this)\b/i.test(m[1]) && (D.looksLikeOrg(m[1]) || D.parseName(m[1]).error)) publisher = { name: D.cleanName(m[1].replace(/\s+(in|on)\s+\d.*$/, '')), evidence: l.text };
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
      if (m && !/crown/i.test(m[2]) && (m[2].trim().length < 4 || sameStart(m[2], fields.title || ''))) continue;
      if (m && !/crown/i.test(m[2])) { copyright = { org: D.cleanName(m[2]), year: m[1] || m[3], evidence: l.text }; break; }
      if (m && /crown/i.test(m[2])) { copyright = { org: null, year: m[1] || m[3], evidence: l.text }; break; }
    }

    // ---- Authors ----
    let creators = [], authorSource = null;
    let labelRe = /^(?:report\s+)?(authors?(?:\(s\))?|written\s+by|prepared\s+by|produced\s+by|compiled\s+by|authored\s+by|by|autor(?:es)?|penulis|oleh)(?:\s*[:\-–]\s*|\s+|$)(.*)$/i;
    for (let i = 0; i < front.length && !creators.length; i++) {
      let m = front[i].text.match(labelRe);
      if (!m || front[i].text.length > 220) continue;
      let bare = /^(by|oleh)$/i.test(m[1]), rest = m[2] || (front[i + 1] && front[i + 1].text) || '';
      let people = F.nameLine(rest.replace(/\s+(?:in|on)\s+(?:\p{L}+\s+)?\d.*$/u, ''));
      if (people && (!bare || front[i].page < 2)) { creators = [...people]; authorSource = { source: 'authorship statement in document', evidence: front[i].text + (m[2] ? '' : ' ' + rest) }; break; }
      if (bare || rest.split(/\s+/).length > 12) continue; // "by the careful selection of …" is running text
      let p = D.parseName(rest.replace(/\s+(?:for|on behalf of)\s+.*$/i, ''));
      if (!p.error && p.org) { creators = [{ creatorType: 'author', name: p.name }]; authorSource = { source: 'authorship statement in document (organisation)', evidence: front[i].text }; }
    }
    let infoAuthor = [info.Author || '', ...(xmp.creators || [])].join(' ');
    if (!creators.length || creators.length === 1) {
      let block = ranked.length && F.authors(pages, ranked.find(t => fields.title && sameStart(t.text, fields.title)) || top, { info: infoAuthor, fullText: input.fullText || frontText });
      // One unsupported pair of capitalised words may be a place or a heading
      if (block && (block.support >= 1 || (input.ocr && block.creators.length > 1)) && block.creators.length > creators.length) { creators = block.creators; authorSource = { source: 'author line by the title', evidence: block.evidence }; }
      else if (block && !creators.length) notes.push(`"${block.evidence.slice(0, 80)}" looks like a name but nothing else in the document supports it; not used`);
    }
    if (!creators.length && xmp.creators && xmp.creators.length) {
      let parsed = xmp.creators.map(c => D.parseName(c)).filter(p => !p.error)
        .map(p => p.name ? { creatorType: 'author', name: p.name } : { creatorType: 'author', firstName: p.firstName, lastName: p.lastName });
      parsed = parsed.filter(c => c.lastName || D.looksLikeOrg(c.name));
      let verified = parsed.filter(c => textHas(frontText, c));
      if (verified.length && verified.length === parsed.length) { creators = verified; authorSource = { source: 'XMP dc:creator (names found in document text)', evidence: xmp.creators.join('; ') }; }
      else if (parsed.length) notes.push(`XMP creator "${xmp.creators.join('; ')}" not found in document text; not used`);
    }
    if (info.Author) {
      let p = D.parseName(info.Author);
      let c = !p.error && (p.name ? { creatorType: 'author', name: p.name } : { creatorType: 'author', firstName: p.firstName, lastName: p.lastName });
      let ok = c && !p.single && (c.name ? c.name.length > 3 : c.lastName.length > 2) && textHas(frontText, c);
      if (ok && !creators.length) { creators = [c]; authorSource = { source: 'PDF document properties author (found in document text)', evidence: info.Author }; }
      else if (!ok) notes.push(`Ignored document-properties author "${info.Author}" (${p.error || (p.single ? 'single word, probably an account name' : 'not found in document text')})`);
    }
    let issuer = publisher || aboutOrg || (copyright && copyright.org && D.looksLikeOrg(copyright.org) ? { name: copyright.org, evidence: copyright.evidence } : null) || F.issuer(pages, input.fullText);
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
    for (let c of F.dates(pages, { now: input.now })) if (!dateCands.some(o => D.formatDate(o.date) === D.formatDate(c.date) && o.score >= c.score)) dateCands.push(c);
    // A document is not older than the years it keeps mentioning: such a date belongs to a cited or reprinted work
    let latest = F.latestYear(input.fullText || frontText, input.now);
    dateCands = dateCands.filter(c => {
      let ok = !latest || c.date.y >= latest - 1 || /labelled|statement/.test(c.source);
      if (!ok) notes.push(`${D.formatDate(c.date)} (${c.source}) not used: the text refers to ${latest}`);
      return ok;
    });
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
      title: fields.title || '',
      titleScore: top ? top.score : 0, titleMargin: ranked[1] ? top.score - ranked[1].score : 99,
      // Good enough to stand without a public record (development PDFs: about 87% right, against 76% for any title)
      titleSure: !!prov.title && (/found in document text/.test(prov.title.source) || (!!top && (top.score >= 90 || (top.score >= 60 && (!ranked[1] || top.score - ranked[1].score >= 15))))),
      titleOptions: [...new Set([fields.title, ...ranked.filter(t => t.score >= 20).slice(0, 3).map(t => t.text), xmpTitle, infoTitle].filter(t => t && t.length > 9))].slice(0, 4),
      frontText: pages.slice(0, 2).flat().map(l => l.text).join('\n').slice(0, 12000), arxiv: ids.arxiv || null, isbns: ids.isbns, pageCount: input.totalPages || pages.length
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
