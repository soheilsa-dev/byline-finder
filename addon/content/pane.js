/* Byline Finder: item-pane section, menu and settings page. Mixed into BylineEngine. */
var BylinePane = {
  registerUI() {
    let icon = this.rootURI + 'content/icon.svg';
    this.keys.section = Zotero.ItemPaneManager.registerSection({
      paneID: 'byline-finder', pluginID: this.id,
      header: { l10nID: 'bylinefinder-section-header', icon },
      sidenav: { l10nID: 'bylinefinder-section-sidenav', icon },
      onInit: ({ body, refresh }) => { this.sections.set(body, { refresh, item: null }); },
      onDestroy: ({ body }) => { this.sections.delete(body); },
      onItemChange: ({ body, item, setEnabled }) => {
        let s = this.sections.get(body);
        if (s) { s.item = item; this.setSideIcon(body, !!item && this.isWorking(item)); }
        setEnabled(this.canCheck(item) || !!(item && this.rec(item)));
      },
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

  /** Items the plugin can look up: the side icon is shown for all of them, checked or not. */
  canCheck(item) { return !!item && !item.isFeedItem && (item.isRegularItem() || (item.isPDFAttachment() && item.isTopLevelItem())); },

  isWorking(item) { return this.active.has(item.id) || this.queued.has(item.id); },

  /** The side icon moves while details for the shown item are being looked up. */
  setSideIcon(body, working) {
    let doc = body.ownerDocument, scope = body.closest('library-view') || doc;
    for (let b of scope.querySelectorAll('item-pane-sidenav .btn[data-pane$="byline-finder"]')) {
      for (let mode of ['light', 'dark']) b.style.setProperty(`--custom-sidenav-icon-${mode}`, `url('${this.rootURI}content/icon${working ? '-working' : ''}.svg')`);
    }
  },

  /** One click on the side icon looks up an item that was not checked yet; Zotero itself then shows the section. */
  onSideIconClick(event) {
    let button = event.button === 0 && event.target.closest?.('item-pane-sidenav .btn[data-pane$="byline-finder"]');
    let item = button && button.closest('item-pane-sidenav').container?.item;
    if (this.canCheck(item) && !this.rec(item) && !this.isWorking(item)) this.enqueue(item.id, 0, { manual: true });
  },

  /** The items and window of the menu that was used: Zotero 11 can have several windows and library tabs. */
  menuTarget(ev, context) {
    return { items: context?.items || Zotero.getActiveZoteroPane()?.getSelectedItems() || [], win: ev?.target?.ownerDocument?.defaultView || Zotero.getMainWindow() };
  },

  /** Open sections: body -> { refresh, item }. Zotero itself redraws a section only when another item is shown. */
  sections: new Map(),

  refreshPane() {
    for (let [body, s] of this.sections) {
      if (!body.isConnected) continue;
      this.setSideIcon(body, !!s.item && this.isWorking(s.item));
      Promise.resolve(s.refresh()).catch(Zotero.logError);
    }
  },

  fieldLabel(f) { try { return Zotero.ItemFields.getLocalizedString(f) || f; } catch (e) { return f; } },

  /** Asks where to save the report. @returns {Promise<string|null>} null when cancelled */
  async askReportPath(win) {
    let { FilePicker } = ChromeUtils.importESModule('chrome://zotero/content/modules/filePicker.mjs'), fp = new FilePicker();
    fp.init(win, 'Save Byline Finder report', fp.modeSave);
    fp.appendFilter('JSON', '*.json');
    fp.defaultString = 'byline-finder-report.json';
    let rv = await fp.show();
    return rv === fp.returnOK || rv === fp.returnReplace ? fp.file : null;
  },

  async exportReports({ items, win }) {
    let reports = items.map(i => this.diag[this.recKey(i)]).filter(Boolean);
    if (!reports.length) { win.alert('Byline Finder: no report yet for the selected items. Run "Find Missing Author and Date" first.'); return; }
    let path = await this.askReportPath(win);
    if (path) await IOUtils.writeUTF8(path, JSON.stringify(reports, null, 2));
  },

  renderPane(body, item, setSummary) {
    let doc = body.ownerDocument;
    let el = (tag, text, css) => { let e = doc.createElementNS('http://www.w3.org/1999/xhtml', tag); if (text) e.textContent = text; if (css) e.style.cssText = css; return e; };
    let link = (text, url) => { let a = el('a', text); a.href = '#'; a.title = url; a.addEventListener('click', ev => { ev.preventDefault(); Zotero.launchURL(url); }); return a; };
    body.replaceChildren();
    let r = this.rec(item) || {}, working = this.isWorking(item);
    this.setSideIcon(body, working);
    let label = working ? 'Looking for details…' : !r.status ? 'Not checked yet' : { done: 'Complete', partial: 'Partly found', retry: 'Will try again', 'gave-up': 'Nothing more found', undone: 'Undone', 'waiting-file': 'Waiting for PDF download', pending: 'Pending' }[r.status] || r.status;
    setSummary(label);
    let box = el('div', '', 'display:flex;flex-direction:column;gap:6px;font-size:0.95em;padding:2px 0;');
    box.append(el('div', `Status: ${label}${r.updated ? ' · ' + new Date(r.updated).toLocaleString() : ''}`));
    if (r.found) box.append(this.renderFound(r.found, el, link));
    for (let c of r.changes || []) box.append(this.renderChange(c, el, link, doc));
    // Notes from an earlier lookup say nothing useful about an address that is skipped now
    let url = item.isRegularItem() && item.getField('url'), skipped = url && BylineAcquire.refuseReason(url);
    if (skipped) box.append(el('div', `This address is not looked up (${skipped}).`));
    else if (r.knownExistedBy) box.append(el('div', `Page known to exist by ${r.knownExistedBy} (earliest matching Wayback capture; not used as publication date).`));
    for (let s of skipped ? [] : [...(r.differs || []), ...(r.reasons || []), ...(r.notes || [])]) box.append(el('div', `• ${s}`, 'opacity:0.8'));
    if (r.note) box.append(el('div', r.note));
    let button = (text, run, off) => { let b = el('button', text); b.disabled = !!off; b.addEventListener('click', run); return b; };
    let buttons = el('div', '', 'display:flex;flex-wrap:wrap;gap:6px;margin-top:4px;');
    buttons.append(button('Undo changes', () => this.undo(item).catch(Zotero.logError), !(r.changes || []).length), button(r.status ? 'Run again' : 'Find author and date', () => this.enqueue(item.id, 0, { manual: true }), working),
      button('Deep recovery', () => this.enqueue(item.id, 0, { manual: true, deep: true }), working));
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
