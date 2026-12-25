// Dump what Zotero's own PDF reader returns for every test PDF (needs the TEST Zotero running).
// Usage: node bench/corpus/pdfdata.mjs <corpusDir>
import { readdirSync, mkdirSync, existsSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { zeval } from '../../test/zeval.mjs';
const dir = process.argv[2], src = resolve(dir, 'pdf'), dst = resolve(dir, 'pdfdata'); mkdirSync(dst, { recursive: true });
await zeval(`Zotero.Prefs.set('extensions.byline-finder.enabled', false, true); Zotero.Prefs.set('autoRecognizeFiles', false); return 1`);
const todo = readdirSync(src).filter(f => f.endsWith('.pdf') && !existsSync(`${dst}/${f}.json`)); const t = Date.now(); let bad = 0;
for (const f of todo) {
  if (Date.now() - t > 150000) break;
  const r = await zeval(`
    let path = ${JSON.stringify(resolve(src, f))}, out = {};
    let att = await Zotero.Attachments.linkFromFile({ file: path });
    let lim = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
    let t0 = Date.now();
    try { out.rec = await lim(Zotero.PDFWorker.getRecognizerData(att.id, true), 25000); } catch (e) { out.recError = String(e.message || e); }
    out.recMs = Date.now() - t0; t0 = Date.now();
    try { let x = await lim(Zotero.PDFWorker.getFullText(att.id, null, true), 25000); out.full = { text: x.text, extractedPages: x.extractedPages, totalPages: x.totalPages }; } catch (e) { out.fullError = String(e.message || e); }
    out.fullMs = Date.now() - t0;
    await att.eraseTx();
    return out;`).catch(e => ({ recError: String(e).slice(0, 200) }));
  if (r.recError) { bad++; console.log(f, r.recError.slice(0, 90)); }
  writeFileSync(`${dst}/${f}.json`, JSON.stringify(r));
}
console.log(todo.length, 'to do,', bad, 'errors,', readdirSync(dst).length, 'done in', Math.round((Date.now() - t) / 1000) + 's'); process.exit(0);
