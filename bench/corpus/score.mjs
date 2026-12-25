// Score results against the hand labels. Usage: node bench/corpus/score.mjs <corpusDir> <dev|test|all> <name=results.json>... [--fail field] [--by cls|lang|stratum]
import { readFileSync } from 'fs';
const args = process.argv.slice(2), dir = args[0], split = args[1];
const files = args.slice(2).filter(a => /=/.test(a)).map(a => a.split('='));
const failField = args.includes('--fail') && args[args.indexOf('--fail') + 1], by = args.includes('--by') && args[args.indexOf('--by') + 1];
const read = f => JSON.parse(readFileSync(f, 'utf8'));
const L = read(`${dir}/labels.json`), idx = new Map(read(`${dir}/index.json`).map(x => [x.id, x])), dg = new Map(read(`${dir}/digest.json`).map(x => [x.id, x]));
export const norm = s => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/ı/g, 'i').replace(/ł/g, 'l').replace(/[^\p{L}\p{N}]+/gu, '');
const words = s => String(s).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ı/g, 'i').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const sameName = (a, b) => { const x = words(a), y = words(b); return norm(a) === norm(b) || (x.length > 1 && y.length > 1 && (x.every(w => y.includes(w)) || y.every(w => x.includes(w)))) || [...x].sort().join() === [...y].sort().join(); };
const like = (a, b) => { const x = norm(a), y = norm(b); return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 3 && (x.includes(y) || y.includes(x)))); };
function author(l, r) {
  const alts = l.authors.split(/(?<! )\/(?! )/).map(a => a.trim()), blankOk = alts.includes('-') || !l.authors;
  const got = r.author || [];
  if (!got.length) return blankOk ? 'blank ok' : 'missed';
  let best = 'wrong';
  for (const a of alts) {
    if (a === '-') continue;
    const want = a.split(';').map(s => s.trim());
    const hit = want.filter(w => got.some(g => w.startsWith('@') ? like(w.slice(1), g.n) : sameName(w, g.n))).length;
    if (hit === want.length && got.length === want.length) return 'correct';
    if (hit && hit >= got.length / 2) best = 'partial';
  }
  if (best === 'partial') return best;
  // no personal byline: naming the publishing organisation as corporate author is the accepted convention
  if (blankOk && got.every(g => g.org) && got.every(g => l.site.split('/').some(s => like(s, g.n)) || like(new URL(l.url).hostname.split('.').slice(-2)[0], g.n) || alts.some(a => a[0] === '@' && like(a.slice(1), g.n)))) return 'correct';
  return 'wrong';
}
function date(l, r) {
  const alts = l.date.split('/').map(s => s.trim());
  if (!r.date) return alts.includes('-') || !l.date ? 'blank ok' : 'missed';
  let best = 'wrong';
  for (const a of alts) {
    if (a === '-' || !a) continue;
    if (r.date === a || (a.length < 10 && r.date.startsWith(a))) return 'correct';
    if (a.length === 10 && r.date.length === 10 && Math.abs(new Date(a) - new Date(r.date)) <= 864e5) return 'correct'; // time-zone edge
    if (a.startsWith(r.date)) best = 'partial';
  }
  return best;
}
function site(l, r) {
  const alts = l.site.split('/').map(s => s.trim()).filter(s => s && s !== '-');
  if (!r.site) return alts.length ? 'missed' : 'blank ok';
  const h = new URL(l.url).hostname.replace(/^www\./, '');
  return alts.some(a => like(a, r.site)) || (!alts.length && like(h, r.site)) || norm(r.site) === norm(h) ? 'correct' : 'wrong';
}
function title(l, r, id) {
  const d = dg.get(id); if (!r.title) return 'missed';
  const o = norm(r.title).slice(0, 60), h1 = norm(d.h1).slice(0, 60), t = norm(d.title).slice(0, 80);
  if (l.titleFrom !== 'T' && h1 && o === h1) return 'correct';
  const suffix = l.site.split('/').some(s => norm(s).length > 3 && norm(r.title).endsWith(norm(s)) && !norm(d.h1).endsWith(norm(s)));
  if (l.titleFrom !== 'H' && t && o && t.includes(o.slice(0, 50)) && o.length >= Math.min(12, t.length)) return suffix ? 'partial' : 'correct';
  return l.titleFrom === 'H' && h1 && (o.includes(h1) || h1.includes(o)) && o.length > 8 ? 'correct' : 'wrong';
}
const F = { author, date, site, title }, KEYS = ['correct', 'partial', 'wrong', 'missed', 'blank ok'];
const rows = Object.entries(L).filter(([, l]) => split === 'all' || l.split === split);
const onlyIds = args.includes('--ids') && new Set(args[args.indexOf('--ids') + 1].split(',')); if (onlyIds) rows.splice(0, rows.length, ...rows.filter(([id]) => onlyIds.has(id)));
for (const [name, f] of files) {
  const R = read(f), use = rows.filter(([id, l]) => l.cls !== 'X' && R[id]), bad = rows.filter(([id, l]) => l.cls === 'X' && R[id]);
  const table = us => { for (const [k, fn] of Object.entries(F)) {
    const c = Object.fromEntries(KEYS.map(x => [x, 0])); us.forEach(([id, l]) => c[fn(l, R[id], id)]++);
    const out = c.correct + c.partial + c.wrong, need = out + c.missed;
    console.log(' ', k.padEnd(7), KEYS.map(x => `${x} ${String(c[x]).padStart(3)}`).join('  '), ` precision ${(100 * c.correct / (out || 1)).toFixed(1)}%  recall ${(100 * c.correct / (need || 1)).toFixed(1)}%`);
  } };
  const ms = use.map(([id]) => R[id].ms).sort((a, b) => a - b);
  console.log(`== ${name} (${split}): ${use.length} pages, median ${ms[ms.length >> 1]} ms, p95 ${ms[Math.floor(ms.length * .95)]} ms, errors ${rows.filter(([id]) => R[id]?.error).length}`);
  if (by) { const g = {}; use.forEach(e => { const k = by === 'cls' ? e[1].cls : idx.get(e[0])[by]; (g[k] ||= []).push(e); }); for (const [k, v] of Object.entries(g)) { console.log(`-- ${k} (${v.length})`); table(v); } } else table(use);
  const filled = bad.filter(([id]) => { const r = R[id]; return (r.author?.length && !r.author.every(a => a.org)) || r.date; });
  console.log(`  wrong/blocked pages: ${bad.length}, filled with an author or date: ${filled.length}`);
  if (R[use[0][0]].cls) { const M = { NewsArticle: 'N', Article: 'A', BlogPosting: 'B', ScholarlyArticle: 'S', 'Government publication': 'G', Report: 'R', Thesis: 'H', Book: 'K', 'Reference page': 'F', 'Listing page': 'L', 'Product page': 'P', 'General webpage': 'W' }; let ok = 0, unk = 0, art = 0; use.forEach(([id, l]) => { const c = M[R[id].cls]; if (!c) unk++; else if (c === l.cls) ok++; if (c && 'NAB'.includes(c) === 'NAB'.includes(l.cls)) art++; }); console.log(`  class: exact ${ok}, unknown ${unk}, article-vs-other correct ${art} of ${use.length}`); }
  if (failField) use.forEach(([id, l]) => { const s = F[failField](l, R[id], id); if (s === 'correct' || s === 'blank ok') return; const r = R[id]; console.log(`${s} ${id} ${l.cls} ${l.url.slice(0, 70)} | want ${failField === 'title' ? dg.get(id).h1.slice(0, 50) + ' ~ ' + dg.get(id).title.slice(0, 50) : l[failField === 'author' ? 'authors' : failField]} | got ${failField === 'author' ? (r.author || []).map(a => (a.org ? '@' : '') + a.n).join(';') + ' <' + r.asrc + '>' : failField === 'date' ? r.date + ' <' + r.dsrc + '>' : r[failField]}`); });
}
