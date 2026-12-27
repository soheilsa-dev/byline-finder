// New in version 2, in the running TEST Zotero: PDF found online with a link, deep recovery, report, menu, settings, parallel work.
// Usage: node test/e2e-v2.mjs <folder with paper.pdf (a paper without a printed DOI)>
import { zeval } from './zeval.mjs'; import { writeFileSync, mkdirSync } from 'fs';
const dir = process.argv[2], results = [], check = (n, ok, d) => { results.push({ name: n, ok: !!ok, detail: d }); console.log(ok ? 'PASS ' : 'FAIL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 900)); };
const wait = (key, ms = 90000) => zeval(`let B = Zotero.BylineFinder, t = Date.now(), it; do { await Zotero.Promise.delay(1000); it = Zotero.Items.getByLibraryAndKey(1, ${JSON.stringify(key)}); } while ((!B.rec(it) || B.active.has(it.id) || B.queue.some(q => q.id === it.id)) && Date.now() - t < ${ms}); let r = B.rec(it), p = it.parentItemID && Zotero.Items.get(it.parentItemID), o = p || it;
  return { ms: Date.now() - t, rec: r, diag: B.diag['1/' + it.key] || null, parent: p && { key: p.key, type: Zotero.ItemTypes.getName(p.itemTypeID), title: p.getField('title'), date: p.getField('date'), creators: p.getCreatorsJSON(), doi: p.getField('DOI'), journal: p.getField('publicationTitle'), n: p.numAttachments(), rec: B.rec(p) }, creators: o.getCreatorsJSON(), date: o.getField('date') };`);
const web = (title, url, extra = '') => zeval(`let it = new Zotero.Item('webpage'); it.setField('title', ${JSON.stringify(title)}); it.setField('url', ${JSON.stringify(url)}); ${extra} it.dateAdded = '2019-01-01 10:00:00'; await it.saveTx(); return it.key;`);
const run = (key, o = '{ manual: true }') => zeval(`Zotero.BylineFinder.enqueue(Zotero.Items.getByLibraryAndKey(1, '${key}').id, 0, ${o}); return 1;`);

// 1. Unidentified PDF: read, searched, one parent, link shown. Zotero's own recognizer is off so that only the plugin acts.
await zeval(`Zotero.Prefs.set('autoRecognizeFiles', false); return 1;`);
const pdf = await zeval(`let a = await Zotero.Attachments.importFromFile({ file: ${JSON.stringify(dir + '\\paper.pdf')}, libraryID: 1 }); return a.key;`), a = await wait(pdf);
check('PDF without printed DOI gets one parent from a public record', a.parent && a.parent.n === 1 && a.parent.doi && a.parent.creators.length && a.parent.date && a.parent.journal, a);
check('the found record and its link are kept for the item pane', a.parent && /^https:\/\/doi\.org\//.test(a.parent.rec.found?.url || '') && a.parent.rec.found.why.length > 1, a.parent?.rec?.found);
if (a.parent) {
  const pane = await zeval(`let w = Zotero.getMainWindow(), d = w.document; await w.ZoteroPane.selectItem(Zotero.Items.getByLibraryAndKey(1, '${a.parent.key}').id); await Zotero.Promise.delay(2500); let s = (w.ZoteroPane.libraryView || d).querySelector('collapsible-section[data-pane*="byline-finder"]'); return { text: s && s.textContent.replace(/\\s+/g, ' ').slice(0, 900), links: s ? [...s.querySelectorAll('a')].map(x => x.title) : [] };`);
  check('item pane shows who published it, when, and the link', pane.links.some(l => /doi\.org/.test(l)) && /By: /.test(pane.text) && /Published: /.test(pane.text), pane);
  const undo = await zeval(`let p = Zotero.Items.getByLibraryAndKey(1, '${a.parent.key}'); await Zotero.BylineFinder.undo(p); let at = Zotero.Items.getByLibraryAndKey(1, '${pdf}'); return { trashed: p.deleted, free: !at.parentItemID };`);
  check('undo removes the created parent and frees the PDF', undo.trashed && undo.free, undo);
}
// 2. Search switched off: nothing is asked by title
await zeval(`Zotero.Prefs.set('extensions.bylinefinder.searchPDFs', false, true); Zotero.BylineFinder.__asked = []; let N = Zotero.BylineFinder.net; N.__once = N.once; N.once = function (u, o) { Zotero.BylineFinder.__asked.push(u); return N.__once.call(N, u, o); }; return 1;`);
await run(pdf); await wait(pdf); const asked = await zeval(`Zotero.Prefs.set('extensions.bylinefinder.searchPDFs', true, true); return Zotero.BylineFinder.__asked;`);
check('with "search for PDFs" off, no title is sent', !asked.some(u => /query|search/.test(u)), asked);
// 3. Deep recovery on a complete item: shows a difference, changes nothing
const k = await web('NHS entitlements: migrant health guide', 'https://www.gov.uk/guidance/nhs-entitlements-migrant-health-guide', `it.setField('date', '2001-01-01'); it.setCreators([{ creatorType: 'author', firstName: 'Kim', lastName: 'Example' }]);`);
await run(k, '{ manual: true, deep: true }'); const d = await wait(k);
check('deep recovery reports differences and overwrites nothing', d.date === '2001-01-01' && d.creators[0].lastName === 'Example' && d.rec.differs.length === 2, { date: d.date, differs: d.rec?.differs });
check('a report is kept, without query values', d.diag && d.diag.sources.length > 1 && !/\?[a-z]+=[^…]/i.test(JSON.stringify(d.diag.sources.map(s => s.address))), d.diag && d.diag.sources.map(s => s.source));
// 4. Several items at once
const keys = []; for (const [t, u] of [['Asthma', 'https://www.nhs.uk/conditions/asthma/'], ['The Eatwell Guide', 'https://www.gov.uk/government/publications/the-eatwell-guide'], ['Why moving about is key for children\'s health - and happiness', 'https://www.bbc.co.uk/future/article/20260522-to-get-children-to-move-more-we-need-to-intervene'], ['Private', 'http://192.168.77.5/x?token=abc']]) keys.push(await web(t, u));
const most = await zeval(`let B = Zotero.BylineFinder, m = 0; for (let k of ${JSON.stringify(keys)}) B.enqueue(Zotero.Items.getByLibraryAndKey(1, k).id, 0, { manual: true }); let t = Date.now(); while (Date.now() - t < 90000) { m = Math.max(m, B.active.size); if (!B.active.size && !B.queue.length) break; await Zotero.Promise.delay(100); } return { m, ms: Date.now() - t };`);
const recs = []; for (const x of keys) recs.push(await wait(x));
check('items are worked on in parallel and all finish', most.m >= 3 && recs.slice(0, 3).every(r => r.rec.changes.length), { most, s: recs.map(r => [r.rec.status, r.date]) });
check('private address: not contacted, hidden in the report', !(await zeval('return Zotero.BylineFinder.__asked')).some(u => /192\.168/.test(u)) && !/192\.168|token|abc/.test(JSON.stringify(recs[3].diag)), recs[3].diag);
check('control: page requests are seen by this test', (await zeval('return Zotero.BylineFinder.__asked')).some(u => /nhs\.uk|gov\.uk/.test(u)), await zeval('return Zotero.BylineFinder.__asked.length'));
// Switches off: nothing leaves the computer
await zeval(`for (let p of ['useLive', 'useWayback']) Zotero.Prefs.set('extensions.bylinefinder.' + p, false, true); Zotero.BylineFinder.__asked = []; return 1;`);
const off = await web('NHS entitlements: migrant health guide', 'https://www.gov.uk/guidance/nhs-entitlements-migrant-health-guide'); await run(off); await run(pdf); await wait(off); await wait(pdf); await run(off, '{ manual: true, deep: true }'); await wait(off);
const silent = await zeval(`for (let p of ['useLive', 'useWayback']) Zotero.Prefs.set('extensions.bylinefinder.' + p, true, true); return Zotero.BylineFinder.__asked;`);
check('with live and archive off, no request is made (webpage, deep recovery, PDF)', silent.length === 0, silent);
await run(pdf); await wait(pdf); check('control: with them on, the same PDF is looked up', (await zeval('return Zotero.BylineFinder.__asked')).some(u => /api\.crossref\.org/.test(u)), await zeval('return Zotero.BylineFinder.__asked'));
// 5. Menu and settings
const ui = await zeval(`let w = Zotero.getMainWindow(), d = w.document, pop = d.getElementById('zotero-itemmenu'); await w.ZoteroPane.selectItem(Zotero.Items.getByLibraryAndKey(1, '${k}').id); await Zotero.Promise.delay(800); await w.ZoteroPane.onItemsContextMenuOpen(new w.MouseEvent('contextmenu', { screenX: 300, screenY: 300 }), 300, 300); await Zotero.Promise.delay(1000);
  let sub = pop.querySelector('menu[data-l10n-id="bylinefinder-menu"]'); if (sub) { sub.menupopup.openPopup(sub, 'end_before', 0, 0); await Zotero.Promise.delay(1000); } let m = sub ? [...sub.querySelectorAll('menuitem')].map(x => x.getAttribute('label')) : []; pop.hidePopup();
  let p = Zotero.Utilities.Internal.openPreferences(Zotero.PreferencePanes.pluginPanes.find(x => x.pluginID === Zotero.BylineFinder.id)?.id); await Zotero.Promise.delay(3500); let pw = Services.wm.getMostRecentWindow('zotero:pref'); let boxes = pw ? [...pw.document.querySelectorAll('checkbox[preference^="extensions.bylinefinder"]')].map(c => [c.getAttribute('preference').split('.').pop(), c.checked]) : []; pw && pw.close(); return { m, boxes };`);
check('menu has Deep Webpage Recovery and Save Report', ui.m.includes('Deep Webpage Recovery') && ui.m.some(x => /Save Report/.test(x)), ui.m);
check('settings page shows all switches with their real state', ui.boxes.length === 8 && ui.boxes.every(b => b[1] === true), ui.boxes);
await zeval(`let N = Zotero.BylineFinder.net; N.once = N.__once; Zotero.Prefs.set('autoRecognizeFiles', true); return 1;`);
mkdirSync('test/results', { recursive: true }); writeFileSync('test/results/e2e-v2.json', JSON.stringify({ zotero: await zeval('return Zotero.version'), results: results.map(({ name, ok }) => ({ name, ok })) }, null, 1));
console.log(`${results.filter(r => r.ok).length}/${results.length} passed`); process.exit(results.every(r => r.ok) ? 0 : 1);
