// Print the first lines of dev PDFs with font sizes. Usage: node bench/corpus/pdfshow.mjs <corpusDir> <lines> <id>...
import { readFileSync } from 'fs'; import { createRequire } from 'module';
const X = createRequire(import.meta.url)('../../addon/content/pdfmeta.js'), [dir, n, ...ids] = process.argv.slice(2);
for (const id of ids) { const d = JSON.parse(readFileSync(`${dir}/pdfdata/${id}.pdf.json`, 'utf8')), p = X.pagesFromRecognizer(d.rec); console.log(`\n## ${id} pages ${d.full?.totalPages} info`, JSON.stringify(d.rec.metadata).slice(0, 160)); (p[0] || []).slice(0, +n).forEach(l => console.log(`  ${l.size.toFixed(0)}${l.bold ? 'b' : ''} y${Math.round(l.y)} ${l.text.slice(0, 110)}`)); }
