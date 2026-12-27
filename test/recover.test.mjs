// Webpage reader: collecting, rejecting and settling evidence. Run: node --test test/
import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'module';
const require = createRequire(import.meta.url), { parseHTML } = require('linkedom');
const { recoverPage } = require('../addon/content/recover.js'), P = require('../addon/content/page.js'), S = require('../addon/content/structured.js'), R = require('../addon/content/resolve.js'), D = require('../addon/content/dates.js');
const NOW = new Date('2026-12-26'), doc = (head, body, lang = 'en') => parseHTML(`<html lang="${lang}"><head>${head}</head><body>${body}</body></html>`).document;
const LONG = '<p>' + 'A sentence about the harbour and the ferry service that runs there every day of the week. '.repeat(6) + '</p>';
const run = (head, body, o = {}) => recoverPage(doc(head, body, o.lang), { url: 'https://news.example/a/story-one', now: NOW, ...o });
const names = m => m.author && m.author.creators.map(c => c.name || `${c.firstName} ${c.lastName}`.trim());
const ld = o => `<script type="application/ld+json">${typeof o === 'string' ? o : JSON.stringify(o)}</script>`;

test('every field comes from its own best evidence, with source and confidence', () => {
  let m = run('<title>Ferry returns | Harbour News</title><meta property="og:site_name" content="Harbour News"><meta name="citation_doi" content="10.1234/abc.5">' + ld({ '@type': 'NewsArticle', headline: 'Ferry returns', datePublished: '2024-03-02T08:00:00Z', dateModified: '2025-01-01', author: { '@type': 'Person', name: 'Ada Marsh' }, publisher: { '@type': 'Organization', name: 'Harbour Media' } }), `<article><h1>Ferry returns</h1><p class="byline">By Ada Marsh</p>${LONG}</article>`);
  assert.deepEqual(names(m), ['Ada Marsh']); assert.equal(m.date.value, '2024-03-02'); assert.equal(m.websiteTitle.value, 'Harbour News');
  assert.equal(m.title.value, 'Ferry returns'); assert.equal(m.publisher.value, 'Harbour Media'); assert.equal(m.doi.value, '10.1234/abc.5'); assert.equal(m.classification.type, 'NewsArticle');
  for (let f of ['author', 'date', 'websiteTitle', 'title']) { assert.ok(m[f].source); assert.ok(m[f].score >= 55); }
  assert.ok(m.candidates.some(c => c.role === 'modified'));
});
test('damaged JSON-LD is salvaged', () => { let m = run(ld('{"@type":"NewsArticle","headline":"Ferry returns","datePublished":"2024-03-02","author":{"@type":"Person","name":"Ada Marsh"},}'), `<h1>Ferry returns</h1>${LONG}`); assert.equal(m.date.value, '2024-03-02'); assert.deepEqual(names(m), ['Ada Marsh']); });
test('JSON-LD about another article is not used', () => { let m = run('<title>Ferry returns</title>' + ld([{ '@type': 'NewsArticle', headline: 'Bridge closed for repairs all winter', url: 'https://news.example/x/bridge', datePublished: '2020-01-01', author: { name: 'Ben Quay' } }, { '@type': 'NewsArticle', headline: 'School roof repaired at last', url: 'https://news.example/x/roof', datePublished: '2019-01-01', author: { name: 'Cy Dock' } }]), `<h1>Ferry returns</h1>${LONG}`); assert.equal(m.author, null); assert.equal(m.date, null); });
test('microdata and Dublin Core', () => {
  let m = run('<meta name="DC.creator" content="Noor Haddad"><meta name="DC.date.issued" content="2018-05">', `<h1>Report on wells</h1>${LONG}`); assert.deepEqual(names(m), ['Noor Haddad']); assert.equal(m.date.value, '2018-05');
  m = run('', `<div itemscope itemtype="https://schema.org/Article"><h1 itemprop="headline">Wells</h1><span itemprop="author" itemscope itemtype="https://schema.org/Person"><span itemprop="name">Noor Haddad</span></span><time itemprop="datePublished" datetime="2018-05-04">4 May</time>${LONG}</div>`); assert.deepEqual(names(m), ['Noor Haddad']); assert.equal(m.date.value, '2018-05-04');
});
test('error, block and wrong pages give nothing', () => {
  for (let t of ['Just a moment...', '404 Not Found', 'Access Denied']) { let m = run(`<title>${t}</title>`, '<h1>x</h1><p>By Ada Marsh</p><p>Published 2 March 2024</p>'); assert.ok(m.rejectedPage, t); assert.equal(m.author, null); assert.equal(m.date, null); }
  assert.ok(run('<title>Cheap casino bonus offers today</title>', `<h1>Cheap casino bonus offers today</h1>${LONG}`, { itemTitle: 'Minutes of the harbour board meeting', requestedUrl: 'https://news.example/a/story-one' }).rejectedPage);
});
test('placeholder and account names are rejected with a reason', () => { for (let n of ['admin', 'Administrator', 'https://facebook.com/x', 'staff']) { let m = run(`<meta name="author" content="${n}">`, `<h1>T</h1>${LONG}`, { corporateFallback: false }); assert.equal(m.author, null, n); assert.ok(m.authorReason); } });
test('future dates and review dates are never publication dates', () => { let m = run('<meta property="article:published_time" content="2031-01-01">', `<h1>T</h1><p>Last reviewed: 3 May 2022</p>${LONG}`); assert.equal(m.date, null); assert.match(m.dateReason, /review|No publication/i); });
test('dates in other languages and calendars', () => {
  for (let [t, want, o] of [['12 mars 2021', '2021-03-12'], ['3. Dezember 2019', '2019-12-03'], ['5 мая 2020', '2020-05-05'], ['2021年3月4日', '2021-03-04'], ['۱۴ اسفند ۱۴۰۰', '2022-03-05', { persian: true }], ['28/02/2022', '2022-02-28'], ['Aug. 9, 2017', '2017-08-09']]) assert.equal(D.formatDate(D.findDates(t, { now: NOW, ...o })[0]), want, t);
});
test('an ambiguous numeric date is not guessed', () => { let f = D.findDates('05/02/2022', { now: NOW })[0]; assert.ok(!f || f.precision === 'year'); assert.equal(D.formatDate(D.findDates('05/02/2022', { now: NOW, order: 'dmy' })[0]), '2022-02-05'); });
test('identifiers: DOI balance, ISBN check digit', () => { assert.equal(R.cleanDOI('https://doi.org/10.1000/ab(1)2.'), '10.1000/ab(1)2'); assert.ok(R.cleanISBN('978-0-306-40615-7')); assert.ok(!R.cleanISBN('978-0-306-40615-8')); });
test('page kinds are recognised, unknown stays unknown', () => {
  assert.equal(run(ld({ '@type': 'BlogPosting', headline: 'T' }), `<article><h1>T</h1>${LONG}</article>`).classification.type, 'BlogPosting');
  assert.equal(run('<meta name="citation_journal_title" content="J. Sea"><meta name="citation_title" content="T">', `<h1>T</h1>${LONG}`).classification.type, 'ScholarlyArticle');
  assert.equal(run(ld({ '@type': 'Product', name: 'Kettle' }) + '<meta property="og:type" content="product">', '<h1>Kettle</h1><p>£20 Add to basket</p>').classification.type, 'Product page');
  assert.ok(run('', '<p>hello</p>').classification.confidence < 50);
});
test('public endpoints: only same-host links, and the entry must match the page', () => {
  let d = doc('<link rel="alternate" type="application/json" href="/wp-json/wp/v2/posts/7"><link rel="alternate" type="application/rss+xml" href="/feed"><link rel="alternate" type="application/rss+xml" href="https://evil.example/feed">', '');
  let e = S.endpoints(d, 'https://news.example/a/story-one'); assert.deepEqual(e.map(x => x.kind), ['wordpress', 'feed']); assert.ok(e.every(x => new URL(x.url).host === 'news.example'));
  let o = { url: 'https://news.example/a/story-one', titles: ['Ferry returns to harbour'], parseXML: x => parseHTML(x).document };
  let wp = t => S.fromEndpoint('wordpress', JSON.stringify({ date: '2024-03-02T08:00:00', title: { rendered: t }, _embedded: { author: [{ name: 'Ada Marsh' }] } }), o);
  assert.equal(wp('Ferry returns to harbour').length, 2); assert.equal(wp('Something else entirely here').length, 0); assert.deepEqual(S.fromEndpoint('wordpress', 'not json', o), []);
  let ob = S.fromEndpoint('oembed', JSON.stringify({ provider_name: 'Harbour News', title: 'Ferry returns to harbour', author_name: 'Ada Marsh' }), o); assert.deepEqual(ob.map(c => c.field), ['site', 'author']);
  let feed = S.fromEndpoint('feed', '<rss><channel><title>Harbour News</title><item><link>https://news.example/other</link><pubDate>2020</pubDate></item></channel></rss>', { ...o, parseXML: x => new (require('linkedom').DOMParser)().parseFromString(x, 'text/xml') }); assert.ok(!feed.some(c => c.field === 'date'));
});
test('evidence from endpoints takes part in the decision', () => { let m = run('<title>Ferry returns</title>', `<h1>Ferry returns</h1>${LONG}`, { extra: [{ field: 'date', role: 'published', value: '2024-03-02', source: 'WordPress public post data', confidence: 90 }] }); assert.equal(m.date.value, '2024-03-02'); assert.match(m.date.source, /WordPress/); });
test('empty input never throws', () => { assert.ok(recoverPage(null, {}).authorReason); assert.equal(recoverPage(parseHTML('').document, {}).author, null); });
test('with the organisation switch off, even a named organisation is not used as author', () => {
  let body = `<h1>Guide</h1><dl><dt>From:</dt><dd><a href="/government/organisations/x">Office for Health Improvement and Disparities</a></dd></dl>${LONG}`, go = on => run('<title>Guide</title>', body, { url: 'https://www.gov.uk/guide', corporateFallback: on });
  assert.deepEqual(names(go(true)), ['Office for Health Improvement and Disparities']); assert.equal(names(go(false)), null);
});
