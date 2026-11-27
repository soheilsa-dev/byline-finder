// Benchmark runner (TEST Zotero with test bridge). For each URL:
//  1. Zotero's HiddenBrowser renders the page (JavaScript on, like a browser tab).
//  2. "Stock Zotero" = the translator the Connector would pick, run on that rendered page.
//  3. The translator's item is saved with a SingleFile snapshot, as a Connector save does,
//     and Byline Finder processes it automatically. Its final fields are recorded.
import { zeval } from '../test/zeval.mjs';
import { readFileSync, writeFileSync } from 'fs';
const urls = readFileSync('bench/urls.txt', 'utf8').split(/\r?\n/).filter(Boolean);
const only = process.env.ONLY ? process.env.ONLY.split(',').map(Number) : null; // re-run selected items
const prev = only ? JSON.parse(readFileSync('bench/results-zotero.json', 'utf8')) : [];
const out = [];
for (const [i, url] of urls.entries()) {
  if (only && !only.includes(i + 1)) { out.push(prev[i]); continue; }
  let r;
  try {
    r = await zeval(`
    const { HiddenBrowser } = ChromeUtils.importESModule('chrome://zotero/content/HiddenBrowser.mjs');
    let hb = new HiddenBrowser();
    try {
      await hb.load(${JSON.stringify(url)}, { requireSuccessfulStatus: false });
      await Zotero.Promise.delay(2000);
      // parse rendered HTML ourselves (getDocument()'s proxy breaks some translators)
      let { documentHTML } = await hb.getPageData(['documentHTML']);
      let doc = Zotero.HTTP.wrapDocument(new (Zotero.getMainWindow().DOMParser)().parseFromString(documentHTML, 'text/html'), ${JSON.stringify(url)});
      let t = new Zotero.Translate.Web(); t.setDocument(doc);
      let trs = await t.getTranslators();
      let stock = null, translator = null;
      if (trs.length) {
        t.setTranslator(trs[0]); translator = trs[0].label;
        // A failing translator makes the Connector fall back to saving a plain webpage; do the same
        try { let items = await t.translate({ libraryID: false, saveAttachments: false }); stock = items[0] || null; }
        catch (e) { translator += ' (failed: ' + String(e).slice(0, 80) + ')'; }
      }
      let snapshot = await hb.snapshot();
      // Save as the Connector would: translator item (or a bare webpage) + snapshot
      let json = stock ? { ...stock } : { itemType: 'webpage', title: doc.title, url: ${JSON.stringify(url)} };
      for (let k of ['attachments', 'notes', 'seeAlso', 'id', 'tags', 'complete']) delete json[k];
      let item = new Zotero.Item(json.itemType); item.libraryID = Zotero.Libraries.userLibraryID;
      item.fromJSON({ ...json, url: json.url || ${JSON.stringify(url)} }); await item.saveTx();
      await Zotero.Attachments.importFromSnapshotContent({ parentItemID: item.id, url: ${JSON.stringify(url)}, title: 'Snapshot', snapshotContent: snapshot });
      return { translator, stock: stock && { itemType: stock.itemType, creators: stock.creators || [], date: stock.date || '' }, key: item.key };
    } finally { hb.destroy(); }`);
  } catch (e) { r = { error: String(e.message).slice(0, 300) }; }
  out.push({ i: i + 1, url, ...r });
  console.log(i + 1, r.error || r.translator, JSON.stringify(r.stock && [r.stock.creators.map(c => c.lastName || c.name), r.stock.date]));
}
// Let Byline Finder finish (settle delay + live/Wayback lookups), then read the stored records
await new Promise(r => setTimeout(r, 150000));
for (const o of out) {
  if (!o.key || (only && !only.includes(o.i))) continue;
  o.plugin = await zeval(`let it = Zotero.Items.getByLibraryAndKey(Zotero.Libraries.userLibraryID, ${JSON.stringify(o.key)});
    let s = (await IOUtils.readJSON(PathUtils.join(Zotero.DataDirectory.dir, 'byline-finder', 'state.json'))).items['1/' + it.key] || {};
    return { creators: it.getCreatorsJSON(), date: it.getField('date'), status: s.status, reasons: s.reasons, changes: (s.changes || []).map(c => [c.field, c.source]) };`);
}
writeFileSync('bench/results-zotero.json', JSON.stringify(out, null, 1));
console.log('saved bench/results-zotero.json');
