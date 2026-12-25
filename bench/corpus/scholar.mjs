// Add scholarly PDFs: open-access works sampled at random from OpenAlex, truth = the publisher's Crossref record.
// Usage: node bench/corpus/scholar.mjs <corpusDir>
import { writeFileSync, existsSync, readFileSync, mkdirSync } from 'fs';
const dir = process.argv[2]; mkdirSync(`${dir}/pdf`, { recursive: true });
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0' };
const out = [], hosts = {};
for (const [type, n, seed] of [['article', 170, 7], ['report', 50, 8], ['dissertation', 50, 9], ['book', 40, 10], ['preprint', 40, 11]]) {
  const u = `https://api.openalex.org/works?filter=type:${type},has_doi:true,open_access.is_oa:true,publication_year:1995-2026&sample=${n}&seed=${seed}&per-page=${n}&select=id,doi,title,publication_date,type,language,authorships,primary_location,best_oa_location`;
  const r = await fetch(u); if (!r.ok) { console.log(type, r.status, (await r.text()).slice(0, 120)); continue; }
  for (const w of (await r.json()).results) if (w.best_oa_location?.pdf_url && w.authorships.length && w.title) out.push(w);
}
console.log(out.length, 'candidates with a PDF link');
let i = 0; const keep = [];
await Promise.all(Array.from({ length: 24 }, async () => { while (i < out.length) {
  const w = out[i++], id = 'oa' + w.id.split('/').pop(), f = `${dir}/pdf/${id}.pdf`, url = w.best_oa_location.pdf_url, h = new URL(url).hostname;
  if ((hosts[h] = (hosts[h] || 0) + 1) > 4) continue;
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) }); const b = Buffer.from(await r.arrayBuffer());
    if (b.subarray(0, 5).toString() !== '%PDF-' || b.length > 25e6) continue;
    const doi = w.doi.replace('https://doi.org/', ''); const cr = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, { signal: AbortSignal.timeout(15000) }); const m = cr.ok ? (await cr.json()).message : null;
    writeFileSync(f, b);
    const dp = m && (m['published-print'] || m['published-online'] || m.issued)?.['date-parts']?.[0], all = m ? ['published-print', 'published-online', 'issued', 'published', 'posted'].map(k => m[k]?.['date-parts']?.[0]).filter(a => a && a[0]).map(a => a.map((x, j) => String(x).padStart(j ? 2 : 4, '0')).join('-')) : [];
    keep.push({ id, url, doi, registry: m ? 'crossref' : 'openalex', type: w.type, language: w.language, title: m?.title?.[0] || w.title, authors: m?.author?.length ? m.author.map(a => a.family ? `${a.given || ''} ${a.family}`.trim() : '@' + a.name) : w.authorships.map(a => a.author.display_name), dates: [...new Set([...all, w.publication_date.slice(0, 4)])], container: m?.['container-title']?.[0] || w.primary_location?.source?.display_name || '', publisher: m?.publisher || '' });
  } catch {}
} }));
writeFileSync(`${dir}/scholar.json`, JSON.stringify(keep, null, 1)); const c = {}; keep.forEach(k => c[k.type] = (c[k.type] || 0) + 1); console.log(keep.length, c, new Set(keep.map(k => new URL(k.url).hostname)).size, 'hosts'); process.exit(0);
