/* Byline Finder: Zotero integration. Watches new items, gathers evidence, writes empty fields,
 * records provenance, and offers undo. Reading and deciding happen in gather.js; network in net.js; UI in pane.js. */
var { setTimeout, clearTimeout, setInterval, clearInterval } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
var BylineEngine = {
  PREF: 'extensions.bylinefinder.',
  ACTIVE_WINDOW_DAYS: 14,      // only auto-process items added recently (not whole-library syncs)
  MAX_AUTO_BATCH: 50,          // larger "add" batches are imports; run manually instead
  SETTLE_MS: 8000,             // wait for the Connector's snapshot / PDF to arrive
  SWEEP_MS: 30 * 60 * 1000,
  PARALLEL: 4,                 // items worked on at the same time
  MAX_REPORTS: 200,
  // evidence field -> Zotero (base) field
  FIELD: { title: 'title', date: 'date', publisher: 'publisher', container: 'publicationTitle', doi: 'DOI', isbn: 'ISBN', language: 'language', volume: 'volume', issue: 'issue', pages: 'pages', ISSN: 'ISSN' },
  SITE_TYPES: ['webpage', 'blogPost', 'forumPost', 'newspaperArticle', 'magazineArticle'],

  store: { version: 1, items: {} },
  queue: [],
  queued: new Set(),
  active: new Set(),
  diag: {},
  writing: new Set(),
  timers: new Set(),
  keys: {},

  log(msg) { Zotero.debug(`[Byline Finder] ${msg}`); },
  pref(k) { return Zotero.Prefs.get(this.PREF + k, true); },

  // ---------------- lifecycle ----------------

  async startup({ id, version, rootURI }) {
    this.id = id; this.version = version; this.rootURI = rootURI;
    this.storePath = PathUtils.join(Zotero.DataDirectory.dir, 'byline-finder', 'state.json');
    this.diagPath = PathUtils.join(Zotero.DataDirectory.dir, 'byline-finder', 'reports.json');
    BylineAcquire.ignoredSites = () => this.pref('ignoredSites');
    await this.loadStore();

    this.keys.observer = Zotero.Notifier.registerObserver(this, ['item', 'sync'], 'bylineFinder', 90);
    this.onlineObserver = { observe: (s, t, data) => { if (data === 'online') this.later(() => this.sweep('back online'), 5000); } };
    Services.obs.addObserver(this.onlineObserver, 'network:offline-status-changed');

    this.registerUI();
    this.net = BylineNet;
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
    this.queue = []; this.queued.clear(); this.stopped = true;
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
    try { if (await IOUtils.exists(this.diagPath)) this.diag = await IOUtils.readJSON(this.diagPath); }
    catch (e) { Zotero.logError(e); }
  },

  saveStore() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(async () => {
      try {
        await IOUtils.makeDirectory(PathUtils.parent(this.storePath), { ignoreExisting: true });
        await IOUtils.writeJSON(this.storePath, this.store, { tmpPath: this.storePath + '.tmp' });
        await IOUtils.writeJSON(this.diagPath, this.diag, { tmpPath: this.diagPath + '.tmp' });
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

  /** Keep the latest reports only. */
  setDiag(item, report) {
    let k = this.recKey(item), rest = Object.entries(this.diag).filter(([x]) => x !== k).slice(-(this.MAX_REPORTS - 1));
    this.diag = Object.fromEntries([...rest, [k, report]]);
    this.saveStore();
  },

  // ---------------- notifications ----------------

  async notify(event, type, ids, extraData) {
    try {
      if (type === 'sync' && event === 'finish') { this.later(() => this.sweep('sync finished'), 3000); return; }
      if (type === 'item' && event === 'delete') { this.forget(ids, extraData); return; }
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

  /** An item erased for good leaves no record or report behind. */
  forget(ids, extraData = {}) {
    let gone = new Set(ids.map(id => extraData[id]).filter(x => x && x.key).map(x => `${x.libraryID}/${x.key}`));
    let keep = o => Object.fromEntries(Object.entries(o).filter(([k]) => !gone.has(k)));
    if (![...gone].some(k => this.store.items[k] || this.diag[k])) return;
    this.store = { ...this.store, items: keep(this.store.items) };
    this.diag = keep(this.diag);
    this.saveStore();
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
      if (r && r.nextTry && Date.parse(r.nextTry) > Date.now()) continue;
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

  /** Several items at once, but never the same item twice at the same time. */
  pump() {
    while (this.active.size < this.PARALLEL) {
      let i = this.queue.findIndex(q => !this.active.has(q.id));
      if (i < 0) return;
      let [{ id, opts }] = this.queue.splice(i, 1);
      this.queued.delete(id);
      this.active.add(id);
      this.refreshPane();
      this.processID(id, opts).catch(e => Zotero.logError(e)).finally(() => { this.active.delete(id); this.refreshPane(); this.pump(); });
    }
  },

  async processID(id, opts) {
    let item = await Zotero.Items.getAsync(id);
    if (this.stopped || !item || item.deleted || !Zotero.Libraries.get(item.libraryID).editable) return;
    let r = this.rec(item);
    if (!opts.manual && r && ['done', 'undone', 'gave-up'].includes(r.status)) return;
    if (item.isRegularItem()) return this.processItem(item, opts);
    if (item.isPDFAttachment()) {
      if (item.parentItemID) return this.processItem(await Zotero.Items.getAsync(item.parentItemID), opts);
      return this.processStandalonePdf(item, opts);
    }
  },

  /** Zotero field that holds a kind of evidence for this item type, or null. */
  fieldFor(item, f) {
    let type = Zotero.ItemTypes.getName(item.itemTypeID), site = this.SITE_TYPES.includes(type);
    // For web sources the publisher is nearly always the site itself, which citations would then name twice
    if (f === 'websiteTitle' ? !site : (f === 'container' || f === 'publisher') && site) return null;
    let id = Zotero.ItemFields.getID(f === 'websiteTitle' ? 'publicationTitle' : this.FIELD[f]);
    let own = id && (Zotero.ItemFields.getFieldIDFromTypeAndBase(item.itemTypeID, id) || id);
    return own && Zotero.ItemFields.isValidForType(own, item.itemTypeID) ? Zotero.ItemFields.getName(own) : null;
  },

  needs(item) {
    let empty = f => { let own = this.fieldFor(item, f); return !!own && !item.getField(own); };
    let n = { author: item.numCreators() === 0 };
    for (let f of ['date', 'websiteTitle', 'title', 'publisher', 'container', 'doi', 'isbn', 'language']) n[f] = empty(f);
    n.any = n.author || n.date;
    return n;
  },

  // ---------------- regular items (webpages, reports with attachments, ...) ----------------

  /** Saved snapshots and the first attached PDF that is the same work. */
  async localEvidence(item) {
    let snapshots = [], pdf = null, notes = [], title = item.getField('title');
    for (let att of Zotero.Items.get(item.getAttachments())) {
      try {
        let path = await att.getFilePathAsync();
        if (!path) continue;
        if (att.attachmentContentType === 'text/html') snapshots.push(BylineAcquire.decode(await IOUtils.read(path), att.attachmentCharset ? `text/html; charset=${att.attachmentCharset}` : ''));
        else if (!pdf && att.isPDFAttachment() && this.pref('readPDFs')) {
          let { analysis } = await BylinePdfRead.analyze(att);
          if (!analysis || !analysis.hasText) continue;
          let id = await BylinePdfRead.identify(analysis);
          if (BylinePdfRead.sameWork(title, analysis, id.record)) pdf = { meta: BylinePdfRead.asMeta(analysis), record: id.record && { ...id.record, why: id.why, how: id.how }, retry: id.retry };
          else notes.push(`Attached PDF "${att.attachmentFilename}" has a different title; not used`);
        }
      } catch (e) { Zotero.logError(e); notes.push(`An attachment could not be read (${e.message || e})`); }
    }
    return { snapshots, pdf, notes };
  },

  async processItem(item, opts = {}) {
    let need = this.needs(item), t0 = Date.now();
    if (!opts.deep && !need.any && !need.websiteTitle) { this.setRec(item, { status: 'done', note: 'Author and date already present' }); return; }
    let url = item.getField('url'), local = await this.localEvidence(item);
    // Deep recovery looks at everything, also to compare with what the item already says
    let want = opts.deep ? { ...need, author: true, date: true, websiteTitle: !!this.fieldFor(item, 'websiteTitle') } : need;
    let g = await BylineGather.gather({ url, title: item.getField('title'), need: want, snapshots: local.snapshots, pdf: local.pdf, deep: !!opts.deep,
      corporateFallback: this.pref('corporateFallback'), useLive: this.pref('useLive'), useWayback: this.pref('useWayback') }, BylineNet.io());

    let changes = await this.writeFields(item.id, g, need), after = await Zotero.Items.getAsync(item.id);
    if (!after || after.deleted) return;
    let still = this.needs(after), prev = this.rec(item) || {}, attempts = opts.manual ? 1 : (prev.attempts || 0) + 1, again = g.retry || (local.pdf && local.pdf.retry);
    let status = !still.any ? 'done' : again && attempts < 8 ? 'retry' : attempts >= 3 ? 'gave-up' : 'partial';
    let wait = status === 'retry' ? Math.min(15 * 2 ** (attempts - 1), 720) : status === 'partial' ? 1440 : 0; // minutes
    this.setRec(item, {
      status, attempts, note: null, nextTry: wait ? new Date(Date.now() + wait * 60000).toISOString() : null,
      changes: [...(prev.changes || []), ...changes], found: this.summary(g.record) || prev.found || null,
      differs: opts.deep ? this.differences(after, g, changes) : [], reasons: still.any ? [...new Set(g.reasons)].slice(0, 8) : [],
      notes: [...new Set([...local.notes, ...g.notes, ...this.typeHint(after, g)])].slice(0, 8), knownExistedBy: g.private ? null : g.knownExistedBy || prev.knownExistedBy || null
    });
    this.setDiag(item, BylineDiagnostics.build(g, { url, itemType: Zotero.ItemTypes.getName(after.itemTypeID), need: want, written: changes, version: this.version, ms: Date.now() - t0 }));
    this.log(`item ${item.key}: ${status}, ${changes.length} field(s) written in ${Date.now() - t0} ms`);
  },

  /** What a public record says, for the item pane. */
  summary(rec) {
    if (!rec) return null;
    let names = rec.creators.map(c => c.name || `${c.firstName} ${c.lastName}`.trim());
    return { title: rec.title, by: names.slice(0, 6).join(', ') + (names.length > 6 ? ` and ${names.length - 6} more` : ''), date: rec.date, container: rec.container, publisher: rec.publisher, url: rec.url, registry: rec.registry, how: rec.how, why: rec.why };
  },

  /** Found values that differ from what the item says. They are shown, never written. */
  differences(item, g, changes) {
    let out = [], written = new Set(changes.map(c => c.field)), { date, author } = g.fields, have = item.getField('date'), own = have && BylineDates.parseDate(Zotero.Date.strToISO(have) || have);
    if (date && own && !written.has(this.fieldFor(item, 'date')) && !BylineDates.consistent(own, BylineDates.parseDate(date.value))) out.push(`Date differs: item says ${have}, ${date.stage} says ${date.value} (${date.source}). Not changed.`);
    let last = c => (c.lastName || c.name || '').toLowerCase(), mine = item.getCreatorsJSON().map(last);
    if (author && mine.length && !written.has('creators') && !author.creators.some(c => mine.includes(last(c)))) out.push(`Author differs: ${author.stage} says ${author.creators.map(c => c.name || `${c.firstName} ${c.lastName}`).join(', ')} (${author.source}). Not changed.`);
    return out;
  },

  typeHint(item, g) {
    let better = { NewsArticle: 'newspaperArticle', BlogPosting: 'blogPost', ScholarlyArticle: 'journalArticle', Report: 'report', Thesis: 'thesis', Book: 'book' }[g.classification && g.classification.type];
    if (!better || g.classification.confidence < 75 || Zotero.ItemTypes.getName(item.itemTypeID) !== 'webpage') return [];
    return [`This looks like: ${Zotero.ItemTypes.getLocalizedString(better)}. The item type was not changed.`];
  },

  /** Write only fields that are still empty right now, in one transaction. */
  async writeFields(itemID, g, need) {
    let changes = [], f = g.fields;
    this.writing.add(itemID);
    try {
      await Zotero.DB.executeTransaction(async () => {
        let item = await Zotero.Items.getAsync(itemID), at = new Date().toISOString();
        if (!item || item.deleted) return;
        let note = (field, value, v) => changes.push({ field, value, source: `${v.stage}: ${v.source}`, evidence: v.evidence, capture: v.capture, at });
        if (need.author && f.author && item.numCreators() === 0) { item.setCreators(f.author.creators); note('creators', f.author.creators, f.author); }
        for (let k of ['title', 'date', 'websiteTitle', 'publisher', 'container', 'doi', 'isbn', 'language']) {
          let v = f[k], own = v && need[k] && this.fieldFor(item, k);
          if (!own || item.getField(own) || (k === 'websiteTitle' && !this.pref('fillSiteName'))) continue;
          item.setField(own, v.value); note(own, item.getField(own), v);
        }
        if (g.record) for (let k of ['volume', 'issue', 'pages', 'ISSN']) {
          let own = g.record[k] && this.fieldFor(item, k);
          if (own && !item.getField(own)) { item.setField(own, String(g.record[k])); note(own, item.getField(own), { stage: 'publication registry', source: `${g.record.registry} record` }); }
        }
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
    let { analysis, error } = await BylinePdfRead.analyze(att);
    if (error) { this.setRec(att, { status: 'gave-up', reasons: [error] }); return; }
    let id = await BylinePdfRead.identify(analysis), data = this.parentData(analysis, id), found = id.record && this.summary({ ...id.record, why: id.why, how: id.how });
    let notes = [...analysis.notes, ...id.log.filter(l => /confidential/.test(l) || (!id.record && /HTTP (4(?!04)|5)\d|no connection|connection failed|did not answer/.test(l))), ...id.rejected.slice(0, 2).map(r => `${r.registry} record not used: ${r.reason}`)];
    let sure = !!id.record || (analysis.titleSure && (data.creators.length || data.fields.date));
    if (!data.fields.title || !sure) {
      let attempts = opts.manual ? 1 : ((this.rec(att) || {}).attempts || 0) + 1, again = id.retry && attempts < 8;
      this.setRec(att, { status: again ? 'retry' : 'gave-up', attempts, nextTry: again ? new Date(Date.now() + Math.min(15 * 2 ** (attempts - 1), 720) * 60000).toISOString() : null, found,
        reasons: ['Not enough reliable information to create a parent item', ...(data.fields.title ? [`Possible title: "${data.fields.title}"`] : []), ...analysis.reasons].slice(0, 8), notes: notes.slice(0, 8) });
      return;
    }
    let parentKey = await this.createParent(att.id, data);
    if (!parentKey) return;
    let parent = Zotero.Items.getByLibraryAndKey(att.libraryID, parentKey), at = new Date().toISOString();
    let changes = [{ field: 'parentItem', value: parentKey, attachmentKey: att.key, collections: data.collections, source: 'created from PDF contents', at }];
    for (let [k, v] of Object.entries(data.written || {})) changes.push({ field: k, value: v, source: (data.prov[k] || {}).source, evidence: (data.prov[k] || {}).evidence, at });
    this.setRec(parent, { status: this.needs(parent).any ? 'partial' : 'done', attempts: 1, nextTry: new Date(Date.now() + 864e5).toISOString(), changes, found, reasons: id.record ? [] : analysis.reasons, notes: notes.slice(0, 8), createdFrom: att.key });
    this.setRec(att, { status: 'done', note: `Parent item ${parentKey} created`, found });
  },

  /** Parent item contents: a verified public record first, then what the document itself says. */
  parentData(a, id) {
    let fields = { ...a.fields }, prov = { ...a.prov }, creators = a.creators, itemType = a.itemType, rec = id.record;
    if (a.creators.length) prov.creators = a.authorSource;
    if (!rec) return { itemType, fields, creators, prov };
    let source = `${rec.registry} record (${id.why.join('; ')})`;
    let own = { title: rec.title, date: rec.date, publicationTitle: rec.container, publisher: rec.publisher, volume: rec.volume, issue: rec.issue, pages: rec.pages, DOI: rec.doi, ISSN: rec.ISSN, ISBN: rec.ISBN, language: rec.language, url: rec.doi ? '' : rec.url };
    for (let [k, v] of Object.entries(own)) if (v) { fields = { ...fields, [k]: v }; prov = { ...prov, [k]: { source } }; }
    if (rec.creators.length) { creators = rec.creators; prov = { ...prov, creators: { source } }; }
    return { itemType: rec.itemType !== 'document' ? rec.itemType : itemType, fields, creators, prov };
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

  runOnSelected(items, opts = {}) {
    for (let it of items) {
      if (it.isRegularItem() || (it.isPDFAttachment() && it.isTopLevelItem())) this.enqueue(it.id, 0, { ...opts, manual: true });
    }
  },

  async undoSelected({ items, win }) {
    let n = 0;
    for (let it of items) n += await this.undo(it);
    win.alert(`Byline Finder: ${n} change(s) undone.`);
  }
};
Object.assign(BylineEngine, BylinePane);
