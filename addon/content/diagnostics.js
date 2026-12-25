/* Byline Finder: a local report of how each value was found or why it was not.
 * Never contains cookies, sign-in details, query values, e-mail addresses, or text of pages behind private addresses. */
var BylineDiagnostics = (function () {
  'use strict';
  const A = (typeof BylineAcquire !== 'undefined') ? BylineAcquire : require('./acquire.js');

  const MAX_CANDIDATES = 40, MAX_TEXT = 160;
  const redact = s => String(s === undefined || s === null ? '' : s).replace(/https?:\/\/[^\s"'<>)]+/g, u => A.safeUrl(u)).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[e-mail]')
    .replace(/\b(bearer|token|password|passwd|secret|api[_-]?key|session(id)?|cookie)\b\s*[:=]\s*\S+/gi, '$1=[removed]').slice(0, MAX_TEXT);
  const show = c => redact(c.names ? c.names.map(n => (typeof n === 'string' ? n : n.name || `${n.firstName || n.givenName || ''} ${n.lastName || n.familyName || ''}`.trim())).join('; ') : c.creators ? c.creators.map(x => x.name || `${x.firstName} ${x.lastName}`).join('; ') : typeof c.value === 'object' ? JSON.stringify(c.value) : c.value);

  /** Why a needed field stayed empty, as one of a fixed set of classes. */
  function failureClass(g, field) {
    if (g.fields[field]) return null;
    if ((g.conflicts || []).some(c => c.toLowerCase().startsWith(field))) return 'conflicting evidence';
    let bad = g.stages.filter(s => !s.ok), why = bad.map(s => s.reason || '').join(' | '), read = g.stages.some(s => s.ok);
    if (g.retry) return 'temporary: connection or server';
    if (read) return (g.found[field] || []).length || g.stages.some(s => s.candidates.some(c => c.field === field)) ? 'only weak or rejected evidence' : 'not stated by the source';
    if (/not contacted/.test(why)) return 'private address';
    if (/refuses|bot|robot|blocked|captcha/i.test(why)) return 'site refuses automatic requests';
    if (/no longer exists|error page/i.test(why)) return 'page is gone';
    if (/different|redirect/i.test(why)) return 'address now shows another page';
    return 'no readable source';
  }

  /**
   * @param {object} g result of BylineGather.gather (or the same shape for a PDF)
   * @param {{url?:string, itemType?:string, need:object, written:object[], version:string, ms?:number}} info
   */
  function build(g, { url = '', itemType = '', need = {}, written = [], version = '', ms = 0 }) {
    let hide = !!g.private;
    let stage = s => ({
      source: s.stage, used: !!s.ok, reason: s.reason ? redact(s.reason) : undefined, address: s.url, status: s.status, page: s.classification && `${s.classification.type} (${s.classification.confidence})`,
      candidates: (s.candidates || []).slice(0, MAX_CANDIDATES).map(c => ({ field: c.field, role: c.role, value: hide ? '[private page]' : show(c), source: c.source, selector: c.selector, confidence: c.confidence, evidence: hide || !c.evidence ? undefined : redact(c.evidence), rejected: c.rejected || undefined }))
    });
    let fields = {};
    for (let f of Object.keys(need).filter(k => need[k] && k !== 'any')) {
      let v = g.fields[f];
      fields[f] = v ? { value: hide ? '[private page]' : show(v), source: `${v.stage}: ${v.source}`, confidence: v.score, evidence: hide || !v.evidence ? undefined : redact(v.evidence) } : { value: null, failure: failureClass(g, f) };
    }
    return JSON.parse(JSON.stringify({ report: 1, plugin: version, at: new Date().toISOString(), ms, itemType, address: hide ? '[private address]' : url ? A.safeUrl(url) : undefined,
      classification: g.classification && { type: g.classification.type, confidence: g.classification.confidence, evidence: hide ? undefined : (g.classification.evidence || []).map(redact) },
      fields, written: written.map(w => w.field), reasons: (g.reasons || []).slice(0, 10).map(redact), sources: g.stages.map(stage) }));
  }

  return { build, failureClass, redact };
})();
if (typeof module === 'object' && module.exports) module.exports = BylineDiagnostics;
