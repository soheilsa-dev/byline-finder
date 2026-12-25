/* Byline Finder: reads a PDF attachment inside Zotero and identifies the work. Uses Zotero's own PDF worker; files never leave the computer. */
var BylinePdfRead = {
  MAX_FULLTEXT_PAGES: 40,
  CONFIDENTIAL: /\b(strictly )?(confidential|not for (distribution|circulation|publication|citation|release)|do not (cite|circulate|distribute)|internal use only|under embargo|embargoed until|streng vertraulich|confidentiel|confidencial|riservato)\b|محرمانه|机密|社外秘/i,

  pref(k) { return Zotero.Prefs.get('extensions.bylinefinder.' + k, true); },

  /** @returns {Promise<{analysis?:object, error?:string}>} */
  async analyze(att) {
    let path = await att.getFilePathAsync();
    if (!path) return { error: 'PDF file is not available locally' };
    let data;
    try { data = await Zotero.PDFWorker.getRecognizerData(att.id, false); }
    catch (e) {
      let msg = String(e && (e.message || e.name) || e);
      return { error: /password|encrypt/i.test(msg) ? 'PDF is encrypted / password-protected' : `PDF could not be read (${msg.slice(0, 120)})` };
    }
    let pages = BylinePDF.pagesFromRecognizer(data), readable = pages.some(p => p.some(l => /\p{L}{3}/u.test(l.text))), ocrNote = null, usedOcr = false, full = {};
    let xmp = await this.readXmp(path);
    if (readable) {
      try { full = await Zotero.PDFWorker.getFullText(att.id, this.MAX_FULLTEXT_PAGES, false) || {}; }
      catch (e) { Zotero.debug(`[Byline Finder] full text not read: ${e}`); }
    } else if (this.pref('ocr')) {
      let o = await BylineOCR.run(path);
      if (o.pages) { pages = o.pages; usedOcr = true; } else ocrNote = o.error;
    }
    let analysis = BylinePDF.analyzePdf({ pages, info: data.metadata || {}, xmp, fileName: PathUtils.filename(path), corporateFallback: this.pref('corporateFallback'), ocr: usedOcr, fullText: full.text || '', totalPages: full.totalPages || data.totalPages });
    if (usedOcr) analysis.notes.push('Text read with local OCR (no text layer in the PDF)');
    if (ocrNote) analysis.reasons.push(ocrNote);
    return { analysis };
  },

  /** Ask the public registries who published this document. Sends an identifier, or the title with up to two surnames; never the file or its text. */
  async identify(a) {
    let none = { record: null, why: [], how: '', log: [], rejected: [] };
    if (!a.hasText || !this.pref('useLive')) return none;
    let secret = this.CONFIDENTIAL.test((a.frontText || '').slice(0, 4000)), allowSearch = this.pref('searchPDFs') && !secret;
    try {
      let r = await BylineLookup.identify({ doi: a.doi && a.doi.value, titles: a.titleOptions, creators: a.creators, date: a.fields.date, frontText: a.frontText, pageCount: a.pageCount }, { fetchJSON: u => BylineNet.getJSON(u), allowSearch });
      if (secret) r.log.push('Marked confidential or under embargo: its title was not searched online');
      // "HTTP 503", "no connection": worth another try later
      return { ...r, retry: !r.record && r.log.some(l => /no connection|HTTP (429|5\d\d)|connection failed|did not answer/.test(l)) };
    } catch (e) { return { ...none, retry: true, log: [e.message || String(e)] }; }
  },

  /** The analysis in the shape of a page result. */
  asMeta(a) {
    let src = f => a.prov[f] || {}, org = !!a.authorSource && /issuing organisation/.test(a.authorSource.source);
    return {
      candidates: [], classification: null, notes: [],
      title: a.fields.title ? { value: a.fields.title, source: src('title').source, score: 60 } : null,
      author: a.creators.length ? { creators: a.creators, source: a.authorSource.source, evidence: a.authorSource.evidence, score: org ? 58 : 85, corporate: org } : null,
      date: a.fields.date ? { value: a.fields.date, source: src('date').source, evidence: src('date').evidence, score: 80 } : null,
      publisher: a.fields.publisher ? { value: a.fields.publisher, source: src('publisher').source, score: 60 } : null,
      doi: a.doi ? { value: a.doi.value, source: a.doi.source, score: 80 } : null, isbn: a.fields.ISBN ? { value: a.fields.ISBN, source: src('ISBN').source, score: 80 } : null,
      authorReason: a.creators.length ? null : a.reasons.find(r => /author/i.test(r)), dateReason: a.fields.date ? null : a.reasons.find(r => /date/i.test(r)), reviewers: []
    };
  },

  /** An attached PDF may be a supplement or another work: its title must be the item's title. */
  sameWork(itemTitle, a, record) {
    if (!itemTitle) return true;
    let key = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''), t = key(itemTitle);
    return (t.length > 11 && key(a.frontText).includes(t)) || [record && record.title, ...(a.titleOptions || [])].some(x => x && BylinePage.titleSimilarity(itemTitle, x) >= 0.6);
  },

  async readXmp(path) {
    try {
      let bytes = await IOUtils.read(path, { maxBytes: 60 * 1024 * 1024 }), s = new TextDecoder('latin1').decode(bytes);
      let start = s.lastIndexOf('<x:xmpmeta'), end = start < 0 ? -1 : s.indexOf('</x:xmpmeta>', start);
      return end < 0 ? '' : new TextDecoder('utf-8').decode(bytes.subarray(start, end + 12));
    } catch (e) { Zotero.debug(`[Byline Finder] document properties not read: ${e}`); return ''; }
  }
};
