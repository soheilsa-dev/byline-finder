// End-to-end PDF test with the public registries. v1 = its own DOI + Crossref rule; v2 = lookup.js. Answers are cached so reruns are identical.
// Usage: node bench/corpus/pdflookup.mjs <corpusDir> <v1Addon> [dev|test|all]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs'; import { createHash } from 'crypto'; import { createRequire } from 'module'; import { resolve } from 'path';
const require = createRequire(import.meta.url), [dir, v1dir, want = 'dev'] = process.argv.slice(2), show = process.argv.includes('--show');
const read = f => JSON.parse(readFileSync(f, 'utf8')), cache = `${dir}/api`; mkdirSync(cache, { recursive: true });
const X2 = require('../../addon/content/pdfmeta.js'), LK = require('../../addon/content/lookup.js'), X1 = require(resolve(v1dir, 'content/pdfmeta.js')), E1 = require(resolve(v1dir, 'content/extract.js'));
let live = 0; const gates = {};
// --no-openalex: as for a user whose free OpenAlex allowance is used up
const noOpenAlex = process.argv.includes('--no-openalex');
async function fetchJSON(u) {
  if (noOpenAlex && u.includes('api.openalex.org')) throw Object.assign(new Error('HTTP 429'), { status: 429 });
  const f = `${cache}/${createHash('sha1').update(u).digest('hex')}.json`; if (existsSync(f)) { const c = read(f); if (c.status !== 200) throw Object.assign(new Error('HTTP ' + c.status), { status: c.status }); return c.body; }
  const h = new URL(u).host; await (gates[h] = (gates[h] || Promise.resolve()).then(() => new Promise(r => setTimeout(r, h === 'api.crossref.org' ? 1050 : 150)))); live++;
  let r = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (r.status === 429) { await new Promise(s => setTimeout(s, 3000)); r = await fetch(u); }
  const body = r.ok ? await r.json() : null; if (r.status !== 429) writeFileSync(f, JSON.stringify({ status: r.status, body })); if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status }); return body;
}
const split = id => (parseInt(createHash('sha1').update(id).digest('hex').slice(0, 8), 16) % 100 < 35 ? 'test' : 'dev');
const scholar = new Map(read(`${dir}/scholar.json`).map(s => [s.id, s])), grey = readFileSync(`${dir}/pdf-labels.txt`, 'utf8').split('\n').filter(Boolean).map(l => l.split('|')[0]);
const ids = [...scholar.keys(), ...grey].filter(id => want === 'all' || split(id) === want), out = {}, t0 = Date.now(); let i = 0;
await Promise.all(Array.from({ length: 6 }, async () => { while (i < ids.length) {
  const id = ids[i++], d = read(`${dir}/pdfdata/${id}.pdf.json`); if (d.recError) continue; let xmp = '';
  { const b = readFileSync(`${dir}/pdf/${id}.pdf`).toString('latin1'), s = b.lastIndexOf('<x:xmpmeta'), e = b.indexOf('</x:xmpmeta>', s); if (s >= 0 && e > 0) xmp = Buffer.from(b.slice(s, e + 12), 'latin1').toString('utf8'); }
  const base = { info: d.rec.metadata || {}, xmp, fileName: id + '.pdf' }, a1 = X1.analyzePdf({ ...base, pages: X1.pagesFromRecognizer(d.rec) }), a2 = X2.analyzePdf({ ...base, pages: X2.pagesFromRecognizer(d.rec), fullText: d.full?.text, totalPages: d.full?.totalPages, now: new Date('2026-12-26') });
  let v1 = null; if (a1.doi) try { const w = (await fetchJSON(`https://api.crossref.org/works/${encodeURIComponent(a1.doi.value)}`)).message, v = X1.verifyCrossref(w, a1, E1.titleSimilarity); if (v.ok) v1 = { doi: a1.doi.value, title: w.title[0], fields: v.fields, creators: v.creators }; } catch {}
  let v2 = { record: null }; if (a2.hasText) try { v2 = await LK.identify({ doi: a2.doi?.value, titles: a2.titleOptions, creators: a2.creators, date: a2.fields.date, frontText: a2.frontText, pageCount: a2.pageCount }, { fetchJSON }); } catch (e) { v2.err = String(e); }
  // What each version writes into Zotero, following its own engine rules
  const nm = cs => cs.map(c => c.name || `${c.firstName} ${c.lastName}`), pub = f => f.publicationTitle || f.institution || f.publisher || f.university;
  const f1 = { ...(v1?.fields || {}), ...a1.fields }, c1 = v1 && (!a1.creators.length || /issuing organisation/.test(a1.authorSource?.source || '')) ? v1.creators : a1.creators;
  const w1 = a1.hasText && f1.title && (c1.length || f1.date) ? { title: f1.title, authors: nm(c1), date: f1.date, publisher: pub(f1), doi: v1?.doi } : null;
  const rec = v2.record, f2 = a2.fields, w2 = rec ? { title: rec.title, authors: nm(rec.creators.length ? rec.creators : a2.creators), date: rec.date || f2.date, publisher: rec.container || rec.publisher || pub(f2), doi: rec.doi } : a2.hasText && a2.titleSure && f2.title && (a2.creators.length || f2.date) ? { title: f2.title, authors: nm(a2.creators), date: f2.date, publisher: pub(f2), doi: a2.doi?.value } : null;
  out[id] = { w1, w2, v1, v2: v2.record && { doi: v2.record.doi, title: v2.record.title, date: v2.record.date, creators: v2.record.creators, publisher: v2.record.publisher, container: v2.record.container, how: v2.how, why: v2.why }, a2: { title: a2.fields.title, opts: a2.titleOptions, date: a2.fields.date, creators: a2.creators.map(c => c.lastName || c.name) }, rejected: v2.rejected?.slice(0, 4) };
} }));
writeFileSync(`${dir}/pdf-lookup-${want}${noOpenAlex ? '-nooa' : ''}.json`, JSON.stringify(out, null, 1));
const n = s => String(s || '').replace(/<[^>]+>/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''), judge = (id, r) => { const s = scholar.get(id); if (!r) return 'not found'; if (!s) return 'check'; if ((r.doi || '').toLowerCase() === s.doi.toLowerCase()) return 'right'; const a = n(r.title), b = n(s.title); return a && b && (a.includes(b.slice(0, 40)) || b.includes(a.slice(0, 40))) ? 'right (other copy)' : 'check'; };
for (const v of ['v1', 'v2']) { const c = {}; for (const id of ids) if (scholar.has(id) && out[id]) { const j = judge(id, out[id][v]); c[j] = (c[j] || 0) + 1; } console.log(v, 'papers', c, '| other PDFs identified', ids.filter(id => !scholar.has(id) && out[id]?.[v]).length); }
for (const [id, o] of Object.entries(out)) { const j = judge(id, o.v2); if (j === 'check' || (show && j === 'not found' && scholar.has(id))) console.log(j, id, '| truth', (scholar.get(id)?.title || '-').slice(0, 60), '| got', o.v2 ? `${o.v2.doi} ${o.v2.title.slice(0, 60)} [${o.v2.how}: ${o.v2.why.join(', ')}]` : `none; query ${o.a2.opts?.[0]?.slice(0, 60)}; ${o.rejected?.map(r => r.reason + ' ~' + (r.title || '').slice(0, 30)).slice(0, 2).join(' / ')}`); }
console.log(live, 'live requests', ((Date.now() - t0) / 1000).toFixed(0) + 's'); process.exit(0);
