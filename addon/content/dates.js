/* Byline Finder: date and name parsing shared by the web and PDF extractors.
 * Pure JavaScript: loaded into Zotero with loadSubScript and into Node with require(). */
var BylineDates = (function () {
  'use strict';

  const MONTHS = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
    jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
    oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12
  };
  const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
  const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';
  const YEAR = '((?:19|20)\\d{2})';
  const mon = s => MONTHS[s.toLowerCase().replace('.', '')];

  // Ordered from most to least specific.
  const PATTERNS = [
    { re: `\\b${YEAR}-(\\d{1,2})-(\\d{1,2})(?:[T ][0-9:.]+(?:Z|[+-]\\d{2}:?\\d{2})?)?(?![\\d-])`, f: m => [m[1], m[2], m[3]] },
    { re: `\\b${DAY}\\s+(?:of\\s+)?${MON},?\\s+${YEAR}\\b`, f: m => [m[3], mon(m[2]), m[1]] },
    { re: `\\b${MON}\\s+${DAY},?\\s+${YEAR}\\b`, f: m => [m[3], mon(m[1]), m[2]] },
    { re: `\\b${YEAR}/(\\d{1,2})/(\\d{1,2})\\b`, f: m => [m[1], m[2], m[3]] },
    { re: `\\b(\\d{1,2})[/.](\\d{1,2})[/.]${YEAR}\\b`, f: m => dmyOrNull(m) },
    { re: `\\b${MON},?\\s+${YEAR}\\b`, f: m => [m[2], mon(m[1])] },
    { re: `\\b${YEAR}-(\\d{2})(?![\\d-])`, f: m => [m[1], m[2]] }
  ];

  // 03/04/2021 is ambiguous; accept only when one part cannot be a month.
  function dmyOrNull(m) {
    let a = +m[1], b = +m[2];
    if (a > 12 && b <= 12) return [m[3], b, a];
    if (b > 12 && a <= 12) return [m[3], a, b];
    return null;
  }

  function valid(y, mo, d, now) {
    if (!y || y < 1900) return false;
    if (mo && (mo < 1 || mo > 12)) return false;
    if (d && (d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate())) return false;
    let limit = (now || new Date()).getTime() + 2 * 86400000;
    return Date.UTC(y, (mo || 1) - 1, d || 1) <= limit;
  }

  function make(parts, raw, index, now) {
    if (!parts) return null;
    let [y, mo, d] = parts.map(x => (x === undefined ? undefined : +x));
    if (!valid(y, mo, d, now)) return null;
    return { y, m: mo || null, d: d || null, precision: d ? 'day' : (mo ? 'month' : 'year'), raw, index };
  }

  /** Every date in a string, left to right, without overlaps. */
  function findDates(text, { allowYearOnly = false, now } = {}) {
    text = String(text || '');
    let out = [], taken = [];
    let overlaps = (s, e) => taken.some(([a, b]) => s < b && e > a);
    let scan = (src, f) => {
      let re = new RegExp(src, 'gi'), m;
      while ((m = re.exec(text))) {
        let s = m.index, e = s + m[0].length;
        if (overlaps(s, e)) continue;
        let parts = f(m);
        let date = make(parts, m[0], s, now);
        if (date) out.push(date);
        // An impossible full date ("31 February") must not shrink to a less precise match inside it
        if (date || parts) taken.push([s, e]);
      }
    };
    for (let p of PATTERNS) scan(p.re, p.f);
    if (allowYearOnly) scan(`\\b${YEAR}\\b`, m => [m[1]]);
    return out.sort((a, b) => a.index - b.index);
  }

  /** Parse a value that is meant to hold one date (meta content, JSON-LD, Wayback timestamp). */
  function parseDate(value, opts = {}) {
    if (value === null || value === undefined) return null;
    let s = String(value).trim();
    if (!s) return null;
    let compact = s.match(/^((?:19|20)\d{2})(\d{2})(\d{2})(\d{6})?$/);
    if (compact) return make([compact[1], compact[2], compact[3]], s, 0, opts.now);
    return findDates(s, { allowYearOnly: true, now: opts.now })[0] || null;
  }

  function formatDate(d) {
    if (!d) return '';
    let p = n => String(n).padStart(2, '0');
    if (d.precision === 'day') return `${d.y}-${p(d.m)}-${p(d.d)}`;
    if (d.precision === 'month') return `${d.y}-${p(d.m)}`;
    return String(d.y);
  }

  function compareDates(a, b) {
    return (a.y - b.y) || ((a.m || 0) - (b.m || 0)) || ((a.d || 0) - (b.d || 0));
  }

  /** True when the less precise date agrees with the more precise one. */
  function consistent(a, b) {
    return a.y === b.y && !(a.m && b.m && a.m !== b.m) && !(a.d && b.d && a.d !== b.d);
  }

  // ---------- Names ----------

  const PARTICLES = /^(van|von|de|der|den|du|da|di|del|della|des|la|le|dos|das|do|bin|binti|ibn|al|el|ter|ten|af|av|zu|y)$/i;
  const SUFFIX = /^(jr\.?|sr\.?|ii|iii|iv|phd|md|dphil|frcp|mbbs|mrcp|rn|obe|mbe|cbe|frs)$/i;
  const HONORIFIC = /^(dr|prof|professor|mr|mrs|ms|miss|mx|sir|dame|rev|revd|hon)\.?$/i;
  const ORG_WORDS = /\b(nhs|department|dept|ministry|government|council|agency|authority|office|service|services|commission|committee|board|institute|institution|university|college|school|academy|association|society|foundation|trust|charity|organi[sz]ation|centre|center|hospital|clinic|group|network|alliance|federation|union|bureau|corporation|company|inc|ltd|llc|plc|gmbh|partnership|parliament|assembly|court|tribunal|police|team|staff|editors|editorial|newsroom|desk|press|news|media|publishing|publications|unit|programme|program|initiative|project|consortium|coalition|world|national|international|royal|federal|county|borough|executive|cabinet|website|support|research|care|aid|action|relief|rescue|who|unicef|unesco|oecd|bbc|cdc|nice|ons|gov\.uk)\b/i;
  const JUNK_NAMES = /^(admin|administrator|user|webmaster|web master|guest|unknown|anonymous|anon|editor|author|root|staff writer|contributor|system|default|test|owner|null|undefined|none|n\/a|microsoft office user|windows user)$/i;

  function cleanName(s) {
    return String(s || '')
      .replace(/\s+/g, ' ')
      .replace(/[\d*†‡§¶#]+(,[\d*†‡§¶#]+)*$/g, '') // affiliation markers after names
      .replace(/^[\s,;:|•·\-–—]+|[\s,;:|•·\-–—.]+$/g, '')
      .trim();
  }

  function looksLikeOrg(s) {
    return ORG_WORDS.test(s) || /^[A-Z]{2,6}$/.test(s) || /^the\s/i.test(s) || /\s(UK|USA|EU|International|Inc\.?)$/.test(s);
  }

  /** Why a string cannot be an author, or null if it can. */
  function rejectReason(s) {
    if (!s) return 'empty';
    if (s.length > 120) return 'too long for a name';
    if (/https?:|www\.|@|\.(com|net|io)\b/i.test(s)) return 'URL or e-mail, not a name';
    if (JUNK_NAMES.test(s)) return `generic account name "${s}"`;
    if (/^[a-z0-9._-]+$/.test(s)) return `looks like a computer username "${s}"`;
    if (/\d{2,}/.test(s)) return 'contains digits';
    if (/^(by|and|the|of|for|from)$/i.test(s)) return 'stop word';
    return null;
  }

  /** "Jane Doe", "Doe, Jane", "Ludwig van Beethoven", "Cher" -> creator parts; organisations -> single field. */
  function parseName(raw, { forceOrg = false } = {}) {
    let s = cleanName(raw);
    let reason = rejectReason(s);
    if (reason) return { error: reason };
    if (forceOrg || looksLikeOrg(s)) return { name: s, org: true };
    if (/^[^,]+,\s*[^,]+$/.test(s) && !SUFFIX.test(s.split(',')[1].trim())) {
      let [last, first] = s.split(',').map(x => x.trim());
      return validPerson(first.split(' '), last) ? { firstName: first, lastName: last } : { error: 'not a personal name' };
    }
    let tokens = s.split(' ').map(t => t.replace(/,$/, '')).filter(t => !HONORIFIC.test(t));
    while (tokens.length > 1 && SUFFIX.test(tokens[tokens.length - 1])) tokens.pop();
    if (!tokens.length) return { error: 'empty' };
    if (tokens.length === 1) {
      return validToken(tokens[0]) ? { name: tokens[0], org: false, single: true } : { error: 'not a name' };
    }
    if (tokens.length > 5) return { error: 'too many words for a name' };
    let start = tokens.length - 1;
    while (start > 1 && PARTICLES.test(tokens[start - 1])) start--;
    let first = tokens.slice(0, start), last = tokens.slice(start).join(' ');
    if (!validPerson(first, last)) return { error: 'not a personal name' };
    return { firstName: first.join(' '), lastName: last };
  }

  function validToken(t) {
    return /^[\p{Lu}][\p{L}\p{M}'’.\-]*$/u.test(t) || /^(\p{Lu}\.)+$/u.test(t);
  }
  function validPerson(first, last) {
    return [...first, ...last.split(' ')].every(t => validToken(t) || PARTICLES.test(t));
  }

  /** Split "A, B and C" / "A & B" / "A; B" into name strings, keeping "Doe, Jane" whole. */
  function splitNames(s) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    if (!s) return [];
    if (/;/.test(s)) return s.split(/\s*;\s*/).filter(Boolean);
    let parts = s.split(/\s*(?:,|\band\b|&)\s*/i).filter(Boolean);
    if (parts.length === 2 && /,/.test(s) && !/\band\b|&/i.test(s) &&
        parts[0].split(' ').length === 1 && parts[1].split(' ').length <= 2) {
      return [s]; // "Doe, Jane" / "Doe, Jane A."
    }
    return parts;
  }

  return { findDates, parseDate, formatDate, compareDates, consistent, parseName, splitNames, looksLikeOrg, cleanName, rejectReason };
})();
if (typeof module === 'object' && module.exports) module.exports = BylineDates;
