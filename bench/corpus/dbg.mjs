// Show every candidate for some corpus pages. Usage: node bench/corpus/dbg.mjs <corpusDir> <field> <id>...
import { readFileSync } from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url), { parseHTML } = require('linkedom'), R = require('../../addon/content/recover.js');
const [dir, field, ...ids] = process.argv.slice(2), idx = JSON.parse(readFileSync(`${dir}/index.json`, 'utf8'));
for (const id of ids) {
  const p = idx.find(x => x.id === id), b = readFileSync(`${dir}/html/${id}.html`);
  const cs = (/charset=["']?([\w-]+)/i.exec(p.contentType) || /<meta[^>]+charset=["']?([\w-]+)/i.exec(b.subarray(0, 4096).toString('latin1')) || [])[1] || 'utf-8';
  const doc = parseHTML(new TextDecoder(cs).decode(b)).document, title = (doc.querySelector('title')?.textContent || '').trim();
  const m = R.recoverPage(doc, { url: p.finalUrl, itemTitle: title, now: new Date(p.fetched) });
  console.log(`\n## ${id} ${decodeURI(p.finalUrl).slice(0, 110)}\n   title: ${title.slice(0, 120)} | h1: ${(doc.querySelector('h1')?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80)} | ${m.classification.type} ${m.classification.confidence}`, m.rejectedPage || '');
  for (const c of m.candidates.filter(c => c.field === field)) console.log(`   ${c.confidence}${c.rank ? '/' + Math.round(c.rank) : ''} [${c.role}] ${(c.creators && c.creators.map(x => x.name || x.firstName + ' ' + x.lastName).join('; ')) || c.text || (typeof c.value === 'string' ? c.value : JSON.stringify(c.names))?.slice(0, 80)} <${c.source}>${c.near ? ' near' : ''} ${c.rejected ? 'REJECTED ' + c.rejected : ''} | ${String(c.evidence).slice(0, 90)}`);
}
