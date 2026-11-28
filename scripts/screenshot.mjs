// Capture the TEST Zotero main window with an item selected and its Byline Finder section in view.
// Usage: node scripts/screenshot.mjs <itemID> <out.png> [width] [height]
import { writeFileSync } from 'fs';
import { zeval } from '../test/zeval.mjs';

const [id, out, w = 1500, h = 1000, top = 260] = process.argv.slice(2);
const dataUrl = await zeval(`
  const win = Zotero.getMainWindow(), d = win.document;
  win.resizeTo(${w}, ${h});
  d.getElementById('post-upgrade-banner')?.style.setProperty('display', 'none', 'important');
  await Zotero.Promise.delay(500);
  await win.ZoteroPane.selectItem(${id});
  await Zotero.Promise.delay(1500);
  // collapse the stock sections below Info so Byline Finder's section is in view
  for (const p of ['abstract', 'attachments', 'notes', 'tags', 'libraries-collections', 'related'])
    d.querySelectorAll('item-details collapsible-section[data-pane="' + p + '"]').forEach(s => s.open = false);
  await Zotero.Promise.delay(500);
  // scroll the item pane so the Byline Finder section sits at the top
  const sec = d.querySelector('item-details collapsible-section[data-pane^="byline-finder"]');
  let sc = sec.parentElement; while (sc && sc.scrollHeight <= sc.clientHeight + 1) sc = sc.parentElement;
  if (sc) sc.scrollTop += sec.getBoundingClientRect().top - sc.getBoundingClientRect().top - ${top};
  await Zotero.Promise.delay(1000);
  const bmp = await win.browsingContext.currentWindowGlobal.drawSnapshot(null, 1, 'white');
  const c = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  return c.toDataURL('image/png');
`);
writeFileSync(out, Buffer.from(dataUrl.split(',')[1], 'base64'));
console.log(out);
