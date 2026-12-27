// Sources, safety limits, registry lookups, diagnostics and the network layer, all with fake servers.
import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'module'; import { readFileSync } from 'fs'; import vm from 'vm';
const require = createRequire(import.meta.url), { parseHTML } = require('linkedom');
const G = require('../addon/content/gather.js'), A = require('../addon/content/acquire.js'), L = require('../addon/content/lookup.js'), X = require('../addon/content/diagnostics.js');
const LONG = '<p>' + 'A sentence about the harbour and the ferry service that runs there every day of the week. '.repeat(6) + '</p>', NOW = new Date('2026-12-26'), URL1 = 'https://news.example.org/a/ferry';
const page = (author, date, title = 'Ferry returns to harbour') => `<html lang="en"><head><title>${title}</title>${date ? `<meta property="article:published_time" content="${date}">` : ''}</head><body><article><h1>${title}</h1>${author ? `<p class="byline">By ${author}</p>` : ''}${LONG}</article></body></html>`;
const need = { author: true, date: true, websiteTitle: false };
function net(routes) { let asked = []; let get = async u => { asked.push(u); for (let [k, v] of Object.entries(routes)) if (u.includes(k)) { if (v instanceof Error) throw v; return { status: 200, contentType: 'text/html', finalUrl: u, text: '', ...v }; } return { status: 404, contentType: 'text/html', finalUrl: u, text: '' }; };
  let getText = async u => { let r = await get(u); if (r.status !== 200) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status }); return r.text; };
  return { asked, get, getText, getJSON: async u => JSON.parse(await getText(u)), parse: h => parseHTML(h).document, parseXML: () => null, now: NOW }; }
const person = f => f && f.creators.map(c => c.name || `${c.firstName} ${c.lastName}`).join();

test('a complete snapshot needs no network', async () => { let io = net({}), g = await G.gather({ url: URL1, title: 'Ferry returns to harbour', need, snapshots: [page('Ada Marsh', '2024-03-02')] }, io); assert.equal(person(g.fields.author), 'Ada Marsh'); assert.equal(g.fields.date.value, '2024-03-02'); assert.deepEqual(io.asked, []); });
test('gaps are filled from the live page, then the archive', async () => {
  let io = net({ '/cdx/': { text: JSON.stringify([['t'], ['20240401000000', URL1]]) }, 'id_/': { text: page('Ada Marsh', '2024-03-02') }, [URL1]: { text: page('', '2024-03-02') } });
  let g = await G.gather({ url: URL1, title: 'Ferry returns to harbour', need, snapshots: [page('', '')] }, io); assert.equal(person(g.fields.author), 'Ada Marsh'); assert.equal(g.fields.author.stage, 'Wayback Machine'); assert.match(g.fields.author.capture, /web\.archive\.org/); assert.equal(g.fields.date.stage, 'live page'); assert.equal(g.knownExistedBy, '2024-04-01');
});
test('equally good sources that disagree leave the field empty', async () => { let g = await G.gather({ url: URL1, title: 'Ferry returns to harbour', need, deep: true, snapshots: [page('Ada Marsh', '2024-03-02')] }, net({ '/cdx/': { text: '[]' }, [URL1]: { text: page('Ben Quay', '2021-07-07') } })); assert.equal(g.fields.author, null); assert.equal(g.fields.date, null); assert.equal(g.conflicts.length, 2); assert.equal(X.failureClass(g, 'date'), 'conflicting evidence'); });
test('a person outranks a fallback organisation; finer dates win when they agree', () => {
  let org = { creators: [{ name: 'Harbour News' }], corporate: true, score: 95, stage: 'a' }, ada = { creators: [{ firstName: 'Ada', lastName: 'Marsh' }], score: 70, stage: 'b' }; assert.equal(G.settle('author', [org, ada]).pick, ada);
  assert.equal(G.settle('date', [{ value: '2024', score: 90, stage: 'a' }, { value: '2024-03-02', score: 75, stage: 'b' }]).pick.value, '2024-03-02'); assert.equal(G.settle('date', [{ value: '2024', score: 40 }]).pick, null);
});
test('private addresses are never contacted', async () => { for (let u of ['http://192.168.1.9/x', 'http://localhost/x', 'https://ezproxy.uni.edu/x', 'https://a.example.org/f?token=abc']) { let io = net({}), g = await G.gather({ url: u, title: 'T', need }, io); assert.deepEqual(io.asked, [], u); assert.equal(g.private, true); assert.match(g.notes.join(), /not contacted/); } });
test('connection trouble asks for a retry; a refusal does not', async () => {
  let off = Object.assign(new Error('no connection'), { offline: true }), g = await G.gather({ url: URL1, title: 'T', need }, net({ news: off, archive: off })); assert.equal(g.retry, true); assert.match(X.failureClass(g, 'author'), /temporary/);
  g = await G.gather({ url: URL1, title: 'T', need, useWayback: false }, net({ news: { status: 403 } })); assert.equal(g.retry, false); assert.equal(X.failureClass(g, 'author'), 'site refuses automatic requests');
});
test('non-pages are not parsed', async () => { let g = await G.gather({ url: URL1, title: 'T', need, useWayback: false }, net({ news: { contentType: 'application/zip', text: page('Ada Marsh', '2024-03-02') } })); assert.equal(g.fields.author, null); });
test('WordPress data of the same site fills a missing date', async () => { let html = page('Ada Marsh', '').replace('</head>', '<link rel="alternate" type="application/json" href="/wp-json/wp/v2/posts/7"></head>'); let g = await G.gather({ url: URL1, title: 'Ferry returns to harbour', need, useWayback: false }, net({ 'wp-json': { contentType: 'application/json', text: JSON.stringify({ date: '2024-03-02T08:00:00', title: { rendered: 'Ferry returns to harbour' } }) }, [URL1]: { text: html } })); assert.equal(g.fields.date.value, '2024-03-02'); });
test('settings switch sources off', async () => { let io = net({}); await G.gather({ url: URL1, title: 'T', need, useLive: false, useWayback: false }, io); assert.deepEqual(io.asked, []); });

test('an older archived copy does not outvote the page: a renamed organisation', () => {
  let org = (name, stage) => ({ creators: [{ name }], corporate: true, score: 74, stage }), now = org('Office for Health', 'saved snapshot'); assert.equal(G.settle('author', [now, org('Public Health England', 'Wayback Machine')]).pick, now);
  let person = { creators: [{ firstName: 'Ada', lastName: 'Marsh' }], score: 80, stage: 'Wayback Machine' }; assert.equal(G.settle('author', [now, person]).pick, person);
});
test('reports show names, not objects', () => { let r = X.build({ fields: {}, found: {}, stages: [{ stage: 'x', ok: true, candidates: [{ field: 'author', names: [{ name: 'Office for Health' }, 'Ada Marsh'], source: 's', confidence: 60 }] }] }, { need: {} }); assert.equal(r.sources[0].candidates[0].value, 'Office for Health; Ada Marsh'); });

// ---- registries
const work = { DOI: '10.5555/ferry', title: ['Ferry traffic and harbour water quality in small ports'], author: [{ given: 'Ada', family: 'Marsh' }, { given: 'Ben', family: 'Quay' }], issued: { 'date-parts': [[2021, 4, 6]] }, 'container-title': ['Journal of Ports'], publisher: 'Sea Press', type: 'journal-article' };
const paper = { titles: ['Ferry traffic and harbour water quality in small ports'], creators: [{ firstName: 'Ada', lastName: 'Marsh' }], frontText: 'Journal of Ports 2021\nFerry traffic and harbour water quality in small ports\nAda Marsh and Ben Quay' };
test('title search: accepted with title and author, link and reasons kept', async () => { let r = await L.identify(paper, { fetchJSON: async u => (u.includes('crossref') ? { message: { items: [work] } } : { results: [] }) }); assert.equal(r.record.doi, '10.5555/ferry'); assert.equal(r.record.url, 'https://doi.org/10.5555/ferry'); assert.equal(r.record.date, '2021-04-06'); assert.equal(r.how, 'title search'); assert.ok(r.why.length >= 2); });
test('OpenAlex and DataCite are asked only when Crossref has no confirmed match', async () => {
  let asked = [], f = hit => async u => { asked.push(new URL(u).host); if (u.includes('crossref')) return { message: { items: hit ? [work] : [] } }; if (u.includes('datacite')) return { data: [] }; throw Object.assign(new Error('HTTP 429'), { status: 429 }); };
  await L.identify(paper, { fetchJSON: f(true) }); assert.deepEqual(asked, ['api.crossref.org']); asked = []; let r = await L.identify(paper, { fetchJSON: f(false) }); assert.equal(r.record, null); assert.deepEqual([...new Set(asked)], ['api.crossref.org', 'api.openalex.org', 'api.datacite.org']); assert.ok(r.log.some(l => /OpenAlex: HTTP 429/.test(l)));
});
test('title alone, other authors, or a distant year are refused', () => {
  let rec = L.fromCrossref(work); assert.equal(L.verify(rec, { titles: paper.titles, frontText: paper.titles[0] }).ok, false);
  assert.equal(L.verify(rec, { ...paper, creators: [{ lastName: 'Zorn' }], frontText: `${paper.titles[0]}\nKim Zorn` }).ok, false); assert.equal(L.verify(rec, { titles: paper.titles, creators: paper.creators, date: '1998', frontText: `${paper.titles[0]}\nAda Marsh Ben Quay 1998` }).ok, false);
  assert.match(L.verify(rec, { titles: ['Another thing altogether about birds'], frontText: 'birds' }).reason, /title differs/);
});
test('a DOI record is checked too, and search can be switched off', async () => { let asked = [], f = async u => { asked.push(u); if (u.includes('crossref')) return { message: { ...work, title: ['Unrelated soil chemistry of the northern plains'] } }; throw Object.assign(new Error('HTTP 404'), { status: 404 }); }; let r = await L.identify({ ...paper, doi: '10.5555/other' }, { fetchJSON: f, allowSearch: false }); assert.equal(r.record, null); assert.equal(r.rejected.length, 1); assert.ok(!asked.some(u => /query|search/.test(u))); });
test('DataCite and OpenAlex answers take the same shape', () => {
  let d = L.fromDataCite({ attributes: { doi: '10.1/x', titles: [{ title: 'A thesis on tides' }], creators: [{ givenName: 'Ada', familyName: 'Marsh' }], publicationYear: 2019, dates: [{ date: '2019-06-01', dateType: 'Issued' }], publisher: { name: 'Uni' }, types: { resourceTypeGeneral: 'Dissertation' } } }); assert.equal(d.itemType, 'thesis'); assert.equal(d.date, '2019-06-01'); assert.equal(d.publisher, 'Uni');
  let o = L.fromOpenAlex({ id: 'https://openalex.org/W1', title: 'Tides', publication_date: '2019-01-01', publication_year: 2019, type: 'article', authorships: [{ raw_author_name: 'Ada Marsh' }], primary_location: { landing_page_url: 'https://x.example/1', source: { display_name: 'J', type: 'journal' } } }); assert.equal(o.date, '2019'); assert.equal(o.url, 'https://x.example/1'); assert.equal(o.creators[0].lastName, 'Marsh');
});

// ---- addresses, responses, reports
test('address rules', () => { for (let u of ['http://127.0.0.1/', 'http://[::1]/', 'http://2130706433/', 'http://0x7f.1/', 'http://10.0.0.1/', 'http://169.254.169.254/latest', 'http://a.internal/', 'https://u:p@a.example.org/', 'ftp://a.example.org/', 'file:///c:/x', 'https://a.example.org:22/', 'https://drive.google.com/x']) assert.ok(A.refuseReason(u), u); for (let u of ['https://www.bbc.co.uk/news/1', 'http://93.184.216.34/', 'https://a.example.org/?id=5']) assert.equal(A.refuseReason(u), null, u); assert.equal(A.safeUrl('https://a.example.org/p?q=private+words#x'), 'https://a.example.org/p?q=…'); });
test('responses and character sets', () => { assert.equal(A.checkResponse({ status: 200, contentType: 'text/html', finalUrl: 'http://10.1.1.1/' }).ok, false); assert.equal(A.checkResponse({ status: 503 }).retry, true); assert.equal(A.checkResponse({ status: 410 }).retry, false); assert.equal(A.checkResponse({ status: 200, contentType: 'application/pdf' }).ok, false); assert.equal(A.decode(Buffer.from([0xe9]), 'text/html; charset=iso-8859-1'), 'é'); assert.equal(A.decode(Buffer.from('<meta charset="windows-1251">\xcf', 'latin1')).slice(-1), 'П'); });
test('the report holds no secrets or private text', async () => {
  let g = await G.gather({ url: 'https://intranet.example.org/x?token=SECRET', title: 'Salaries', need, snapshots: [page('Ada Marsh', '2024-03-02', 'Salaries')] }, net({})), r = X.build(g, { url: 'https://intranet.example.org/x?token=SECRET', need, version: '2' }), s = JSON.stringify(r); assert.ok(!/SECRET|intranet|Ada|Marsh|2024-03-02|token/.test(s), s.slice(0, 400)); assert.equal(r.address, '[private address]');
  assert.equal(X.redact('mail a.b@c.org see https://x.example/p?key=9 password: hunter2'), 'mail [e-mail] see https://x.example/p?key=… password=[removed]');
  g = await G.gather({ url: URL1, title: 'Ferry returns to harbour', need, snapshots: [page('Ada Marsh', '2024-03-02')] }, net({})); r = X.build(g, { url: URL1, need, written: [{ field: 'date' }], version: '2' }); assert.equal(r.fields.author.value, 'Ada Marsh'); assert.ok(r.sources[0].candidates.length); assert.deepEqual(r.written, ['date']);
});

test('a report is made for a deleted page whose snapshot has no author or date', async () => {
  let io = { ...net({}), get: async u => ({ status: 404, contentType: 'text/html', finalUrl: u, text: '' }), getText: async () => '[]', getJSON: async () => [] };
  let g = await G.gather({ url: URL1, title: 'Ferry returns to harbour', need, snapshots: [`<html><head><title>Ferry returns to harbour</title></head><body><main><h1>Ferry returns to harbour</h1>${LONG}</main></body></html>`] }, io);
  assert.equal(g.retry, false); assert.deepEqual(g.stages.slice(0, 2).map(s => s.ok), [true, false]);
  let r = X.build(g, { url: URL1, need, written: [] }); assert.equal(r.fields.author.failure, 'not stated by the source'); assert.equal(r.fields.date.failure, 'not stated by the source');
});

// ---- network layer with a fake Zotero
function loadNet(answers) {
  let asked = [], c = vm.createContext({ BylineAcquire: A, URL, Uint8Array, Map, Promise, Error, Object, JSON, Ci: { nsIRequest: { LOAD_ANONYMOUS: 1 } }, Services: { io: { offline: false } }, Zotero: { logError() {}, Promise: { delay: async () => {} }, HTTP: { TimeoutException: class extends Error {}, BrowserOfflineException: class extends Error {}, request: async (m, u, o) => { asked.push({ u, o }); let a = answers[u]; if (!a) throw new Error('refused'); return { status: a.status || 200, getResponseHeader: h => (a.headers || {})[h] || null, response: new TextEncoder().encode(a.text || '').buffer }; } } } });
  vm.runInContext(readFileSync(new URL('../addon/content/net.js', import.meta.url), 'utf8') + ';this.net = BylineNet;', c); return { net: c.net, asked };
}
test('redirects are checked one by one', async () => {
  let { net, asked } = loadNet({ 'https://a.example.org/1': { status: 302, headers: { Location: '/2' } }, 'https://a.example.org/2': { status: 301, headers: { Location: 'http://192.168.0.1/admin' } }, 'https://a.example.org/3': { status: 302, headers: { Location: '/3' } }, 'https://a.example.org/4': { text: 'ok' } });
  await assert.rejects(net.get('https://a.example.org/1'), /local network/); assert.deepEqual(asked.map(a => a.u), ['https://a.example.org/1', 'https://a.example.org/2']); assert.ok(asked.every(a => a.o.anon && a.o.followRedirects === false && a.o.errorDelayMax === 0));
  await assert.rejects(net.get('https://a.example.org/3'), /too many redirects/); assert.equal((await net.get('https://a.example.org/4')).text, 'ok'); await assert.rejects(net.get('https://a.example.org/none'), e => e.retry === true);
});
test('request headers carry no personal details', () => { let src = ['net', 'lookup', 'wayback'].map(f => readFileSync(new URL(`../addon/content/${f}.js`, import.meta.url), 'utf8')).join(); assert.ok(!/mailto|@gmail|User-Agent/i.test(src)); });

// ---- release files: users' Zotero reads both, and a mismatch means "not compatible"
test('the update file describes the current plugin', () => {
  const read = f => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')), m = read('addon/manifest.json'), app = m.applications.zotero, u = read('update.json').addons[app.id].updates[0];
  assert.equal(u.version, m.version); assert.equal(u.applications.zotero.strict_min_version, app.strict_min_version); assert.equal(u.applications.zotero.strict_max_version, app.strict_max_version);
  assert.match(u.update_link, new RegExp(`/v${m.version}/byline-finder-${m.version}\\.xpi$`));
  assert.equal(u.update_hash, 'sha256:' + readFileSync(new URL(`../build/byline-finder-${m.version}.xpi.sha256`, import.meta.url), 'utf8').split(' ')[0]);
});

test('AI chats are never looked up; public pages of the same companies are', () => {
  for (let u of ['https://chatgpt.com/c/68a1', 'https://chatgpt.com/share/68a1', 'https://chat.openai.com/c/1', 'https://claude.ai/chat/1', 'https://claude.ai/share/1', 'https://gemini.google.com/app/1', 'https://g.co/gemini/share/1', 'https://copilot.microsoft.com/chats/1', 'https://www.perplexity.ai/search/abc', 'https://grok.com/chat/1', 'https://x.com/i/grok?conversation=1', 'https://chat.deepseek.com/a/chat/s/1']) assert.equal(A.refuseReason(u), 'AI chat address', u);
  for (let u of ['https://openai.com/index/gpt-4/', 'https://www.anthropic.com/news/claude', 'https://www.perplexity.ai/hub/blog/x', 'https://blog.google/products/gemini/x', 'https://x.com/someone/status/1', 'https://g.co/other', 'https://notclaude.ai/x', 'https://x.com/i/grokking']) assert.equal(A.refuseReason(u), null, u);
});
test('sites on the user\'s list are not looked up', () => {
  A.ignoredSites = () => ' https://www.News.example.org/ , *.wiki.example.net;example.edu/private\ncom , ,';
  try {
    for (let u of ['https://news.example.org/a', 'https://m.news.example.org/a', 'http://a.wiki.example.net/', 'https://example.edu/private', 'https://www.example.edu/private/x?y=1']) assert.equal(A.refuseReason(u), 'on your list of sites to skip', u);
    for (let u of ['https://example.org/a', 'https://oldnews.example.org.uk/a', 'https://example.edu/privateer', 'https://example.edu/', 'https://bbc.com/news']) assert.equal(A.refuseReason(u), null, u);
  } finally { A.ignoredSites = () => ''; }
});
test('a skipped address asks nobody, not even the archive', async () => {
  let asked = 0, no = async () => { asked++; throw new Error('asked'); }, g = await G.gather({ url: 'https://chatgpt.com/share/1', title: 'My chat', need, deep: true }, { get: no, getText: no, getJSON: no, parse: h => parseHTML(h).document, now: NOW });
  assert.equal(asked, 0); assert.equal(g.knownExistedBy, null); assert.ok(!g.stages.some(x => x.stage === 'Wayback Machine')); assert.match(g.notes.join(), /AI chat address/);
});
