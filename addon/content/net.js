/* Byline Finder: the only place that contacts the network.
 * No cookies or sign-ins are sent, every redirect is checked before it is followed, and each host is asked at a gentle pace. */
var BylineNet = {
  MAX_HOPS: 6,
  // Crossref answers anonymous searches about once a second
  GAP_MS: { 'web.archive.org': 700, 'api.crossref.org': 1100 },
  BUSY_WAIT_MS: 3000,
  DEFAULT_GAP_MS: 400,
  gates: new Map(),

  /** Requests to one host start one after another with a pause; different hosts do not wait for each other. */
  async turn(host) {
    let gap = this.GAP_MS[host] || this.DEFAULT_GAP_MS, before = this.gates.get(host) || Promise.resolve();
    let mine = before.then(() => Zotero.Promise.delay(gap));
    this.gates.set(host, mine);
    await before;
    if (this.gates.size > 200) this.gates.delete(this.gates.keys().next().value);
  },

  /** One request without following redirects. Any status is returned; only connection problems throw. */
  async once(url, { timeout = 20000, accept = 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.5' } = {}) {
    if (Services.io.offline) throw Object.assign(new Error('no connection'), { offline: true });
    try {
      return await Zotero.HTTP.request('GET', url, {
        responseType: 'arraybuffer', timeout, successCodes: false, followRedirects: false, errorDelayMax: 0, noRetryOnThrottle: true, anon: true,
        headers: { Accept: accept },
        // Older Zotero versions do not know "anon": the channel flag has the same effect
        requestObserver: xhr => { try { xhr.channel.loadFlags |= Ci.nsIRequest.LOAD_ANONYMOUS; } catch (e) { Zotero.logError(e); } }
      });
    } catch (e) {
      let timeoutHit = e instanceof Zotero.HTTP.TimeoutException, offline = e instanceof Zotero.HTTP.BrowserOfflineException;
      throw Object.assign(new Error(offline ? 'no connection' : timeoutHit ? 'the server did not answer in time' : 'connection failed'), { offline, retry: true, cause: e });
    }
  },

  /** @returns {Promise<{status:number, contentType:string, finalUrl:string, text:string}>} */
  async get(url, opts = {}) {
    let at = url;
    for (let hop = 0; hop < this.MAX_HOPS; hop++) {
      let refused = BylineAcquire.refuseReason(at);
      if (refused) throw new Error(`redirected to an address that is not used (${refused})`);
      await this.turn(new URL(at).host);
      let xhr = await this.once(at, opts);
      if (xhr.status >= 300 && xhr.status < 400) {
        let to = xhr.getResponseHeader('Location');
        if (!to) throw new Error(`redirect without a target (HTTP ${xhr.status})`);
        at = new URL(to, at).href;
        continue;
      }
      // Status 0: the connection was closed before an answer
      if (!xhr.status) throw Object.assign(new Error('connection failed'), { retry: true });
      let contentType = xhr.getResponseHeader('Content-Type') || '';
      return { status: xhr.status, contentType, finalUrl: at, text: xhr.response ? BylineAcquire.decode(new Uint8Array(xhr.response), contentType) : '' };
    }
    throw new Error('too many redirects');
  },

  async getText(url, opts) {
    let r = await this.get(url, { timeout: 30000, ...opts }), ok = r.status >= 200 && r.status < 300;
    if (!ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status, retry: r.status === 429 || r.status >= 500 });
    return r.text;
  },

  /** Registry answer; a "too many requests" is tried once more after a pause. */
  async getJSON(url) {
    let ask = () => this.getText(url, { accept: 'application/json' });
    try { return JSON.parse(await ask()); }
    catch (e) {
      if (e.status !== 429) throw e;
      await Zotero.Promise.delay(this.BUSY_WAIT_MS);
      return JSON.parse(await ask());
    }
  },

  parser() {
    let P = globalThis.DOMParser || (Zotero.getMainWindow() || {}).DOMParser;
    return P ? new P() : Cc['@mozilla.org/xmlextras/domparser;1'].createInstance(Ci.nsIDOMParser);
  },
  /** Parsed documents are inert: scripts do not run and nothing is loaded. */
  parse(html) { return BylineNet.parser().parseFromString(html || '', 'text/html'); },
  parseXML(xml) {
    let d = BylineNet.parser().parseFromString(xml || '', 'text/xml');
    return d.querySelector('parsererror') ? null : d;
  },

  io() {
    return { get: u => this.get(u), getText: u => this.getText(u), getJSON: u => this.getJSON(u), fetchJSON: u => this.getJSON(u), parse: this.parse, parseXML: this.parseXML };
  }
};
