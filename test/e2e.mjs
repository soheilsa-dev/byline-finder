// End-to-end run against a real Zotero (TEST PROFILE with the test bridge installed).
// Saves items through the same local endpoints the official Zotero Connector calls, imports PDFs the way
// drag-and-drop does, injects an item through sync's own processing, then reads the stored records.
// Usage: node test/e2e.mjs <pdfDir> [phase]   phase = run (default) | verify  (verify = after a restart)
import { zeval } from './zeval.mjs';
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'fs';

const ZOTERO = `http://127.0.0.1:${process.env.ZOTERO_PORT || 23120}`;
const pdfDir = process.argv[2];
const phase = process.argv[3] || 'run';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0' };

async function connector(endpoint, body) {
  const r = await fetch(`${ZOTERO}/connector/${endpoint}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Zotero-Connector-API-Version': '3', 'X-Zotero-Version': '5.0.0', Connection: 'close' }, body: JSON.stringify(body)
  });
  if (r.status >= 300) throw new Error(`${endpoint} -> ${r.status} ${await r.text()}`);
}
const sid = () => 'e2e' + Math.random().toString(36).slice(2);

/** Record + Byline Finder provenance for the item with this URL (or key). */
async function record(where) {
  return zeval(`
    let ids = await Zotero.DB.columnQueryAsync(${where.key ? `"SELECT itemID FROM items WHERE key=?", [${JSON.stringify(where.key)}]` :
      `"SELECT itemID FROM itemData JOIN itemDataValues USING (valueID) WHERE fieldID=? AND value=?", [Zotero.ItemFields.getID('url'), ${JSON.stringify(where.url)}]`});
    let path = PathUtils.join(Zotero.DataDirectory.dir, 'byline-finder', 'state.json');
    let store = (await IOUtils.exists(path)) ? await IOUtils.readJSON(path) : { items: {} };
    return (ids || []).map(id => { let it = Zotero.Items.get(id); if (!it || it.deleted || (${!!where.url} && it.isAttachment())) return null;
      return { key: it.key, type: Zotero.ItemTypes.getName(it.itemTypeID), title: it.getField('title'), date: it.getField('date'),
        creators: it.getCreatorsJSON(), websiteTitle: it.isRegularItem() && Zotero.ItemFields.isValidForType(Zotero.ItemFields.getID('websiteTitle'), it.itemTypeID) ? it.getField('websiteTitle') : undefined,
        synced: it.synced, attachments: it.isRegularItem() ? Zotero.Items.get(it.getAttachments()).map(a => ({ key: a.key, type: a.attachmentContentType, file: a.attachmentFilename })) : [],
        collections: it.getCollections().map(c => Zotero.Collections.get(c).name), parentKey: it.parentKey || null,
        state: store.items[it.libraryID + '/' + it.key] || null };
    }).filter(Boolean);`);
}

async function waitFor(where, done, ms = 150000) {
  let t0 = Date.now(), r;
  while (Date.now() - t0 < ms) {
    r = await record(where);
    if (r.length && done(r)) return r;
    await sleep(3000);
  }
  return r;
}
const settled = r => r[0].state && !['pending'].includes(r[0].state.status);
const html = async url => (await fetch(url, { headers: UA })).text();
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); };
const names = cs => (cs || []).map(c => c.name || `${c.firstName} ${c.lastName}`);

async function run() {
  // Fresh start inside the TEST library only
  await zeval(`let ids = await Zotero.DB.columnQueryAsync('SELECT itemID FROM items WHERE libraryID=?', [Zotero.Libraries.userLibraryID]);
    if (ids.length) await Zotero.Items.erase(ids);
    for (let c of Zotero.Collections.getByLibrary(Zotero.Libraries.userLibraryID)) await c.eraseTx();
    Zotero.BylineFinder.store = { version: 1, items: {} }; Zotero.BylineFinder.saveStore(); return ids.length;`);
  // 1. Webpage missing only its author; its existing date must stay as it is.
  let u1 = 'https://www.gov.uk/government/publications/the-eatwell-guide', s1 = sid();
  await connector('saveItems', { sessionID: s1, uri: u1, items: [{ id: 'i1', itemType: 'webpage', title: 'The Eatwell Guide', url: u1, date: '2016', creators: [], attachments: [] }] });
  await connector('saveSingleFile', { sessionID: s1, url: u1, title: 'The Eatwell Guide', items: [{ id: 'i1' }], snapshotContent: await html(u1) });
  let r1 = await waitFor({ url: u1 }, settled);
  check('1. GOV.UK page missing author gains corporate author; existing date untouched',
    names(r1[0].creators).join() === 'Office for Health Improvement and Disparities' && r1[0].date === '2016', r1[0]);

  // 2. Publication vs review/modified dates (no-translator path: saveSnapshot + SingleFile, like the Connector)
  let u2 = 'https://www.nhs.uk/conditions/asthma/', s2 = sid();
  await connector('saveSnapshot', { sessionID: s2, url: u2, title: 'Asthma - NHS', singleFile: true });
  await connector('saveSingleFile', { sessionID: s2, url: u2, title: 'Asthma - NHS', snapshotContent: await html(u2) });
  let r2 = await waitFor({ url: u2 }, settled);
  check('2. NHS page with later review/modified dates gets the original publication date',
    r2[0].date === '2017-10-20', r2[0]);

  // 3a. Archived copy supplies byline + date (live page is gone: HTTP 410)
  let u3 = 'http://www.nhs.uk/news/2017/03March/Pages/Artificial-mouse-embryos-created.aspx', s3 = sid();
  await connector('saveItems', { sessionID: s3, uri: u3, items: [{ id: 'i1', itemType: 'webpage', title: "Artificial mouse 'embryos' created", url: u3, creators: [], attachments: [] }] });
  let r3 = await waitFor({ url: u3 }, settled, 240000);
  check('3a. Wayback copy of a removed page supplies byline and explicit date',
    names(r3[0].creators).join() === 'Bazian' && r3[0].date === '2017-03-03', r3[0]);

  // 3b. Only capture timestamps available -> Date stays empty, existence recorded
  let u4 = 'http://www.nhs.uk/conditions/Asthma/Pages/Introduction.aspx', s4 = sid();
  await connector('saveItems', { sessionID: s4, uri: u4, items: [{ id: 'i1', itemType: 'webpage', title: 'Asthma - NHS Choices', url: u4, creators: [], attachments: [] }] });
  let r4 = await waitFor({ url: u4 }, settled, 240000);
  check('3b. Capture timestamp alone leaves Date empty and records known existence',
    r4[0].date === '' && r4[0].state && r4[0].state.knownExistedBy === '2009-04-10', r4[0]);

  // 4. Standalone report PDF without DOI, imported like a drag-and-drop into a collection
  let pdfPath = `${pdfDir}\\eatwell_model_guide_report.pdf`.replace(/\//g, '\\');
  let attKey = await zeval(`
    let c = new Zotero.Collection({ name: 'E2E reading list', libraryID: Zotero.Libraries.userLibraryID }); await c.saveTx();
    let att = await Zotero.Attachments.importFromFile({ file: ${JSON.stringify(pdfPath)}, libraryID: Zotero.Libraries.userLibraryID, collections: [c.id] });
    Zotero.RecognizeDocument.autoRecognizeItems([att]);
    return att.key;`);
  let r5 = await waitFor({ key: attKey }, r => r[0].parentKey && true, 240000);
  let parent = r5[0].parentKey ? (await waitFor({ key: r5[0].parentKey }, r => !!r[0].state, 60000))[0] : null;
  check('4. Report PDF gets exactly one typed parent with author/date from the document; file stays attached',
    parent && parent.type === 'report' && names(parent.creators).join() === 'Public Health England' && parent.date === '2016-11' &&
    parent.attachments.length === 1 && parent.attachments[0].key === attKey && parent.attachments[0].file === 'eatwell_model_guide_report.pdf' &&
    parent.collections.includes('E2E reading list'), { attachment: r5[0], parent });

  // 4b. A second real report (recorded for the report; outcome shown, not asserted beyond "no wrong values")
  let att2 = await zeval(`let att = await Zotero.Attachments.importFromFile({ file: ${JSON.stringify(pdfPath.replace('eatwell_model_guide_report', 'government_dietary_recommendations'))}, libraryID: Zotero.Libraries.userLibraryID });
    Zotero.RecognizeDocument.autoRecognizeItems([att]); return att.key;`);
  let r5b = await waitFor({ key: att2 }, r => !!r[0].state || !!r[0].parentKey, 240000);
  let p2 = r5b[0].parentKey ? (await waitFor({ key: r5b[0].parentKey }, r => !!r[0].state, 60000))[0] : null;
  check('4b. Second GOV.UK report PDF: parent created or a visible reason recorded', p2 || (r5b[0].state && r5b[0].state.reasons), { attachment: r5b[0], parent: p2 });

  // 5. Mobile-origin item: delivered through sync's own processing (desktop receives it on next sync)
  let key5 = await zeval(`
    let key = Zotero.DataObjectUtilities.generateKey();
    let now = new Date().toISOString().replace(/\\.\\d+Z$/, 'Z');
    await Zotero.Sync.Data.Local.processObjectsFromJSON('item', Zotero.Libraries.userLibraryID, [{ key, version: 5, data: {
      key, version: 5, itemType: 'webpage', title: 'NHS entitlements: migrant health guide',
      url: 'https://www.gov.uk/guidance/nhs-entitlements-migrant-health-guide', creators: [], tags: [], collections: [], relations: {},
      dateAdded: now, dateModified: now } }], { stopOnError: true });
    await Zotero.Notifier.trigger('finish', 'sync', []);
    return key;`);
  let r6 = await waitFor({ key: key5 }, r => r[0].state && r[0].state.status !== 'pending', 120000);
  check('5. Item arriving via sync is enriched and marked for upload (synced=false)',
    r6[0].date === '2014-07-31' && r6[0].creators.length === 1 && r6[0].synced === false, r6[0]);

  // Duplicate-safety: repeated notifications must not add authors twice
  await zeval(`let id = Zotero.Items.getByLibraryAndKey(Zotero.Libraries.userLibraryID, ${JSON.stringify(key5)}).id;
    await Zotero.Notifier.trigger('add', 'item', [id]); await Zotero.Notifier.trigger('modify', 'item', [id]); await Zotero.Notifier.trigger('finish', 'sync', []); return 1;`);
  await sleep(20000);
  let r7 = await record({ key: key5 });
  check('6. Repeated add/modify/sync notifications do not duplicate creators', r7[0].creators.length === 1, r7[0].creators);

  // User edit wins: field filled by the user after save is preserved
  let u8 = 'https://www.bbc.co.uk/news/articles/c8r2nz82z3vo', s8 = sid();
  await connector('saveSnapshot', { sessionID: s8, url: u8, title: 'We are living fewer years in good health', singleFile: true });
  await zeval(`await Zotero.Promise.delay(1500); let ids = await Zotero.DB.columnQueryAsync("SELECT itemID FROM itemData JOIN itemDataValues USING (valueID) WHERE fieldID=? AND value=?", [Zotero.ItemFields.getID('url'), ${JSON.stringify(u8)}]);
    let it = Zotero.Items.get(ids[0]); it.setField('date', '2026-07-01'); await it.saveTx(); return it.key;`);
  let r8 = await waitFor({ url: u8 }, settled);
  check('7. A date typed by the user right after saving is preserved (author still filled)',
    r8[0].date === '2026-07-01' && names(r8[0].creators).join() === 'Eleanor Lawrie', r8[0]);

  // Undo (same function as the context-menu command and the item-pane button)
  let u9 = 'https://www.gov.uk/guidance/nhs-entitlements-migrant-health-guide';
  let r9 = await zeval(`let it = Zotero.Items.getByLibraryAndKey(Zotero.Libraries.userLibraryID, ${JSON.stringify(key5)});
    let n = await Zotero.BylineFinder.undo(it); it = await Zotero.Items.getAsync(it.id);
    return { n, date: it.getField('date'), creators: it.numCreators() };`);
  check('8. Undo restores the empty fields', r9.n >= 2 && r9.date === '' && r9.creators === 0, r9);
  await zeval(`let it = Zotero.Items.getByLibraryAndKey(Zotero.Libraries.userLibraryID, ${JSON.stringify(key5)});
    Zotero.BylineFinder.enqueue(it.id, 0, { manual: true }); return 1;`); // "Run again" restores them for the restart check
  await waitFor({ key: key5 }, r => r[0].creators.length === 1, 90000);
  // Image-only PDF: local OCR (Windows built-in engine)
  let att3 = await zeval(`let att = await Zotero.Attachments.importFromFile({ file: ${JSON.stringify(pdfPath.replace('eatwell_model_guide_report', 'scanned_community_gardens'))}, libraryID: Zotero.Libraries.userLibraryID });
    Zotero.RecognizeDocument.autoRecognizeItems([att]); return att.key;`);
  let r10 = await waitFor({ key: att3 }, r => !!r[0].parentKey || (r[0].state && r[0].state.status !== 'pending'), 240000);
  let p3 = r10[0].parentKey ? (await waitFor({ key: r10[0].parentKey }, r => !!r[0].state, 60000))[0] : null;
  check('9. Image-only PDF: local OCR yields parent with title, both authors and date',
    p3 && p3.title === 'Annual Survey of Community Gardens' && names(p3.creators).join() === 'Fiona Gallagher,Tomasz Nowak' && p3.date === '2019-04', { attachment: r10[0], parent: p3 });

  // Older item (added in 2019, so never auto-processed): user selects it and runs the command
  let oldKey = await zeval(`let it = new Zotero.Item('webpage'); it.libraryID = Zotero.Libraries.userLibraryID;
    it.setField('url', 'https://www.bbc.co.uk/future/article/20260522-to-get-children-to-move-more-we-need-to-intervene');
    it.setField('title', "Why moving about is key for children's health - and happiness");
    it.dateAdded = '2019-01-01 10:00:00'; await it.saveTx({ skipDateModifiedUpdate: true });
    await Zotero.Promise.delay(12000);
    let untouched = it.numCreators() === 0;
    await Zotero.getMainWindow().ZoteroPane.selectItem(it.id);
    await Zotero.BylineFinder.runOnSelected(Zotero.getActiveZoteroPane().getSelectedItems());
    return { key: it.key, untouched };`);
  let r11 = await waitFor({ key: oldKey.key }, r => r[0].state && r[0].state.status !== 'pending', 90000);
  check('10. Old item is not auto-processed, but "Find Missing Author and Date" on the selection fills it',
    oldKey.untouched && names(r11[0].creators).join() === 'Melissa Hogenboom' && r11[0].date === '2026-05-25', r11[0]);

  writeFileSync('test/results/e2e-keys.json', JSON.stringify({ u1, u2, u3, u4, u8, attKey, key5, undoKey: r2[0].key, parentKey: r5[0].parentKey }, null, 1));
}

async function verify() {
  // After restarting Zotero: values persisted, no extra parents or duplicates
  let k = JSON.parse(readFileSync('test/results/e2e-keys.json', 'utf8'));
  let a = await record({ url: k.u1 }), b = await record({ url: k.u2 }), c = await record({ url: k.u3 }), d = await record({ key: k.parentKey }), e = await record({ key: k.key5 });
  let parents = await zeval(`return (await Zotero.DB.columnQueryAsync("SELECT COUNT(*) FROM itemAttachments WHERE parentItemID IS NOT NULL AND itemID=(SELECT itemID FROM items WHERE key=?)", [${JSON.stringify(k.attKey)}]))[0]`);
  check('R1. After restart: GOV.UK author and original date persisted', a.length === 1 && names(a[0].creators).join() === 'Office for Health Improvement and Disparities' && a[0].date === '2016', a);
  check('R2. After restart: NHS publication date persisted', b.length === 1 && b[0].date === '2017-10-20', b);
  check('R3. After restart: archived byline persisted', c.length === 1 && names(c[0].creators).join() === 'Bazian', c);
  check('R4. After restart: still exactly one parent for the PDF', d.length === 1 && d[0].attachments.length === 1 && parents === 1, d);
  check('R5. After restart: synced item unchanged, one creator', e.length === 1 && e[0].creators.length === 1, e);
}

mkdirSync('test/results', { recursive: true });
await (phase === 'verify' ? verify() : run());
let file = `test/results/e2e-${phase}.json`;
writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), zotero: await zeval('return [Zotero.version, Zotero.platform, Services.appinfo.XPCOMABI, Services.sysinfo.getProperty("version")]'), results }, null, 1));
console.log(`${results.filter(r => r.ok).length}/${results.length} passed -> ${file}`);
