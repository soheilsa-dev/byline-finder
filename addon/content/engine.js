/* Byline Finder: Zotero integration. Watches new items, gathers evidence, writes empty fields,
 * records provenance, and offers undo. Loaded by bootstrap.js after dates/extract/wayback/pdfmeta/ocr. */
var { setTimeout, clearTimeout, setInterval, clearInterval } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
var BylineEngine = {
  PREF: 'extensions.bylinefinder.',
  ACTIVE_WINDOW_DAYS: 14,      // only auto-process items added recently (not whole-library syncs)
  MAX_AUTO_BATCH: 50,          // larger "add" batches are imports; run manually instead
  SETTLE_MS: 8000,             // wait for the Connector's snapshot / PDF to arrive
  SWEEP_MS: 30 * 60 * 1000,

  store: { version: 1, items: {} },
  queue: [],
  queued: new Set(),
  running: false,
  writing: new Set(),
  timers: new Set(),
  keys: {},

  log(msg) { Zotero.debug(`[Byline Finder] ${msg}`); },
  pref(k) { return Zotero.Prefs.get(this.PREF + k, true); },

  // ---------------- lifecycle ----------------

  async startup({ id, version, rootURI }) {
    this.id = id; this.version = version; this.rootURI = rootURI;
    this.storePath = PathUtils.join(Zotero.DataDirectory.dir, 'byline-finder', 'state.json');
    await this.loadStore();

    this.keys.observer = Zotero.Notifier.registerObserver(this, ['item', 'sync'], 'bylineFinder', 90);
    this.onlineObserver = { observe: (s, t, data) => { if (data === 'online') this.later(() => this.sweep('back online'), 5000); } };
    Services.obs.addObserver(this.onlineObserver, 'network:offline-status-changed');

    this.registerUI();
    Zotero.BylineFinder = this; // for other plugins and the Run JavaScript window
    this.later(() => this.sweep('startup'), 20000);
    this.sweepTimer = setInterval(() => this.sweep('periodic'), this.SWEEP_MS);
    this.log(`started ${version}`);
  },

  shutdown() {
    if (this.keys.observer) Zotero.Notifier.unregisterObserver(this.keys.observer);
    try { Services.obs.removeObserver(this.onlineObserver, 'network:offline-status-changed'); } catch (e) { /* not registered */ }
    clearInterval(this.sweepTimer);
    for (let t of this.timers) clearTimeout(t);
    if (this.keys.section) Zotero.ItemPaneManager.unregisterSection(this.keys.section);
    if (this.keys.menu && Zotero.MenuManager) Zotero.MenuManager.unregisterMenu(this.keys.menu);
    this.queue = []; this.queued.clear();
    delete Zotero.BylineFinder;
  },

  later(fn, ms) {
    let t = setTimeout(() => { this.timers.delete(t); fn(); }, ms);
    this.timers.add(t);
  },

  // ---------------- persistent state ----------------

  async loadStore() {
    try {
      if (await IOUtils.exists(this.storePath)) this.store = await IOUtils.readJSON(this.storePath);
    } catch (e) {
      Zotero.logError(e);
      this.log('state file unreadable; starting fresh');
    }
    this.store.items = this.store.items || {};
  },

  saveStore() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(async () => {
      try {
        await IOUtils.makeDirectory(PathUtils.parent(this.storePath), { ignoreExisting: true });
        await IOUtils.writeJSON(this.storePath, this.store, { tmpPath: this.storePath + '.tmp' });
      } catch (e) { Zotero.logError(e); }
    }, 500);
  },

  recKey(item) { return `${item.libraryID}/${item.key}`; },
  rec(item) { return this.store.items[this.recKey(item)] || null; },
  setRec(item, patch) {
    let k = this.recKey(item);
    this.store.items[k] = { ...(this.store.items[k] || { changes: [] }), ...patch, updated: new Date().toISOString() };
    this.saveStore();
    this.refreshPane();
    return this.store.items[k];
  },

  // ---------------- notifications ----------------

  async notify(event, type, ids, extraData) {
    try {
      if (type === 'sync' && event === 'finish') { this.later(() => this.sweep('sync finished'), 3000); return; }
      if (type !== 'item' || !this.pref('enabled')) return;
      if (event === 'add') {
        if (ids.length > this.MAX_AUTO_BATCH) { this.log(`skipping auto-processing of ${ids.length}-item batch (import)`); return; }
        for (let id of ids) this.onItemAdded(id);
      }
      else if (event === 'modify') {
        for (let id of ids) {
          if (this.writing.has(id)) continue;
          let item = Zotero.Items.get(id);
          let r = item && this.rec(item);
          // A PDF whose file finished downloading, or that got attached to a parent
          if (r && r.status === 'waiting-file') this.enqueue(id, 2000);
        }
      }
    } catch (e) { Zotero.logError(e); }
  },

  onItemAdded(id) {
    let item = Zotero.Items.get(id);
    if (!item || !this.isRecent(item)) return;
    if (item.isRegularItem()) { this.enqueue(id, this.SETTLE_MS); return; }
    if (item.isPDFAttachment()) {
      // PDF dragged in / saved from browser / attached later: handled via its parent if it has one
      // (new evidence, so a parent we had given up on is looked at again)
      if (item.parentItemID) this.enqueue(item.parentItemID, this.SETTLE_MS, { manual: true });
      else this.enqueue(id, 4000);
      return;
    }
    if (item.isAttachment() && item.parentItemID) {
      // Snapshot arriving after the parent: re-check the parent if it is still incomplete
      let parent = Zotero.Items.get(item.parentItemID);
      let r = parent && this.rec(parent);
      if (parent && r && r.status !== 'done' && r.status !== 'undone') this.enqueue(parent.id, 3000, { manual: true });
    }
  },

  isRecent(item) {
    let added = Zotero.Date.sqlToDate(item.dateAdded, true);
    return added && (Date.now() - added.getTime()) < this.ACTIVE_WINDOW_DAYS * 86400000;
  },

  /** Find recent items that still need work (after restart, sync, or reconnecting). */
  async sweep(why) {
    if (!this.pref('enabled')) return;
    let since = Zotero.Date.dateToSQL(new Date(Date.now() - this.ACTIVE_WINDOW_DAYS * 86400000), true);
    let ids = await Zotero.DB.columnQueryAsync('SELECT itemID FROM items WHERE dateAdded > ? AND itemID NOT IN (SELECT itemID FROM deletedItems)', [since]);
    let n = 0;
    for (let id of ids || []) {
      let item = Zotero.Items.get(id);
      if (!item) continue;
      let r = this.rec(item);
      if (r && ['done', 'undone', 'gave-up'].includes(r.status)) continue;
      if (r && r.status === 'retry' && r.nextTry && Date.parse(r.nextTry) > Date.now()) continue;
      if (item.isRegularItem() ? this.needs(item).any : (item.isPDFAttachment() && item.isTopLevelItem())) { this.enqueue(id, 0); n++; }
    }
    if (n) this.log(`sweep (${why}): queued ${n}`);
  },

  // ---------------- queue ----------------

  enqueue(id, delay = 0, opts = {}) {
    let push = () => {
      if (this.queued.has(id) && !opts.manual) return;
      this.queued.add(id);
      this.queue.push({ id, opts });
      this.pump();
    };
    delay ? this.later(push, delay) : push();
  },

  async pump() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length) {
        let { id, opts } = this.queue.shift();
        this.queued.delete(id);
        try { await this.processID(id, opts); }
        catch (e) { Zotero.logError(e); }
      }
    } finally { this.running = false; }
  },

  async processID(id, opts) {
    let item = await Zotero.Items.getAsync(id);
    if (!item || item.deleted || !Zotero.Libraries.get(item.libraryID).editable) return;
    let r = this.rec(item);
    if (!opts.manual && r && ['done', 'undone', 'gave-up'].includes(r.status)) return;
    if (item.isRegularItem()) return this.processItem(item, opts);
    if (item.isPDFAttachment()) {
      if (item.parentItemID) return this.processItem(await Zotero.Items.getAsync(item.parentItemID), opts);
      return this.processStandalonePdf(item, opts);
    }
  },

  needs(item) {
    let valid = f => Zotero.ItemFields.isValidForType(Zotero.ItemFields.getID(f), item.itemTypeID);
    let n = {
      author: item.numCreators() === 0,
      date: valid('date') && !item.getField('date'),
      websiteTitle: valid('websiteTitle') && !item.getField('websiteTitle')
    };
    n.any = n.author || n.date;
    return n;
  },

  // ---------------- regular items (webpages, reports with attachments, ...) ----------------

  async processItem(item, opts = {}) {
    let need = this.needs(item);
    if (!need.any && !need.websiteTitle) { this.setRec(item, { status: 'done', note: 'Author and date already present' }); return; }
    let url = item.getField('url');
    let title = item.getField('title');
    let ev = { author: null, date: null, websiteTitle: null, language: null, reasons: [], notes: [], offline: false };
    let take = (meta, stage) => {
      if (!meta) return;
      if (need.author && meta.author && (!ev.author || meta.author.score > ev.author.score)) ev.author = { ...meta.author, stage };
      if (need.date && meta.date && (!ev.date || meta.date.score > ev.date.score)) ev.date = { ...meta.date, stage };
      if (!ev.websiteTitle && meta.websiteTitle) ev.websiteTitle = { value: meta.websiteTitle, stage };
      if (!ev.language && meta.language) ev.language = { value: meta.language, stage };
      if (meta.authorReason) ev.reasons.push(`${stage}: ${meta.authorReason}`);
      if (meta.dateReason) ev.reasons.push(`${stage}: ${meta.dateReason}`);
      if (meta.reviewers && meta.reviewers.length) ev.notes.push(`${stage}: reviewer/editor not used as author: ${meta.reviewers.join(', ')}`);
    };
    let wellSupported = () => (!need.author || (ev.author && ev.author.score >= 60)) && (!need.date || (ev.date && ev.date.score >= 60));
    let opt = { url, itemTitle: title, corporateFallback: this.pref('corporateFallback') };

    // A1. Saved snapshot(s) and attached PDFs
    for (let att of Zotero.Items.get(item.getAttachments())) {
      try {
        let path = await att.getFilePathAsync();
        if (!path) continue;
        if (att.attachmentContentType === 'text/html' || att.isSnapshotAttachment?.()) {
          let html = await Zotero.File.getContentsAsync(path, att.attachmentCharset || 'utf-8');
          take(BylineExtract.extractWebMetadata(this.parse(html), opt), 'saved snapshot');
        }
        else if (att.isPDFAttachment() && this.pref('readPDFs')) {
          let a = await this.analyzePdfAttachment(att);
          if (a.analysis) take(this.pdfAsMeta(a.analysis), 'attached PDF');
        }
      } catch (e) { Zotero.logError(e); }
    }
    // A2. The public page itself
    let pub = url && BylineExtract.isPublicUrl(url);
    if (!wellSupported() && pub && this.pref('useLive')) {
      try {
        let res = await this.fetch(url);
        if (this.samePage(url, res.finalUrl)) take(BylineExtract.extractWebMetadata(this.parse(res.text), opt), 'live page');
        else ev.notes.push(`Live URL now redirects to ${res.finalUrl}; treated as a different page`);
      }
      catch (e) { this.noteNetError(ev, 'live page', e); }
    }
    else if (!wellSupported() && url && !pub) ev.notes.push('URL is private, signed or behind a login; no external lookups made');
    // B. Publish Date Finder: no documented API, so its methods (meta tags, JSON-LD, <time>, text patterns) run locally above.
    // C. Wayback Machine for the exact URL
    if (!wellSupported() && pub && this.pref('useWayback')) {
      let wb = await BylineWayback.lookup(url, {
        fetchText: u => this.fetchText(u, 30000), parse: h => this.parse(h), itemTitle: title,
        need: { author: need.author && !(ev.author && ev.author.score >= 60), date: need.date && !(ev.date && ev.date.score >= 60) },
        corporateFallback: this.pref('corporateFallback')
      });
      if (wb.author && (!ev.author || wb.author.score > ev.author.score)) ev.author = { ...wb.author, stage: 'Wayback Machine' };
      if (wb.date && (!ev.date || wb.date.score > ev.date.score)) ev.date = { ...wb.date, stage: 'Wayback Machine' };
      if (wb.knownExistedBy) ev.knownExistedBy = wb.knownExistedBy.value;
      ev.notes.push(...wb.notes);
      if (wb.error) ev.offline = true; // archive unreachable or down: try again later, never block the save
    }
    if (ev.date && ev.date.score < 55) ev.date = null;

    let changes = await this.writeFields(item.id, ev, need);
    let after = await Zotero.Items.getAsync(item.id);
    let still = this.needs(after);
    let prev = this.rec(item) || {};
    let attempts = (prev.attempts || 0) + 1;
    let status = !still.any ? 'done' : (ev.offline && attempts < 8) ? 'retry' : attempts >= 3 ? 'gave-up' : 'partial';
    this.setRec(item, {
      status, attempts,
      nextTry: status === 'retry' ? new Date(Date.now() + 15 * 60000).toISOString() : null,
      changes: [...(prev.changes || []), ...changes],
      reasons: still.any ? [...new Set(ev.reasons)].slice(0, 8) : [],
      notes: [...new Set(ev.notes)].slice(0, 8),
      knownExistedBy: ev.knownExistedBy || prev.knownExistedBy || null
    });
    this.log(`item ${item.key}: ${status}, ${changes.length} field(s) written`);
  },

  pdfAsMeta(a) {
    return {
      author: a.creators.length ? { creators: a.creators, source: a.authorSource.source, evidence: a.authorSource.evidence, score: /issuing organisation/.test(a.authorSource.source) ? 45 : 85 } : null,
      date: a.fields.date ? { value: a.fields.date, source: a.prov.date.source, evidence: a.prov.date.evidence, score: 80 } : null,
      authorReason: a.creators.length ? null : a.reasons.find(r => /author/i.test(r)),
      dateReason: a.fields.date ? null : a.reasons.find(r => /date/i.test(r))
    };
  },

  /** Write only fields that are still empty right now, in one transaction. */
  async writeFields(itemID, ev, need) {
    let changes = [];
    this.writing.add(itemID);
    try {
      await Zotero.DB.executeTransaction(async () => {
        let item = await Zotero.Items.getAsync(itemID);
        let at = new Date().toISOString();
        let valid = f => Zotero.ItemFields.isValidForType(Zotero.ItemFields.getID(f), item.itemTypeID);
        if (need.author && ev.author && item.numCreators() === 0) {
          item.setCreators(ev.author.creators);
          changes.push({ field: 'creators', value: ev.author.creators, source: `${ev.author.stage}: ${ev.author.source}`, evidence: ev.author.evidence, capture: ev.author.capture, at });
        }
        let setIfEmpty = (f, v, src) => {
          if (!v || !valid(f) || item.getField(f)) return;
          item.setField(f, v);
          changes.push({ field: f, value: v, source: src.source, evidence: src.evidence, capture: src.capture, at });
        };
        if (need.date && ev.date) setIfEmpty('date', ev.date.value, { source: `${ev.date.stage}: ${ev.date.source}`, evidence: ev.date.evidence, capture: ev.date.capture });
        if (ev.websiteTitle && this.pref('fillSiteName')) setIfEmpty('websiteTitle', ev.websiteTitle.value, { source: `${ev.websiteTitle.stage}: site name` });
        if (ev.language) setIfEmpty('language', ev.language.value, { source: `${ev.language.stage}: page language` });
        if (changes.length) await item.save();
      });
    } finally { setTimeout(() => this.writing.delete(itemID), 2000); }
    return changes;
  },

  // ---------------- standalone PDFs ----------------

  async processStandalonePdf(att, opts = {}) {
    if (!this.pref('readPDFs')) return;
    let path = await att.getFilePathAsync();
    if (!path) {
      // Synced from another device but file not downloaded yet
      this.setRec(att, { status: 'waiting-file', note: 'PDF file not downloaded yet; will run when it is available' });
      try { if (Zotero.Sync.Storage.Local.getEnabledForLibrary(att.libraryID)) await Zotero.Sync.Runner.downloadFile(att); }
      catch (e) { this.log(`download failed: ${e}`); }
      if (await att.getFilePathAsync()) this.enqueue(att.id, 1000, opts);
      return;
    }
    await this.waitForNativeRecognition(att);
    att = await Zotero.Items.getAsync(att.id);
    if (att.parentItemID) {
      this.setRec(att, { status: 'done', note: 'Zotero created the parent; enriching its empty fields' });
      return this.processItem(await Zotero.Items.getAsync(att.parentItemID), opts);
    }
    let { analysis, error } = await this.analyzePdfAttachment(att);
    if (error) { this.setRec(att, { status: 'gave-up', reasons: [error] }); return; }

    let data = { itemType: analysis.itemType, fields: { ...analysis.fields }, creators: analysis.creators, prov: { ...analysis.prov } };
    if (analysis.creators.length) data.prov.creators = analysis.authorSource;
    let notes = [...analysis.notes];
    if (analysis.doi && this.pref('useLive')) {
      try {
        let work = JSON.parse(await this.fetchText(`https://api.crossref.org/works/${encodeURIComponent(analysis.doi.value)}`)).message;
        let v = BylinePDF.verifyCrossref(work, analysis, BylineExtract.titleSimilarity);
        if (v.ok) {
          data.itemType = v.itemType;
          data.fields.DOI = analysis.doi.value; data.prov.DOI = { source: `DOI on ${analysis.doi.source}, verified against document title via Crossref` };
          for (let [k, val] of Object.entries(v.fields)) if (val && !data.fields[k]) { data.fields[k] = val; data.prov[k] = { source: 'Crossref record for verified DOI' }; }
          if (!data.creators.length || /issuing organisation/.test((data.prov.creators || {}).source || '')) { data.creators = v.creators; data.prov.creators = { source: 'Crossref record for verified DOI' }; }
        } else notes.push(v.reason);
      } catch (e) { notes.push(`DOI ${analysis.doi.value} could not be checked (${e.message || e})`); }
    }
    if (!data.fields.title || !(data.creators.length || data.fields.date)) {
      this.setRec(att, { status: 'gave-up', reasons: ['Not enough reliable information in the PDF to create a parent item', ...analysis.reasons], notes });
      return;
    }
    let parentKey = await this.createParent(att.id, data);
    if (!parentKey) return;
    let parent = Zotero.Items.getByLibraryAndKey(att.libraryID, parentKey);
    let at = new Date().toISOString();
    let changes = [{ field: 'parentItem', value: parentKey, attachmentKey: att.key, collections: data.collections, source: 'created from PDF contents', at }];
    for (let [k, v] of Object.entries(data.written || {})) changes.push({ field: k, value: v, source: (data.prov[k] || {}).source, evidence: (data.prov[k] || {}).evidence, at });
    this.setRec(parent, { status: this.needs(parent).any ? 'partial' : 'done', changes, reasons: analysis.reasons, notes, createdFrom: att.key });
    this.setRec(att, { status: 'done', note: `Parent item ${parentKey} created` });
  },

  async waitForNativeRecognition(att) {
    if (!Zotero.Prefs.get('autoRecognizeFiles') || !Zotero.RecognizeDocument.canRecognize(att)) return;
    let q = Zotero.ProgressQueues.get('recognize');
    for (let i = 0; i < 40; i++) {
      let a = Zotero.Items.get(att.id);
      if (!a || a.parentItemID) return;
      let row = q && q.getRows().find(r => r.id === att.id);
      if (i >= 3 && (!row || row.status >= Zotero.ProgressQueue.ROW_FAILED)) return;
      await Zotero.Promise.delay(3000);
    }
  },

  async createParent(attID, data) {
    let key = null;
    this.writing.add(attID);
    try {
      await Zotero.DB.executeTransaction(async () => {
        let att = await Zotero.Items.getAsync(attID);
        if (att.parentItemID) return; // someone else got there first: never a second parent
        let parent = new Zotero.Item(data.itemType);
        parent.libraryID = att.libraryID;
        data.written = {};
        for (let [f, v] of Object.entries(data.fields)) {
          let fid = Zotero.ItemFields.getID(f);
          let mapped = fid && Zotero.ItemFields.getFieldIDFromTypeAndBase(parent.itemTypeID, fid) || fid;
          if (!v || !mapped || !Zotero.ItemFields.isValidForType(mapped, parent.itemTypeID)) continue;
          parent.setField(mapped, String(v));
          data.written[f] = String(v);
        }
        if (data.creators.length) { parent.setCreators(data.creators); data.written.creators = data.creators; }
        data.collections = att.getCollections();
        for (let c of data.collections) parent.addToCollection(c);
        await parent.save();
        att.parentID = parent.id;
        await att.save();
        key = parent.key;
      });
    } finally { setTimeout(() => this.writing.delete(attID), 2000); }
    return key;
  },

  async analyzePdfAttachment(att) {
    let path = await att.getFilePathAsync();
    if (!path) return { error: 'PDF file is not available locally' };
    let data;
    try { data = await Zotero.PDFWorker.getRecognizerData(att.id, false); }
    catch (e) {
      let msg = String(e && (e.message || e.name) || e);
      return { error: /password|encrypt/i.test(msg) ? 'PDF is encrypted / password-protected' : `PDF could not be read (${msg.slice(0, 120)})` };
    }
    let pages = BylinePDF.pagesFromRecognizer(data);
    let xmp = await this.readXmp(path);
    let ocrNote = null, usedOcr = false;
    if (!pages.some(p => p.some(l => /\p{L}{3}/u.test(l.text))) && this.pref('ocr')) {
      let o = await BylineOCR.run(path);
      if (o.pages) { pages = o.pages; usedOcr = true; } else ocrNote = o.error;
    }
    let analysis = BylinePDF.analyzePdf({ pages, info: data.metadata || {}, xmp, fileName: PathUtils.filename(path), corporateFallback: this.pref('corporateFallback'), ocr: usedOcr });
    if (usedOcr) analysis.notes.push('Text read with local OCR (no text layer in the PDF)');
    if (ocrNote) analysis.reasons.push(ocrNote);
    return { analysis };
  },

  async readXmp(path) {
    try {
      let bytes = await IOUtils.read(path, { maxBytes: 60 * 1024 * 1024 });
      let s = new TextDecoder('latin1').decode(bytes);
      let start = s.lastIndexOf('<x:xmpmeta');
      if (start < 0) return '';
      let end = s.indexOf('</x:xmpmeta>', start);
      if (end < 0) return '';
      return new TextDecoder('utf-8').decode(bytes.subarray(start, end + 12));
    } catch (e) { return ''; }
  },

  // ---------------- network / parsing ----------------

  async fetch(url, timeout = 20000) {
    let xhr = await Zotero.HTTP.request('GET', url, {
      responseType: 'text', timeout, successCodes: [200],
      headers: { 'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8' }
    });
    return { text: xhr.response, finalUrl: xhr.responseURL || url };
  },

  async fetchText(url, timeout) { return (await this.fetch(url, timeout)).text; },

  /** Same document after http->https, www, trailing-slash or case redirects. */
  samePage(a, b) {
    let n = u => { try { let x = new URL(u); return (x.host.replace(/^www\./, '') + x.pathname.replace(/\/+$/, '').replace(/\/(index|default)\.\w+$/i, '')).toLowerCase(); } catch (e) { return u; } };
    return n(a) === n(b);
  },

  parse(html) {
    let P = globalThis.DOMParser || (Zotero.getMainWindow() || {}).DOMParser;
    let parser = P ? new P() : Cc['@mozilla.org/xmlextras/domparser;1'].createInstance(Ci.nsIDOMParser);
    return parser.parseFromString(html || '', 'text/html');
  },

  noteNetError(ev, stage, e) {
    let offline = Services.io.offline || e instanceof Zotero.HTTP.BrowserOfflineException || (e && e.status === 0);
    if (offline) ev.offline = true;
    ev.notes.push(`${stage} not reachable (${offline ? 'offline' : (e && e.status) || e})`);
  },

  // ---------------- undo / manual run ----------------

  async undo(item) {
    let r = this.rec(item);
    if (!r || !r.changes || !r.changes.length) return 0;
    let reverted = 0, kept = [];
    await Zotero.DB.executeTransaction(async () => {
      let it = await Zotero.Items.getAsync(item.id);
      for (let c of r.changes) {
        if (c.field === 'parentItem') continue;
        if (c.field === 'creators') {
          if (this.sameCreators(it.getCreatorsJSON(), c.value)) { it.setCreators([]); reverted++; }
          else kept.push(c);
        }
        else if (Zotero.ItemFields.isValidForType(Zotero.ItemFields.getID(c.field), it.itemTypeID) && it.getField(c.field) === c.value) { it.setField(c.field, ''); reverted++; }
        else kept.push(c);
      }
      if (reverted) await it.save();
    });
    let parentChange = r.changes.find(c => c.field === 'parentItem');
    if (parentChange) {
      let it = await Zotero.Items.getAsync(item.id);
      let att = Zotero.Items.getByLibraryAndKey(item.libraryID, parentChange.attachmentKey);
      if (att && att.parentItemID === it.id && it.numChildren() === 1) {
        await Zotero.DB.executeTransaction(async () => {
          att.parentItemID = null;
          att.setCollections(parentChange.collections || []);
          await att.save();
          it.deleted = true; // to the trash, not erased
          await it.save();
        });
        this.setRec(att, { status: 'undone', note: 'Parent item removed by undo' });
        reverted++;
      } else kept.push(parentChange);
    }
    this.setRec(item, { status: 'undone', changes: kept, undoneAt: new Date().toISOString(),
      notes: [...(r.notes || []), kept.length ? `${kept.length} change(s) kept because they were edited since` : 'All changes undone'] });
    return reverted;
  },

  sameCreators(a, b) {
    let n = c => (c.name || `${c.firstName}|${c.lastName}`).toLowerCase();
    return a.length === b.length && a.every((c, i) => n(c) === n(b[i]));
  },

  async runOnSelected() {
    let items = Zotero.getActiveZoteroPane().getSelectedItems();
    for (let it of items) {
      if (it.isRegularItem() || (it.isPDFAttachment() && it.isTopLevelItem())) this.enqueue(it.id, 0, { manual: true });
    }
  },

  async undoSelected() {
    let n = 0;
    for (let it of Zotero.getActiveZoteroPane().getSelectedItems()) n += await this.undo(it);
    Zotero.getMainWindow().alert(`Byline Finder: ${n} change(s) undone.`);
  },

  openPublishDateFinder() {
    let it = Zotero.getActiveZoteroPane().getSelectedItems()[0];
    let url = it && it.getField('url');
    if (url) Zotero.Utilities.Internal.copyTextToClipboard(url);
    Zotero.launchURL('https://www.publishdatefinder.com/');
  },

  // ---------------- UI ----------------

  registerUI() {
    let icon = this.rootURI + 'content/icon.svg';
    this.keys.section = Zotero.ItemPaneManager.registerSection({
      paneID: 'byline-finder', pluginID: this.id,
      header: { l10nID: 'bylinefinder-section-header', icon },
      sidenav: { l10nID: 'bylinefinder-section-sidenav', icon },
      onItemChange: ({ item, setEnabled }) => setEnabled(!!item && !!this.rec(item)),
      onRender: ({ body, item, setSectionSummary }) => this.renderPane(body, item, setSectionSummary)
    });
    if (Zotero.MenuManager) {
      this.keys.menu = Zotero.MenuManager.registerMenu({
        menuID: 'byline-finder-item', pluginID: this.id, target: 'main/library/item',
        menus: [{
          menuType: 'submenu', l10nID: 'bylinefinder-menu', menus: [
            { menuType: 'menuitem', l10nID: 'bylinefinder-menu-run', onCommand: () => this.runOnSelected() },
            { menuType: 'menuitem', l10nID: 'bylinefinder-menu-undo', onCommand: () => this.undoSelected() },
            { menuType: 'menuitem', l10nID: 'bylinefinder-menu-pdf', onCommand: () => this.openPublishDateFinder() }
          ]
        }]
      });
    }
  },

  refreshPane() {
    try {
      let pane = Zotero.getMainWindow()?.ZoteroPane;
      let sel = pane && pane.getSelectedItems();
      if (sel && sel.length === 1) pane.itemPane?.render?.();
    } catch (e) { /* window closed */ }
  },

  fieldLabel(f) {
    try { return Zotero.ItemFields.getLocalizedString(f) || f; } catch (e) { return f; }
  },

  renderPane(body, item, setSummary) {
    let doc = body.ownerDocument;
    let el = (tag, text, cls) => {
      let e = doc.createElementNS('http://www.w3.org/1999/xhtml', tag);
      if (text) e.textContent = text;
      if (cls) e.className = cls;
      return e;
    };
    body.replaceChildren();
    let r = this.rec(item);
    if (!r) return;
    let label = { done: 'Complete', partial: 'Partly found', retry: 'Waiting for connection', 'gave-up': 'Nothing more found', undone: 'Undone', 'waiting-file': 'Waiting for PDF download', pending: 'Pending' }[r.status] || r.status;
    setSummary(label);
    let box = el('div'); box.style.cssText = 'display:flex;flex-direction:column;gap:6px;font-size:0.95em;padding:2px 0;';
    box.append(el('div', `Status: ${label}${r.updated ? ' · ' + new Date(r.updated).toLocaleString() : ''}`));
    for (let c of r.changes || []) {
      let v = c.field === 'creators' ? c.value.map(x => x.name || `${x.lastName}, ${x.firstName}`).join('; ') : c.field === 'parentItem' ? 'created from this PDF (one parent only)' : c.value;
      let row = el('div'); row.style.cssText = 'border-left:3px solid #4a90d9;padding-left:6px;';
      row.append(el('b', `${c.field === 'creators' ? 'Author' : c.field === 'parentItem' ? 'Parent item' : this.fieldLabel(c.field)}: `), doc.createTextNode(String(v)));
      row.append(el('div', `Source: ${c.source || 'unknown'}`));
      if (c.evidence) { let q = el('div', `“${c.evidence}”`); q.style.opacity = '0.75'; row.append(q); }
      if (c.capture) { let a = el('a', 'Archived copy'); a.href = '#'; a.addEventListener('click', ev => { ev.preventDefault(); Zotero.launchURL(c.capture); }); row.append(a); }
      box.append(row);
    }
    if (r.knownExistedBy) box.append(el('div', `Page known to exist by ${r.knownExistedBy} (earliest matching Wayback capture; not used as publication date).`));
    for (let s of [...(r.reasons || []), ...(r.notes || [])]) { let d = el('div', `• ${s}`); d.style.opacity = '0.8'; box.append(d); }
    if (r.note) box.append(el('div', r.note));
    let buttons = el('div'); buttons.style.cssText = 'display:flex;gap:6px;margin-top:4px;';
    let b1 = el('button', 'Undo changes'); b1.disabled = !(r.changes || []).length;
    b1.addEventListener('click', async () => { await this.undo(item); });
    let b2 = el('button', 'Run again');
    b2.addEventListener('click', () => this.enqueue(item.id, 0, { manual: true }));
    buttons.append(b1, b2);
    box.append(buttons);
    body.append(box);
  }
};
