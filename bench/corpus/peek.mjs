// Text lines of a saved page around its headline, for labelling. Usage: node bench/corpus/peek.mjs <corpus> <pattern> <unseen-index...>
import { readFileSync } from 'fs'; import { createHash } from 'crypto'; import { createRequire } from 'module';
const require = createRequire(import.meta.url), { parseHTML } = require('linkedom'), A = require('../../addon/content/acquire.js'), [dir, pat, ...n] = process.argv.slice(2);
const r = JSON.parse(readFileSync(`${dir}/digest.json`)), md = s => createHash('md5').update(s).digest('hex'), u = r.sort((a, b) => (md(a.id) < md(b.id) ? -1 : 1)).filter(x => BigInt('0x' + createHash('sha1').update(x.id).digest('hex')) % 2n);
for (const i of n) { const x = u[i], d = parseHTML(A.decode(readFileSync(`${dir}/html/${x.id}.html`), x.o.contentType)).document; d.querySelectorAll('script,style,nav,noscript').forEach(e => e.remove());
  const t = (d.body?.innerText || d.body?.textContent || '').split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean), at = Math.max(0, t.findIndex(s => s.includes((x.h1 || x.title).slice(0, 15)))), re = new RegExp(pat, 'iu');
  console.log(`#${i} ${x.title.slice(0, 50)}\n  ` + t.slice(at, at + 9).map(s => s.slice(0, 70)).join(' / ').slice(0, 330) + '\n  ~ ' + t.filter(s => re.test(s) && s.length < 160).slice(0, 7).map(s => s.slice(0, 90)).join(' / ')); }
