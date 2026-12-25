// How the title score relates to being right, on the development PDFs. Used to set the "sure" threshold. Usage: node bench/corpus/pdftitle.mjs <corpusDir>
import { readFileSync, existsSync } from 'fs'; import { createHash } from 'crypto'; import { createRequire } from 'module';
const require = createRequire(import.meta.url), dir = process.argv[2], X = require('../../addon/content/pdfmeta.js'), read = f => JSON.parse(readFileSync(f, 'utf8'));
const n = s => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const grey = readFileSync(`${dir}/pdf-labels.txt`, 'utf8').split('\n').filter(Boolean).map(l => l.split('|')).map(l => ({ id: l[0], title: l[1] })), all = [...grey, ...read(`${dir}/scholar.json`)];
const rows = [], sure = [];
for (const t of all) {
  if (parseInt(createHash('sha1').update(t.id).digest('hex').slice(0, 8), 16) % 100 < 35) continue;
  const f = `${dir}/pdfdata/${t.id}.pdf.json`; if (!existsSync(f) || !t.title || t.title === '-') continue; const d = read(f); if (d.recError) continue;
  const a = X.analyzePdf({ pages: X.pagesFromRecognizer(d.rec), info: d.rec.metadata || {}, xmp: '', fileName: t.id, fullText: d.full?.text, totalPages: d.full?.totalPages, now: new Date('2026-12-26') });
  if (!a.hasText || !a.fields.title) continue; sure.push(a.titleSure);
  const x = n(a.fields.title), y = n(t.title); rows.push({ id: t.id, s: a.titleScore, m: a.titleMargin, cr: a.creators.length > 0, dt: !!a.fields.date, ok: x === y || (Math.min(x.length, y.length) > 12 && (x.includes(y) || y.includes(x))), src: a.prov.title.source });
}
for (const lim of [30, 45, 60, 70, 75, 80, 85, 90]) for (const m of [0, 15]) { const k = rows.filter(r => r.s >= lim && r.m >= m && (r.cr || r.dt)); console.log(`score>=${lim} margin>=${m}: ${k.filter(r => r.ok).length}/${k.length} right`); }
console.log('sure:', rows.filter((r, i) => sure[i] && r.ok).length, 'of', sure.filter(Boolean).length, '| not sure:', rows.filter((r, i) => !sure[i] && r.ok).length, 'of', sure.filter(x => !x).length); const by = {}; for (const r of rows) { const b = by[r.src] ||= [0, 0]; b[r.ok ? 0 : 1]++; } console.log(by);
