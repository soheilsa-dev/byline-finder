/* Byline Finder: decides each field on its own from all candidates: reject, compare, rank, explain.
 * Rejected candidates keep their reason so the pane and the report can answer "why is this blank?". */
var BylineResolve = (function () {
  'use strict';
  const D = (typeof BylineDates !== 'undefined') ? BylineDates : require('./dates.js');
  const P = (typeof BylinePage !== 'undefined') ? BylinePage : require('./page.js');
  const V = (typeof BylineVisible !== 'undefined') ? BylineVisible : require('./visible.js');
  const MIN = 55; // below this a value is shown as evidence but never written

  const nameOf = c => (c.name || `${c.firstName} ${c.lastName}`).trim();
  const key = s => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[^\p{L}\p{N}]+/gu, '');
  const reject = (c, why) => { c.rejected = c.rejected || why; };
  const live = (list, field) => list.filter(c => c.field === field && !c.rejected);

  /** Same person: equal names, or same surname and first initial. */
  function samePerson(a, b) {
    let x = P.words(nameOf(a)), y = P.words(nameOf(b));
    if (key(nameOf(a)) === key(nameOf(b))) return true;
    if (x.length < 2 || y.length < 2) return false;
    return x.every(w => y.includes(w)) || y.every(w => x.includes(w)) || (key(a.lastName) === key(b.lastName) && !!a.lastName && key(a.firstName)[0] === key(b.firstName)[0]);
  }

  // ---------------- author ----------------

  /** names -> Zotero creators; unusable names are noted on the candidate. */
  function toCreators(c) {
    let creators = [], bad = [];
    for (let n of c.names || []) {
      let raw = typeof n === 'string' ? n : n.name, p = D.parseName(raw, { forceOrg: !!(c.org || (n && n.org)) });
      if (p.error && /\s[-–—|]\s/.test(raw)) p = raw.split(/\s[-–—|]\s/).map(x => D.parseName(x)).find(x => x.firstName && x.lastName) || p; // "AeroRoutes - Jim Liu"
      if (p.error) { bad.push(`"${D.cleanName(raw).slice(0, 60)}": ${p.error}`); continue; }
      let cr = p.name ? { creatorType: 'author', name: p.name } : { creatorType: 'author', firstName: p.firstName, lastName: p.lastName };
      if (!creators.some(x => samePerson(x, cr))) creators.push(cr);
      c.anyOrg = c.anyOrg || !!p.org; c.anyPerson = c.anyPerson || !p.org; c.anySingle = c.anySingle || !!p.single;
    }
    // "Jane Doe, Fox News", "UkraineAlert by Christopher Isajiw": beside a full name, the rest is an affiliation
    let full = creators.filter(x => x.lastName);
    if (full.length && full.length < creators.length && !creators.some(x => x.name && !D.looksLikeOrg(x.name) && /[^\x00-\u024f]/.test(x.name))) creators = full;
    return { creators, bad };
  }

  function resolveAuthor(cands, { siteNames = [], publisher = null, site = null, host = '', corporateFallback = true, notes = [], listing = false, headText = '' } = {}) {
    let list = cands.filter(c => c.field === 'author'), reviewers = [], bad = [];
    for (let c of list) { let r = toCreators(c); c.creators = r.creators; r.bad.forEach(b => bad.push(`${b} (${c.source})`)); if (!r.creators.length) reject(c, r.bad[0] || 'no usable name'); }
    for (let c of list) if (/^(reviewer|editor|contributor|translator)$/.test(c.role)) { if (/reviewer|editor/.test(c.role)) reviewers.push(...c.creators.map(nameOf)); reject(c, `${c.role}, not author`); }
    reviewers = [...new Set(reviewers)];
    let isReviewer = cr => reviewers.some(r => key(r) === key(nameOf(cr)));
    let isSite = n => siteNames.some(s => key(s) && (key(s) === key(n) || (key(n).length > 5 && key(s).includes(key(n))))) || (key(n).length > 3 && host.replace(/[^a-z0-9]/g, '').startsWith(key(n)));
    for (let c of live(list, 'author')) {
      if (c.creators.every(cr => cr.name && /Wiki[mp]edia/.test(cr.name))) { reject(c, 'wiki contributors in general'); continue; }
      if (c.confidence < 95 && !/JSON-LD/.test(c.source)) { let kept = c.creators.filter(cr => !isReviewer(cr)); if (!kept.length) { reject(c, 'credited as reviewer or editor'); continue; } c.creators = kept; }
      // A site name in an author slot is the publisher speaking
      let people = c.creators.filter(cr => !isSite(nameOf(cr)));
      if (people.length && people.length < c.creators.length && people.some(p => p.lastName)) c.creators = people;
      c.creators = c.creators.map(cr => (cr.lastName && isSite(nameOf(cr)) ? { creatorType: 'author', name: nameOf(cr) } : cr));
      c.corporate = c.creators.every(cr => cr.name && (D.looksLikeOrg(cr.name) || isSite(cr.name) || c.org));
      if (c.corporate) c.confidence = Math.min(c.confidence, /From:|statement|field/.test(c.source) ? 74 : 60);
      else if (!c.visible && c.creators.every(cr => cr.name && c.anySingle) && !headText.includes(key(c.creators[0].name))) reject(c, 'single word that is not on the page: probably an account name');
      else if (c.creators.every(cr => cr.name && c.anySingle)) c.confidence = Math.min(c.confidence, c.visible ? 72 : 60); // single word: may be a nickname
    }
    for (let c of live(list, 'author')) {
      if (listing && c.visible && c.confidence < 90) reject(c, 'listing page: names belong to the listed items');
      // Page data naming someone who is also printed at the headline beats a bare name elsewhere (photographers, sources)
      else if (!c.visible && !c.corporate && c.creators.every(cr => cr.lastName && headText.includes(key(nameOf(cr))))) c.confidence = Math.max(c.confidence, 89);
    }
    let persons = live(list, 'author').filter(c => !c.corporate && c.confidence >= MIN).sort((a, b) => b.confidence - a.confidence);
    let win = persons[0] || null;
    if (win) {
      // Other sources with the same people: prefer the list that names more of them
      let agree = persons.filter(c => c !== win && c.creators.some(a => win.creators.some(b => samePerson(a, b))));
      let fuller = agree.filter(c => c.creators.length > win.creators.length && win.creators.every(w => c.creators.some(x => samePerson(x, w))) && c.confidence >= 72 && c.creators.length <= 12)[0];
      let spelled = win.creators.map(w => { let alts = [w, ...agree.flatMap(c => c.creators.filter(x => samePerson(x, w)))].filter(x => x.lastName); return alts.length ? alts.reduce((a, b) => (/^[^a-z]+$/.test(nameOf(a)) && !/^[^a-z]+$/.test(nameOf(b)) ? b : a)) : w; });
      let conflict = persons.filter(c => c !== win && !agree.includes(c) && c.confidence >= 72);
      win = { ...win, creators: fuller ? fuller.creators : spelled, confidence: Math.min(99, win.confidence + (agree.length ? 6 : 0) - (conflict.length && !win.visible && win.confidence < 95 ? 8 : 0)), agree: agree.map(c => c.source), conflict: conflict.map(c => `${c.creators.map(nameOf).join(', ')} (${c.source})`) };
    } else {
      let orgs = live(list, 'author').filter(c => c.corporate).sort((a, b) => b.confidence - a.confidence);
      if (orgs[0] && (corporateFallback || orgs[0].confidence > 60)) win = orgs[0];
      if (!win && corporateFallback && publisher && publisher.org && publisher.value && (hostFit(publisher.value, host) >= 0.4 || (site && key(site.value) === key(publisher.value)) || /statement|field/.test(publisher.source))) win = { creators: [{ creatorType: 'author', name: publisher.value }], source: 'publisher (no individual author credited)', evidence: publisher.value, confidence: 56, corporate: true };
    }
    let reason = null;
    if (!win) {
      let bits = [];
      if (reviewers.length) bits.push(`only reviewer/editor credited (${reviewers.slice(0, 3).join(', ')})`);
      if (bad.length) bits.push('rejected: ' + bad.slice(0, 3).join('; '));
      bits.push(...notes.filter(n => /byline/.test(n)));
      reason = 'No defensible author attribution found' + (bits.length ? ' — ' + bits.join('; ') : '');
    }
    return { author: win && { creators: win.creators, source: win.source, evidence: String(win.evidence || '').slice(0, 200), score: win.confidence, corporate: !!win.corporate, agree: win.agree || [], conflict: win.conflict || [] }, reason, reviewers };
  }

  // ---------------- date ----------------

  const PREC = { year: 0, month: 1, day: 2 };

  function resolveDate(cands, { now, listing = false, minYear = 1900, reference = false, general = false } = {}) {
    let list = cands.filter(c => c.field === 'date');
    for (let c of list) {
      c.date = c.value && c.value.y ? c.value : D.parseDate(c.value, { now, order: c.order });
      if (!c.date) reject(c, 'not a usable date'); else { c.text = D.formatDate(c.date); if (c.date.y < minYear) reject(c, 'implausibly early'); }
      if (/^(modified|reviewed|nextReview|effective|accessed|copyright|meeting|event|received)$/.test(c.role)) reject(c, `${c.role} date, not publication`);
    }
    let modified = list.filter(c => c.role === 'modified' && c.date), pub = live(list, 'date');
    let isMod = c => modified.some(m => m.text === c.text);
    for (let c of pub) {
      if (c.role === 'created' && !pub.some(o => o !== c && D.consistent(o.date, c.date))) c.confidence -= 6;
      if (/dateline|under the headline|unlabelled/.test(c.source) && isMod(c) && pub.some(o => !o.visible && o.text !== c.text && o.confidence >= 70)) reject(c, 'same as the modification date');
      if (reference && /dateline/.test(c.source) && c.date.y < 1995) reject(c, 'date of an event, page is younger');
      if (general && /dateline|unlabelled/.test(c.source) && (c.extra === undefined || c.extra > 0) && !pub.some(o => o !== c && !o.visible && D.consistent(o.date, c.date))) reject(c, 'a date in passing on a page that is not an article');
      if (c.role === 'generic' && isMod(c)) reject(c, 'same as the modification date');
      if (c.role === 'page' && (reference || listing)) reject(c, 'date of the web page record, not of the content');
      if (listing && !/first|"published"/.test(c.role + c.source) && c.confidence < 86) reject(c, 'listing page: dates belong to the listed items');
    }
    pub = live(list, 'date').sort((a, b) => b.confidence - a.confidence);
    let win = pub.find(c => c.role === 'first') || pub[0] || null;
    if (win && win.role !== 'first' && win.confidence < 91) {
      // A visible date by the headline that is clearly older than the page data shows a page moved from an older system
      let seen = pub.filter(c => c.visible && c.near && c.date.precision === 'day' && c.confidence >= 74);
      if (!win.visible && seen.length && seen.every(s => D.compareDates(s.date, win.date) < 0) && days(seen[0].date, win.date) > 3) win = { ...seen[0], moved: win.text };
      else if (win.visible && !win.near) { let s = pub.find(c => !c.visible && c.confidence >= 80); if (s && D.compareDates(s.date, win.date) <= 0) win = s; }
    }
    // The page's own data gives the last edit as publication date while other sources agree on an earlier day
    if (win && win.role !== 'first' && modified.some(m => m.text === win.text)) {
      let old = pub.filter(c => c.confidence >= 80 && D.compareDates(c.date, win.date) < 0 && !D.consistent(c.date, win.date));
      if (old.length > 1 && old.every(c => c.text === old[0].text)) win = old[0];
    }
    let agree = [], conflict = [];
    if (win) {
      for (let c of pub) if (c.source !== win.source) (D.consistent(c.date, win.date) || days(c.date, win.date) <= 1 ? agree : conflict).push(c);
      let precise = [win, ...agree].filter(c => D.consistent(c.date, win.date) && c.confidence >= 52).reduce((a, b) => (PREC[b.date.precision] > PREC[a.date.precision] ? b : a), win);
      if (precise !== win) win = { ...win, date: precise.date, text: precise.text, source: `${win.source} + ${precise.source}` };
      win = { ...win, confidence: Math.min(99, win.confidence + (agree.length ? 5 : 0)) };
      if (win.confidence < MIN) { let c = pub.find(x => x.text === win.text); if (c) reject(c, 'evidence too weak'); win = null; }
    }
    let others = list.filter(c => c.date && c.rejected && /date, not publication$/.test(c.rejected)), reason = null;
    if (!win) {
      let kinds = [...new Set(others.map(o => o.role))];
      reason = 'No publication date on page' + (kinds.length ? ` — only ${kinds.join('/')} date(s): ` + others.slice(0, 3).map(o => `${o.text} (${o.source})`).join(', ') : '');
    }
    return { date: win && { value: win.text, date: win.date, source: win.source, evidence: String(win.evidence || (typeof win.value === 'string' ? win.value : '')).slice(0, 200), score: win.confidence, role: win.role, agree: agree.map(c => c.source), conflict: [...new Set(conflict.map(c => `${c.text} (${c.source})`))].slice(0, 4), moved: win.moved || null }, reason, others };
  }
  function days(a, b) { return Math.abs(Date.UTC(a.y, (a.m || 1) - 1, a.d || 1) - Date.UTC(b.y, (b.m || 1) - 1, b.d || 1)) / 864e5; }

  // ---------------- website name, publisher, title, identifiers ----------------

  const LONG_SITE = 70;

  /** How well a name fits the address: letters of the name in the host, or its initials. 0..1 */
  function hostFit(name, host) {
    let labels = host.split('.').filter(x => x.length > 2 || host.split('.').length < 3).slice(0, -1).map(x => x.replace(/[^a-z0-9]/g, '')).filter(x => !/^(www|com|org|gov|co|ac|en|news|m)$/.test(x)), k = key(name).replace(/^the/, ''), w = P.words(name).filter(x => !/^(the|of|and|for|de|la|du|der|die|das)$/.test(x));
    if (!k) return 0;
    let best = 0, initials = String(name).normalize('NFKD').split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(x => x[0].toLowerCase());
    for (let h of labels) {
      if (h === k || h === 'the' + k) return 1;
      if (k.length > 2 && (h.includes(k) || (h.length > 3 && k.includes(h)))) best = Math.max(best, 0.85);
      let hit = w.filter(x => x.length > 2 && h.includes(x.slice(0, 5))).length; if (w.length && hit) best = Math.max(best, 0.4 + 0.4 * hit / w.length);
      if (initials.length > 1 && (initials.join('') === h || w.map(x => x[0]).join('') === h || h.startsWith(initials.join('')) && initials.length > 2)) best = Math.max(best, 0.9);
    }
    return best;
  }

  function resolveSite(cands, { host = '', titles = [], h1 = '' } = {}) {
    let list = cands.filter(c => c.field === 'site');
    for (let c of list) {
      let v = c.value = String(c.value || '').replace(/\s+/g, ' ').replace(/^[\s|–—:-]+|[\s|–—:,-]+$/g, '').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'")
        .replace(/\s*[-–|]?\s*(?:https?:\/\/)?www\.[\w.-]+\/?$/i, '').replace(/\s*[-–|:]\s*(?:the\s+)?official (?:web)?site$/i, '').trim();
      let parts = v.split(/\s*[|｜]\s*/).filter(Boolean);
      if (parts.length > 1) v = c.value = parts.reduce((a, b) => (hostFit(b, host) > hostFit(a, host) ? b : a));
      if (V.GENERIC.test(v) || v.length < 2) reject(c, 'generic word, not a site name');
      else if (v.length > LONG_SITE || v.split(' ').length > 9) reject(c, 'too long for a site name');
      else if (/^https?:|^[/@#]|\w\/.*\/|\.\w+\/|^www\./.test(v)) reject(c, 'address or account, not a name');
      else if (h1 && c.source !== 'og:site_name meta tag' && P.titleSimilarity(v, h1) > 0.85) reject(c, "this page's title");
      else if (D.findDates(v, { allowYearOnly: false }).length) reject(c, 'contains a date');
    }
    let ok = live(list, 'site');
    for (let c of ok) {
      let alone = !ok.some(o => o.source !== c.source && key(o.value) === key(c.value));
      if (alone && c.source === 'page title' && /^[\x00-\u024f]+$/.test(c.value) && !hostFit(c.value, host)) c.confidence -= 14;
      let bare = key(c.value) === key(host) || key(c.value) === key('www.' + host);
      c.rank = c.confidence + 22 * hostFit(c.value, host) + Math.min(16, 8 * new Set(ok.filter(o => o.source !== c.source && key(o.value) === key(c.value)).map(o => o.source)).size) - (/^www\./i.test(c.value) ? 60 : bare && /\./.test(c.value) && c.value === c.value.toLowerCase() ? 24 : 0);
    }
    ok.sort((a, b) => b.rank - a.rank);
    let win = ok[0] || null;
    if (win && win.rank < 63) { ok.forEach(c => reject(c, 'nothing else on the page supports this name')); win = null; }
    return win ? { value: win.value, source: win.source, score: Math.min(98, Math.round(win.rank)) } : null;
  }

  function resolvePublisher(cands) {
    let list = cands.filter(c => c.field === 'publisher');
    for (let c of list) {
      let v = c.value = D.cleanName(c.value);
      if (!v || /https?:|www\.|@|\.com\//.test(v) || v.length > 100) reject(c, 'address or text, not a publisher name');
      else if (/^(publisher|admin|unknown|none|null|name)$/i.test(v)) reject(c, 'placeholder');
      else if (/\b(in accordance|under|pursuant|the author|made|which|this)\b/i.test(v)) reject(c, 'part of a sentence');
    }
    let win = live(list, 'publisher').sort((a, b) => b.confidence - a.confidence)[0];
    return win ? { value: win.value, org: !!win.org || D.looksLikeOrg(win.value), source: win.source, score: win.confidence } : null;
  }

  function stripSite(title, site) {
    if (!title || !site) return title;
    for (let s of site) {
      if (!s) continue;
      let e = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      let t = title.replace(new RegExp(`(?:\\s+[–—:»•·-]+\\s+|\\s*[|｜_]\\s*)(?:[^|]{0,40}[|–—-]\\s*)?${e}\\s*$`, 'i'), '').replace(new RegExp(`^${e}\\s*[|–—:»•·-]+\\s*`, 'i'), '');
      if (t.length > 3 && t !== title) return t.trim();
    }
    return title;
  }

  function resolveTitle(cands, { docTitle = '', siteNames = [] } = {}) {
    let list = cands.filter(c => c.field === 'title');
    for (let c of list) {
      c.value = String(c.value || '').replace(/\s+/g, ' ').trim();
      if (c.value.length < 2) reject(c, 'empty');
      else if (siteNames.some(s => key(s) === key(c.value)) && P.titleSimilarity(c.value, docTitle) < 0.9) reject(c, 'name of the website');
      else if (docTitle && c.source === 'headline on page' && P.titleSimilarity(c.value, docTitle) < 0.25 && P.words(docTitle).length > 2) c.confidence = 50;
    }
    let ok = live(list, 'title');
    for (let c of ok) c.rank = c.confidence + 5 * ok.filter(o => o !== c && P.titleSimilarity(o.value, c.value) > 0.85).length;
    let win = ok.sort((a, b) => b.rank - a.rank)[0];
    let v = stripSite(win && win.rank >= 60 ? win.value : docTitle || (win && win.value) || '', siteNames);
    return v ? { value: v, source: win && win.rank >= 60 ? win.source : 'page title', score: Math.min(98, win ? win.rank : 55) } : null;
  }

  /** Clean DOI from text or link, or ''. */
  function cleanDOI(s) {
    let m = String(s || '').match(/\b(10\.\d{4,9}\/[^\s"<>&?#]+)/);
    return m ? m[1].replace(/[)\].,;:'”’]+$/, '').toLowerCase() : '';
  }
  /** Valid ISBN-10/13 with correct check digit, or ''. */
  function cleanISBN(s) {
    for (let m of String(s || '').matchAll(/(?<!\d)(97[89][\s-]?)?\d(?:[\s-]?\d){8}[\s-]?[\dXx](?!\d)/g)) {
      let d = m[0].replace(/[\s-]/g, '').toUpperCase();
      let ok = d.length === 13 ? [...d].reduce((a, c, i) => a + c * (i % 2 ? 3 : 1), 0) % 10 === 0 : d.length === 10 && [...d].reduce((a, c, i) => a + (c === 'X' ? 10 : +c) * (10 - i), 0) % 11 === 0 && !/^(\d)\1+$/.test(d);
      if (ok) return d;
    }
    return '';
  }

  function resolveId(cands, field, clean) {
    let list = cands.filter(c => c.field === field);
    for (let c of list) { let v = clean(c.value); if (v) c.value = v; else reject(c, `not a valid ${field.toUpperCase()}`); }
    let ok = live(list, field).sort((a, b) => b.confidence - a.confidence);
    if (!ok.length) return null;
    if (new Set(ok.filter(c => c.confidence >= ok[0].confidence - 5).map(c => c.value)).size > 1) { ok.forEach(c => reject(c, 'several different values')); return null; }
    return { value: ok[0].value, source: ok[0].source, score: ok[0].confidence };
  }

  function resolvePlain(cands, field) {
    let c = live(cands, field).filter(x => x.value).sort((a, b) => b.confidence - a.confidence)[0];
    return c ? { value: String(c.value).trim(), source: c.source, score: c.confidence } : null;
  }

  return { MIN, resolveAuthor, resolveDate, resolveSite, resolvePublisher, resolveTitle, resolveId, resolvePlain, cleanDOI, cleanISBN, samePerson, nameOf, key, hostFit };
})();
if (typeof module === 'object' && module.exports) module.exports = BylineResolve;
