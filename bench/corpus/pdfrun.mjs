// Score PDF extraction offline from Zotero's saved reading. Usage: node bench/corpus/pdfrun.mjs <corpusDir> <addonDir> <out.json> [--fail field] [--set grey|scholar] [--split dev|test]
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { createHash } from 'crypto';
import { createRequire } from 'module';
import { resolve } from 'path';
const require = createRequire(import.meta.url), [dir, addon, outFile, ...rest] = process.argv.slice(2);
const opt = k => rest.includes(k) && rest[rest.indexOf(k) + 1];
const X = require(resolve(addon, 'content/pdfmeta.js'));
const read = f => JSON.parse(readFileSync(f, 'utf8'));
const L = {};
for (const l of readFileSync(`${dir}/pdf-labels.txt`, 'utf8').split('\n').filter(Boolean)) { const [id, title, authors, date, pub] = l.trim().split('|'); L[id] = { set: 'grey', title, authors: authors.split('/').map(a => a.trim()), dates: date.split('/'), pubs: pub.split('/').filter(p => p !== '-') }; }
for (const s of read(`${dir}/scholar.json`)) L[s.id] = { set: 'scholar', title: s.title, authors: [s.authors.join(';')], dates: [...s.dates, s.dates.map(d => d.slice(0, 4)).sort()[0]], pubs: [s.container, s.publisher].filter(Boolean), doi: s.doi };
const norm = s => String(s || '').replace(/<[^>]+>/g, '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const words = s => String(s).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const like = (a, b) => { const x = norm(a), y = norm(b); return !!x && !!y && (x === y || (Math.min(x.length, y.length) > 2 && (x.includes(y) || y.includes(x)))); };
const same = (a, b) => { const x = words(a), y = words(b); if (norm(a) === norm(b)) return true; const last = w => w.filter(t => t.length > 1); return last(x).some(w => w.length > 2 && y.includes(w)) && (x[0][0] === y[0][0] || x.at(-1)[0] === y[0][0] || x[0][0] === y.at(-1)[0]); };
const S = {
  title: (l, r) => { const none = l.title === '-'; if (!r.title) return none ? 'blank ok' : 'missed'; if (none) return 'skip'; const g = norm(r.title), w = norm(l.title); return g === w || (g.length > 8 && (g.startsWith(w) || w.startsWith(g)) && Math.min(g.length, w.length) / Math.max(g.length, w.length) > 0.4) ? 'correct' : 'wrong'; },
  author: (l, r) => { const got = r.authors || [], blank = l.authors.includes('-'); if (!got.length) return blank ? 'blank ok' : 'missed'; let best = 'wrong';
    for (const a of l.authors) { if (a === '-') continue; const want = a.split(';').filter(Boolean), hit = want.filter(w => got.some(g => w[0] === '@' ? like(w.slice(1), g) : same(w, g))).length; if (hit === want.length && got.length === want.length) return 'correct'; if (hit && hit >= got.length / 2) best = 'partial'; }
    if (best === 'wrong' && blank && got.length === 1 && l.pubs.some(p => like(p, got[0]))) return 'correct'; return best; },
  date: (l, r) => { const blank = l.dates.includes('-'); if (!r.date) return blank ? 'blank ok' : 'missed'; let best = 'wrong'; for (const d of l.dates) { if (d === '-' || !d) continue; if (r.date === d || (d.length < 10 && r.date.startsWith(d))) return 'correct'; if (d.startsWith(r.date)) best = 'partial'; } return best; },
  publisher: (l, r) => !r.publisher ? (l.pubs.length ? 'missed' : 'blank ok') : !l.pubs.length ? 'skip' : l.pubs.some(p => like(p, r.publisher)) ? 'correct' : 'wrong',
  doi: (l, r) => !l.doi ? 'skip' : !r.doi ? 'missed' : r.doi.toLowerCase() === l.doi.toLowerCase() ? 'correct' : 'wrong'
};
const split = id => (parseInt(createHash('sha1').update(id).digest('hex').slice(0, 8), 16) % 100 < 35 ? 'test' : 'dev');
const R = {}, t0 = Date.now();
for (const [id, l] of Object.entries(L)) {
  const f = `${dir}/pdfdata/${id}.pdf.json`; if (!existsSync(f)) continue; const d = read(f); if (d.recError) { R[id] = { error: d.recError }; continue; }
  const pages = X.pagesFromRecognizer(d.rec); let xmp = ''; try { const b = readFileSync(`${dir}/pdf/${id}.pdf`).toString('latin1'), s = b.lastIndexOf('<x:xmpmeta'), e = b.indexOf('</x:xmpmeta>', s); if (s >= 0 && e > 0) xmp = Buffer.from(b.slice(s, e + 12), 'latin1').toString('utf8'); } catch {}
  let a; try { a = X.analyzePdf({ pages, info: d.rec.metadata || {}, xmp, fileName: id + '.pdf', fullText: d.full?.text, totalPages: d.full?.totalPages, now: new Date('2026-12-26') }); } catch (e) { R[id] = { error: e.stack.slice(0, 300) }; continue; }
  R[id] = { title: a.fields.title, authors: a.creators.map(c => c.name || `${c.firstName} ${c.lastName}`), date: a.fields.date, publisher: a.fields.publicationTitle || a.fields.institution || a.fields.publisher || a.fields.university, doi: a.doi?.value, type: a.itemType, text: a.hasText, src: { title: a.prov.title?.source, author: a.authorSource?.source, date: a.prov.date?.source } };
}
// --written <pdf-lookup file> <w1|w2>: score what that version writes into Zotero instead of what it reads
if (opt('--written')) { const W = read(opt('--written')), k = rest[rest.indexOf("--written") + 2]; for (const id of Object.keys(R)) { if (!W[id]) { delete R[id]; continue; } R[id] = { authors: [], src: {}, ...(W[id][k] || {}), text: true, created: !!W[id][k] }; } }
writeFileSync(outFile, JSON.stringify(R));
if (Object.values(R).some(r => r.error)) console.log('errors', Object.entries(R).filter(([, r]) => r.error).map(([i, r]) => i + ' ' + r.error.slice(0, 160)));
for (const set of ['grey', 'scholar']) for (const sp of ['dev', 'test']) {
  if ((opt('--set') && opt('--set') !== set) || (opt('--split') && opt('--split') !== sp)) continue;
  const use = Object.entries(R).filter(([id, r]) => L[id].set === set && split(id) === sp && !r.error && r.text); console.log(`== ${set} ${sp}: ${use.length} PDFs with text (${Object.keys(R).filter(id => L[id].set === set && split(id) === sp).length - use.length} without)${opt('--written') ? `, items created: ${use.filter(([, r]) => r.created).length}` : ''}`);
  for (const [k, fn] of Object.entries(S)) { const c = {}; for (const [id, r] of use) { const v = fn(L[id], r); c[v] = (c[v] || 0) + 1; if (opt('--fail') === k && !/correct|skip|blank/.test(v)) console.log(`  ${v} ${id} | want ${k === 'title' ? L[id].title.slice(0, 70) : k === 'author' ? L[id].authors.join('/').slice(0, 90) : k === 'date' ? L[id].dates.join('/') : k === 'doi' ? L[id].doi : L[id].pubs.join('/')} | got ${String(k === 'author' ? r.authors.join(';') : r[k]).slice(0, 90)} <${r.src[k] || ''}>`); }
    const out = (c.correct || 0) + (c.partial || 0) + (c.wrong || 0); if (out + (c.missed || 0)) console.log(`  ${k.padEnd(9)}`, Object.entries(c).map(e => e.join(' ')).join('  '), ` precision ${(100 * (c.correct || 0) / (out || 1)).toFixed(0)}% recall ${(100 * (c.correct || 0) / (out + (c.missed || 0))).toFixed(0)}%`); }
}
console.log(((Date.now() - t0) / 1000).toFixed(1) + 's');
