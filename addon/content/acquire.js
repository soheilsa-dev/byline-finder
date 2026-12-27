/* Byline Finder: which addresses may be contacted, and how an answer is checked and decoded.
 * Pure rules, tested in Node. The requests themselves are made by engine.js. */
var BylineAcquire = (function () {
  'use strict';

  const PRIVATE_NAME = /(^|\.)(localhost|local|internal|lan|home|corp|intranet|test|example|invalid|onion|arpa)$/;
  const LOGIN_HOST = /(^|\.)(ezproxy|proxy|idm\.oclc|openathens|shibboleth|login|sso|auth|accounts|myaccount|portal|intranet|vle|moodle|blackboard|canvas|sharepoint|webmail|mail)\./;
  const PERSONAL_STORAGE = /(^|\.)(docs|drive)\.google\.com$|(^|\.)(onedrive\.live\.com|dropbox\.com|1drv\.ms|teams\.microsoft\.com|notion\.so|icloud\.com)$/;
  const SECRET_PARAM = /^(x-amz-.*|x-goog-.*|signature|sig|token|.*_token|auth|authkey|key|api_?key|session|session_?id|sid|jsessionid|phpsessid|jwt|expires|policy|key-pair-id|code|ticket|otp|password|pwd|pass|secret|hash_key|se|sv|sr|email|user|username)$/i;

  // Chats with an AI assistant: personal, and not in the archive. Same notation as the user's own list.
  const AI_CHATS = siteList('chatgpt.com chat.openai.com claude.ai gemini.google.com g.co/gemini bard.google.com aistudio.google.com notebooklm.google.com copilot.microsoft.com m365.cloud.microsoft ' +
    'perplexity.ai/search grok.com x.com/i/grok chat.deepseek.com chat.mistral.ai chat.qwen.ai poe.com character.ai pi.ai meta.ai kimi.com doubao.com huggingface.co/chat');

  /** "example.org, https://www.example.com/private/" → sites with an optional path. Entries without a dot are ignored. */
  function siteList(text) {
    return String(text || '').toLowerCase().split(/[\s,;]+/).map(e => e.replace(/^[a-z]+:\/\//, '').replace(/^(\*\.|www\.)/, '').replace(/[?#].*$/, '').replace(/\/+$/, ''))
      .map(e => ({ host: e.split('/')[0], path: e.includes('/') ? e.slice(e.indexOf('/')) : '' })).filter(e => /^[^.]+\..*[^.]$/.test(e.host));
  }
  /** The site itself or a subdomain, and the path itself or something below it. */
  const onList = (list, host, path) => list.some(e => (host === e.host || host.endsWith('.' + e.host)) && (!e.path || path === e.path || path.startsWith(e.path + '/')));

  /** Private, loopback, link-local, carrier-grade, multicast and reserved IPv4 blocks. */
  function privateIPv4(h) {
    let m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return false;
    let [a, b, c] = [+m[1], +m[2], +m[3]];
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) ||
      (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113);
  }

  /** Why an address must not be contacted or passed to an outside service, or null. */
  function refuseReason(u) {
    let x;
    try { x = new URL(u); } catch (e) { return 'not a web address'; }
    if (!/^https?:$/.test(x.protocol)) return 'not a web address';
    if (x.username || x.password) return 'contains sign-in details';
    let h = x.hostname.toLowerCase().replace(/\.$/, '');
    if (h.startsWith('[')) return 'numeric IPv6 address'; // public sites are cited by name; also covers ::1, fc00::, ::ffff:127.0.0.1
    if (!h.includes('.') || PRIVATE_NAME.test(h)) return 'local network address';
    if (/^(0x[0-9a-f]+|\d+)(\.(0x[0-9a-f]+|\d+)){0,3}$/i.test(h) && (!/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || /(^|\.)0\d/.test(h) || privateIPv4(h))) return 'local network address';
    if (LOGIN_HOST.test(h + '.')) return 'sign-in or library proxy address';
    if (PERSONAL_STORAGE.test(h)) return 'personal storage address';
    let path = x.pathname.toLowerCase();
    if (onList(AI_CHATS, h, path)) return 'AI chat address';
    if (onList(siteList(API.ignoredSites()), h, path)) return 'on your list of sites to skip';
    if (x.port && !/^(80|443|8080|8443)$/.test(x.port)) return 'unusual port';
    for (let k of x.searchParams.keys()) if (SECRET_PARAM.test(k)) return 'address contains an access key';
    return null;
  }
  const isPublicUrl = u => refuseReason(u) === null;

  /** Address for reports: no query values, fragment or sign-in details. */
  function safeUrl(u) {
    try {
      let x = new URL(u), keys = [...x.searchParams.keys()];
      return `${x.protocol}//${x.host}${x.pathname}${keys.length ? '?' + keys.map(k => `${k}=…`).join('&') : ''}`;
    } catch (e) { return '(unreadable address)'; }
  }

  const MAX_BYTES = 12000000;

  /**
   * Judge a response before it is parsed.
   * @returns {{ok:true, kind:'html'|'json'|'xml'} | {ok:false, reason:string, retry:boolean}}
   */
  function checkResponse({ status, contentType = '', finalUrl, length = 0 }) {
    let refused = finalUrl && refuseReason(finalUrl);
    if (refused) return { ok: false, retry: false, reason: `redirected to an address that is not used: ${refused}` };
    if (status === 429 || status >= 500 || status === 408) return { ok: false, retry: true, reason: `server is busy or failing (HTTP ${status})` };
    if (status === 401 || status === 403 || status === 451) return { ok: false, retry: false, reason: `site refuses automatic requests (HTTP ${status})` };
    if (status === 404 || status === 410) return { ok: false, retry: false, reason: `page no longer exists (HTTP ${status})` };
    if (status < 200 || status >= 300) return { ok: false, retry: false, reason: `unexpected answer (HTTP ${status})` };
    if (length > MAX_BYTES) return { ok: false, retry: false, reason: 'page is too large' };
    let t = contentType.split(';')[0].trim().toLowerCase();
    if (!t || /^(text\/html|application\/xhtml\+xml|text\/plain)$/.test(t)) return { ok: true, kind: 'html' };
    if (/json$/.test(t)) return { ok: true, kind: 'json' };
    if (/xml$/.test(t)) return { ok: true, kind: 'xml' };
    return { ok: false, retry: false, reason: `not a web page (${t.slice(0, 60)})` };
  }

  /** Bytes to text: BOM, then HTTP header, then <meta charset>, then UTF-8. */
  function decode(bytes, contentType = '') {
    let u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (u8[0] === 0xEF && u8[1] === 0xBB) return new TextDecoder('utf-8').decode(u8);
    let head = Array.from(u8.subarray(0, 4096), c => String.fromCharCode(c)).join('');
    let named = (/charset=["']?([\w-]+)/i.exec(contentType) || /<meta[^>]+charset=["']?([\w-]+)/i.exec(head) || /<\?xml[^>]+encoding=["']([\w-]+)/i.exec(head) || [])[1] || 'utf-8';
    try { return new TextDecoder(named).decode(u8); } catch (e) { return new TextDecoder('utf-8').decode(u8); }
  }

  /** ignoredSites: the engine replaces this with the user's setting. */
  const API = { refuseReason, isPublicUrl, safeUrl, checkResponse, decode, SECRET_PARAM, ignoredSites: () => '' };
  return API;
})();
if (typeof module === 'object' && module.exports) module.exports = BylineAcquire;
