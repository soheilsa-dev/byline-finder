/* Byline Finder: machine-readable evidence in a page: JSON-LD, meta tags (Open Graph, Dublin Core, citation_*),
 * microdata, RDFa, embedded application JSON, and public WordPress / oEmbed / feed answers.
 * Every finding is a candidate {field, value, role, source, selector, evidence, confidence}; nothing is decided here. */
var BylineStructured = (function () {
  'use strict';
  const D = (typeof BylineDates !== 'undefined') ? BylineDates : require('./dates.js');
  const P = (typeof BylinePage !== 'undefined') ? BylinePage : require('./page.js');

  const ARTICLE_TYPES = /^(Article|\w*NewsArticle|BlogPosting|SocialMediaPosting|LiveBlogPosting|TechArticle|\w*ScholarlyArticle|Report|Guide|HowTo|MedicalWebPage|Thesis|Book|Chapter|PublicationIssue|CreativeWork|Legislation|Dataset|Recipe|Review|\w*Review|Answer|Question|QAPage|Course|FAQPage|WebPage|ItemPage|AboutPage|ProfilePage|CollectionPage|GovernmentService|Posting|PodcastEpisode|VideoObject|Photograph)$/;
  const PAGE_TYPES = /(WebPage|CollectionPage|AboutPage|ProfilePage|FAQPage|ItemPage|QAPage)$/;
  const ORG_TYPES = /Organi[sz]ation|NGO|Corporation|Hospital|CollegeOrUniversity|Brand|Library|Newspaper|Periodical|LocalBusiness|WebSite/;
  const MAX_JSON = 4000000, MAX_NODES = 60000;

  /** All meta tags, by lower-case key. A tag with both name and property counts for both. */
  function metaMap(doc) {
    let map = {};
    for (let m of Array.from(doc.querySelectorAll('meta'))) {
      let v = (m.getAttribute('content') || m.getAttribute('value') || '').trim();
      if (!v) continue;
      let keys = new Set(['name', 'property', 'itemprop', 'http-equiv'].map(a => (m.getAttribute(a) || '').trim().toLowerCase()).filter(Boolean));
      for (let k of keys) for (let one of k.split(/\s+/)) (map[one] = map[one] || []).push(v);
    }
    return map;
  }

  // ---------------- JSON-LD ----------------

  /** Parse JSON the way sites really write it: comments, line breaks inside strings, trailing commas, stray semicolons. */
  function looseJson(raw) {
    raw = String(raw || '').trim().replace(/^<!--|-->$/g, '').replace(/^\s*(\/\/\s*|\/\*\s*)?<!\[CDATA\[(\s*\*\/)?|(\/\/\s*|\/\*\s*)?\]\]>(\s*\*\/)?\s*$/g, '').trim();
    if (!raw || raw.length > MAX_JSON) return null;
    for (let fix of [s => s, s => s.replace(/[\u0000-\u001f]+/g, ' '), s => s.replace(/[\u0000-\u001f]+/g, ' ').replace(/,\s*([}\]])/g, '$1').replace(/;\s*$/, ''),
      s => s.replace(/[\u0000-\u001f]+/g, ' ').replace(/,\s*,+/g, ',').replace(/,\s*([}\]])/g, '$1').replace(/}\s*{/g, '},{').replace(/^/, '[').replace(/$/, ']'), s => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&')]) {
      try { return JSON.parse(fix(raw)); } catch (e) { /* try the next repair */ }
    }
    return null;
  }

  function types(n) {
    let t = n['@type'] || n.type;
    return (Array.isArray(t) ? t : [t]).filter(x => typeof x === 'string').map(x => x.replace(/^.*[/#:]/, ''));
  }

  /** Text of a JSON-LD value: string, {"@value"}, {"name"}, or the first of a list. */
  function ldText(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'string' || typeof v === 'number') return decode(String(v));
    if (Array.isArray(v)) return ldText(v[0]);
    return ldText(v['@value'] || v.name || v.legalName || '');
  }
  const decode = s => s.replace(/&#0?39;|&apos;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/<[^>]{1,80}>/g, '');

  function jsonLd(doc) {
    let nodes = [], broken = 0;
    let add = (x, depth) => {
      if (!x || typeof x !== 'object' || depth > 8) return;
      if (Array.isArray(x)) { x.forEach(y => add(y, depth + 1)); return; }
      nodes.push(x);
      for (let k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'hasPart', 'about', 'subjectOf']) if (x[k] && typeof x[k] === 'object') add(x[k], depth + 1);
    };
    for (let s of Array.from(doc.querySelectorAll('script'))) {
      if (!/^application\/(ld\+json|json\+ld)/i.test((s.getAttribute('type') || '').trim())) continue;
      let raw = s.textContent, data = looseJson(raw);
      if (data) add(data, 0); else if ((raw || '').trim()) { broken++; let r = salvage(raw); if (r) nodes.push(r); }
    }
    return { nodes, broken };
  }

  /** Unparseable JSON-LD that describes one article still states its date and author; two of anything is ambiguous. */
  function salvage(raw) {
    let one = re => { let m = [...raw.matchAll(re)].map(x => x[1]); return new Set(m).size === 1 ? m[0] : ''; };
    let type = one(/"@type"\s*:\s*"((?:\w*NewsArticle|Article|BlogPosting|ScholarlyArticle|Report))"/g);
    if (!type) return null;
    return { '@type': type, salvaged: true, datePublished: one(/"datePublished"\s*:\s*"([^"]{8,40})"/g), headline: one(/"headline"\s*:\s*"([^"]{5,300})"/g),
      author: one(/"author"\s*:\s*\[?\s*{[^{}]*"name"\s*:\s*"([^"]{2,80})"/g) || undefined };
  }

  /** The JSON-LD node that describes this page, not a teaser or a related article. */
  function pickArticleNode(nodes, pageUrl, titles) {
    let byId = {};
    nodes.forEach(n => { if (n['@id'] && Object.keys(n).length > 1) byId[n['@id']] = n; });
    let candidates = nodes.filter(n => types(n).some(t => ARTICLE_TYPES.test(t)) && !types(n).some(t => /ItemList|BreadcrumbList|SiteNavigation/.test(t)));
    let target = P.normUrl(pageUrl);
    let score = n => {
      let s = 0;
      let urls = [n.url, n['@id'], ldText(n.mainEntityOfPage && (n.mainEntityOfPage['@id'] || n.mainEntityOfPage.url || n.mainEntityOfPage))].filter(x => typeof x === 'string');
      if (pageUrl && urls.some(u => P.normUrl(u.replace(/#.*$/, '')) === target)) s += 3;
      let headline = ldText(n.headline) || ldText(n.name);
      if (headline && titles.some(t => P.titleSimilarity(headline, t) >= 0.6)) s += 2;
      if (types(n).some(t => PAGE_TYPES.test(t))) s -= 1; else s += 1;
      if (types(n).some(t => /VideoObject|Photograph|Podcast/.test(t))) s -= 2;
      if (n.author || n.datePublished) s += 1;
      return s;
    };
    let best = null, bestScore = -Infinity;
    for (let n of candidates) { let s = score(n); if (s > bestScore) { best = n; bestScore = s; } }
    let articles = candidates.filter(n => !types(n).some(t => PAGE_TYPES.test(t)));
    // Several unmatched articles (a listing page) are ambiguous
    if (best && bestScore < 3 && articles.length > 1) return { node: null, byId, ambiguous: true };
    return { node: best, byId, page: candidates.find(n => types(n).some(t => PAGE_TYPES.test(t)) && n !== best) };
  }

  function ldPeople(v, byId) {
    if (!v) return [];
    return (Array.isArray(v) ? v : [v]).flatMap(x => {
      if (typeof x === 'string') return /^https?:/.test(x) ? (byId[x] ? ldPeople(byId[x], {}) : []) : [{ name: decode(x), org: false }];
      if (x && x['@id'] && !x.name && byId[x['@id']]) x = byId[x['@id']];
      if (!x || typeof x !== 'object') return [];
      if (Array.isArray(x.name)) return x.name.map(n => ({ name: ldText(n), org: false }));
      let org = types(x).some(t => ORG_TYPES.test(t));
      let name = ldText(x.name) || [ldText(x.givenName), ldText(x.familyName)].filter(Boolean).join(' ');
      return name ? [{ name, org, url: typeof x.url === 'string' ? x.url : '' }] : [];
    });
  }

  function fromJsonLd(ctx) {
    let { nodes, broken } = jsonLd(ctx.doc);
    let ld = pickArticleNode(nodes, ctx.url, ctx.titles), n = ld.node, add = ctx.add;
    if (broken) ctx.note(`${broken} JSON-LD block(s) could not be parsed`);
    if (ld.ambiguous) ctx.note('JSON-LD describes several articles; none matches this page');
    ctx.ldTypes = n ? types(n) : [];
    if (n) {
      let where = `JSON-LD ${types(n)[0] || 'node'}`, page = types(n).every(t => PAGE_TYPES.test(t)), cut = n.salvaged ? 12 : 0;
      add({ field: 'title', value: ldText(n.headline) || (page ? '' : ldText(n.name)), source: `${where} headline`, confidence: 80 - cut });
      let people = ldPeople(n.author || n.creator, ld.byId), persons = people.filter(p => !p.org);
      if (persons.length) add({ field: 'author', role: 'author', names: persons, source: 'JSON-LD author', confidence: 84 - cut });
      let orgs = people.filter(p => p.org);
      if (orgs.length) add({ field: 'author', role: 'organisation', names: orgs, org: true, source: 'JSON-LD author (organisation)', confidence: persons.length ? 50 : 66 });
      for (let [k, role] of [['editor', 'editor'], ['reviewedBy', 'reviewer'], ['contributor', 'contributor'], ['translator', 'translator']]) {
        let ps = ldPeople(n[k], ld.byId); if (ps.length) add({ field: 'author', role, names: ps, source: `JSON-LD ${k}`, confidence: 80 });
      }
      add({ field: 'date', value: ldText(n.datePublished), role: page ? 'page' : 'published', source: 'JSON-LD datePublished', confidence: (page ? 76 : 90) - cut });
      add({ field: 'date', value: ldText(n.dateCreated), role: 'created', source: 'JSON-LD dateCreated', confidence: 64 });
      add({ field: 'date', value: ldText(n.dateModified), role: 'modified', source: 'JSON-LD dateModified', confidence: 80 });
      add({ field: 'date', value: ldText(n.lastReviewed), role: 'reviewed', source: 'JSON-LD lastReviewed', confidence: 80 });
      add({ field: 'date', value: ldText(n.copyrightYear), role: 'copyright', source: 'JSON-LD copyrightYear', confidence: 50 });
      for (let p of ldPeople(n.publisher, ld.byId)) add({ field: 'publisher', value: p.name, org: p.org, source: 'JSON-LD publisher', confidence: 82 });
      if (n.isPartOf) add({ field: 'site', value: ldText(n.isPartOf), source: 'JSON-LD isPartOf', confidence: /PublicationIssue|Volume/.test(types(Object(n.isPartOf)).join()) ? 20 : 80 });
      add({ field: 'language', value: ldText(n.inLanguage), source: 'JSON-LD inLanguage', confidence: 80 });
      for (let id of [n.sameAs, n['@id'], n.identifier, n.url].flat().map(x => ldText(x && x.value || x))) add({ field: 'doi', value: id, source: 'JSON-LD identifier', confidence: 80 });
      add({ field: 'isbn', value: ldText(n.isbn), source: 'JSON-LD isbn', confidence: 85 });
    }
    if (ld.page && ld.page !== n) {
      add({ field: 'date', value: ldText(ld.page.datePublished), role: 'page', source: 'JSON-LD WebPage datePublished', confidence: 72 });
      add({ field: 'date', value: ldText(ld.page.dateModified), role: 'modified', source: 'JSON-LD WebPage dateModified', confidence: 70 });
      add({ field: 'date', value: ldText(ld.page.lastReviewed), role: 'reviewed', source: 'JSON-LD WebPage lastReviewed', confidence: 70 });
      if (ld.page.isPartOf) add({ field: 'site', value: ldText(ld.byId[Object(ld.page.isPartOf)['@id']] || ld.page.isPartOf), source: 'JSON-LD isPartOf', confidence: 82 });
    }
    for (let w of nodes.filter(x => types(x).includes('WebSite'))) {
      add({ field: 'site', value: ldText(w.name), source: 'JSON-LD WebSite', confidence: 84 });
      add({ field: 'site', value: ldText(w.alternateName), source: 'JSON-LD WebSite alternateName', confidence: 50 });
    }
  }

  // ---------------- meta tags ----------------

  const META_DATES = [
    ['published', 92, 'govuk:first-published-at'], ['published', 90, 'citation_publication_date'], ['published', 88, 'citation_date', 'bepress_citation_date'], ['online', 84, 'citation_online_date', 'bepress_citation_online_date'],
    ['published', 86, 'article:published_time', 'article:published', 'og:article:published_time', 'og:published_time', 'h:published_time', 'datepublished', 'dc.date.issued', 'dcterms.issued', 'prism.publicationdate', 'originalpublicationdate', 'epoch-publish-date', 'published-at', 'sn-post-date'],
    ['published', 78, 'parsely-pub-date', 'publish-date', 'publish_date', 'publishdate', 'pubdate', 'published_time', 'publication_date', 'publicationdate', 'date.issued', 'article.published', 'article_date_original', 'cxenseparse:recs:publishtime', 'cxenseparse:publishtime', 'displaydate', 'dcsext.articlefirstpublished', 'rnews:datepublished', 'sailthru.date', 'ptime', 'uploaddate', 'news_date', 'post_date', 'firstpublished'],
    ['generic', 70, 'date', 'dc.date', 'dcterms.date', 'article_date', 'article:date'], ['created', 64, 'dc.date.created', 'dcterms.created', 'dcterms.created', 'creation_date', 'created', 'article.created', 'datecreated'],
    ['modified', 80, 'article:modified_time', 'article:modified', 'og:updated_time', 'datemodified', 'dc.date.modified', 'dcterms.modified', 'last-modified', 'lastmod', 'govuk:updated-at', 'govuk:public-updated-at', 'revised', 'article.updated', 'lastupdated'],
    ['reviewed', 80, 'dcterms.reviewed', 'last-reviewed', 'reviewed']];

  const META_AUTHORS = [[95, 'citation_author', 'bepress_citation_author', 'citation_authors'], [80, 'dc.creator', 'dcterms.creator', 'dc.contributor.author', 'dc.creator.personalname', 'eprints.creators_name'],
    [76, 'parsely-author', 'sailthru.author', 'byl', 'article:author_name', 'article:author:name', 'content_author', 'articleauthor', 'og:article:author', 'cxenseparse:author', 'dcsext.author', 'author_name'],
    [72, 'author', 'article:author', 'og:author', 'article.author', 'authors', 'writer', 'reporter', 'byline', 'dable:author', 'og_author']];

  function fromMeta(ctx) {
    let { meta, add } = ctx, m1 = k => (meta[k] || [])[0];
    for (let [c, ...keys] of META_AUTHORS) {
      for (let k of keys) {
        let vals = (meta[k] || []).filter(v => !/^https?:/.test(v) && v.length < 400);
        if (!vals.length) continue;
        let names = /^(citation_author|bepress_citation_author|eprints)/.test(k) ? vals.flatMap(v => v.split(/\s*;\s*/)) : vals.flatMap(v => D.splitNames(v.replace(/^\s*(by|von|par|por|di)\s*:?\s+/i, '')));
        add({ field: 'author', role: 'author', names, source: `${k} meta tag`, confidence: c, evidence: vals.join('; ') });
      }
    }
    for (let [role, c, ...keys] of META_DATES) for (let k of keys) if (meta[k]) add({ field: 'date', role, value: meta[k][0], source: `${k} meta tag`, confidence: c });
    for (let [k, c] of [['citation_title', 92], ['bepress_citation_title', 92], ['og:title', 82], ['dc.title', 78], ['dcterms.title', 78], ['twitter:title', 74], ['parsely-title', 76], ['sailthru.title', 74], ['headline', 72], ['title', 60]]) add({ field: 'title', value: m1(k), source: `${k} meta tag`, confidence: c });
    for (let [k, c] of [['og:site_name', 90], ['og:sitename', 86], ['application-name', 68], ['apple-mobile-web-app-title', 62], ['dc.source', 30], ['copyright', 34], ['cre', 60], ['twitter:app:name:iphone', 34]]) add({ field: 'site', value: m1(k), source: `${k} meta tag`, confidence: c });
    for (let [k, c] of [['citation_publisher', 88], ['dc.publisher', 80], ['dcterms.publisher', 80], ['publisher', 70], ['article:publisher', 60], ['citation_dissertation_institution', 90], ['citation_technical_report_institution', 90], ['prism.publisher', 80]]) add({ field: 'publisher', value: m1(k), org: true, source: `${k} meta tag`, confidence: c });
    for (let k of ['citation_journal_title', 'prism.publicationname', 'citation_conference_title', 'citation_inbook_title']) add({ field: 'container', value: m1(k), source: `${k} meta tag`, confidence: 90 });
    for (let k of ['citation_doi', 'dc.identifier', 'dc.identifier.doi', 'dcterms.identifier', 'prism.doi', 'doi', 'bepress_citation_doi', 'dc.source']) for (let v of meta[k] || []) add({ field: 'doi', value: v, source: `${k} meta tag`, confidence: 90 });
    for (let k of ['citation_isbn', 'book:isbn', 'og:isbn', 'books:isbn', 'dc.identifier', 'dc.identifier.isbn']) for (let v of meta[k] || []) add({ field: 'isbn', value: v, source: `${k} meta tag`, confidence: 88 });
    for (let k of ['citation_language', 'dc.language', 'dcterms.language', 'og:locale', 'content-language']) add({ field: 'language', value: m1(k), source: `${k} meta tag`, confidence: 60 });
    add({ field: 'language', value: ctx.doc.documentElement.getAttribute('lang') || ctx.doc.documentElement.getAttribute('xml:lang'), source: 'html lang attribute', confidence: 70 });
  }

  // ---------------- microdata and RDFa ----------------

  function fromMarkup(ctx) {
    let { doc, add, scope } = ctx;
    let val = el => el.getAttribute('datetime') || el.getAttribute('content') || (el.tagName === 'META' ? '' : P.text(el));
    let inThing = el => { // the nearest typed ancestor says whose property this is
      for (let n = el.parentNode; n && n.getAttribute; n = n.parentNode) {
        let t = n.getAttribute('itemtype') || n.getAttribute('typeof');
        if (t) return t.replace(/^.*[/#:]/, '');
      }
      return '';
    };
    for (let el of Array.from(scope.querySelectorAll('[itemprop], [property]')).slice(0, 400)) {
      if (el.tagName === 'META' && !el.hasAttribute('itemprop')) continue;
      let prop = (el.getAttribute('itemprop') || el.getAttribute('property')).toLowerCase().replace(/^(schema|dc|dcterms|dct):/, '').split(/\s+/)[0];
      if (!/^(datepublished|issued|datemodified|datecreated|headline|publisher|isbn)$/.test(prop) || P.isExcluded(el, scope)) continue;
      let owner = inThing(el);
      if (/Comment|Person|Organization|ImageObject|Review$|Rating/.test(owner)) continue;
      let kind = el.hasAttribute('itemprop') ? 'microdata' : 'RDFa', selector = `[${el.hasAttribute('itemprop') ? 'itemprop' : 'property'}="${prop}"]`;
      if (/^(datepublished|issued)$/.test(prop)) add({ field: 'date', role: 'published', value: val(el), source: `${kind} datePublished`, selector, confidence: 86 });
      else if (prop === 'datemodified') add({ field: 'date', role: 'modified', value: val(el), source: `${kind} dateModified`, selector, confidence: 80 });
      else if (prop === 'datecreated') add({ field: 'date', role: 'created', value: val(el), source: `${kind} dateCreated`, selector, confidence: 66 });
      else if (prop === 'headline') add({ field: 'title', value: val(el), source: `${kind} headline`, selector, confidence: 78 });
      else if (prop === 'isbn') add({ field: 'isbn', value: val(el), source: `${kind} isbn`, selector, confidence: 85 });
      else { let n = el.querySelector('[itemprop="name"], [property$="name"]'); add({ field: 'publisher', value: n ? val(n) : val(el), org: true, source: `${kind} publisher`, selector, confidence: 74 }); }
    }
    for (let a of Array.from(doc.querySelectorAll('a[href*="doi.org/10."]')).slice(0, 3)) if (scope.contains(a) && !P.isExcluded(a, scope)) ctx.doiLinks.push(a.getAttribute('href'));
  }

  // ---------------- embedded application JSON ----------------

  const APP_DATE = /^(datePublished|publishedAt|published_at|publishDate|publish_date|publicationDate|publication_date|firstPublished|firstPublishedAt|first_published_at|publishedDate|published_date|firstPublishDate|publishTime|displayDate|display_date|datePublication|dateFirstPublished|published)$/;
  const APP_AUTHOR = /^(authors?|byline|bylines|creators?|writers?|authorName|author_name|contributors)$/;
  const APP_TITLE = ['headline', 'title', 'name', 'headlines', 'seoTitle'];

  /** Article record inside __NEXT_DATA__ / application/json / window.__STATE__ whose title is this page's title. */
  function fromAppJson(ctx) {
    let sources = [];
    for (let s of Array.from(ctx.doc.querySelectorAll('script'))) {
      let type = (s.getAttribute('type') || '').toLowerCase(), raw = s.textContent || '';
      if (raw.length < 80 || raw.length > MAX_JSON) continue;
      if (type === 'application/json') sources.push([s.getAttribute('id') || 'application/json', raw]);
      else if (!type || /javascript/.test(type)) {
        let m = raw.match(/^\s*(?:window\.|var |self\.)?(__\w+__|__PRELOADED_STATE__|Fusion\.globalContent|_sharedData|__data)\s*=\s*({[\s\S]*})\s*;?\s*(?:\(function|$)/);
        if (m) sources.push([m[1], m[2]]);
      }
    }
    let budget = MAX_NODES;
    for (let [name, raw] of sources.slice(0, 12)) {
      let data; try { data = JSON.parse(raw); } catch (e) { continue; }
      let best = null;
      (function walk(x, depth) {
        if (!x || typeof x !== 'object' || depth > 14 || --budget < 0 || best) return;
        if (!Array.isArray(x)) {
          let t = APP_TITLE.map(k => typeof x[k] === 'string' ? x[k] : x[k] && typeof x[k].basic === 'string' ? x[k].basic : '').find(Boolean);
          let keys = Object.keys(x);
          if (t && t.length > 8 && keys.some(k => APP_DATE.test(k) || APP_AUTHOR.test(k)) && ctx.titles.some(p => P.titleSimilarity(p, t) >= 0.8)) { best = { x, keys }; return; }
        }
        for (let k of Object.keys(x)) walk(x[k], depth + 1);
      })(data, 0);
      if (!best) continue;
      let { x, keys } = best;
      let dk = keys.find(k => APP_DATE.test(k) && (typeof x[k] === 'string' || typeof x[k] === 'number'));
      if (dk) ctx.add({ field: 'date', role: 'published', value: String(x[dk]), source: 'embedded page data', selector: `${name} ${dk}`, confidence: 80 });
      let ak = keys.find(k => APP_AUTHOR.test(k) && x[k] && (typeof x[k] !== 'object' || Object.keys(x[k]).length));
      if (!ak) return;
      let names = (Array.isArray(x[ak]) ? x[ak] : [x[ak]]).map(a => (typeof a === 'string' ? a : a && (a.name || a.fullName || a.displayName || a.title || [a.firstName, a.lastName].filter(Boolean).join(' ')))).filter(a => typeof a === 'string' && a.length < 120);
      ctx.add({ field: 'author', role: 'author', names: names.flatMap(n => D.splitNames(n.replace(/^by\s+/i, ''))), source: 'embedded page data', selector: `${name} ${ak}`, confidence: 78 });
      return;
    }
  }

  // ---------------- public endpoints the page itself links to ----------------

  /** Addresses of public descriptions of this page, taken from its own <link> tags. */
  function endpoints(doc, url) {
    let out = [], host = P.hostOf(url);
    for (let l of Array.from(doc.querySelectorAll('link[rel~="alternate"]')).slice(0, 40)) {
      let type = (l.getAttribute('type') || '').toLowerCase(), href = l.getAttribute('href'), abs;
      try { abs = new URL(href, url).href; } catch (e) { continue; }
      if (P.hostOf(abs) !== host) continue;
      if (type === 'application/json' && /\/wp-json\/wp\/v2\/(posts|pages)\/\d+/.test(abs)) out.push({ kind: 'wordpress', url: `${abs}${abs.includes('?') ? '&' : '?'}_embed=author` });
      else if (/^application\/json\+oembed/.test(type)) out.push({ kind: 'oembed', url: abs });
      else if (/^application\/(rss|atom)\+xml/.test(type) && !/comment/i.test(abs + (l.getAttribute('title') || ''))) out.push({ kind: 'feed', url: abs });
    }
    let rank = { wordpress: 0, oembed: 1, feed: 2 };
    return out.sort((a, b) => rank[a.kind] - rank[b.kind]).filter((e, i, all) => all.findIndex(o => o.kind === e.kind) === i);
  }

  /** Candidates from a WordPress REST, oEmbed or feed answer. */
  function fromEndpoint(kind, body, { url, titles, parseXML }) {
    let out = [], add = c => { if (c.value || (c.names && c.names.length)) out.push(c); };
    if (kind === 'wordpress') {
      let j = looseJson(body); if (!j || !j.date) return out;
      if (!titles.some(t => P.titleSimilarity(t, decode(ldText(j.title && j.title.rendered))) >= 0.6)) return out;
      add({ field: 'date', role: 'published', value: String(j.date).slice(0, 10), source: 'WordPress public post data', confidence: 90 });
      let a = j._embedded && j._embedded.author || [];
      add({ field: 'author', role: 'author', names: a.map(x => ldText(x.name)).filter(Boolean), source: 'WordPress public post data', confidence: 70 });
    } else if (kind === 'oembed') {
      let j = looseJson(body); if (!j) return out;
      add({ field: 'site', value: ldText(j.provider_name), source: 'oEmbed data', confidence: 80 });
      if (j.title && titles.some(t => P.titleSimilarity(t, decode(String(j.title))) >= 0.6)) add({ field: 'author', role: 'author', names: D.splitNames(ldText(j.author_name)), source: 'oEmbed data', confidence: 64 });
    } else if (kind === 'feed') {
      let x = parseXML(body); if (!x) return out;
      let get = (n, names) => { for (let e of Array.from(n.children || [])) if (names.includes(e.tagName.toLowerCase())) return (e.textContent || '').trim() || e.getAttribute('href') || ''; return ''; };
      let root = x.querySelector('channel, feed'); if (root) add({ field: 'site', value: get(root, ['title']), source: 'site feed title', confidence: 66 });
      for (let it of Array.from(x.querySelectorAll('item, entry'))) {
        if (P.normUrl(get(it, ['link'])) !== P.normUrl(url)) continue;
        let d = get(it, ['pubdate', 'published', 'dc:date']);
        add({ field: 'date', role: 'published', value: d, source: 'site feed entry', confidence: 88 });
        add({ field: 'author', role: 'author', names: D.splitNames(get(it, ['dc:creator', 'author'])), source: 'site feed entry', confidence: 74 });
        break;
      }
    }
    return out;
  }

  /** Run all structured extractors on ctx (see recover.js). */
  function collect(ctx) {
    fromJsonLd(ctx); fromMeta(ctx); fromMarkup(ctx); fromAppJson(ctx);
  }

  return { collect, metaMap, looseJson, jsonLd, pickArticleNode, ldPeople, ldText, endpoints, fromEndpoint };
})();
if (typeof module === 'object' && module.exports) module.exports = BylineStructured;
