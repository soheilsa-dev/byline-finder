/* Byline Finder: reading the front page of a PDF by its layout: title block, author lines, dates, identifiers, issuing body.
 * Pure JavaScript. Lines are {text, size, bold, y, page}. Each function returns scored candidates with evidence. */
var BylineFront = (function () {
  'use strict';
  const D = (typeof BylineDates !== 'undefined') ? BylineDates : require('./dates.js');

  // Loose accents and ligatures that PDF fonts leave behind: "J¨ulich" -> "Jülich", "ﬁlm" -> "film"
  const ACCENT = { '¨': '\u0308', '´': '\u0301', '`': '\u0300', 'ˆ': '\u0302', '˜': '\u0303', 'ˇ': '\u030C', '˚': '\u030A' };
  function tidy(s) {
    s = String(s || '');
    // Fake bold: every letter printed twice ("SSttrraaiinn")
    let w = s.replace(/\s+/g, '');
    if (w.length > 11 && (w.match(/(.)\1/gu) || []).length * 2 >= w.length * 0.9) s = s.replace(/([^\s])\1/gu, '$1');
    return s.replace(/[ﬀ-ﬆ]/g, c => c.normalize('NFKC')).replace(/([¨´`ˆ˜ˇ˚])\s?(\p{L})/gu, (_, a, l) => (l + ACCENT[a]).normalize('NFC')).replace(/\u00ad/g, '').replace(/\s+/g, ' ').trim();
  }

  const FURNITURE = /^(arxiv:|https?:|www\.|doi\b|issn|e-?issn|isbn|vol\b|no\.|page\b|p\.\s?\d|received|accepted|available online|contents lists|open access|research article|original (article|paper|research)|review article|articles?$|short communication|case report|editorial|manuscript|downloaded|copyright|©|\(c\)|distr\.|udc|удк|ббк|doctoral thesis$|master.?s thesis$|dissertation$|thesis$|tesis|supplement|suplemento|to cite|cite this|this is (an|the)|see discussions|citation|section\b|chapter\b|part\b|table of contents|contents$|índice|abstract|summary$|resumo|resumen|keywords|key words|introduction|publisher$|раздел)/i;
  const PERIODICAL = /\b(journal|revista|jurnal|revue|rivista|zeitschrift|bulletin|vestnik|вестник|журнал|annals|proceedings|transactions|quarterly|vol\.?|volume|issue|núm|n[º°o]\.?\s*\d|№|issn|congreso|congress|conference|симпозиум)\b/i;
  const AFFIL = /(@|\b(universit\w*|universidad\w*|università|université|univerzit\w*|uniwersytet\w*|üniversitesi|departa?ment\w*|dept|dipartimento|département|faculty|facultad|faculdade|fakultas|fakultät|school|institut\w*|college|hospital|clinic|laborator\w*|centre|center|centro|academy|e-?mail|correspond\w*|affiliation|street|road|avenue|p\.?o\.? box|program studi|jurusan|magister|orcid|ltd|inc|gmbh|division|ministry|council)\b|университет|институт|кафедра|факультет|академ|大学|大學|研究|학교)/i;
  const ABSTRACT = /^(abstract|abstrak|résumé|resumen?|resumo|r\s?esumo|zusammenfassung|riassunto|özet|streszczenie|аннотация|анотація|summary|synopsis|(?:\d+\.?|[ivx]+\.)?\s*introducci[oó]n|key ?words|palabras clave|palavras.chave|introduction|1\.?\s+introduction|要旨|摘要|초록|چکیده|الملخص)\b/iu;
  const DOC_WORDS = /\b(report|guide|guidelines?|book|results?|record|rounds?|match|bulletin|programs?|programmes?|plan|policy|strategy|statement|questionnaire|survey|statistics|sheet|updated?|table|figure|version|draft|edition|press|release|summary|fact|notes?|minutes|agenda|act|law|decree|public|national|international|annual|quarterly|monthly|series|working|paper|discussion|technical|thesis|dissertation|master|bachelor|doctor|science|sciences|medicine|engineering|education|management|economics|history|studies|theory|analysis|complexity|media|health|social|sea|city|state|county|region|river|railway|rail|council|elections?|eleições|municipais|preventiva|praktis|teori|the|of|for|in|on|with|to|from|a|an|und|der|die|das|des|du|de la|del|dan|dengan|et|pour|para|sobre|entre)\b/i;

  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordsOf = s => (String(s).match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) || []);
  // \b only knows a-z: "Söder" would end in the word "der"
  const plain = s => s.normalize('NFKD').replace(/\p{M}/gu, '').replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/ß/g, 'ss').replace(/ł/g, 'l').replace(/ı/g, 'i').replace(/đ/g, 'd');
  const letters = s => (String(s).match(/\p{L}/gu) || []).length;

  /** Font size most of the text is set in. */
  function bodySize(pages) {
    let n = new Map();
    for (let p of pages.slice(0, 4)) for (let l of p) { let k = Math.round((l.size || 0) * 2) / 2; n.set(k, (n.get(k) || 0) + l.text.length); }
    return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 10;
  }

  /** Neighbouring lines in the same type form one block. */
  function blocks(page, ocr) {
    let out = [];
    for (let l of page) {
      let b = out[out.length - 1], tol = ocr ? (l.size || 10) * 0.3 : 0.7;
      let gap = b ? Math.abs((l.y ?? 0) - (b.last.y ?? 0)) : 0;
      if (b && Math.abs(b.size - l.size) < tol && !!b.bold === !!l.bold && (l.y === undefined || gap < Math.max(12, l.size * 2.6)) && !FURNITURE.test(l.text) && !FURNITURE.test(b.last.text) && !ABSTRACT.test(l.text)) { b.lines.push(l); b.last = l; }
      else out.push({ lines: [l], last: l, size: l.size || 0, bold: l.bold, first: l });
    }
    return out.map((b, i) => ({ ...b, i, text: joinLines(b.lines.map(l => l.text)) }));
  }
  function joinLines(ls) {
    return tidy(ls.reduce((a, b) => (/\p{Ll}[-‐]$/u.test(a) && /^\p{Ll}/u.test(b) ? a.slice(0, -1) + b : `${a} ${b}`), ''));
  }

  /** Title candidates from the first page (second page when the first is a cover sheet with little text). */
  function titles(pages, { ocr = false } = {}) {
    let body = bodySize(pages), out = [];
    pages.slice(0, 2).forEach((page, pi) => {
      let bs = blocks(page, ocr), max = Math.max(0, ...bs.filter(b => letters(b.text) > 3).map(b => b.size)), abs = bs.findIndex(b => ABSTRACT.test(b.text));
      bs.forEach((b, i) => {
        let t = b.text, w = wordsOf(t).length, n = letters(t);
        if (n < 6 || w > 45 || t.length > 330 || /^\W*\d[\d\s.,/-]*$/.test(t)) return;
        let s = 30 - pi * 18;
        s += Math.min(34, 34 * (b.size - body) / Math.max(4, body * 0.7));
        if (b.size >= max - 0.7) s += 12;
        if (b.bold) s += 6;
        s += w >= 5 ? 12 : w >= 3 ? 5 : /[\p{Script=Han}\p{Script=Hangul}]/u.test(t) && n > 7 ? 10 : -12;
        if (FURNITURE.test(t)) s -= 40;
        if (PERIODICAL.test(t)) s -= w < 9 ? 38 : 8;
        if (AFFIL.test(t)) s -= w < 12 ? 24 : 8;
        if (D.findDates(t).length) s -= w < 9 ? 14 : 4;
        if (/^\p{Ll}/u.test(t)) s -= 14;
        if ((t.match(/\d/g) || []).length > n * 0.4) s -= 30; // table row
        if (!b.bold && b.size <= body + 0.7 && w > 15) s -= 15;
        if (/[.;,]$/.test(t) && b.size <= body + 0.7) s -= 14;
        if (/[.!?]\s+\p{Lu}.*[.!?]\s+\p{Lu}/u.test(t)) s -= 18; // running text
        if ((t.match(/[=∑∫≤≥〉◆|]/g) || []).length) s -= 25;
        let nm = nameLine(t); if (nm) s -= nm.marks || nm.initials || nm.length > 1 ? 30 : b.size >= max - 0.7 && b.size > body + 2 ? 0 : 22;
        if (abs > 0 && i > abs) s -= 25; else if (abs > 0) s += 5;
        let after = bs.slice(i + 1, i + 4).map(x => x.text);
        if (after.slice(0, 2).some(x => nameLine(x))) s += 16;
        if (after.some(x => AFFIL.test(x))) s += 6;
        if (bs[i - 1] && /^titl?e?l?:?$|^title\b/i.test(bs[i - 1].text)) s += 40;
        s -= Math.min(10, i * 0.8);
        out.push({ text: t, score: Math.round(s), page: pi, block: b, prev: bs[i - 1], next: bs[i + 1], after: bs[i + 2] });
      });
    });
    out.sort((a, b) => b.score - a.score);
    return out.map(c => ({ ...c, text: cleanTitle(withSubtitle(c, body)) }));
  }

  function withSubtitle(c, body) {
    let n = c.next, u = c.prev;
    // The larger line above is the main title, this block its subtitle
    if (u && u.size > c.block.size + 3 && letters(u.text) > 5 && wordsOf(u.text).length < 14 && !FURNITURE.test(u.text) && !PERIODICAL.test(u.text) && !AFFIL.test(u.text) && !/\d{4}|section|special report/i.test(u.text) && c.text.length < 200) return `${u.text.replace(/[:.]$/, '')}: ${c.text}`;
    if (!n || c.text.length > 160 || nameLine(n.text) || AFFIL.test(n.text) || FURNITURE.test(n.text) || ABSTRACT.test(n.text) || PERIODICAL.test(n.text) || D.findDates(n.text, { allowYearOnly: true }).length) return c.text;
    let w = wordsOf(n.text).length;
    if (w < 3 || w > 25 || n.size < body + 0.8 || n.size < c.block.size * 0.45) return c.text;
    return /[:：–—-]$/.test(c.text) ? `${c.text} ${n.text}` : `${c.text}: ${n.text}`;
  }

  function cleanTitle(t) {
    return t.replace(/^title:?\s+(?=\p{Lu})/iu, '').replace(/^(?:doctoral|master.?s|phd)\s+(?:thesis|dissertation)\s+(?=\p{Lu})/iu, '').replace(/^(?:udc|удк)\s*[\d.:+=\s-]+/i, '').replace(/^\d{3}\.?\d*[:+]?\s+(?=\p{Lu})/u, '')
      .replace(/\s*[*†‡∗]+$/, '').replace(/([\p{Ll})])\s?\d$/u, '$1').trim();
  }

  // ---------------- people ----------------

  /** Names in one author line, or null when the line is anything else. */
  function nameLine(line) {
    let s = tidy(line);
    if (!s || s.length > 420 || FURNITURE.test(s) || ABSTRACT.test(s)) return null;
    let marks = /[\p{L}.][\d*†‡§¶∗#⁰¹²³⁴-⁹]|[*†‡§¶∗]/u.test(s);
    s = s.replace(/^(?:©|\(c\))\s*(?:\d{4}\s*(?:г\.?)?)?\s*/iu, '').replace(/\([^)]*\)/g, ' ').replace(/\b(orcid|id)\b\s*[\d-]{6,}[\dX]?/gi, ' ')
      .replace(/(?<=[\p{L}.])\s*[\d*†‡§¶∗#⁰¹²³⁴-⁹]+(?:\s*,\s*[\d*†‡§¶∗#a-f⁰¹²³⁴-⁹]+)*(?=[\s,;&]|$)/gu, ' ').replace(/[*†‡§¶∗•·|]/g, ',').replace(/,\s*[a-f](?=\s|,|$)/g, ',')
      .replace(/(\p{Script=Cyrillic})[a-z](?=[\s,]|$)/gu, '$1').replace(/^(by|authors?:?|autor(?:es|a)?:?|von|oleh:?|par|по:?)\s+/i, '')
      .replace(/,?\s*\b(ph\.?d|m\.?d|m\.?sc|b\.?sc|m\.?p\.?h|m\.?a|dr|prof|assoc\. prof|senior member,? ieee|member,? ieee|ieee|rn|msn|mba)\b\.?/gi, ' ').replace(/\s+,/g, ',').replace(/(,\s*)+/g, ', ').replace(/\s+/g, ' ').replace(/^[\s,;]+|[\s,;&]+$/g, '');
    if (!s || /\d/.test(s) || /@|https?:|[?!:]/.test(s) || AFFIL.test(s) || PERIODICAL.test(s)) return null;
    let surnameFirst = /^\p{Lu}[\p{L}'’-]+,\s+(\p{Lu}\.\s?-?){1,3}(,|;|$)/u.test(s) && !/;/.test(s) ? s.match(/\p{Lu}[\p{L}'’-]+,\s+(?:\p{Lu}\.\s?-?){1,3}/gu) : null;
    // "Barbara da Cunha Arantes e Silva": a link word before a single surname belongs to the name
    if (/,/.test(s)) s = s.replace(/ (e|y) (?=\p{Lu}[\p{L}’'-]+\s*(?:,|$))/gu, ' \u0001$1\u0002');
    let parts = (surnameFirst || D.splitNames(s)).map(p => p.replace(/\u0001(.)\u0002/g, '$1 ').trim()).filter(Boolean);
    if (!parts.length || parts.length > 40) return null;
    let people = [];
    for (let p of parts) {
      let q = p.replace(/^(?:and|und|et|y|e|dan|i|и|та)\s+/i, '');
      if (DOC_WORDS.test(plain(q).replace(/(?<!\p{L})\p{Lu}\.?(?!\p{L})/gu, ' ')) || wordsOf(q).length > 6) return null;
      let n = D.parseName(q);
      if (n.error || n.org || !n.lastName || letters(n.lastName) < 2) return null;
      people.push({ creatorType: 'author', firstName: n.firstName, lastName: n.lastName });
    }
    // One capitalised pair could be a place or a heading: the caller checks for support
    return Object.assign(people, { marks, initials: /(^|[\s,])\p{Lu}\.(\s?-?\p{Lu}\.)*\s?\p{Lu}[\p{L}]/u.test(s) });
  }

  /** Author lines right below (or just above) the title, across several lines and columns. */
  function authors(pages, title, { info = '', fullText = '' } = {}) {
    if (!title) return null;
    let page = pages[title.page] || [], last = page.indexOf(title.block.last), first = page.indexOf(title.block.first), found = [], ev = [], support = 0;
    let start = last + 1, misses = 0;
    for (let i = start; i < page.length && i < start + 26; i++) {
      let t = page[i].text;
      if (ABSTRACT.test(t) && (found.length || i > start + 3)) { if (found.length) support++; break; }
      // a list broken over two lines: "… S.K. DUTTA," / "LUNGMUANA, B.U. CHOUDHURY"
      let joined = /[,&]$|\b(and|dan|et|y|e|и)$/i.test(t.trim()) && page[i + 1] ? `${t} ${page[i + 1].text}` : null;
      let n = (joined && nameLine(joined)) || nameLine(t);
      if (n) { if (joined && nameLine(joined)) i++; found.push(...n); ev.push(t); if (n.marks) support++; if (n.initials) support++; if (n.length > 1) support++; misses = 0; continue; }
      if (AFFIL.test(t)) { if (found.length) support++; if (t.length > 160 && found.length) break; misses++; continue; } // affiliation between two authors
      if (found.length && ++misses > 3) break;
      if (!found.length && ++misses > 7) break;
    }
    if (!found.length) for (let l of page.slice(Math.max(0, first - 3), first).reverse()) { let n = nameLine(l.text); if (n) { found = [...n]; ev = [l.text]; support += n.marks ? 1 : 0; break; } }
    if (!found.length) return null;
    let names = found.filter((a, i) => found.findIndex(b => b.lastName.toLowerCase() === a.lastName.toLowerCase() && b.firstName[0] === a.firstName[0]) === i);
    // The name is printed again elsewhere: running head, citation line, e-mail address, document properties
    let again = n => fullText.split(new RegExp(`${esc(n.firstName)}\\s+${esc(n.lastName)}`, 'i')).length > 2 || new RegExp(`${esc(n.lastName.toLowerCase())}[\\w.]*@|@?[\\w.]*${esc(n.lastName.toLowerCase())}\\d*@`).test(fullText);
    if (names.every(again)) support++;
    // Words that the text also uses in lower case ("railroad", "steppe") are not names
    let common = n => { let w = `${n.firstName} ${n.lastName}`.split(/[\s-]+/).filter(x => x.length > 3); return w.length && w.filter(x => new RegExp(`(?<![\\p{L}@._-])${esc(x.toLowerCase())}(?![\\p{L}@._])`, 'u').test(fullText)).length >= Math.ceil(w.length / 2); };
    names = names.filter(n => !common(n) && !(title.text.toLowerCase().includes(n.lastName.toLowerCase()) && title.text.toLowerCase().includes(n.firstName.toLowerCase())));
    if (!names.length) return null;
    if (names.length === 1 && info && info.toLowerCase().includes(names[0].lastName.toLowerCase())) support += 2;
    return { creators: names, evidence: ev.join(' / ').slice(0, 200), support };
  }

  // ---------------- dates ----------------

  const PUBLISHED = /(first published|published(?: online)?|publication date|date of publication|date of issue|date issued|issued(?: on)?|released?|release date|available online|publicado(?: en| em)?|publicación|publicação|publié(?: le)?|veröffentlicht|erschienen|pubblicato|diterbitkan|yayın(?:lanma)?(?: tarihi)?|опубликован\p{L}*|дата публикации|發行|发布|公開日?|発行日?|dated|date|datum|data|tanggal|fecha|distr\.:? \w+)\s*[:.]?\s*(?:on\s+)?(?:\p{L}+,?\s+)?$/iu;
  const OTHER_DATE = /\b(received|accepted|submitted|revised|reviewed|updated|amended|effective|valid|expires?|due|accessed|retrieved|printed|downloaded|recibido|aceptado|recebido|aceito|diterima|meeting|agenda|held|conference|workshop|webinar|event|board|born|deadline|approved)\b/i;

  /** Dates on the front pages (and the last page), with what they mean. */
  function dates(pages, { now, lang = '', fullText = '' } = {}) {
    let out = [], order = numericOrder(pages), opt = { now, order }, today = now || new Date();
    let add = (score, date, source, evidence) => Math.abs(Date.UTC(date.y, (date.m || 1) - 1, date.d || 1) - today) > 3 * 864e5 && out.push({ score, date, source, evidence: tidy(evidence).slice(0, 200) });
    let use = pages.slice(0, 3).concat(pages.length > 3 ? [pages[pages.length - 1]] : []);
    use.forEach((page, pi) => {
      page.forEach((l, i) => {
        let t = tidy(l.text); if (t.length > 230) return;
        let near = [page[i - 1], page[i - 2]].filter(Boolean).map(x => x.text).join(' ');
        for (let f of D.findDates(t, opt)) {
          let before = D.latinDigits(t).slice(0, f.index), rest = (before + ' ' + D.latinDigits(t).slice(f.index + f.raw.length)).replace(/\b(version|v\.?)\s*[\d.]+|draft|final|\b\p{L}+day\b|[|,•·–\-().:]/giu, ' ').trim();
          if (/arxiv:\s*[\w./-]+\s*(v\d+)?/i.test(t)) { add(84, f, 'arXiv stamp', t); continue; }
          if (OTHER_DATE.test(before.slice(-60)) && !/\bfirst published\b/i.test(before)) continue;
          let run = `${tidy((page[i - 1] || {}).text)} ${before}`;
          if (/\bpublished\b.{0,200}\bon\s*$/i.test(run) && run.length < 330 && !/\b(was|were|is|has|which|that|article)\b/i.test(run)) { add(86, f, 'publication statement', run + f.raw); continue; }
          if (PUBLISHED.test(before) || (/^\s*$/.test(before) && PUBLISHED.test((page[i - 1] || {}).text || ''))) { add(/first published/i.test(before) ? 93 : /\b(dated?|datum|data|fecha|tanggal)\b/i.test(before) ? 78 : 90, f, 'labelled publication date in document', t); continue; }
          let edge = i < 9 || i > page.length - 7;
          if (PERIODICAL.test(t) && edge && pi < 2 && t.length < 170) { add(82, f, 'journal header', t); continue; }
          if (pi === 0 && f.precision !== 'year' && rest.length < 4 && !OTHER_DATE.test(near)) { add(74, f, 'stand-alone date on first page', t); continue; }
          if (pi === 0 && f.precision !== 'year' && wordsOf(rest).length <= 3 && i < 14 && !OTHER_DATE.test(near)) { add(64, f, 'date with place on first page', t); continue; }
          if (pi === 0 && f.precision === 'day' && i < 10 && /[|•]\s*$/.test(t.slice(0, f.index)) && /^\s*[|•]/.test(t.slice(f.index + f.raw.length))) { add(66, f, 'date in the header of the first page', t); continue; }
          if (pi === 0 && f.precision === 'day' && f.index < 45 && /[–—-]\s*\p{Lu}/u.test(t.slice(f.index + f.raw.length, f.index + f.raw.length + 6))) add(66, f, 'dateline in document', t);
        }
        // Year only: "Vol 37 · Supl. 1 2026", "Södertörn University 2017", "© 2019"
        let y = [...t.matchAll(/(?<![\d./-])((?:19|20)\d{2})(?![\d/]|-\d)/g)].map(m => m[1]);
        if (!y.length || D.findDates(t, opt).length) return;
        let year = D.parseDate(y[y.length - 1], opt); if (!year) return;
        if (/©|\(c\)|copyright/i.test(t)) add(60, year, 'copyright year in document', t);
        else if ((i < 9 || i > page.length - 7) && /\b(vol\.?|volume|v\.|n[oº°.]+|núm|issue|issn|anno|año|№|pp?\.)\s*[\d(]/i.test(t) && pi < 2 && t.length < 170) add(70, year, 'journal header', t);
        else if (pi === 0 && wordsOf(t).length <= 3 && y.length === 1 && !OTHER_DATE.test(near)) add(62, year, 'year on first page', t);
      });
    });
    return out;
  }

  /** 28/02/2022 anywhere on the front pages settles how 05/02/2022 is read. */
  function numericOrder(pages) {
    let dmy = 0, mdy = 0;
    for (let l of pages.slice(0, 5).flat()) for (let m of l.text.matchAll(/(?<![\d/.-])(\d{1,2})([/.-])(\d{1,2})\2(?:19|20)\d{2}(?!\d)/g)) { if (+m[1] > 12 || m[2] === '.') dmy++; else if (+m[3] > 12) mdy++; }
    return dmy && !mdy ? 'dmy' : mdy && !dmy ? 'mdy' : null;
  }

  /** Latest year up to now that the text names at least three times, or null. */
  function latestYear(text, now = new Date()) {
    let n = {}, max = now.getUTCFullYear();
    for (let m of String(text || '').matchAll(/(?<![\d.,/:-])((?:19|20)\d{2})(?![\d/]|[.,:]\d)/g)) if (+m[1] <= max) n[m[1]] = (n[m[1]] || 0) + 1;
    let years = Object.keys(n).filter(y => n[y] >= 3).map(Number);
    return years.length ? Math.max(...years) : null;
  }

  // ---------------- identifiers ----------------

  function cleanDoi(s) {
    s = s.replace(/[.,;:\]}>'"”’]+$/, '').replace(/\/(full|abstract|pdf|epdf|meta)$/i, '').replace(/(\.pdf|\?.*)$/i, '');
    while (s.endsWith(')') && s.split('(').length < s.split(')').length) s = s.slice(0, -1);
    return s;
  }

  /** DOI, arXiv, ISSN and ISBN printed on the front pages, in running heads, or on the last page; never from the reference list. */
  function identifiers(pages, allText) {
    let dois = new Map(), note = (d, w) => dois.set(d, (dois.get(d) || 0) + w), out = {};
    pages.slice(0, 5).forEach((p, pi) => {
      let refs = p.findIndex(l => /^(references|bibliography|literature|works cited|daftar pustaka|referencias|referências|литература|список литературы)\b/i.test(l.text));
      p.slice(0, refs < 0 ? undefined : refs).forEach(l => {
        for (let m of l.text.matchAll(/\b(10\.\d{4,9}\/[^\s"<>]+)/g)) !/(n{3}|x{3,}|0{6,})$/i.test(m[1]) && note(cleanDoi(m[1]), pi === 0 ? 5 : pi === 1 ? 2 : 1);
      });
    });
    let best = [...dois.entries()].sort((a, b) => b[1] - a[1]);
    if (best[0] && best[0][1] >= 2 && !(best[1] && best[1][1] === best[0][1] && best[0][1] < 5)) out.doi = best[0][0];
    out.otherDois = best.map(b => b[0]).filter(d => d !== out.doi);
    let front = pages.slice(0, 2).flat().map(l => l.text).join('\n');
    let ax = front.match(/arxiv:\s*((?:[a-z-]+(?:\.[A-Z]{2})?\/\d{7})|\d{4}\.\d{4,5})(v\d+)?/i); if (ax) out.arxiv = ax[1];
    let issn = front.match(/\bISSN\b[^\d]{0,14}(\d{4}-\d{3}[\dXx])/i); if (issn && issnValid(issn[1])) out.issn = issn[1].toUpperCase();
    out.isbns = [...new Set([...String(allText || front).matchAll(/ISBN(?:-1[03])?[^\d]{0,14}([0-9Xx][0-9Xx\s‐–-]{8,17}[0-9Xx])/gi)].map(m => isbnValid(m[1])).filter(Boolean))].slice(0, 6);
    return out;
  }
  function issnValid(s) { let d = s.replace('-', '').toUpperCase(); return [...d].reduce((a, c, i) => a + (c === 'X' ? 10 : +c) * (8 - i), 0) % 11 === 0; }
  function isbnValid(s) {
    let d = s.replace(/[^0-9X]/gi, '').toUpperCase();
    if (d.length === 10) return [...d].reduce((a, c, i) => a + (c === 'X' ? 10 : +c) * (10 - i), 0) % 11 === 0 ? d : null;
    if (d.length === 13 && /^97[89]\d+$/.test(d)) return [...d].reduce((a, c, i) => a + c * (i % 2 ? 3 : 1), 0) % 10 === 0 ? d : null;
    return null;
  }

  // ---------------- issuing body ----------------

  /** Organisation printed on the cover and repeated in the document. */
  function issuer(pages, fullText) {
    let low = tidy(fullText || pages.flat().map(l => l.text).join(' ')).toLowerCase(), best = null;
    for (let l of (pages[0] || []).slice(0, 45)) {
      let t = tidy(l.text).replace(/^(the|for more information.*|contact:?)\s+/i, '').replace(/[,.;:]+$/, ''), w = wordsOf(t).length;
      if (w < 2 || w > 9 || /\d|@|www|https?:|\bof the$/.test(t) || !D.looksLikeOrg(t) || !/^\p{Lu}/u.test(t) || PERIODICAL.test(t) || /\b(report|guide|plan|review|strategy|survey|statistics|election|statement|against|between|declaration|programme|program|action|member|agenda|department of labor statistics report|by|is|are|was|we|our|this|their)\b/i.test(t)) continue;
      let n = low.split(t.toLowerCase()).length - 1;
      if (n >= 3 && (!best || n > best.n)) best = { name: t, evidence: l.text, n };
    }
    return best;
  }

  return { tidy, titles, authors, dates, latestYear, identifiers, issuer, nameLine, cleanDoi, isbnValid, issnValid, bodySize, FURNITURE, PERIODICAL, AFFIL };
})();
if (typeof module === 'object' && module.exports) module.exports = BylineFront;
