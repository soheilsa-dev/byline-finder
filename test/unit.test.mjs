// Fixture tests for the pure extractors. Run: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { parseHTML } = require('linkedom');
const D = require('../addon/content/dates.js');
const { recoverPage } = require('../addon/content/recover.js');
const { titleSimilarity } = require('../addon/content/page.js');
const { isPublicUrl } = require('../addon/content/acquire.js');
const X = { extractWebMetadata: recoverPage, titleSimilarity, isPublicUrl };
const W = require('../addon/content/wayback.js');
const P = require('../addon/content/pdfmeta.js');

const page = (head, body) => parseHTML(`<!doctype html><html lang="en-GB"><head>${head}</head><body>${body}</body></html>`).document;
const names = m => m.author && m.author.creators.map(c => c.name || `${c.firstName} ${c.lastName}`);
const NOW = new Date('2026-11-27T00:00:00Z');

// ---------- dates & names ----------
test('date parsing keeps the precision supplied', () => {
  assert.equal(D.formatDate(D.parseDate('March 2021')), '2021-03');
  assert.equal(D.formatDate(D.parseDate('12 March 2017')), '2017-03-12');
  assert.equal(D.formatDate(D.parseDate('March 12th, 2017')), '2017-03-12');
  assert.equal(D.formatDate(D.parseDate('2017-03-12T23:30:00-05:00')), '2017-03-12'); // no timezone shift
  assert.equal(D.formatDate(D.parseDate('2021')), '2021');
  assert.equal(D.formatDate(D.parseDate('03/04/2021')), '2021'); // ambiguous day/month: only the year is trusted
  assert.equal(D.formatDate(D.parseDate('25/04/2021')), '2021-04-25');
  assert.equal(D.parseDate('31 February 2020'), null);
});

test('names: accents, hyphens, particles, single names, inverted, organisations', () => {
  assert.deepEqual(D.parseName('José Ángel García-Márquez'), { firstName: 'José Ángel', lastName: 'García-Márquez' });
  assert.deepEqual(D.parseName('Ludwig van Beethoven'), { firstName: 'Ludwig', lastName: 'van Beethoven' });
  assert.deepEqual(D.parseName("Siobhán O'Neill"), { firstName: 'Siobhán', lastName: "O'Neill" });
  assert.deepEqual(D.parseName('Doe, Jane'), { firstName: 'Jane', lastName: 'Doe' });
  assert.equal(D.parseName('Dr Sarah Jarvis MBE').lastName, 'Jarvis');
  assert.equal(D.parseName('Madonna').name, 'Madonna');
  assert.equal(D.parseName('Department of Health and Social Care').org, true);
  assert.ok(D.parseName('jsmith').error);
  assert.ok(D.parseName('Administrator').error);
});

// ---------- webpage authors ----------
test('personal byline in article, related-article bylines ignored', () => {
  let doc = page('<title>Rising sea levels - Example News</title>', `
    <article><h1>Rising sea levels</h1><p class="byline">By Aïsha Rahman and Tom Smith-Jones, Science correspondents</p>
    <p>Text.</p></article>
    <aside class="related"><p class="byline">By Wrong Person</p></aside>
    <section class="comments"><p class="author">Commenter Name</p></section>`);
  let m = X.extractWebMetadata(doc, { url: 'https://news.example.org/sea', now: NOW });
  assert.deepEqual(names(m), ['Aïsha Rahman', 'Tom Smith-Jones']);
});

test('JSON-LD multiple authors keep original order', () => {
  let ld = { '@context': 'https://schema.org', '@type': 'NewsArticle', headline: 'Test story', url: 'https://ex.org/a',
    author: [{ '@type': 'Person', name: 'Zoë Adams' }, { '@type': 'Person', name: 'Ben Carter' }], datePublished: '2019-05-02T10:00:00Z' };
  let m = X.extractWebMetadata(page(`<script type="application/ld+json">${JSON.stringify(ld)}</script>`, '<h1>Test story</h1>'), { url: 'https://ex.org/a', now: NOW });
  assert.deepEqual(names(m), ['Zoë Adams', 'Ben Carter']);
  assert.equal(m.date.value, '2019-05-02');
});

test('reviewer is not the author; NHS-style page hosting another organisation\'s content', () => {
  let doc = page('<meta name="author" content="Dr Peter Reviewer">', `<main><h1>Living with arthritis</h1>
    <p>This information was written by Macmillan Cancer Support.</p>
    <p>Medically reviewed by Dr Peter Reviewer</p>
    <p>Page last reviewed: 10 May 2022 Next review due: 10 May 2025</p></main>`);
  let m = X.extractWebMetadata(doc, { url: 'https://www.nhs.uk/x', now: NOW });
  assert.deepEqual(names(m), ['Macmillan Cancer Support']);
  assert.ok(m.author.creators[0].name, 'organisation saved as one single-field creator');
  assert.equal(m.date, null);
  assert.match(m.dateReason, /reviewed/);
});

test('"Published by" is the publisher, not the author', () => {
  let doc = page('', '<main><h1>Annual review</h1><p>Published by: Example Housing Trust</p></main>');
  let m = X.extractWebMetadata(doc, { url: 'https://ex.org/r', corporateFallback: false, now: NOW });
  assert.equal(m.author, null);
  assert.equal(m.publisher.value, 'Example Housing Trust');
});

test('GOV.UK "From:" organisation becomes a corporate author', () => {
  let doc = page('', `<main><h1>Guidance</h1><div class="gem-c-metadata"><dl><dt>From:</dt><dd><a href="/x">Department for Education</a></dd>
    <dt>Published</dt><dd>4 June 2018</dd><dt>Last updated</dt><dd>9 January 2024</dd></dl></div></main>`);
  let m = X.extractWebMetadata(doc, { url: 'https://www.gov.uk/guidance/x', now: NOW });
  assert.deepEqual(names(m), ['Department for Education']);
  assert.equal(m.date.value, '2018-06-04');
});

test('no defensible attribution -> empty author with a visible reason', () => {
  let doc = page('<meta name="author" content="admin">', '<main><h1>Something</h1><p>Text</p></main>');
  let m = X.extractWebMetadata(doc, { url: 'https://blog.example/x', corporateFallback: false, now: NOW });
  assert.equal(m.author, null);
  assert.match(m.authorReason, /admin/);
});

test('footer authorship statement is found', () => {
  let doc = page('', '<main><h1>Bird song</h1><p>Body</p></main><footer><p>This page was written by Priya Natarajan.</p><p>© 2024 Bird Club</p></footer>');
  assert.deepEqual(names(X.extractWebMetadata(doc, { url: 'https://birds.example/x', now: NOW })), ['Priya Natarajan']);
});

// ---------- webpage dates ----------
test('original publication beats modified, review and copyright dates', () => {
  let doc = page('<meta property="article:modified_time" content="2023-01-05">', `<article><h1>Flu jab</h1>
    <p>First published 12 March 2017</p><p>Last updated 3 May 2019</p><p>Clinically reviewed 1 June 2022</p></article><footer>© 2024 Health Org</footer>`);
  let m = X.extractWebMetadata(doc, { url: 'https://h.example/flu', now: NOW });
  assert.equal(m.date.value, '2017-03-12');
});

test('month precision stays month precision', () => {
  let doc = page('', '<main><h1>Policy</h1><p>Published: March 2021</p></main>');
  assert.equal(X.extractWebMetadata(doc, { url: 'https://p.example/x', now: NOW }).date.value, '2021-03');
});

test('a date mentioned in running prose is not the publication date', () => {
  let doc = page('<script type="application/ld+json">{"@type":"Article","headline":"Eatwell","datePublished":"2016-03-17"}</script>',
    '<main><h1>Eatwell</h1><p>This guide draws on the Carbohydrates and Health report published in July 2015, which recommended changes to the amount of sugar people eat each day across the whole population.</p></main>');
  assert.equal(X.extractWebMetadata(doc, { url: 'https://g.example/e', now: NOW }).date.value, '2016-03-17');
});

test('private / signed URLs are never sent out', () => {
  assert.equal(X.isPublicUrl('https://www.nhs.uk/conditions/asthma/'), true);
  assert.equal(X.isPublicUrl('https://bucket.s3.amazonaws.com/f.pdf?X-Amz-Signature=abc'), false);
  assert.equal(X.isPublicUrl('https://intranet.corp/page'), false);
  assert.equal(X.isPublicUrl('http://192.168.1.5/x'), false);
  assert.equal(X.isPublicUrl('https://ezproxy.uni.ac.uk/login?url=x'), false);
  assert.equal(X.isPublicUrl('https://docs.google.com/document/d/abc'), false);
});

// ---------- Wayback ----------
function fakeArchive(captures) {
  return {
    parse: h => parseHTML(h).document,
    fetchText: async (u) => {
      if (u.includes('/cdx/')) return JSON.stringify([['timestamp', 'original'], ...captures.map(c => [c.ts, 'https://old.example/page'])]);
      let c = captures.find(c => u.includes(`/web/${c.ts}id_/`));
      if (!c) throw new Error('404');
      return c.html;
    }
  };
}

test('archived copy supplies byline and explicit publication date', async () => {
  let io = fakeArchive([{ ts: '20190501120000', html: '<html><body><article><h1>Tide tables explained</h1><p class="byline">By Mary Shore</p><p>First published 12 March 2017</p></article></body></html>' }]);
  let r = await W.lookup('https://old.example/page', { ...io, itemTitle: 'Tide tables explained', need: { author: true, date: true } });
  assert.deepEqual(r.author.creators, [{ creatorType: 'author', firstName: 'Mary', lastName: 'Shore' }]);
  assert.equal(r.date.value, '2017-03-12');
});

test('capture timestamp alone leaves Date empty but records existence', async () => {
  let io = fakeArchive([{ ts: '20190501120000', html: '<html><body><h1>Tide tables explained</h1><p>No dates here.</p></body></html>' }]);
  let r = await W.lookup('https://old.example/page', { ...io, itemTitle: 'Tide tables explained', need: { author: false, date: true } });
  assert.equal(r.date, null);
  assert.equal(r.knownExistedBy.value, '2019-05-01');
});

test('reused URL with a different article is ignored', async () => {
  let io = fakeArchive([{ ts: '20150101000000', html: '<html><body><h1>Completely different shop page</h1><p class="byline">By Wrong Writer</p><p>Published 1 Jan 2014</p></body></html>' }]);
  let r = await W.lookup('https://old.example/page', { ...io, itemTitle: 'Tide tables explained', need: { author: true, date: true } });
  assert.equal(r.author, null);
  assert.equal(r.date, null);
  assert.match(r.notes.join(' '), /reused/);
});

// ---------- PDFs ----------
const pdf = (pagesText, extra = {}) => ({
  pages: pagesText.map(p => p.map(l => typeof l === 'string' ? { text: l, size: 10 } : l)), ...extra
});

test('report PDF: author and date from title page; username and file timestamps ignored', () => {
  let r = P.analyzePdf(pdf([[
    { text: 'Community Pharmacy Access in Rural Wales', size: 24 },
    'Prepared by: Elin Morgan and Rhys Davies',
    'Published: June 2022',
    'Rural Health Research Unit', 'Research report'
  ]], { info: { Author: 'hpowner', CreationDate: 'D:20240102101010Z', Title: 'Microsoft Word - final_v3.docx' } }));
  assert.equal(r.title, 'Community Pharmacy Access in Rural Wales');
  assert.deepEqual(r.creators.map(c => c.lastName), ['Morgan', 'Davies']);
  assert.equal(r.fields.date, '2022-06');
  assert.equal(r.itemType, 'report');
  assert.match(r.notes.join(' '), /hpowner/);
  assert.match(r.notes.join(' '), /CreationDate/);
});

test('report cover meeting date is not the publication date', () => {
  let r = P.analyzePdf(pdf([[
    { text: 'Integrated Care Board Performance Report', size: 22 },
    'Board meeting', '14 September 2023', 'Author: Joan Fitzgerald'
  ]]));
  assert.equal(r.fields.date, undefined);
  assert.match(r.reasons.join(' '), /No publication date/);
});

test('bibliography DOI is not the document DOI', () => {
  let r = P.analyzePdf(pdf([
    [{ text: 'A Local Survey of Hedgehogs', size: 20 }, 'Sam Patel', 'Published 2020'],
    ['References', 'Smith J (2018) Hedgehogs. Mammal Rev 4:1-9. doi:10.1111/mam.12345']
  ]));
  assert.equal(r.doi, null);
  assert.match(r.notes.join(' '), /bibliography|away from the title page/);
});

test('XMP creator verified against text; ISBN checksum; thesis typing', () => {
  let r = P.analyzePdf(pdf([[
    { text: 'Microplastics in Upland Streams', size: 20 }, 'Hannah Lee',
    'A thesis submitted in partial fulfilment of the requirements for the degree of Doctor of Philosophy',
    'University of Leeds', 'Submitted: September 2019'
  ]], { xmp: '<x:xmpmeta><dc:creator><rdf:Seq><rdf:li>Hannah Lee</rdf:li></rdf:Seq></dc:creator></x:xmpmeta>' }));
  assert.equal(r.itemType, 'thesis');
  assert.equal(r.creators[0].lastName, 'Lee');
  assert.equal(P.isbnValid('978-0-306-40615-7'), '9780306406157');
  assert.equal(P.isbnValid('978-0-306-40615-8'), null);
});

test('image-only PDF reports that OCR is needed', () => {
  assert.equal(P.analyzePdf(pdf([[], []])).hasText, false);
});

test('DOI from first page is used only if Crossref title matches the document', () => {
  let analysis = { title: 'Sleep and memory in older adults', itemType: 'document' };
  let good = P.verifyCrossref({ title: ['Sleep and Memory in Older Adults'], type: 'journal-article', author: [{ given: 'A', family: 'B' }], issued: { 'date-parts': [[2020, 4]] } }, analysis, X.titleSimilarity);
  assert.equal(good.ok, true); assert.equal(good.fields.date, '2020-04');
  let bad = P.verifyCrossref({ title: ['Unrelated paper on soils'] }, analysis, X.titleSimilarity);
  assert.equal(bad.ok, false);
});

// Real data: Zotero 10.0.8 getRecognizerData() output for a GOV.UK report PDF (PHE, 2016; no DOI)
test('real GOV.UK report: issuing organisation, date, gateway number; Info author not in text ignored', () => {
  const d = require('./fixtures/recognizer-eatwell-report.json');
  const r = P.analyzePdf({ pages: P.pagesFromRecognizer(d), info: d.metadata });
  assert.equal(r.title, 'From Plate to Guide: What, why and how for the eatwell model');
  assert.deepEqual(r.creators, [{ creatorType: 'author', name: 'Public Health England' }]);
  assert.equal(r.fields.date, '2016-11');
  assert.equal(r.fields.reportNumber, '2016451');
  assert.equal(r.itemType, 'report');
  assert.match(r.notes.join(' '), /Karen Watts/);
});

test('OCR output (Windows OCR line heights) still yields title, authors and date', () => {
  const pages = [[['144', 'Annual Survey of'], ['179', 'Community Gardens'], ['82', 'Prepared by: Fiona Gallagher and Tomasz Nowak'], ['69', 'Published: April 2019'], ['50', 'Scanned copy']]
    .map(([h, t]) => ({ text: t, size: +h }))];
  const r = P.analyzePdf({ pages, ocr: true });
  assert.equal(r.title, 'Annual Survey of Community Gardens');
  assert.deepEqual(r.creators.map(c => c.lastName), ['Gallagher', 'Nowak']);
  assert.equal(r.fields.date, '2019-04');
});

test('hub page listing several articles with different bylines: no author taken from the cards', () => {
  let doc = page('', `<main><h1>Our analysis of the 10 Year Plan</h1>
    <div class="card"><a href="/a">Blog A</a><p class="author">Siva Anandaciva</p></div>
    <div class="card"><a href="/b">Blog B</a><p class="author">Sarah Arnold et al</p></div>
    <div class="card"><a href="/c">Blog C</a><p class="author">Chris Naylor</p></div></main>`);
  let m = X.extractWebMetadata(doc, { url: 'https://kf.example/projects/plan', corporateFallback: false, now: NOW });
  assert.equal(m.author, null);
  assert.match(m.authorReason, /listing/);
});

test('Fluent strings used as item-pane header/sidenav are attributes, not values (a value replaces the section body)', async () => {
  const { readFileSync } = await import('fs');
  const ftl = readFileSync(new URL('../addon/locale/en-US/byline-finder.ftl', import.meta.url), 'utf8');
  const lines = ftl.split(/\r?\n/);
  for (const id of ['bylinefinder-section-header', 'bylinefinder-section-sidenav']) {
    const k = lines.findIndex(l => l.trim() === `${id} =`);
    assert.ok(k >= 0 && /^\s+\.\w+ = /.test(lines[k + 1]), id);
  }
});

test('the working icon also shows activity when the system asks for less motion', async () => {
  const { readFileSync } = await import('fs');
  let svg = readFileSync(new URL('../addon/content/icon-working.svg', import.meta.url), 'utf8');
  assert.match(svg, /prefers-reduced-motion:reduce\)\{\.in\{animation-name:fade/); assert.match(svg, /@keyframes fade\{/);
});
