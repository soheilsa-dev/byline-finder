/* Byline Finder: item-pane section, menu and settings page. Mixed into BylineEngine. */
var BylinePane = {
  registerUI() {
    let icon = this.rootURI + 'content/icon.svg';
    this.keys.section = Zotero.ItemPaneManager.registerSection({
      paneID: 'byline-finder', pluginID: this.id,
      header: { l10nID: 'bylinefinder-section-header', icon },
      sidenav: { l10nID: 'bylinefinder-section-sidenav', icon },
      onItemChange: ({ item, setEnabled }) => setEnabled(!!item && !!this.rec(item)),
      onRender: ({ body, item, setSectionSummary }) => this.renderPane(body, item, setSectionSummary)
    });
    let entry = (id, run) => ({ menuType: 'menuitem', l10nID: `bylinefinder-menu-${id}`, onCommand: (ev, context) => run(this.menuTarget(ev, context)) });
    if (Zotero.MenuManager) {
      this.keys.menu = Zotero.MenuManager.registerMenu({
        menuID: 'byline-finder-item', pluginID: this.id, target: 'main/library/item',
        menus: [{ menuType: 'submenu', l10nID: 'bylinefinder-menu', menus: [
          entry('run', t => this.runOnSelected(t.items)), entry('deep', t => this.runOnSelected(t.items, { deep: true })),
          entry('undo', t => this.undoSelected(t).catch(Zotero.logError)), entry('report', t => this.exportReports(t).catch(Zotero.logError))
        ] }]
      });
    }
    Zotero.PreferencePanes.register({ pluginID: this.id, src: this.rootURI + 'content/prefs.xhtml', label: 'Byline Finder', image: icon });
  },

  /** The items and window of the menu that was used: Zotero 11 can have several windows and library tabs. */
  menuTarget(ev, context) {
    return { items: context?.items || Zotero.getActiveZoteroPane()?.getSelectedItems() || [], win: ev?.target?.ownerDocument?.defaultView || Zotero.getMainWindow() };
  },

  refreshPane() {
    for (let win of Zotero.getMainWindows()) {
      try {
        let pane = win.ZoteroPane, views = pane?.libraryViews || (pane ? [pane] : []);
        for (let view of views) if (view.itemsView?.getSelectedItems()?.length === 1) view.itemPane?.render?.();
      } catch (e) { Zotero.debug(`[Byline Finder] item pane not refreshed: ${e}`); }
    }
  },

  fieldLabel(f) { try { return Zotero.ItemFields.getLocalizedString(f) || f; } catch (e) { return f; } },

  async exportReports({ items, win }) {
    let reports = items.map(i => this.diag[this.recKey(i)]).filter(Boolean);
    if (!reports.length) { win.alert('Byline Finder: no report yet for the selected items. Run "Find Missing Author and Date" first.'); return; }
    let { FilePicker } = ChromeUtils.importESModule('chrome://zotero/content/modules/filePicker.mjs'), fp = new FilePicker();
    fp.init(win, 'Save Byline Finder report', fp.modeSave);
    fp.appendFilter('JSON', '*.json');
    fp.defaultString = 'byline-finder-report.json';
    let rv = await fp.show();
    if (rv === fp.returnOK || rv === fp.returnReplace) await IOUtils.writeUTF8(fp.file, JSON.stringify(reports, null, 2));
  },

  renderPane(body, item, setSummary) {
    let doc = body.ownerDocument;
    let el = (tag, text, css) => { let e = doc.createElementNS('http://www.w3.org/1999/xhtml', tag); if (text) e.textContent = text; if (css) e.style.cssText = css; return e; };
    let link = (text, url) => { let a = el('a', text); a.href = '#'; a.title = url; a.addEventListener('click', ev => { ev.preventDefault(); Zotero.launchURL(url); }); return a; };
    body.replaceChildren();
    let r = this.rec(item);
    if (!r) return;
    let label = { done: 'Complete', partial: 'Partly found', retry: 'Will try again', 'gave-up': 'Nothing more found', undone: 'Undone', 'waiting-file': 'Waiting for PDF download', pending: 'Pending' }[r.status] || r.status;
    setSummary(label);
    let box = el('div', '', 'display:flex;flex-direction:column;gap:6px;font-size:0.95em;padding:2px 0;');
    box.append(el('div', `Status: ${label}${r.updated ? ' · ' + new Date(r.updated).toLocaleString() : ''}`));
    if (r.found) box.append(this.renderFound(r.found, el, link));
    for (let c of r.changes || []) box.append(this.renderChange(c, el, link, doc));
    if (r.knownExistedBy) box.append(el('div', `Page known to exist by ${r.knownExistedBy} (earliest matching Wayback capture; not used as publication date).`));
    for (let s of [...(r.differs || []), ...(r.reasons || []), ...(r.notes || [])]) box.append(el('div', `• ${s}`, 'opacity:0.8'));
    if (r.note) box.append(el('div', r.note));
    let button = (text, run, off) => { let b = el('button', text); b.disabled = !!off; b.addEventListener('click', run); return b; };
    let buttons = el('div', '', 'display:flex;flex-wrap:wrap;gap:6px;margin-top:4px;');
    buttons.append(button('Undo changes', () => this.undo(item).catch(Zotero.logError), !(r.changes || []).length), button('Run again', () => this.enqueue(item.id, 0, { manual: true })),
      button('Deep recovery', () => this.enqueue(item.id, 0, { manual: true, deep: true })));
    box.append(buttons);
    body.append(box);
  },

  /** Who published this document and when, with a link to the public record. */
  renderFound(f, el, link) {
    let box = el('div', '', 'border:1px solid #4a90d980;border-radius:5px;padding:6px;display:flex;flex-direction:column;gap:3px;');
    box.append(el('b', f.title));
    for (let [k, v] of [['By', f.by], ['Published', f.date], ['In', f.container], ['Publisher', f.publisher]]) if (v) box.append(el('div', `${k}: ${v}`));
    if (/^https?:\/\//.test(f.url || '')) box.append(link(f.url, f.url));
    box.append(el('div', `Found in ${f.registry} by ${f.how}. Checked: ${(f.why || []).join('; ')}.`, 'opacity:0.75'));
    return box;
  },

  renderChange(c, el, link, doc) {
    let v = c.field === 'creators' ? c.value.map(x => x.name || `${x.lastName}, ${x.firstName}`).join('; ') : c.field === 'parentItem' ? 'created from this PDF (one parent only)' : c.value;
    let row = el('div', '', 'border-left:3px solid #4a90d9;padding-left:6px;');
    row.append(el('b', `${c.field === 'creators' ? 'Author' : c.field === 'parentItem' ? 'Parent item' : this.fieldLabel(c.field)}: `), doc.createTextNode(String(v)), el('div', `Source: ${c.source || 'unknown'}`));
    if (c.evidence) row.append(el('div', `“${c.evidence}”`, 'opacity:0.75'));
    if (/^https:\/\/web\.archive\.org\//.test(c.capture || '')) row.append(link('Archived copy', c.capture));
    return row;
  }
};
