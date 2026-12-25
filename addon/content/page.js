/* Byline Finder: reading a parsed page: visible text, page identity (blocked / wrong page) and page type.
 * Pure JavaScript: runs in Zotero and under Node tests. Page scripts are never executed. */
var BylinePage = (function () {
  'use strict';

  // Regions whose names and dates belong to other articles, readers or the site, not to this page.
  const EXCLUDE_TAGS = new Set(['NAV', 'ASIDE', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'BUTTON', 'SELECT', 'SVG', 'IFRAME', 'TEXTAREA']); // not FORM: ASP.NET wraps whole pages in one
  const EXCLUDE_CLASS = /(^|[\s_-])(related|recommend\w*|comments?|comment-\w+|sidebar|promo|teaser|newsletter|share|sharing|social|breadcrumbs?|menu|cookie\w*|advert\w*|ads?|more-from|most-read|popular|trending|outbrain|taboola|signup|subscribe|skip-link|site-header|site-footer|global-footer|global-header|masthead|navigation|navbar|pagination|card-list|onward|read-next|also-read|you-may-like|disqus\w*|ticker|tweet\w*|twitter-\w+|instagram-\w+|embed|visually-hidden-nav)([\s_-]|$)/i;
  const BLOCK = /^(P|DIV|LI|UL|OL|DT|DD|DL|H[1-6]|TR|TD|TH|TABLE|SECTION|HEADER|FOOTER|ARTICLE|MAIN|BR|BLOCKQUOTE|FIGCAPTION|FIGURE|ADDRESS|TIME|FORM|HR|PRE|CENTER)$/;
  const LONG_TEXT = 220; // characters: a line this long is body text, not a byline or dateline

  /** Text of an element; neighbouring elements are kept apart ("HOPPER" + "July" is not one word). */
  function text(el) {
    if (!el) return '';
    let out = '';
    (function walk(n) {
      if (n.nodeType === 3) { out += n.nodeValue; return; }
      if (n.nodeType !== 1 || /^(SCRIPT|STYLE|TEMPLATE)$/.test(n.tagName)) return;
      let prev = n.previousSibling;
      if (BLOCK.test(n.tagName) || gap(prev, n)) out += ' ';
      for (let c of Array.from(n.childNodes)) walk(c);
      if (BLOCK.test(n.tagName)) out += ' ';
    })(el);
    return out.replace(/\s+/g, ' ').trim();
  }

  /** Two elements side by side, or "Jane Doe" + <span>May 3</span>, are separate words. */
  function gap(prev, n) {
    if (!prev) return false;
    return prev.nodeType === 1 || (prev.nodeType === 3 && /\p{Ll}$/u.test(prev.nodeValue) && /^\p{Lu}/u.test(n.textContent || ''));
  }

  function classIdOf(el) {
    if (!el || !el.getAttribute) return '';
    let role = el.getAttribute('role') || '';
    return `${el.getAttribute('class') || ''} ${el.getAttribute('id') || ''} ${role === 'navigation' || role === 'complementary' ? 'navigation' : ''}`;
  }

  /** Excluded by its own tag or class. Page-level wrappers are never excluded: themes put words like "sidebar" on them. */
  const seen = new WeakMap();
  function excludedHere(el) {
    let r = seen.get(el);
    if (r === undefined) seen.set(el, r = isExcludedElement(el));
    return r;
  }
  function isExcludedElement(el) {
    if (EXCLUDE_TAGS.has(el.tagName.toUpperCase())) return true;
    if (/^(BODY|HTML|MAIN|ARTICLE|H1)$/.test(el.tagName)) return false;
    return EXCLUDE_CLASS.test(classIdOf(el)) && !(el.querySelector && el.querySelector('h1'));
  }

  function isExcluded(el, stopAt) {
    for (let n = el; n && n.nodeType === 1; n = n.parentNode) {
      if (n === stopAt) return false;
      if (excludedHere(n)) return true;
    }
    return false;
  }

  /** Visible lines in reading order: [{t, el}], skipping excluded regions. */
  function lineObjects(root) {
    let out = [], cur = '', curEl = root;
    let flush = () => { let t = cur.replace(/\s+/g, ' ').trim(); if (t) out.push({ t, el: curEl }); cur = ''; };
    (function walk(n, el) {
      if (n.nodeType === 3) { if (!cur.trim()) curEl = el; cur += n.nodeValue; return; }
      if (n.nodeType !== 1) return;
      if (n !== root && excludedHere(n)) return;
      let block = BLOCK.test(n.tagName);
      if (block) flush(); else if (gap(n.previousSibling, n)) cur += ' ';
      for (let c of Array.from(n.childNodes)) walk(c, n);
      if (block) flush();
    })(root, root);
    flush();
    return out;
  }
  const lines = root => lineObjects(root).map(l => l.t);

  /** Elements in reading order, skipping excluded regions. */
  function elements(root) {
    let out = [];
    (function walk(n) {
      if (n.nodeType !== 1 || (n !== root && excludedHere(n))) return;
      out.push(n);
      for (let c of Array.from(n.childNodes)) walk(c);
    })(root);
    return out;
  }

  function findMain(doc) {
    let h1s = Array.from(doc.querySelectorAll('h1')).filter(h => text(h) && !isExcluded(h, null));
    // The page title decides between several h1 elements (a logo is often one of them)
    let title = text(doc.querySelector('title'));
    let h1 = h1s.length > 1 ? h1s.reduce((a, b) => (titleSimilarity(text(b), title) > titleSimilarity(text(a), title) + 0.05 ? b : a)) : h1s[0] || null;
    let main = (h1 && h1.closest && h1.closest('article')) ||
      doc.querySelector('article') || doc.querySelector('main, [role="main"]') ||
      (h1 && h1.closest && h1.closest('main, [role="main"]')) || doc.body || doc.documentElement;
    if (h1 && !main.contains(h1)) main = [doc.querySelector('main, [role="main"]')].find(m => m && m.contains(h1)) || doc.body;
    return { main, h1 };
  }

  function normUrl(u) {
    try {
      let x = new URL(u);
      for (let k of Array.from(x.searchParams.keys())) if (/^(utm_\w+|fbclid|gclid|ref|cmpid|share|amp)$/i.test(k)) x.searchParams.delete(k);
      return (x.host.replace(/^(www|m|amp)\./, '') + x.pathname.replace(/\/(index\.\w+|amp)?\/*$/, '') + x.search).toLowerCase();
    } catch (e) { return String(u || '').toLowerCase(); }
  }
  const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; } };

  function words(s) {
    return String(s || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
      .replace(/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])/gu, ' $1 ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 1 || /\p{Script=Han}/u.test(w));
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

  const BLOCK_TITLE = /^(just a moment|making sure you|maintenance$|.{0,30}privacy gate|.{0,12}404(页面|頁面| error)|attention required|access denied|access to this page|are you (a )?(robot|human)|robot check|security check|verify(ing)? (you|that)|one moment|please wait|403|404|410|50\d|error|not found|page (not found|cannot be|unavailable|removed|no longer)|forbidden|request (blocked|rejected)|site (not found|maintenance)|under maintenance|domain (for sale|parked)|.*domain (is|may be) for sale|before you continue|sign in|log ?in|captcha|ddos|web ?server|account suspended|index of \/|página no encontrada|page introuvable|seite nicht gefunden|pagina non trovata|sayfa bulunamadı|страница не найдена|not acceptable|loading|untitled|we.?re sorry|oops)/i;
  const BLOCK_ANY = /\b(404|page not found|not found|page introuvable|página no encontrada|seite nicht gefunden|nicht gefunden|pagina non trovata|sayfa bulunamadı|no longer available|access denied|error 40\d|is for sale|just a moment|does not exist|been removed)\b|(페이지를 찾을 수 없|页面不存在|找不到(网页|頁面|页面)|ページが見つかりません|お探しのページ|страница не найдена|الصفحة غير موجودة|صفحه.{0,12}(یافت|پیدا) نشد)/i;

  /** Why this response is not the page that was asked for, or null. */
  function rejectPage(doc, { url = '', requestedUrl = '', itemTitle = '' } = {}) {
    let title = text(doc.querySelector('title')), h1 = text(doc.querySelector('h1'));
    let body = (doc.body && doc.body.textContent || '').replace(/\s+/g, ' ').trim();
    if (BLOCK_TITLE.test(title) && !(itemTitle && titleSimilarity(itemTitle, title) > 0.9 && title.split(' ').length > 3 && body.length > 3000)) return `blocked or error page ("${title.slice(0, 60)}")`;
    if ((BLOCK_ANY.test(title) || (h1.length < 80 && BLOCK_ANY.test(h1))) && titleSimilarity(itemTitle, title) < 0.95) return `error page ("${(BLOCK_ANY.test(title) ? title : h1).slice(0, 60)}")`;
    if (!title && !h1 && body.length < 300) return 'empty page';
    if (body.length < 600 && /enable (javascript|cookies)|captcha|unusual traffic|checking your browser|cloudflare|incapsula/i.test(body)) return 'page asks for a browser check';
    if (!requestedUrl) return null;
    let want = normUrl(requestedUrl), got = normUrl(url);
    let link = doc.querySelector('link[rel="canonical"]'), canonical = link && link.getAttribute('href') || '';
    let names = [title, h1, metaContent(doc, 'og:title')].filter(Boolean);
    let same = itemTitle ? Math.max(0, ...names.map(n => titleSimilarity(itemTitle, n))) : null;
    if (want === got) {
      let sameScript = itemTitle && names.length && /[a-z]{3}/i.test(itemTitle) === /[a-z]{3}/i.test(names.join(' '));
      return same !== null && sameScript && same < 0.2 && words(itemTitle).length > 2 ? 'the address now shows a page with a different title' : null;
    }
    let path = u => u.replace(/^[^/?]+/, '');
    if (path(want).length > 1 && path(got).length <= 1) return 'address now leads to a home page';
    // A short general title ("Climate Change") inside a long one is not proof of the same article
    let sizes = names.filter(n => titleSimilarity(itemTitle, n) === same).map(n => words(n).length), long = words(itemTitle).length;
    if (same !== null && same >= 0.6 && Math.max(0, ...sizes) >= long / 2) return null;
    if (canonical && path(normUrl(canonical)) === path(want)) return null;
    // Moved article: the same long number or the same slug is still in the new address
    let ids = path(want).match(/\d{5,}/g) || [], slug = path(want).split(/[/?]/).filter(Boolean).pop() || '';
    if (ids.some(i => got.includes(i)) || (slug.length > 14 && got.includes(slug.replace(/\.\w{2,5}$/, '')))) return null;
    if (path(want).split('?')[0] === path(got).split('?')[0] && !/[?&](id|p|article|aid|nid|story|page_id|artid)=/.test(want)) return null;
    return 'address leads to a different page';
  }

  function metaContent(doc, name) {
    let m = doc.querySelector(`meta[property="${name}"], meta[name="${name}"]`);
    return m && m.getAttribute('content') || '';
  }

  /** Share of the main text that sits in links; listing pages are mostly links. */
  function linkShare(main) {
    let all = text(main).length || 1, inLinks = 0;
    for (let a of Array.from(main.querySelectorAll('a'))) inLinks += (a.textContent || '').trim().length;
    return Math.min(1, inLinks / all);
  }

  const LD_CLASS = [
    [/^(NewsArticle|ReportageNewsArticle|AnalysisNewsArticle|BackgroundNewsArticle|LiveBlogPosting)$/, 'NewsArticle', 50], [/^(OpinionNewsArticle|ReviewNewsArticle)$/, 'NewsArticle', 45],
    [/^(BlogPosting|SocialMediaPosting)$/, 'BlogPosting', 40], [/^(ScholarlyArticle|MedicalScholarlyArticle)$/, 'ScholarlyArticle', 60], [/^(Article|TechArticle|AdvertiserContentArticle)$/, 'Article', 26],
    [/^Report$/, 'Report', 45], [/^Thesis$/, 'Thesis', 70], [/^(Book|Chapter)$/, 'Book', 45], [/^(Product|ProductGroup|Offer)$/, 'Product page', 45],
    [/^(CollectionPage|SearchResultsPage)$/, 'Listing page', 40], [/^(Legislation|GovernmentService)$/, 'Government publication', 45], [/^(DefinedTerm|Dataset|Taxon)$/, 'Reference page', 40]];
  const GOV_HOST = /(^|\.)(gov|gob|gouv|gov\.[a-z]{2}|gob\.[a-z]{2}|gouv\.[a-z]{2}|govt\.nz|mil|go\.(jp|kr|th|id|ke|tz|ug)|gc\.ca|admin\.ch|bund\.de|europa\.eu|un\.org|who\.int|parliament\.uk|legislation\.gov\.uk)$/;

  /**
   * Page type from several signals.
   * @returns {{type:string, confidence:number, evidence:string[], scores:object}}
   */
  function classify(doc, { url = '', meta = {}, ldTypes = [], main, h1 } = {}) {
    let s = {}, evidence = [];
    let vote = (type, n, why) => { s[type] = (s[type] || 0) + n; evidence.push(`${type} +${n}: ${why}`); };
    let host = hostOf(url), path = ''; try { path = decodeURI(new URL(url).pathname).toLowerCase(); } catch (e) { /* no usable address */ }
    let titleText = `${text(h1)} ${text(doc.querySelector('title'))}`;
    let has = k => !!(meta[k] && meta[k].length);
    for (let t of new Set(ldTypes)) for (let [re, type, n] of LD_CLASS) if (re.test(t)) vote(type, n, `structured data type ${t}`);
    if (has('citation_dissertation_institution')) vote('Thesis', 80, 'citation_dissertation_institution');
    if (has('citation_journal_title') || (has('citation_title') && (has('citation_doi') || has('citation_issn')))) vote('ScholarlyArticle', 70, 'journal citation tags');
    if (has('citation_technical_report_institution')) vote('Report', 60, 'citation_technical_report_institution');
    if (has('citation_isbn') || has('book:isbn')) vote('Book', 40, 'ISBN tag');
    let og = (meta['og:type'] || [''])[0].toLowerCase();
    if (og === 'article') vote('Article', 16, 'og:type article');
    if (/^(product|og:product)/.test(og)) vote('Product page', 45, 'og:type product');
    if (og === 'book') vote('Book', 30, 'og:type book');
    if (has('article:published_time') || has('article:section')) vote('Article', 10, 'article:* tags');
    let gen = (meta.generator || []).join(' ');
    if (/blogger|typepad|movable type|ghost/i.test(gen) || /(^|\.)(blogspot\.\w+(\.\w+)?|wordpress\.com|tumblr\.com|substack\.com|medium\.com|livejournal\.com|typepad\.com|exblog\.jp|hatenablog\.com|livedoor\.\w+)$/.test(host)) vote('BlogPosting', 45, 'blog platform');
    if (/(^|[./-])blogs?([./-]|$)/.test(host + path)) vote('BlogPosting', 28, 'address contains "blog"');
    if (GOV_HOST.test(host)) vote('Government publication', 34, 'government or international body address');
    if (/news|times|post|herald|tribune|gazette|daily|journal|guardian|telegraph|zeitung|diario|jornal|gazet|haber|presse|bbc|cnn|npr|reuters/.test(host)) vote('NewsArticle', 18, 'news-like site name');
    if (/\/(news|nachrichten|noticias?|actualites?|haber\w*|politi\w+|sports?|world|story|stories|article\w*|artikel|articolo|economia|local|business)\b/.test(path)) vote('NewsArticle', 14, 'news section in the address');
    if (/\/(19|20)\d{2}\/\d{1,2}\//.test(path)) vote('NewsArticle', 10, 'dated address');
    if (/(wiki|encyclopa?edia|dictionary|database|catalog|archive|register|census|stats?|geonames|species|statistic|records?|profile|player|athlete|roster|squad)/.test(host + path)) vote('Reference page', 26, 'reference or database address');
    if (/\b(annual report|technical report|report no|working paper|white paper)\b/i.test(titleText)) vote('Report', 24, 'title says report');
    if (/\b(thesis|dissertation)\b/i.test(titleText + path)) vote('Thesis', 30, 'thesis wording');
    if (/\/(tag|tags|category|categories|topics?|section|author|search|keyword|collections?)(\/|$)|\/archives?\/?$/.test(path) || /[?&](s|q|search|cat|tag)=/.test(url)) vote('Listing page', 34, 'tag, topic or search address');
    let len = main ? text(main).length : 0, share = main ? linkShare(main) : 0;
    let teasers = main ? main.querySelectorAll('article article, article h2 a, article h3 a, li h2 a, li h3 a, h2 a, h3 a').length : 0;
    let articles = doc.querySelectorAll('article').length;
    if ((share > 0.6 && len > 400) || (teasers > 7 && share > 0.35)) vote('Listing page', 22, `${Math.round(share * 100)}% of the text is links, ${teasers} linked headings`);
    if (path === '' || path === '/') vote('General webpage', 34, 'home page');
    if (/\/(about|contact|faq|help|terms|privacy|history|who-we-are|mission)/.test(path)) vote('General webpage', 24, 'about-type address');
    if (len > 1500 && share < 0.35) vote('Article', 6, 'long running text');
    vote('General webpage', 12, 'base value');
    // A plain "Article" signal strengthens the specific article types, it does not compete with them
    if (s.NewsArticle >= 14 || s.BlogPosting >= 28) { let t = (s.BlogPosting || 0) > (s.NewsArticle || 0) ? 'BlogPosting' : 'NewsArticle'; s[t] += s.Article || 0; s.Article = 0; }
    let order = Object.entries(s).sort((a, b) => b[1] - a[1]), [type, top] = order[0], second = order[1] ? order[1][1] : 0;
    let confidence = Math.round(Math.min(98, 40 + top * 0.6 + (top - second) * 0.5 - (articles > 6 ? 5 : 0)));
    if (top <= 14 && len < 400) return { type: 'Unknown', confidence: 30, evidence, scores: s };
    return { type, confidence, evidence, scores: s };
  }

  return { text, classIdOf, isExcluded, excludedHere, lineObjects, lines, elements, findMain, normUrl, hostOf, words, titleSimilarity, rejectPage, classify, linkShare, LONG_TEXT };
})();
if (typeof module === 'object' && module.exports) module.exports = BylinePage;
