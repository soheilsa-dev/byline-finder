/* Byline Finder: webpage author / publication-date extraction from a parsed HTML Document.
 * Pure JavaScript (no Zotero APIs) so it runs inside Zotero and under Node tests. */
var BylineExtract = (function () {
  'use strict';
  const D = (typeof BylineDates !== 'undefined') ? BylineDates : require('./dates.js');

  // Regions whose names are never the article's own byline.
  const EXCLUDE_TAGS = new Set(['NAV', 'ASIDE', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'BUTTON', 'SELECT']); // not FORM: ASP.NET wraps whole pages in one
  const EXCLUDE_CLASS = /(^|[\s_-])(related|recommend\w*|comments?|comment-\w+|sidebar|promo|teaser|newsletter|share|sharing|social|breadcrumbs?|menu|cookie\w*|advert\w*|ads?|more-from|most-read|popular|trending|outbrain|taboola|signup|subscribe|skip-link|site-header|site-footer|global-footer|global-header|masthead|navigation|navbar|pagination|card-list|onward|read-next|also-read|you-may-like)([\s_-]|$)/i;
  const BLOCK = /^(P|DIV|LI|UL|OL|DT|DD|DL|H1|H2|H3|H4|H5|H6|TR|TD|TH|TABLE|SECTION|HEADER|FOOTER|ARTICLE|MAIN|BR|BLOCKQUOTE|FIGCAPTION|FIGURE|ADDRESS|TIME|SPAN_BLOCK)$/;

  const DATE_LABELS = [
    ['first', /\b(first|originally|initially)\s+(published|posted|issued)\b/i],
    ['published', /\b(date\s+)?(published|posted|issued|released|publication\s+date|date\s+of\s+publication|pub(?:lication)?\s+date)\b/i],
    ['modified', /\b(last\s+)?(updated|modified|edited|revised|amended|changed)\b|\bupdate\b/i],
    ['reviewed', /\b(last\s+)?(clinically\s+|medically\s+)?reviewed\b|\breview\s+date\b|\bdate\s+of\s+review\b/i],
    ['nextReview', /\bnext\s+review\b|\breview\s+due\b|\bdue\s+for\s+review\b/i],
    ['effective', /\beffective\b|\bcomes?\s+into\s+(force|effect)\b|\bvalid\s+(from|until)\b|\bapplies\s+from\b/i],
    ['accessed', /\b(accessed|retrieved|viewed|downloaded|printed)\b/i],
    ['copyright', /©|\bcopyright\b|\(c\)/i],
    ['meeting', /\bmeeting\b|\bagenda\b|\bheld\s+on\b|\bminutes\b/i],
    ['event', /\b(event|webinar|deadline|closing|closes|opens|starts|ends)\b/i],
    ['received', /\b(received|accepted|submitted)\b/i]
  ];

  const ARTICLE_TYPES = /^(Article|NewsArticle|ReportageNewsArticle|AnalysisNewsArticle|OpinionNewsArticle|BlogPosting|SocialMediaPosting|LiveBlogPosting|TechArticle|ScholarlyArticle|MedicalScholarlyArticle|Report|Guide|HowTo|MedicalWebPage|Thesis|Book|Chapter|PublicationIssue|CreativeWork|Legislation|Dataset|Recipe|Review|Answer|Question|Course|FAQPage|WebPage|ItemPage|AboutPage|CollectionPage|GovernmentService|Posting)$/;

  // ---------------- helpers ----------------

  function text(el) {
    return (el && el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function classIdOf(el) {
    let c = el.getAttribute && (el.getAttribute('class') || '');
    let id = el.getAttribute && (el.getAttribute('id') || '');
    let role = el.getAttribute && (el.getAttribute('role') || '');
    return `${c} ${id} ${role === 'navigation' || role === 'complementary' ? 'navigation' : ''}`;
  }

  function isExcluded(el, stopAt) {
    for (let n = el; n && n.nodeType === 1; n = n.parentNode) {
      if (n === stopAt) return false;
      if (EXCLUDE_TAGS.has(n.tagName)) return true;
      if (EXCLUDE_CLASS.test(classIdOf(n))) return true;
    }
    return false;
  }

  /** Text of an element split into lines at block boundaries, skipping excluded regions. */
  function lines(root, stopAt) {
    let out = [], cur = '';
    let flush = () => { let t = cur.replace(/\s+/g, ' ').trim(); if (t) out.push(t); cur = ''; };
    (function walk(n) {
      if (n.nodeType === 3) { cur += n.nodeValue; return; }
      if (n.nodeType !== 1) return;
      if (EXCLUDE_TAGS.has(n.tagName) || (n !== root && EXCLUDE_CLASS.test(classIdOf(n)))) return;
      let block = BLOCK.test(n.tagName);
      if (block) flush();
      for (let c of Array.from(n.childNodes)) walk(c);
      if (block) flush();
    })(root);
    flush();
    return out;
  }

  function normUrl(u) {
    try {
      let x = new URL(u);
      x.hash = '';
      return (x.host.replace(/^www\./, '') + x.pathname.replace(/\/+$/, '') + x.search).toLowerCase();
    } catch (e) { return String(u || '').toLowerCase(); }
  }

  function words(s) {
    return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 1);
  }

  /** Token overlap of two titles, 0..1, ignoring site-name suffixes like " - NHS". */
  function titleSimilarity(a, b) {
    let strip = s => String(s || '').split(/\s+[|–—-]\s+|\s+::\s+/)[0];
    let best = 0;
    for (let x of [a, strip(a)]) {
      for (let y of [b, strip(b)]) {
        let A = new Set(words(x)), B = new Set(words(y));
        if (!A.size || !B.size) continue;
        let inter = [...A].filter(w => B.has(w)).length;
        best = Math.max(best, inter / Math.min(A.size, B.size) * (Math.min(A.size, B.size) / Math.max(A.size, B.size)) ** 0.25);
      }
    }
    return best;
  }

  function classifyLabel(before) {
    let tail = before.slice(-60);
    let best = null, bestPos = -1;
    for (let [kind, re] of DATE_LABELS) {
      let g = new RegExp(re.source, 'gi'), m;
      while ((m = g.exec(tail))) {
        if (m.index >= bestPos) { bestPos = m.index; best = kind; }
        if (!m[0]) break;
      }
    }
    return best;
  }

  /** Label kind only when the label words end right before the date ("Published:", "Last updated on"). */
  function labelAtEnd(gap) {
    let tail = gap.slice(-60);
    let best = null, bestPos = -1;
    for (let [kind, re] of DATE_LABELS) {
      let m = tail.match(new RegExp(`(?:${re.source})[\\s:,.–—-]*(?:on\\s*)?$`, 'i'));
      if (m && m.index > bestPos) { best = kind; bestPos = m.index; }
    }
    return best;
  }

  // ---------------- structured data ----------------

  function metaMap(doc) {
    let map = {};
    for (let m of Array.from(doc.querySelectorAll('meta'))) {
      let k = (m.getAttribute('name') || m.getAttribute('property') || m.getAttribute('itemprop') || m.getAttribute('http-equiv') || '').trim().toLowerCase();
      let v = (m.getAttribute('content') || '').trim();
      if (!k || !v) continue;
      (map[k] = map[k] || []).push(v);
    }
    return map;
  }

  function jsonLdNodes(doc) {
    let nodes = [];
    let add = (x) => {
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) { x.forEach(add); return; }
      nodes.push(x);
      if (x['@graph']) add(x['@graph']);
      for (let k of ['mainEntity', 'mainEntityOfPage', 'hasPart', 'about']) {
        if (x[k] && typeof x[k] === 'object') add(x[k]);
      }
    };
    for (let s of Array.from(doc.querySelectorAll('script[type="application/ld+json"], script[type="application/json+ld"]'))) {
      let raw = (s.textContent || '').trim().replace(/^<!--|-->$/g, '').replace(/^\s*\/\/<!\[CDATA\[|\/\/\]\]>\s*$/g, '');
      try { add(JSON.parse(raw)); }
      catch (e) {
        try { add(JSON.parse(raw.replace(/,\s*([}\]])/g, '$1'))); } catch (e2) { /* malformed JSON-LD is ignored */ }
      }
    }
    return nodes;
  }

  function types(n) {
    let t = n['@type'];
    return (Array.isArray(t) ? t : [t]).filter(Boolean).map(String);
  }

  function ldText(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'string' || typeof v === 'number') return String(v);
    if (Array.isArray(v)) return ldText(v[0]);
    return v['@value'] || v.name || '';
  }

  function pickArticleNode(nodes, pageUrl, titles) {
    let byId = {};
    nodes.forEach(n => { if (n['@id']) byId[n['@id']] = n; });
    let candidates = nodes.filter(n => types(n).some(t => ARTICLE_TYPES.test(t)) && !types(n).some(t => /ItemList|BreadcrumbList|SiteNavigation/.test(t)));
    let target = normUrl(pageUrl);
    let score = (n) => {
      let s = 0;
      let urls = [n.url, n['@id'], ldText(n.mainEntityOfPage && (n.mainEntityOfPage['@id'] || n.mainEntityOfPage))].filter(x => typeof x === 'string');
      if (pageUrl && urls.some(u => normUrl(u.replace(/#.*$/, '')) === target)) s += 3;
      let headline = ldText(n.headline) || ldText(n.name);
      if (headline && titles.some(t => titleSimilarity(headline, t) >= 0.6)) s += 2;
      if (types(n).some(t => /WebPage|CollectionPage|AboutPage/.test(t))) s -= 1; else s += 1;
      if (n.author || n.datePublished) s += 1;
      return s;
    };
    let best = null, bestScore = -Infinity;
    for (let n of candidates) {
      let s = score(n);
      if (s > bestScore) { best = n; bestScore = s; }
    }
    // Several unmatched articles (e.g. a listing page) are ambiguous.
    let articles = candidates.filter(n => !types(n).some(t => /WebPage/.test(t)));
    if (best && bestScore < 3 && articles.length > 1) return { node: null, byId, ambiguous: true };
    return { node: best, byId, page: candidates.find(n => types(n).some(t => /WebPage/.test(t)) && n !== best) };
  }

  function ldPeople(v, byId) {
    if (!v) return [];
    let arr = Array.isArray(v) ? v : [v];
    return arr.map(x => {
      if (typeof x === 'string') return { name: x, org: false };
      if (x && x['@id'] && !x.name && byId[x['@id']]) x = byId[x['@id']];
      if (!x) return null;
      let org = types(x).some(t => /Organi[sz]ation|GovernmentOrganization|NGO|Corporation|EducationalOrganization|MedicalOrganization|NewsMediaOrganization|Hospital|CollegeOrUniversity/.test(t));
      let name = ldText(x.name) || [ldText(x.givenName), ldText(x.familyName)].filter(Boolean).join(' ');
      return name ? { name, org } : null;
    }).filter(Boolean);
  }

  // ---------------- candidates ----------------

  function toCreators(names, { org = false } = {}) {
    let creators = [], rejected = [];
    for (let n of names) {
      let raw = typeof n === 'string' ? n : n.name;
      let p = D.parseName(raw, { forceOrg: org || (n && n.org) });
      if (p.error) { rejected.push(`"${D.cleanName(raw)}": ${p.error}`); continue; }
      let c = p.name ? { creatorType: 'author', name: p.name } : { creatorType: 'author', firstName: p.firstName, lastName: p.lastName };
      let key = JSON.stringify(c).toLowerCase();
      if (!creators.some(x => JSON.stringify(x).toLowerCase() === key)) creators.push(c);
    }
    return { creators, rejected };
  }

  /** Parse a byline string such as "By Jane Doe and John Smith, Health reporter". */
  function bylineNames(s) {
    s = s.replace(/\s+/g, ' ').trim();
    let m = s.match(/^(?:(?:written|words|story|text|reporting|authored)\s+by|by|authors?\s*:|author\s+)\s*:?\s*(.+)$/i);
    let body = m ? m[1] : s;
    body = body.split(/\s+[|•·]\s+|\s+[-–—]\s+(?=\p{Lu}?\p{Ll})/u)[0];
    body = body.replace(/\b(updated|published|posted)\b.*$/i, '');
    let pieces = D.splitNames(body);
    return pieces.filter(p => !/\b(correspondent|editor|reporter|writer|journalist|contributor|columnist|analyst|staff|desk|in\s+\p{Lu}\p{L}+$)/iu.test(p) || D.looksLikeOrg(p))
      .filter(p => p.split(' ').length <= 6);
  }

  function findMain(doc) {
    let h1s = Array.from(doc.querySelectorAll('h1')).filter(h => !isExcluded(h, null) && text(h));
    let h1 = h1s[0] || null;
    let main = (h1 && h1.closest && h1.closest('article')) ||
      doc.querySelector('article') || doc.querySelector('main, [role="main"]') ||
      (h1 && h1.closest && h1.closest('main, [role="main"]')) || doc.body || doc.documentElement;
    if (h1 && !main.contains(h1)) main = doc.querySelector('main, [role="main"]') || doc.body;
    return { main, h1 };
  }

  /**
   * Extract author / date / site evidence from a webpage.
   * @param {Document} doc
   * @param {{url?: string, itemTitle?: string, corporateFallback?: boolean, now?: Date}} opts
   */
  function extractWebMetadata(doc, opts = {}) {
    let { url = '', itemTitle = '', corporateFallback = true, now } = opts;
    if (!doc || !doc.documentElement || !doc.querySelector('body, title, meta')) {
      return { pageTitle: '', author: null, authorReason: 'Page was empty or could not be parsed', reviewers: [], date: null,
        dateReason: 'Page was empty or could not be parsed', otherDates: [], websiteTitle: '', publisher: '', language: '' };
    }
    let meta = metaMap(doc);
    let m1 = k => (meta[k] || [])[0];
    let { main, h1 } = findMain(doc);
    let pageTitle = m1('citation_title') || m1('og:title') || text(h1) || text(doc.querySelector('title'));
    let titles = [itemTitle, pageTitle, text(doc.querySelector('title'))].filter(Boolean);
    let ld = pickArticleNode(jsonLdNodes(doc), url, titles);
    let node = ld.node;

    let authorCands = [];   // {score, creators, source, evidence}
    let reviewers = new Set();
    let notes = [];
    let rejectedNames = [];
    let addAuthor = (score, names, source, evidence, org) => {
      let { creators, rejected } = toCreators(names, { org });
      rejectedNames.push(...rejected.map(r => `${r} (${source})`));
      if (creators.length) authorCands.push({ score, creators, source, evidence: String(evidence).slice(0, 200) });
    };

    // 1. Scholarly / structured metadata
    if (meta.citation_author) addAuthor(95, meta.citation_author.map(a => D.splitNames(a).length > 1 && /;/.test(a) ? a : a), 'citation_author meta tag', meta.citation_author.join('; '));
    if (node) {
      let people = ldPeople(node.author || node.creator, ld.byId);
      let persons = people.filter(p => !p.org), orgs = people.filter(p => p.org);
      if (persons.length) addAuthor(90, people, 'JSON-LD author', people.map(p => p.name).join('; '));
      else if (orgs.length) addAuthor(75, orgs, 'JSON-LD author (organisation)', orgs.map(p => p.name).join('; '), true);
      ldPeople(node.reviewedBy || node.editor, ld.byId).forEach(p => reviewers.add(p.name));
    }
    for (let k of ['dc.creator', 'dcterms.creator', 'dc.contributor.author']) {
      if (meta[k]) addAuthor(72, meta[k], `${k} meta tag`, meta[k].join('; '));
    }
    for (let k of ['author', 'article:author', 'parsely-author', 'sailthru.author', 'byl', 'twitter:creator']) {
      if (!meta[k] || k === 'twitter:creator') continue;
      let vals = meta[k].filter(v => !/^https?:/.test(v));
      let names = [].concat(...vals.map(v => D.splitNames(v.replace(/^by\s+/i, ''))));
      if (names.length) addAuthor(k === 'author' ? 70 : 68, names, `${k} meta tag`, vals.join('; '));
    }

    // 2. Visible attribution inside the article
    let scope = main;
    let bylineEls = Array.from(scope.querySelectorAll('[rel~="author"], [itemprop~="author"], [class*="byline"], [class*="Byline"], [class*="author"], [class*="Author"], [id*="byline"], [data-testid*="byline"], address'))
      .filter(el => !isExcluded(el, scope) && text(el).length > 1 && text(el).length < 160);
    // keep outermost byline elements only
    bylineEls = bylineEls.filter(el => !bylineEls.some(o => o !== el && o.contains(el) && text(o).length < 160));
    // Three or more different bylines = a listing / hub page of other articles: none is this page's author
    let distinct = new Set(bylineEls.map(el => bylineNames(text(el)).join('|').toLowerCase()).filter(Boolean));
    if (distinct.size >= 3) {
      notes.push(`${distinct.size} different bylines on the page (listing of other articles); not used`);
      bylineEls = [];
    }
    for (let el of bylineEls) {
      let t = text(el);
      if (/\b(reviewed|fact[- ]?checked|edited|illustrat\w*|photograph\w*|image)\s+by\b/i.test(t)) {
        let r = t.match(/\bby\s+(.+)$/i); if (r) D.splitNames(r[1]).forEach(n => reviewers.add(D.cleanName(n)));
        continue;
      }
      if (/\b(published|posted)\s+by\b/i.test(t)) continue;
      if (/^(about the author|author information|authors?)$/i.test(t)) continue;
      let names = bylineNames(t);
      if (names.length) addAuthor(el.matches('[rel~="author"], [itemprop~="author"]') ? 86 : 84, names, 'byline on page', t);
    }

    // Text after a references / sources / related heading describes other works
    let cutRefs = ls => {
      let i = ls.findIndex(l => /^(references|sources?|bibliography|citations?|links to the (science|headlines|research)|further reading|related (articles|stories|links|content|pages)|see also|more (on|from|stories)|you may also like|read more|recommended|most read|popular)\s*:?$/i.test(l));
      return i > 0 ? ls.slice(0, i) : ls;
    };
    let mainLines = cutRefs(lines(scope, scope));
    let allLines = cutRefs(lines(doc.body || doc.documentElement, null));
    // "By X" lines near the headline
    let h1Index = h1 ? mainLines.findIndex(l => l === text(h1)) : 0;
    mainLines.slice(Math.max(0, h1Index), Math.max(0, h1Index) + 12).forEach(l => {
      if (/^by\s+\p{Lu}/u.test(l) && l.length < 120) addAuthor(80, bylineNames(l), 'byline under headline', l);
    });

    // Explicit authorship statements anywhere outside navigation / comments / related links
    let STATEMENT = /\b(?:this|the)\s+(?:page|article|content|information|leaflet|guide|resource|post|report|factsheet|fact sheet|publication|booklet|text)\s+(?:was|has\s+been|is|were)\s+(?:originally\s+)?(written|produced|authored|developed|created|prepared)\s+(?:by|with)\s+([^.;|\n]+)/i;
    let WRITTEN = /\b(?:written|authored|analysis|reported|reporting|text|words|story)\s+by\s*:?\s+([^.;|\n]+)/i;
    let pubLine = null;
    for (let l of allLines) {
      if (l.length > 400) continue;
      let m = l.match(STATEMENT);
      if (m) { addAuthor(88, D.splitNames(m[2].replace(/\s+(in|on|for)\s+(partnership|association|collaboration).*$/i, '')), 'authorship statement', l); continue; }
      m = l.match(WRITTEN);
      if (m && !/\breviewed\b/i.test(l.slice(0, m.index))) addAuthor(88, bylineNames('by ' + m[1]), 'authorship statement', l);
      let pb = l.match(/\bpublished\s+by\s*:?\s+(?:the\s+)?([^.;|\n]{3,100})/i);
      if (pb && !pubLine) pubLine = D.cleanName(pb[1]);
      let r = l.match(/\b(?:(?:medically|clinically)\s+)?(?:reviewed|fact[- ]checked|edited)\s+by\s*:?\s+([^.;|\n]+)/i);
      if (r) D.splitNames(r[1]).forEach(n => reviewers.add(D.cleanName(n)));
    }

    // Definition-list style metadata ("From: Department for Education", "Author: ...")
    let pub = null, fromOrgs = [];
    for (let el of Array.from(doc.querySelectorAll('dt, th, strong, b, span, p, div')).filter(e => e.children.length === 0 || e.tagName === 'DT')) {
      let label = text(el).replace(/:$/, '').trim().toLowerCase();
      if (!/^(from|author|authors|written by|organisation|organization|published by|publisher)$/.test(label)) continue;
      if (isExcluded(el, null)) continue;
      let next = el.nextElementSibling || (el.parentNode && el.parentNode.nextElementSibling);
      if (!next) continue;
      let links = Array.from(next.querySelectorAll('a')).map(text).filter(Boolean);
      let vals = links.length ? links : D.splitNames(text(next));
      vals = vals.filter(v => v.length < 120 && !/^(and|\d+ more)$/i.test(v));
      if (!vals.length) continue;
      if (/publish/.test(label)) { pub = pub || vals[0]; continue; }
      if (label === 'from' || /organi/.test(label)) fromOrgs.push(...vals);
      else addAuthor(87, vals, `"${label}" field on page`, `${text(el)} ${text(next)}`);
    }
    if (fromOrgs.length) addAuthor(74, [...new Set(fromOrgs)], '"From:" organisation on page (GOV.UK style)', 'From: ' + fromOrgs.join(', '), true);

    // Remove candidates that are actually reviewers (only when that is their only role)
    let reviewerKeys = new Set([...reviewers].map(r => r.toLowerCase()));
    authorCands = authorCands.map(c => {
      let kept = c.creators.filter(cr => !reviewerKeys.has((cr.name || `${cr.firstName} ${cr.lastName}`).toLowerCase()) || c.score >= 90);
      return { ...c, creators: kept };
    }).filter(c => c.creators.length);

    // Publisher (for website title and corporate fallback)
    pub = pub || pubLine;
    let publisherName = (node && ldPeople(node.publisher, ld.byId)[0] || {}).name || pub ||
      m1('citation_publisher') || m1('dc.publisher') || m1('article:publisher') && !/^https?:/.test(m1('article:publisher')) && m1('article:publisher') || '';
    let siteName = m1('og:site_name') || (node && node.isPartOf && ldText(node.isPartOf.name || node.isPartOf)) ||
      (ld.page && ld.page.isPartOf && ldText(ld.page.isPartOf.name)) || publisherName || m1('application-name') || '';
    let publisherIsOrg = !!publisherName && (node && ldPeople(node.publisher, ld.byId).some(p => p.org) || D.looksLikeOrg(publisherName) || !!pub);
    if (corporateFallback && publisherName && publisherIsOrg) {
      addAuthor(40, [publisherName], 'publisher (no individual author credited)', publisherName, true);
    }

    authorCands.sort((a, b) => b.score - a.score);
    let author = authorCands[0] || null;
    let authorReason = null;
    if (!author) {
      let bits = [];
      if (reviewers.size) bits.push(`only reviewer/editor credited (${[...reviewers].slice(0, 3).join(', ')})`);
      if (rejectedNames.length) bits.push('rejected: ' + rejectedNames.slice(0, 3).join('; '));
      bits.push(...notes);
      authorReason = 'No defensible author attribution found' + (bits.length ? ' — ' + bits.join('; ') : '');
    }

    // ---------------- dates ----------------
    let dateCands = []; // {score, date, kind, source, evidence}
    let others = [];    // modified / reviewed etc.
    let addDate = (score, value, kind, source, evidence) => {
      let d = typeof value === 'object' && value && value.y ? value : D.parseDate(value, { now });
      if (!d || d.y < 1991) return;
      let rec = { score, date: d, kind, source, evidence: String(evidence || value).slice(0, 200) };
      (kind === 'published' ? dateCands : others).push(rec);
    };

    if (node) {
      addDate(90, ldText(node.datePublished), 'published', 'JSON-LD datePublished');
      addDate(70, ldText(node.dateCreated), 'published', 'JSON-LD dateCreated');
      addDate(0, ldText(node.dateModified), 'modified', 'JSON-LD dateModified');
      addDate(0, ldText(node.lastReviewed), 'reviewed', 'JSON-LD lastReviewed');
    } else if (ld.page) {
      addDate(0, ldText(ld.page.dateModified), 'modified', 'JSON-LD dateModified');
      addDate(0, ldText(ld.page.lastReviewed), 'reviewed', 'JSON-LD lastReviewed');
    }
    const META_PUB = [
      ['govuk:first-published-at', 92], ['citation_publication_date', 90], ['citation_date', 88], ['citation_online_date', 80], ['article:published_time', 86],
      ['og:published_time', 84], ['datepublished', 85], ['dc.date.issued', 85], ['dcterms.issued', 85], ['prism.publicationdate', 85],
      ['parsely-pub-date', 80], ['sailthru.date', 74], ['publish-date', 76], ['publish_date', 76], ['pubdate', 76], ['date', 72],
      ['dc.date', 74], ['dcterms.date', 74], ['dc.date.created', 70], ['dcterms.created', 70], ['article.published', 80]
    ];
    for (let [k, s] of META_PUB) if (meta[k]) addDate(s, meta[k][0], 'published', `${k} meta tag`);
    for (let k of ['article:modified_time', 'og:updated_time', 'datemodified', 'dc.date.modified', 'dcterms.modified', 'last-modified', 'lastmod', 'govuk:updated-at', 'govuk:public-updated-at']) {
      if (meta[k]) addDate(0, meta[k][0], 'modified', `${k} meta tag`);
    }

    // <time> and microdata within the article
    for (let t of Array.from(scope.querySelectorAll('time, [itemprop="datePublished"], [itemprop="dateModified"]'))) {
      if (isExcluded(t, scope)) continue;
      let v = t.getAttribute('datetime') || t.getAttribute('content') || text(t);
      let ip = (t.getAttribute('itemprop') || '').toLowerCase();
      let ctx = `${text(t.parentNode && t.parentNode.previousElementSibling)} ${text(t.parentNode)}`;
      let before = ctx.slice(0, Math.max(0, ctx.indexOf(text(t))));
      let label = ip === 'datemodified' ? 'modified' : ip === 'datepublished' ? 'published' : classifyLabel(before || ctx) ||
        (/publish|posted|pubdate/i.test(classIdOf(t) + classIdOf(t.parentNode || t)) ? 'published' : /updat|modif/i.test(classIdOf(t) + classIdOf(t.parentNode || t)) ? 'modified' : null);
      if (t.hasAttribute('pubdate')) label = 'published';
      if (label === 'published' || label === 'first') addDate(label === 'first' ? 96 : 86, v, 'published', '<time> labelled as publication', ctx);
      else if (label) addDate(0, v, label, `<time> labelled ${label}`, ctx);
      else addDate(60, v, 'published', 'unlabelled <time> in article', ctx);
    }

    // Visible labels in article text ("First published 12 March 2017", "Page last reviewed: ...")
    // Join "Published" / "4 June 2018" pairs that sit in separate dt/dd or table cells
    let joinLabels = ls => ls.map((l, i) => (/^[\p{L}\s]{3,40}:?$/u.test(l) && ls[i + 1] && D.findDates(ls[i + 1].slice(0, 30), { now }).length) ? `${l} ${ls[i + 1]}` : l);
    let textForDates = joinLabels(mainLines).concat(scope === doc.body ? [] : joinLabels(allLines).filter(l => /reviewed|published|updated|posted/i.test(l)));
    let seen = new Set();
    for (let l of textForDates) {
      if (seen.has(l)) continue; seen.add(l);
      if (l.length > 160) continue; // labels live in short metadata lines, not prose
      let found = D.findDates(l, { now });
      let prevEnd = 0;
      for (let f of found) {
        let gap = l.slice(prevEnd, f.index);
        prevEnd = f.index + f.raw.length;
        // The label must sit right before the date: "Published: 12 March 2017", "Last updated 3 May"
        let label = labelAtEnd(gap);
        if (label === 'first') addDate(96, f, 'published', 'visible "first published" label', l);
        else if (label === 'published') addDate(88, f, 'published', 'visible "published" label', l);
        else if (label) addDate(0, f, label, `visible "${label}" label`, l);
      }
    }

    // Dateline: a line that is only a date, just under the headline ("Friday March 3 2017")
    mainLines.slice(Math.max(0, h1Index) + 1, Math.max(0, h1Index) + 8).forEach(l => {
      let f = D.findDates(l, { now });
      if (f.length === 1 && l.replace(f[0].raw, '').replace(/\b(mon|tues|wednes|thurs|fri|satur|sun)day\b|[,|•·]/gi, '').trim().length < 3) {
        addDate(78, f[0], 'published', 'dateline under headline', l);
      }
    });

    // URL path dates (/2021/03/15/)
    let um = (url || '').match(/\/((?:19|20)\d{2})[/-](0?[1-9]|1[0-2])(?:[/-](0?[1-9]|[12]\d|3[01]))?\//);
    if (um) addDate(55, um[3] ? `${um[1]}-${um[2]}-${um[3]}` : `${um[1]}-${um[2]}`, 'published', 'date in URL path', url);
    let un = (url || '').match(/\/((?:19|20)\d{2})\/([a-z]{3,9})\/(\d{1,2})\//i); // /2021/mar/12/
    if (un) addDate(55, `${un[3]} ${un[2]} ${un[1]}`, 'published', 'date in URL path', url);

    let date = chooseDate(dateCands);
    let dateReason = null;
    if (!date) {
      let kinds = [...new Set(others.map(o => o.kind))];
      dateReason = 'No publication date on page' + (kinds.length ? ` — only ${kinds.join('/')} date(s): ` +
        others.slice(0, 3).map(o => `${D.formatDate(o.date)} (${o.source})`).join(', ') : '');
    }

    let lang = (doc.documentElement && doc.documentElement.getAttribute('lang')) || m1('dc.language') || m1('og:locale') || '';

    return {
      pageTitle,
      author: author && { creators: author.creators, source: author.source, evidence: author.evidence, score: author.score },
      authorReason,
      reviewers: [...reviewers],
      date: date && { value: D.formatDate(date.date), date: date.date, source: date.source, evidence: date.evidence, score: date.score },
      dateReason,
      otherDates: others.map(o => ({ kind: o.kind, value: D.formatDate(o.date), source: o.source })),
      websiteTitle: siteName ? siteName.trim() : '',
      publisher: publisherName,
      language: lang.replace('_', '-').split(',')[0].trim()
    };
  }

  /** Best publication date; among strong candidates that disagree, the earliest is the original. */
  function chooseDate(cands) {
    if (!cands.length) return null;
    cands = cands.filter(c => c.score >= 55).sort((a, b) => b.score - a.score);
    if (!cands.length) return null;
    let top = cands[0];
    let strong = cands.filter(c => c.score >= 85);
    if (strong.length > 1) {
      let earliest = strong.reduce((a, b) => (D.compareDates(b.date, a.date) < 0 ? b : a));
      if (!D.consistent(earliest.date, top.date)) top = earliest;
    }
    // Same date with more precision from another strong source
    let precise = cands.find(c => c.score >= 70 && D.consistent(c.date, top.date) &&
      ['year', 'month', 'day'].indexOf(c.date.precision) > ['year', 'month', 'day'].indexOf(top.date.precision));
    if (precise) top = { ...top, date: precise.date, source: `${top.source} + ${precise.source}` };
    return top;
  }

  /** Whether a URL may be sent to outside services (live fetch, Wayback). */
  function isPublicUrl(u) {
    let x;
    try { x = new URL(u); } catch (e) { return false; }
    if (!/^https?:$/.test(x.protocol)) return false;
    if (x.username || x.password) return false;
    let h = x.hostname.toLowerCase();
    if (h === 'localhost' || /\.(local|localhost|internal|lan|home|corp|intranet|test)$/.test(h) || !h.includes('.')) return false;
    if (/^(10|127|0)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\.|^\[?(::1|f[cd]|fe80)/i.test(h)) return false;
    if (/(^|\.)(ezproxy|proxy|idm\.oclc|openathens|shibboleth|login|sso|auth|accounts|myaccount|portal|intranet|vle|moodle|blackboard|canvas|sharepoint|webmail|mail)\./.test(h + '.')) return false;
    if (/docs\.google\.com|drive\.google\.com|onedrive\.live\.com|dropbox\.com|1drv\.ms|teams\.microsoft\.com/.test(h)) return false;
    let q = x.search.toLowerCase();
    if (/[?&](x-amz-[a-z-]+|signature|sig|token|access_token|auth|authkey|key|apikey|api_key|session|sessionid|sid|jwt|expires|policy|key-pair-id|code|ticket|otp|password|pwd)=/.test(q)) return false;
    return true;
  }

  return { extractWebMetadata, titleSimilarity, isPublicUrl, chooseDate, lines, findMain };
})();
if (typeof module === 'object' && module.exports) module.exports = BylineExtract;
