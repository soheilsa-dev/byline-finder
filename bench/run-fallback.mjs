// For pages the HiddenBrowser harness could not render: save via the Connector's no-translator path
// (saveSnapshot + saveSingleFile with the page HTML) and record Byline Finder's result. Stock Zotero is "not run".
import { zeval } from '../test/zeval.mjs';
import { readFileSync, writeFileSync } from 'fs';
const ids = (process.env.ONLY || '').split(',').map(Number);
const urls = readFileSync('bench/urls.txt', 'utf8').split(/\r?\n/).filter(Boolean);
const res = JSON.parse(readFileSync('bench/results-zotero.json', 'utf8'));
const Z = `http://127.0.0.1:${process.env.ZOTERO_PORT || 23120}/connector/`;
const post = (e, b) => fetch(Z + e, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Zotero-Connector-API-Version': '3' }, body: JSON.stringify(b) });
for (const i of ids) {
  const url = urls[i - 1], sid = 'fb' + i + Date.now();
  const html = await (await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0' } })).text();
  const title = (html.match(/<title>([^<]*)/) || [])[1] || url;
  await post('saveSnapshot', { sessionID: sid, url, title, singleFile: true });
  await post('saveSingleFile', { sessionID: sid, url, title, snapshotContent: html });
  res[i - 1] = { i, url, translator: 'not run (harness could not render page)', stock: null, error: undefined, fallback: true };
}
await new Promise(r => setTimeout(r, 90000));
for (const i of ids) {
  res[i - 1].plugin = await zeval(`let ids = await Zotero.DB.columnQueryAsync("SELECT itemID FROM itemData JOIN itemDataValues USING (valueID) JOIN items USING (itemID) WHERE fieldID=? AND value=? AND itemTypeID!=? ORDER BY itemID DESC", [Zotero.ItemFields.getID('url'), ${JSON.stringify(urls[i - 1])}, Zotero.ItemTypes.getID('attachment')]);
    let it = Zotero.Items.get(ids[0]); let s = (await IOUtils.readJSON(PathUtils.join(Zotero.DataDirectory.dir, 'byline-finder', 'state.json'))).items['1/' + it.key] || {};
    return { creators: it.getCreatorsJSON(), date: it.getField('date'), status: s.status, reasons: s.reasons, changes: (s.changes || []).map(c => [c.field, c.source]) };`);
  console.log(i, JSON.stringify(res[i - 1].plugin.creators), res[i - 1].plugin.date);
}
writeFileSync('bench/results-zotero.json', JSON.stringify(res, null, 1));
