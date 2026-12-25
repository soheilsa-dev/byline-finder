// Run one version of the extractor over the frozen corpus, offline.
// Usage: node bench/corpus/run.mjs <corpusDir> <addonDir> <out.json> [dev|test|all] [jobs]
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { Worker, isMainThread, parentPort, workerData } from 'worker_threads';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { resolve } from 'path';
const require = createRequire(import.meta.url);

function decode(buf, contentType) {
  const head = buf.subarray(0, 4096).toString('latin1');
  const cs = (/charset=["']?([\w-]+)/i.exec(contentType) || /<meta[^>]+charset=["']?([\w-]+)/i.exec(head) || [])[1] || 'utf-8';
  try { return new TextDecoder(cs).decode(buf); } catch { return new TextDecoder().decode(buf); }
}
const nameOf = c => (c.name || (/[\p{Script=Hangul}\p{Script=Han}]/u.test(c.lastName) ? c.lastName + c.firstName : [c.firstName, c.lastName].filter(Boolean).join(' ')));

if (!isMainThread) {
  const { dir, addon, pages } = workerData;
  const { parseHTML } = require('linkedom');
  const X = existsSync(resolve(addon, 'content/extract.js')) ? require(resolve(addon, 'content/extract.js')) : null;
  const v2 = existsSync(resolve(addon, 'content/recover.js')) ? require(resolve(addon, 'content/recover.js')) : null;
  const out = {};
  for (const p of pages) {
    const html = decode(readFileSync(`${dir}/html/${p.id}.html`), p.contentType);
    const now = new Date(p.fetched), t0 = performance.now(); let r;
    try {
      const doc = parseHTML(html).document;
      const itemTitle = p.wrongPage ? p.cite.title : (doc.querySelector('title')?.textContent || '').trim();
      const opt = { url: p.finalUrl, itemTitle, corporateFallback: true, now };
      if (v2) {
        const m = v2.recoverPage(doc, { ...opt, html, requestedUrl: p.wrongPage ? p.url : p.finalUrl, headers: { 'last-modified': p.lastModified } });
        r = m.rejectedPage ? { blocked: m.rejectedPage } : { author: m.author && m.author.creators.map(c => ({ n: nameOf(c), org: !!c.name })), asrc: m.author?.source, date: m.date?.value, dsrc: m.date?.source, site: m.websiteTitle?.value ?? m.websiteTitle, title: m.title?.value, cls: m.classification?.type, conf: m.classification?.confidence, doi: m.doi?.value, publisher: m.publisher?.value };
      } else {
        const samePath = u => { try { const x = new URL(u); return x.pathname.replace(/\/+$/, '').toLowerCase(); } catch { return u; } };
        if (p.wrongPage && samePath(p.url) !== samePath(p.finalUrl)) r = { blocked: 'path changed' }; // engine.samePage in v1
        else {
          const m = X.extractWebMetadata(doc, opt);
          r = { author: m.author && m.author.creators.map(c => ({ n: nameOf(c), org: !!c.name })), asrc: m.author?.source, date: m.date && m.date.score >= 55 ? m.date.value : undefined, dsrc: m.date?.source, site: m.websiteTitle, title: m.pageTitle };
        }
      }
    } catch (e) { r = { error: e.stack.split('\n').slice(0, 3).join(' ') }; }
    r.ms = Math.round(performance.now() - t0); out[p.id] = r;
  }
  parentPort.postMessage(out);
} else {
  const [dir, addon, outFile, split = 'all', jobs = '6'] = process.argv.slice(2);
  const idx = new Map(JSON.parse(readFileSync(`${dir}/index.json`, 'utf8')).map(x => [x.id, x]));
  const L = JSON.parse(readFileSync(`${dir}/labels.json`, 'utf8'));
  const pages = Object.entries(L).filter(([, l]) => split === 'all' || l.split === split).map(([id, l]) => ({ ...idx.get(id), wrongPage: l.cls === 'X' }));
  const n = +jobs, t = Date.now();
  const parts = await Promise.all(Array.from({ length: n }, (_, k) => new Promise((ok, no) => new Worker(fileURLToPath(import.meta.url), { workerData: { dir, addon: resolve(addon), pages: pages.filter((_, i) => i % n === k) } }).on('message', ok).on('error', no))));
  writeFileSync(outFile, JSON.stringify(Object.assign({}, ...parts)));
  console.log(pages.length, 'pages in', ((Date.now() - t) / 1000).toFixed(1) + 's');
}
