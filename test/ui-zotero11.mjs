// The menu and item pane as a user meets them right after installing: labels, a real click, a second library tab, a second window, no errors.
// Usage: node test/ui-zotero11.mjs   (running TEST Zotero with the plugin installed; run install-check first for the "just installed" state)
import { zeval } from './zeval.mjs'; import { writeFileSync } from 'fs';
const results = [], check = (n, ok, d) => { results.push({ name: n, ok: !!ok }); console.log(ok ? 'PASS ' : 'FAIL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 900)); };
const OPEN = `async function open(w, key, menuID) { let d = w.document, view = w.ZoteroPane.libraryView, pop = view?.getElement ? view.getElement('zotero-itemmenu') || d.getElementById('zotero-itemmenu') : d.getElementById('zotero-itemmenu');
  await w.ZoteroPane.selectItem(Zotero.Items.getByLibraryAndKey(1, key).id); await Zotero.Promise.delay(1200); await w.ZoteroPane.onItemsContextMenuOpen(new w.MouseEvent('contextmenu', { screenX: 300, screenY: 300 }), 300, 300);
  let sub = null; for (let i = 0; i < 40 && !sub; i++) { await Zotero.Promise.delay(50); sub = [...d.querySelectorAll('menu[data-l10n-id="bylinefinder-menu"]')].find(m => m.closest('menupopup')?.state !== 'closed'); }
  if (!sub) return { labels: [], none: true }; pop = sub.closest('menupopup'); let top = sub.getAttribute('label'), t = Date.now(); sub.menupopup.openPopup(sub, 'end_before', 0, 0); let labels = [], all = () => [...sub.querySelectorAll('menuitem')].map(x => x.getAttribute('label'));
  while (Date.now() - t < 8000) { labels = all(); if (labels.length === 4 && labels.every(Boolean)) break; await Zotero.Promise.delay(20); } let ms = Date.now() - t;
  if (menuID) { sub.querySelector('[data-l10n-id="bylinefinder-menu-' + menuID + '"]').doCommand(); } pop.hidePopup(); return { top, labels, ms }; }`;
const NAMES = ['Find Missing Author and Date', 'Deep Webpage Recovery', 'Undo Byline Finder Changes', 'Save Report…'];
const web = () => zeval(`let it = new Zotero.Item('webpage'); it.setField('title', 'Asthma'); it.setField('url', 'https://www.nhs.uk/conditions/asthma/'); it.dateAdded = '2019-01-01 10:00:00'; await it.saveTx(); return it.key;`);
const filled = key => zeval(`let B = Zotero.BylineFinder, it = Zotero.Items.getByLibraryAndKey(1, '${key}'), t = Date.now(); while (Date.now() - t < 60000 && (!B.rec(it) || B.active.size || B.queue.length)) await Zotero.Promise.delay(500); return { date: it.getField('date'), author: it.getCreatorsJSON().length, status: B.rec(it)?.status };`);
const errors0 = await zeval('return Zotero.getErrors(true).length');

const SIDE = `let w = Zotero.getMainWindow(), v = w.ZoteroPane.libraryView || w.document, b = v.querySelector('item-pane-sidenav .btn[data-pane$="byline-finder"]'), s = v.querySelector('collapsible-section[data-pane*="byline-finder"]'); let side = () => ({ shown: !!b && b.getClientRects().length > 0, icon: /icon(-working)?\\.svg/.exec(b?.getAttribute('style') || '')?.[0], tip: b?.getAttribute('tooltiptext'), status: /Status: ([^·]*)/.exec(s?.textContent || '')?.[1] });`;
const n0 = await web(), fresh = await zeval(`await Zotero.getMainWindow().ZoteroPane.selectItem(Zotero.Items.getByLibraryAndKey(1, '${n0}').id); await Zotero.Promise.delay(1500); ${SIDE} return side();`);
check('side icon is there before anything was looked up', fresh.shown && fresh.icon === 'icon.svg' && fresh.tip === 'Byline Finder' && /Not checked yet/.test(fresh.status), fresh);
const run = await zeval(`${SIDE} [...s.querySelectorAll('button')].find(x => x.textContent === 'Find author and date').click(); await Zotero.Promise.delay(150); let during = side(), t = Date.now(); while (Date.now() - t < 60000 && (Zotero.BylineFinder.active.size || Zotero.BylineFinder.queue.length)) await Zotero.Promise.delay(200); await Zotero.Promise.delay(500); return { during, after: side() };`);
check('side icon moves while looking, then rests', run.during.icon === 'icon-working.svg' && /Looking/.test(run.during.status) && run.after.icon === 'icon.svg' && !/Looking|Not checked/.test(run.after.status), run);

const a = await web(), first = await zeval(`${OPEN} return open(Zotero.getMainWindow(), '${a}', 'run');`);
check(`menu shows all four entries (${first.ms} ms after opening)`, JSON.stringify(first.labels) === JSON.stringify(NAMES) && first.top === 'Byline Finder' && first.ms < 1000, first);
const fa = await filled(a); check('clicking "Find Missing Author and Date" fills the item', fa.date && fa.author, fa);
const pane = await zeval(`await Zotero.Promise.delay(800); let w = Zotero.getMainWindow(), s = (w.ZoteroPane.libraryView || w.document).querySelector('collapsible-section[data-pane*="byline-finder"]'); return { label: s?.label || s?.getAttribute('label') || s?.querySelector('.title')?.textContent, text: s?.textContent.slice(0, 200), hidden: s?.hidden };`);
check('item pane refreshes by itself and has its heading', pane.label === 'Byline Finder' && !pane.hidden && /Status:/.test(pane.text), pane);
const mu = await zeval(`${OPEN} let w = Zotero.getMainWindow(); w.alert = m => { Zotero.__bf = m; }; return open(w, '${a}', 'undo');`);
const un = await zeval(`await Zotero.Promise.delay(2500); let it = Zotero.Items.getByLibraryAndKey(1, '${a}'); delete Zotero.getMainWindow().alert; return { date: it.getField('date'), n: it.getCreators().length, msg: Zotero.__bf };`);
check('clicking "Undo Byline Finder Changes" restores the item', !un.date && !un.n && /undone/.test(un.msg || ''), { un, mu });

const multi = await zeval('return typeof Zotero.getMainWindow().ZoteroPane.libraryViews !== "undefined"');
if (multi) {
  const tab = await zeval(`let w = Zotero.getMainWindow(), n = w.ZoteroPane.libraryViews.length, c = w.document.getElementById('cmd_zotero_newLibraryTab') || [...w.document.querySelectorAll('command,menuitem')].find(x => /newLibraryTab|new-library-tab/i.test(x.id + (x.getAttribute('data-l10n-id') || ''))); if (!c) return { ids: [...w.document.querySelectorAll('command,menuitem')].map(x => x.id).filter(i => /new|tab|window/i.test(i)) }; c.doCommand(); for (let i = 0; i < 60 && w.ZoteroPane.libraryViews.length === n; i++) await Zotero.Promise.delay(250); await Zotero.Promise.delay(3000); return { n, now: w.ZoteroPane.libraryViews.length, id: c.id };`);
  check('a second library tab opens', tab.now === tab.n + 1, tab);
  const b = await web(), t2 = await zeval(`${OPEN} return open(Zotero.getMainWindow(), '${b}', 'run');`), fb = await filled(b);
  check('menu works in the second library tab', JSON.stringify(t2.labels) === JSON.stringify(NAMES) && fb.date && fb.author, { t2, fb });
  const p2 = await zeval(`await Zotero.Promise.delay(800); let s = Zotero.getMainWindow().ZoteroPane.libraryView.querySelector('collapsible-section[data-pane*="byline-finder"]'); return { hidden: s?.hidden, text: s?.textContent.slice(0, 120) };`);
  check('item pane refreshes in the second library tab', !p2.hidden && /Status:/.test(p2.text || ''), p2);
  const win = await zeval(`let n = Zotero.getMainWindows().length, w = Zotero.getMainWindow(), c = [...w.document.querySelectorAll('command,menuitem')].find(x => /newWindow|new-window/i.test(x.id + (x.getAttribute('data-l10n-id') || '')) && !/item|reader|note/i.test(x.id)); if (!c) return { ids: [...w.document.querySelectorAll('command,menuitem')].map(x => x.id).filter(i => /window/i.test(i)) }; c.doCommand(); for (let i = 0; i < 60 && Zotero.getMainWindows().length === n; i++) await Zotero.Promise.delay(250); await Zotero.Promise.delay(4000); return { n, now: Zotero.getMainWindows().length, id: c.id };`);
  check('a second window opens', win.now === win.n + 1, win);
  const c = await web(), w2 = await zeval(`${OPEN} let w = Zotero.getMainWindow(); return open(w, '${c}', 'run');`), fc = await filled(c);
  check('menu works in the second window', JSON.stringify(w2.labels) === JSON.stringify(NAMES) && fc.date && fc.author, { w2, fc });
  await zeval(`let ws = Zotero.getMainWindows(); if (ws.length > 1) Zotero.getMainWindow().close(); return 1;`);
}
const errs = await zeval(`return Zotero.getErrors(true).slice(${errors0}).map(String).filter(e => /byline/i.test(e) && !/test-bridge|not compatible/.test(e)).map(e => e.slice(0, 300));`);
check('no errors from the plugin', !errs.length, errs);
writeFileSync('test/results/ui-zotero11.json', JSON.stringify({ zotero: await zeval('return Zotero.version'), results }, null, 1));
console.log(`${results.filter(r => r.ok).length}/${results.length} passed`); process.exit(results.every(r => r.ok) ? 0 : 1);
