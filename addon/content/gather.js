/* Byline Finder: gathers evidence for one item from every source and settles each field.
 * Sources: saved snapshots, attached PDFs (passed in), the live page, its public endpoints, the Wayback Machine, DOI registries.
 * No Zotero calls: network and parsing are injected, so this runs in Node tests. */
var BylineGather = (function () {
  'use strict';
  const D = (typeof BylineDates !== 'undefined') ? BylineDates : require('./dates.js');
  const P = (typeof BylinePage !== 'undefined') ? BylinePage : require('./page.js');
  const S = (typeof BylineStructured !== 'undefined') ? BylineStructured : require('./structured.js');
  const R = (typeof BylineRecover !== 'undefined') ? BylineRecover : require('./recover.js');
  const A = (typeof BylineAcquire !== 'undefined') ? BylineAcquire : require('./acquire.js');
  const W = (typeof BylineWayback !== 'undefined') ? BylineWayback : require('./wayback.js');
  const L = (typeof BylineLookup !== 'undefined') ? BylineLookup : require('./lookup.js');

  const STRONG = 85;       // evidence this good needs no further source
  const NEAR = 10;         // two sources this close in confidence count as equally good
  const FIELDS = ['title', 'author', 'date', 'websiteTitle', 'publisher', 'container', 'doi', 'isbn', 'language'];

  const personKey = c => String(c.lastName || c.name || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const agrees = {
    author: (a, b) => a.creators.some(x => b.creators.some(y => personKey(x) === personKey(y))),
    date: (a, b) => { let x = D.parseDate(a.value), y = D.parseDate(b.value); return !x || !y || D.consistent(x, y); }
  };

  /**
   * Settle one field across sources. A person outranks an organisation used as a fallback; equally good sources that
   * contradict each other leave the field empty.
   * @returns {{pick:object|null, reason?:string}}
   */
  function settle(field, found) {
    // Archived copies fill gaps; an older version of the page does not outvote the page itself (organisations get renamed)
    let old = f => f.stage === 'Wayback Machine', rank = f => f.score - (old(f) ? NEAR : 0);
    let all = found.filter(f => f && f.score >= 55).sort((a, b) => (!!a.corporate - !!b.corporate) || rank(b) - rank(a));
    if (!all.length) return { pick: null };
    let top = all[0], same = agrees[field];
    if (!same) return { pick: top };
    let rival = all.find(f => f !== top && !(old(f) && !old(top)) && !!f.corporate === !!top.corporate && top.score - f.score < NEAR && !same(top, f));
    let show = f => `${f.value || f.creators.map(c => c.name || `${c.firstName} ${c.lastName}`).join(', ')} (${f.stage})`;
    if (rival) return { pick: null, reason: `Sources disagree: ${show(top)} / ${show(rival)}; left empty` };
    // Same date, more exact in another good source
    let finer = field === 'date' && all.find(f => f !== top && f.score >= 70 && f.value.length > top.value.length && same(top, f));
    return { pick: finer || top };
  }

  /** Collected evidence plus a trace for the diagnostic report. */
  function collector(need) {
    let found = Object.fromEntries(FIELDS.map(f => [f, []])), stages = [], notes = [], reasons = [], classes = [];
    let take = (stage, m, extra = {}) => {
      stages.push({ stage, ok: !m.rejectedPage, reason: m.rejectedPage || null, classification: m.classification, candidates: m.candidates || [], ...extra });
      if (m.rejectedPage) { notes.push(`${stage} not used: ${m.rejectedPage}`); return; }
      if (m.classification && m.classification.confidence) classes.push(m.classification);
      for (let f of FIELDS) if (m[f]) found[f].push({ ...m[f], stage });
      if (need.author && m.authorReason) reasons.push(`${stage}: ${m.authorReason}`);
      if (need.date && m.dateReason) reasons.push(`${stage}: ${m.dateReason}`);
      if (m.reviewers && m.reviewers.length) notes.push(`${stage}: reviewer/editor not used as author: ${m.reviewers.join(', ')}`);
    };
    let strong = () => ['author', 'date', 'websiteTitle'].every(f => { let p = !need[f] || settle(f, found[f]).pick; return p === true || (p && p.score >= (f === 'websiteTitle' ? 60 : STRONG)); });
    return { found, stages, notes, reasons, classes, take, strong, fail: (stage, reason, retry) => { stages.push({ stage, ok: false, reason, retry: !!retry, candidates: [] }); notes.push(`${stage} not used: ${reason}`); } };
  }

  async function livePage(c, { url, title, corporateFallback }, io) {
    let res;
    try { res = await io.get(url); }
    catch (e) { c.fail('live page', e.offline ? 'no connection' : e.message || String(e), e.offline || e.retry); return { retry: !!(e.offline || e.retry) }; }
    let check = A.checkResponse({ ...res, length: res.text.length });
    if (!check.ok || check.kind !== 'html') { c.fail('live page', check.reason || 'not a web page', check.retry); return { retry: !!check.retry }; }
    let doc = io.parse(res.text), opt = { url: res.finalUrl, requestedUrl: url, itemTitle: title, corporateFallback, now: io.now }, m = R.recoverPage(doc, opt);
    let weak = f => !m[f] || m[f].score < STRONG;
    if (!m.rejectedPage && (weak('author') || weak('date'))) {
      let extra = await publicEndpoints(c, doc, res.finalUrl, [title, m.title && m.title.value].filter(Boolean), io);
      if (extra.length) m = R.recoverPage(io.parse(res.text), { ...opt, extra });
    }
    c.take('live page', m, { url: A.safeUrl(res.finalUrl), status: res.status });
    return { doc, meta: m };
  }

  /** WordPress post data, oEmbed and the site feed, when the page itself links to them on its own host. */
  async function publicEndpoints(c, doc, url, titles, io) {
    let one = async e => {
      if (A.refuseReason(e.url)) return [];
      try {
        let r = await io.get(e.url), ok = A.checkResponse({ ...r, length: r.text.length });
        let out = ok.ok ? S.fromEndpoint(e.kind, r.text, { url, titles, parseXML: io.parseXML }) : [];
        c.stages.push({ stage: `public ${e.kind} data`, ok: ok.ok, reason: ok.reason || null, url: A.safeUrl(e.url), candidates: [] });
        return out;
      } catch (err) { c.stages.push({ stage: `public ${e.kind} data`, ok: false, reason: err.message || String(err), candidates: [] }); return []; }
    };
    return (await Promise.all(S.endpoints(doc, url).map(one))).flat();
  }

  async function archive(c, { url, title, need, corporateFallback, deep }, io) {
    let wb = await W.lookup(url, { fetchText: io.getText, parse: io.parse, itemTitle: title, need, corporateFallback, max: deep ? 8 : 4 });
    c.stages.push({ stage: 'Wayback Machine', ok: wb.metas.length > 0, reason: wb.metas.length ? null : wb.notes[0] || null, retry: !!wb.error, candidates: wb.metas.flatMap(m => m.meta.candidates).slice(0, 60) });
    for (let f of ['author', 'date', 'websiteTitle']) if (wb[f]) c.found[f].push({ ...wb[f], stage: 'Wayback Machine' });
    c.notes.push(...wb.notes);
    return wb;
  }

  /** A page that shows its DOI: the registry record fills gaps, if it describes the same work. */
  async function registry(c, { title }, live, io) {
    let doi = c.found.doi[0]; if (!doi) return null;
    let log = [], rec = null;
    try { rec = await L.byDOI(doi.value, { fetchJSON: io.getJSON, log: s => log.push(s) }); } catch (e) { log.push(e.message || String(e)); }
    let text = live && live.doc ? P.text(live.doc.body || live.doc.documentElement).slice(0, 12000) : '';
    let v = rec ? L.verify(rec, { titles: [title, c.found.title[0] && c.found.title[0].value].filter(Boolean), frontText: text }) : null, ok = !!(v && v.ok);
    c.stages.push({ stage: 'DOI registry', ok, reason: ok ? null : (v && v.reason) || log[log.length - 1] || 'no record', candidates: [] });
    if (!ok) return null;
    takeRecord(c, rec, 'DOI registry', 88);
    return { ...rec, why: ['DOI is shown on the page', ...v.why], how: 'identifier' };
  }

  /** Values of a verified registry record as evidence. */
  function takeRecord(c, rec, stage, score) {
    let source = `${rec.registry} record`, evidence = rec.title;
    if (rec.creators.length) c.found.author.push({ creators: rec.creators, source, evidence, score, stage, corporate: rec.creators.every(x => x.name) });
    if (rec.date) c.found.date.push({ value: rec.date, source, evidence, score, stage });
    for (let [f, v] of [['publisher', rec.publisher], ['container', rec.container], ['doi', rec.doi], ['isbn', rec.ISBN], ['language', rec.language]]) if (v) c.found[f].push({ value: v, source, score, stage });
  }

  /**
   * @param {{url:string, title:string, need:object, snapshots?:string[], pdf?:object, deep?:boolean, corporateFallback?:boolean, useLive?:boolean, useWayback?:boolean}} item
   *   pdf: {meta, record} from an attached PDF that was checked to be the same work
   * @param {{get, getText, getJSON, parse, parseXML, now?:Date}} io get → {status, contentType, finalUrl, text}
   */
  async function gather(item, io) {
    let { url = '', title = '', need, snapshots = [], pdf = null, deep = false } = item, c = collector(need), live = null, wb = null, retry = false, record = pdf && pdf.record || null;
    let opt = { ...item, corporateFallback: item.corporateFallback !== false };
    for (let html of snapshots) c.take('saved snapshot', R.recoverPage(io.parse(html), { url, itemTitle: title, corporateFallback: opt.corporateFallback, now: io.now }));
    if (pdf) { c.take('attached PDF', pdf.meta); if (record) takeRecord(c, record, 'publication registry', 90); }

    let refused = url ? A.refuseReason(url) : 'no web address';
    if (!refused) {
      if (item.useLive !== false && (deep || !c.strong())) { live = await livePage(c, opt, io); retry = retry || !!live.retry; }
      if (item.useLive !== false && !record && !c.strong()) record = await registry(c, opt, live, io);
      if (item.useWayback !== false && (deep || !c.strong())) { wb = await archive(c, opt, io); retry = retry || !!wb.error; }
    } else if (url && !c.strong()) c.fail('live page', `address not contacted (${refused})`, false);

    let fields = {}, conflicts = [];
    for (let f of FIELDS) { let s = settle(f, c.found[f]); fields[f] = s.pick; if (s.reason && need[f]) conflicts.push(`${f === 'author' ? 'Author' : 'Date'}: ${s.reason}`); }
    return { fields, record, retry, reasons: [...conflicts, ...c.reasons], conflicts, notes: c.notes, stages: c.stages, found: c.found, private: !!(url && refused),
      classification: c.classes.sort((a, b) => b.confidence - a.confidence)[0] || null, knownExistedBy: wb && wb.knownExistedBy ? wb.knownExistedBy.value : null };
  }

  return { gather, settle, FIELDS, STRONG };
})();
if (typeof module === 'object' && module.exports) module.exports = BylineGather;
