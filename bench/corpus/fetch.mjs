// Freeze the corpus: one polite GET per page, raw bytes + headers on disk, so every version is scored on identical input.
// Usage: node bench/corpus/fetch.mjs <corpusDir> <sample.json>
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'fs';
import { createHash } from 'crypto';
const [dir, sampleFile] = process.argv.slice(2);
const sample = JSON.parse(readFileSync(sampleFile, 'utf8'));
const H = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0', Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.5' };
mkdirSync(`${dir}/html`, { recursive: true }); mkdirSync(`${dir}/pdf`, { recursive: true });
export const idOf = u => createHash('sha1').update(u).digest('hex').slice(0, 12);
let i = 0, ok = 0; const out = [];
async function one(s) {
  const id = idOf(s.url), pdf = s.stratum === 'pdf', f = `${dir}/${pdf ? 'pdf' : 'html'}/${id}.${pdf ? 'pdf' : 'html'}`, mf = f + '.json';
  if (existsSync(mf)) { out.push({ ...s, id, ...JSON.parse(readFileSync(mf, 'utf8')) }); return; }
  let m;
  try {
    const r = await fetch(s.url, { headers: H, redirect: 'follow', signal: AbortSignal.timeout(pdf ? 30000 : 15000) });
    const b = Buffer.from(await r.arrayBuffer());
    m = { status: r.status, finalUrl: r.url, contentType: r.headers.get('content-type') || '', lastModified: r.headers.get('last-modified') || '', bytes: b.length, fetched: new Date().toISOString() };
    if (b.length < 40e6) writeFileSync(f, b);
  } catch (e) { m = { status: 0, error: String(e.cause?.code || e.name || e.message) }; }
  writeFileSync(mf, JSON.stringify(m)); out.push({ ...s, id, ...m });
}
await Promise.all(Array.from({ length: 28 }, async () => { while (i < sample.length) { const s = sample[i++]; await one(s); } }));
const idx = `${dir}/index.json`, prev = existsSync(idx) ? JSON.parse(readFileSync(idx, 'utf8')) : [];
const m = new Map(prev.map(x => [x.id, x])); out.forEach(x => m.set(x.id, x));
writeFileSync(idx, JSON.stringify([...m.values()], null, 1));
const c = {}; for (const o of out) { const k = o.status || o.error; c[k] = (c[k] || 0) + 1; } console.log(out.length, c);
process.exit(0); // idle keep-alive sockets would otherwise hold the process open
