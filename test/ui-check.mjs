// Reads the rendered Byline Finder item-pane section and context menu from the running TEST Zotero.
import { zeval } from './zeval.mjs';
import { readFileSync, writeFileSync } from 'fs';
const k = JSON.parse(readFileSync('test/results/e2e-keys.json', 'utf8'));
const out = {};
for (const [label, key] of [['pdfParent', k.parentKey], ['syncedItem', k.key5]]) {
  out[label] = await zeval(`
    let win = Zotero.getMainWindow(), d = win.document;
    let it = Zotero.Items.getByLibraryAndKey(Zotero.Libraries.userLibraryID, ${JSON.stringify(key)});
    await win.ZoteroPane.selectItem(it.id); await Zotero.Promise.delay(3000);
    let sec = d.querySelector('collapsible-section[data-pane*="byline-finder"]');
    let pop = d.getElementById('zotero-itemmenu'); pop.openPopup(null, '', 0, 0, true); await Zotero.Promise.delay(1200);
    let menus = [...pop.querySelectorAll('[data-l10n-id^="bylinefinder"]')].map(m => [m.getAttribute('data-l10n-id'), m.getAttribute('label') || m.label || '']);
    pop.hidePopup();
    return { visible: !!sec && !sec.hidden, summary: sec && sec.getAttribute('summary'), text: sec && sec.textContent.replace(/s+/g, ' ').trim().slice(0, 1500), menus };`);
}
writeFileSync('test/results/ui-check.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
