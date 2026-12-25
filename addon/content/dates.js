/* Byline Finder: date and name parsing shared by the web and PDF extractors.
 * Pure JavaScript: loaded into Zotero with loadSubScript and into Node with require(). */
var BylineDates = (function () {
  'use strict';

  // Month names by number. Languages: English, German, French, Spanish, Portuguese, Italian, Dutch, Danish/Norwegian,
  // Swedish, Polish, Czech, Romanian, Hungarian, Finnish, Turkish, Russian, Ukrainian, Greek, Arabic (both sets), Persian
  // names of Gregorian months, Hebrew, Indonesian, Vietnamese-style numerals are covered by the numeric patterns.
  const MONTH_NAMES = [null,
    'january jan januar jänner jaenner janvier janv enero ene janeiro gennaio gen januari ianuarie ian január tammikuuta tammikuu ocak января янв январь січня ιανουαρίου ιανουάριος يناير يناير كانون_الثاني ژانویه ינואר stycznia styczeń ledna leden',
    'february feb februar feber février fevrier févr fév febrero fevereiro fev febbraio febbr februari februarie február helmikuuta helmikuu şubat февраля фев февраль лютого φεβρουαρίου φεβρουάριος فبراير شباط فوریه פברואר lutego luty února únor',
    'march mar märz maerz mär mars marzo março marco maart mrt marts martie március maaliskuuta maaliskuu mart марта мар март березня μαρτίου μάρτιος مارس آذار_ar מרץ marca marzec března březen',
    'april apr avril avr abril abr aprile aprilie április huhtikuuta huhtikuu nisan апреля апр апрель квітня απριλίου απρίλιος أبريل ابريل نيسان آوریل אפריל kwietnia kwiecień dubna duben',
    'may mai mayo maio maggio mag mei maj mayıs május toukokuuta toukokuu мая май травня μαΐου μάιος مايو أيار مه_g מאי maja května květen',
    'june jun juni juin junio junho giugno giu iunie június kesäkuuta kesäkuu haziran июня июн июнь червня ιουνίου ιούνιος يونيو حزيران ژوئن יוני czerwca czerwiec června červen',
    'july jul juli juillet juil julio julho luglio lug iulie július heinäkuuta heinäkuu temmuz июля июл июль липня ιουλίου ιούλιος يوليو تموز ژوئیه יולי lipca lipiec července červenec',
    'august aug août aout agosto ago augustus augusti elokuuta elokuu ağustos августа авг август серпня αυγούστου αύγουστος أغسطس اغسطس آب اوت אוגוסט sierpnia sierpień srpna srpen',
    'september sep sept septembre septiembre setiembre setembro set settembre sett septembrie szeptember syyskuuta syyskuu eylül сентября сен сент сентябрь вересня σεπτεμβρίου σεπτέμβριος سبتمبر أيلول سپتامبر ספטמבר września wrzesień září',
    'october oct oktober okt octobre octubre outubro out ottobre ott octombrie október lokakuuta lokakuu ekim октября окт октябрь жовтня οκτωβρίου οκτώβριος أكتوبر اكتوبر تشرين_الأول اکتبر אוקטובר października październik října říjen',
    'november nov novembre noviembre novembro noiembrie marraskuuta marraskuu kasım ноября ноя ноябрь листопада νοεμβρίου νοέμβριος نوفمبر تشرين_الثاني نوامبر נובמבר listopada listopad listopadu',
    'december dec dezember dez décembre decembre déc diciembre dic dezembro dicembre desember des decembrie joulukuuta joulukuu aralık декабря дек декабрь грудня δεκεμβρίου δεκέμβριος ديسمبر كانون_الأول دسامبر דצמבר grudnia grudzień prosince prosinec'];
  const JALALI = 'فروردین اردیبهشت خرداد تیر مرداد شهریور مهر آبان آذر دی بهمن اسفند'.split(' ');
  const fold = s => s.toLowerCase().replace(/i̇/g, 'i').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\./g, '').replace(/_(ar|g)$/, '').replace(/_/g, ' ');
  const MONTHS = {};
  MONTH_NAMES.forEach((l, i) => l && l.split(' ').forEach(w => { MONTHS[fold(w)] = i; }));
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const alt = list => list.sort((x, y) => y.length - x.length).map(esc).join('|');
  const NB = '(?<![\\p{L}\\p{N}])', NA = '(?![\\p{L}\\p{N}])'; // word edges that also work outside ASCII
  const MON = `(${alt(Object.keys(MONTHS))})\\.?`;
  const JMON = `(${alt(JALALI.slice())})`;
  const DAY = '(\\d{1,2})(?:st|nd|rd|th|er|\\.|º|ª|-?го)?';
  const YEAR = '((?:1[5-9]|20)\\d{2})';
  const LINK = '(?:\\s+(?:of|de|del|di|d’|d\'))?';
  const mon = s => MONTHS[fold(s)];

  // Ordered from most to least specific. f(match, options) -> [y, m, d] | null
  const PATTERNS = [
    { re: `(?<![\\d-])${YEAR}-(\\d{1,2})-(\\d{1,2})(?:[T ][0-9:.]+\\s*(?:Z|[+-]\\d{2}:?\\d{2})?)?(?![\\d-])`, f: m => [m[1], m[2], m[3]] },
    { re: `${YEAR}\\s*年\\s*(\\d{1,2})\\s*月\\s*(\\d{1,2})\\s*日`, f: m => [m[1], m[2], m[3]] },
    { re: `${YEAR}\\s*년\\s*(\\d{1,2})\\s*월\\s*(\\d{1,2})\\s*일`, f: m => [m[1], m[2], m[3]] },
    { re: `(令和|平成|昭和)\\s*(\\d{1,2}|元)\\s*年\\s*(\\d{1,2})\\s*月\\s*(\\d{1,2})\\s*日`, f: m => [{ 令和: 2018, 平成: 1988, 昭和: 1925 }[m[1]] + (m[2] === '元' ? 1 : +m[2]), m[3], m[4]] },
    { re: `${NB}(\\d{1,2})\\s+${JMON},?\\s+(1[34]\\d{2})${NA}`, f: m => jalali(m[3], JALALI.indexOf(m[2]) + 1, m[1]) },
    { re: `(?<!\\d)(1[34]\\d{2})[/.-](\\d{1,2})[/.-](\\d{1,2})(?![\\d/])`, f: (m, o) => (o.persian ? jalali(m[1], m[2], m[3]) : null) },
    { re: `(?<!\\d)(\\d{1,2})[/.-](\\d{1,2})[/.-](1[34]\\d{2})(?![\\d/])`, f: (m, o) => (o.persian ? jalali(m[3], m[2], m[1]) : null) },
    { re: `${NB}${DAY}${LINK}\\s*[-/]?\\s*${MON}${LINK}[,/-]?\\s*${YEAR}${NA}`, f: m => [m[3], mon(m[2]), m[1]] },
    { re: `${NB}${MON}\\s*${DAY},?\\s+${YEAR}${NA}`, f: m => [m[3], mon(m[1]), m[2]] },
    { re: `${NB}${YEAR}[,.]?\\s+${MON}\\s+${DAY}${NA}`, f: m => [m[1], mon(m[2]), m[3]] },
    { re: `(?<![\\d/.])${YEAR}\\s?[/.]\\s?(\\d{1,2})\\s?[/.]\\s?(\\d{1,2})(?!\\d)`, f: m => [m[1], m[2], m[3]] },
    { re: `(?<![\\d/.])(\\d{1,2})\\s?[/.-]\\s?(\\d{1,2})\\s?[/.-]\\s?${YEAR}(?!\\d)`, f: (m, o) => dmyOrNull(m, o) },
    { re: `(?<![\\d/.-])(\\d{1,2})([./])(\\d{1,2})\\2(\\d{2})(?![\\d/.-])`, f: (m, o) => (o.shortYear ? dmyOrNull([0, m[1], m[3], +m[4] > 60 ? 1900 + +m[4] : 2000 + +m[4]], m[2] === '.' ? { order: 'dmy' } : o) : null) },
    { re: `${YEAR}\\s*[年년]\\s*(\\d{1,2})\\s*[月월]`, f: m => [m[1], m[2]] },
    { re: `${NB}${MON}${LINK},?\\s+${YEAR}${NA}`, f: m => [m[2], mon(m[1])] },
    { re: `(?<![\\d-])${YEAR}-(0[1-9]|1[0-2])(?![\\d-])`, f: m => [m[1], m[2]] }
  ].map(p => ({ f: p.f, re: new RegExp(p.re, 'giu') }));
  const YEAR_ONLY = new RegExp(`(?<!\\d)${YEAR}(?!\\d)`, 'gu');

  // 03/04/2021 is ambiguous: used only when one part cannot be a month, or the page settles the order (opts.order).
  function dmyOrNull(m, o = {}) {
    let a = +m[1], b = +m[2];
    if (a > 12 && b <= 12) return [m[3], b, a];
    if (b > 12 && a <= 12) return [m[3], a, b];
    if (a === b) return [m[3], a, b];
    if (o.order === 'dmy') return [m[3], b, a];
    if (o.order === 'mdy') return [m[3], a, b];
    return null;
  }

  /** Persian (Jalali) date to Gregorian [y, m, d]. */
  function jalali(jy, jm, jd) {
    jy = +jy; jm = +jm; jd = +jd;
    if (jm < 1 || jm > 12 || jd < 1 || jd > 31 || (jm > 6 && jd > 30)) return null;
    let y = jy + 1595;
    let days = -355668 + 365 * y + Math.floor(y / 33) * 8 + Math.floor((y % 33 + 3) / 4) + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
    let gy = 400 * Math.floor(days / 146097); days %= 146097;
    if (days > 36524) { gy += 100 * Math.floor(--days / 36524); days %= 36524; if (days >= 365) days++; }
    gy += 4 * Math.floor(days / 1461); days %= 1461;
    if (days > 365) { gy += Math.floor((days - 1) / 365); days = (days - 1) % 365; }
    let t = new Date(Date.UTC(gy, 0, days + 1));
    return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
  }

  /** Persian/Arabic digits to 0-9, and invisible direction marks removed. Same length except for the marks. */
  function latinDigits(s) {
    return String(s || '').replace(/[۰-۹]/g, c => c.charCodeAt(0) - 0x6F0).replace(/[٠-٩]/g, c => c.charCodeAt(0) - 0x660).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[０-９]/g, c => c.charCodeAt(0) - 0xFF10);
  }

  /** Day/month order usual for a page language; US English is the only month-first case. */
  function orderFor(lang) {
    lang = String(lang || '').toLowerCase().replace('_', '-');
    if (lang === 'en-us' || lang === 'en-ph') return 'mdy';
    if (/^en-(gb|au|nz|ie|in|za)/.test(lang)) return 'dmy';
    return !lang || /^(en|zh|ja|ko|hu|lt|sv|mn|fr-ca)/.test(lang) ? null : 'dmy';
  }

  function valid(y, mo, d, now) {
    if (!y || y < 1500) return false;
    if (mo && (mo < 1 || mo > 12)) return false;
    if (d && (d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate())) return false;
    let limit = (now || new Date()).getTime() + 2 * 86400000;
    if (y === 1969 && mo === 12 && d === 31 || y === 1970 && mo === 1 && d === 1) return false; // empty Unix time
    return Date.UTC(y, (mo || 1) - 1, d || 1) <= limit;
  }

  function make(parts, raw, index, now) {
    if (!parts) return null;
    let [y, mo, d] = parts.map(x => (x === undefined ? undefined : +x));
    if (!valid(y, mo, d, now)) return null;
    return { y, m: mo || null, d: d || null, precision: d ? 'day' : (mo ? 'month' : 'year'), raw, index };
  }

  /** Every date in a string, left to right, without overlaps. opts: {allowYearOnly, now, order: 'dmy'|'mdy', persian} */
  function findDates(text, opts = {}) {
    text = latinDigits(text);
    if (!/\d/.test(text)) return [];
    if (opts.persian === undefined) opts = { ...opts, persian: /[\u0600-\u06ff]/.test(text) };
    let out = [], taken = [];
    let overlaps = (s, e) => taken.some(([a, b]) => s < b && e > a);
    let scan = (re, f) => {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        let s = m.index, e = s + m[0].length;
        if (overlaps(s, e)) continue;
        let parts = f(m, opts);
        let date = make(parts, m[0], s, opts.now);
        if (date) out.push(date);
        // An impossible full date ("31 February") must not shrink to a less precise match inside it
        if (date || parts) taken.push([s, e]);
      }
    };
    for (let p of PATTERNS) scan(p.re, p.f);
    if (opts.allowYearOnly) scan(YEAR_ONLY, m => [m[1]]);
    return out.sort((a, b) => a.index - b.index);
  }

  /** Parse a value that is meant to hold one date (meta content, JSON-LD, Wayback timestamp). */
  function parseDate(value, opts = {}) {
    if (value === null || value === undefined) return null;
    let s = latinDigits(value).trim();
    if (!s) return null;
    let compact = s.match(/^((?:19|20)\d{2})(\d{2})(\d{2})(?:T?\d{4,6}(?:[+-]\d{4}|Z)?)?$/);
    if (compact) return make([compact[1], compact[2], compact[3]], s, 0, opts.now);
    let epoch = s.match(/^(\d{10})(\d{3})?$/); // Unix time in seconds or milliseconds
    if (epoch) { let t = new Date(+epoch[1] * 1000); return make([t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()], s, 0, opts.now); }
    return findDates(s, { ...opts, allowYearOnly: true })[0] || null;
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

  const PARTICLES = /^(van|von|de|der|den|du|da|di|del|della|des|la|le|dos|das|do|bin|binti|bint|ibn|al|el|ter|ten|af|av|zu|y|e|of|op|’t|'t)$/i;
  const SUFFIX = /^(jr\.?|sr\.?|ii|iii|iv|ph\.?d\.?|m\.?d\.?|dphil|frcp|mbbs|mrcp|rn|obe|mbe|cbe|frs|msc|esq\.?|mph|llm)$/i;
  const DEGREE = /^(MA|BA|JD|BSc|MSW|LLB|MRCGP|FRCS)$/; // capitals only: Ma and Ba are surnames
  const HONORIFIC = /^(dr|prof|professor|mr|mrs|ms|miss|mx|sir|dame|rev|revd|hon|herr|frau|dott|sra?|mme|mr?lle|mag|ing)\.?$/i;
  // Words that make a name an organisation wherever they stand.
  const ORG_WORDS = /\b(nhs|department|dept|ministry|minist[eè]re|ministerio|ministerium|government|council|agency|agencia|agence|authority|office|services|commission|committee|institute|institut|instituto|institution|university|universit[àäéy]\w*|universidad|universidade|college|academy|association|society|foundation|fondation|stiftung|charity|organi[sz]ation|hospital|clinic|network|alliance|federation|bureau|corporation|company|inc|ltd|llc|plc|gmbh|partnership|parliament|assembly|tribunal|police|team|staff|editors|editorial|redacci[oó]n|redazione|redaktion|r[eé]daction|reda[cç][aã]o|newsroom|newsdesk|news desk|publishing|publications|programme|project|consortium|coalition|borough|cabinet|website|agenc(?:y|ies)|unicef|unesco|oecd|bbc|cdc|gov\.uk|observatory|museum|library|archives?|magazine|newspaper|gazette|times|tribune|broadcasting|studios?|associated press|reuters|agence france-presse|bloomberg|xinhua|tass)\b/i;
  // Words that are also surnames or first names (Court, Press, Care, Grant, Royal …): organisation only next to a function word or in 3+ words.
  const SOFT_ORG = /\b(service|board|school|trust|centre|center|group|union|court|desk|press|news|media|unit|program|initiative|world|national|international|royal|federal|county|executive|support|research|care|aid|action|relief|rescue|who|nice|ons|digital|online|tv|radio|club|church|party|bank)\b/gi;
  const ORG_OTHER = /(編集部|取材班|新聞|通信社|放送|報社|新闻|出版社|株式会社|協会|大学|委員会|编辑部|기자단|뉴스|신문|방송|일보|خبرگزاری|پایگاه|روزنامه|سازمان|وزارت|دانشگاه|گروه|رادیو|شبکه|قناة|جريدة|صحيفة|وكالة|مؤسسة|редакция|агентство|министерство|университет|газета|служба)/iu;
  const JUNK_NAMES = /^(admin|administrator|assistenza admin|site admin|user|webmaster|web master|guest|guest (author|writer|contributor)|unknown|author unknown|unknown author|no author|not available|anonymous|anon|editor|author|authors|root|staff writer|contributor|contributors|system|default|test|owner|null|undefined|none|n\/?a|microsoft office user|windows user|view all posts|see full bio|read more|more|about|add us.*|follow us.*|multiple authors|various( authors)?|see author.*|contact|media contacts?|copyright|share|follow|\[?null\]?|name)$/i;
  const NOT_NAME = /\b(january|february|march|april|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday|updated|published|posted|minutes?|read|views?|comments?|photo\w*|image|video|copyright|subscribe|sign|click|newsletter|webspace|web ?design|contact|cookies?|login|privacy|courtesy|redistribution|lines|watch|url|permanent\w*|publication|publi[eé]e?|label|information|full show|letters|related|section|latest|breaking|live|follow|edition|download|credit)\b/i;
  const ROLE_WORDS = '(?:\\p{L}+\\s+){0,3}(?:correspondent|editor|reporter|writer|journalist|contributor|columnist|analyst|producer|author|director|manager|officer|chief|critic|blogger|fellow|expert|founder|publisher|rédacteur|redakteurin|redakteur|redactor|giornalista|direttore|muhabir|editör|korrespondent|obozrevatel|корреспондент|редактор|журналист)';

  function cleanName(s) {
    return String(s || '')
      .replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, m => (m === '\u200c' ? m : ''))
      .replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .replace(/[\d*†‡§¶#⁰¹²³⁴-⁹]+(,[\d*†‡§¶#⁰¹²³⁴-⁹]+)*$/g, '') // affiliation markers after names
      .replace(/^[\s,;:|•·\-–—/]+|[\s,;:|•·\-–—/]+$/g, '')
      .replace(/(\p{L}{3,})\.$/u, '$1')
      .trim();
  }

  /** Remove job titles, agencies in brackets and places that newspapers print with a name. */
  function stripRole(s) {
    let t = cleanName(s).replace(/\s*@[\w.]+/g, '').replace(/\s+(follow|close|bio|profile)$/i, '')
      .replace(/\s*[(（][^)）]*[)）]\s*$/u, '')
      .replace(/\s+(?:in|à|en|aus|da)\s+\p{Lu}[\p{L}.'’-]+(?:[\s,]+\p{Lu}[\p{L}.'’-]+){0,3}$/u, '')
      .replace(new RegExp(`\\s*[,|/–—]\\s*${ROLE_WORDS}\\b.*$`, 'iu'), '')
      .replace(/\s*(?:기자|특파원|記者|记者|氏)$/u, '').replace(/^(?:本報記者|本报记者|本報|本报|記者|记者|文|作者|編集部：|編集部:|記者:|記者：|기자|بقلم|كتب|نویسنده|گزارش)\s*[:：]?\s*(?=\S)/u, '')
      .replace(/^(?:reporter|editor|autor|auteur|author|text)\s*:\s*/i, '')
      .replace(/\s+(?:روزنامه.?نگار|خبرنگار|نویسنده|صحفي|كاتب).*$/u, '')
      .replace(/^(\p{L}[\p{L}.'’-]+(?:\s+\p{L}[\p{L}.'’-]*){1,2})\s+(?:senior|vice|deputy|associate|assistant|principal|managing|executive|staff|chief|head|special|contributing)\s+\p{L}.*$/iu, '$1')
      .replace(/\s+\/\s+.*$/, '');
    // "Teaser Jones Science correspondent": drop a trailing lower-case or known role
    t = t.replace(/\s+(?:health|science|political|business|sports?|news|senior|staff|chief|deputy|associate|assistant|national|washington)\s+(?:\p{L}+\s+){0,2}(?:correspondent|editor|reporter|writer|bureau chief)\b.*$/iu, '');
    return cleanName(t);
  }

  function looksLikeOrg(s) {
    s = String(s || '');
    if (ORG_WORDS.test(s) || ORG_OTHER.test(s) || /^[A-Z]{2,6}$/.test(s) || /^the\s/i.test(s) || /\s(UK|USA|EU|Inc\.?)$/.test(s)) return true;
    let soft = (s.match(SOFT_ORG) || []).length;
    return soft > 0 && (soft > 1 || /\s(of|for|and|&|on|de|für|pour)\s/i.test(s) || s.split(/\s+/).length >= 4 || s.split(/\s+/).length === 3 && new RegExp(`${SOFT_ORG.source}$`, 'i').test(s));
  }

  /** Why a string cannot be an author, or null if it can. */
  function rejectReason(s) {
    if (!s) return 'empty';
    if (s.length > 120) return 'too long for a name';
    if (/https?:|www\.|@|\.(com|net|io)\b/i.test(s)) return 'URL or e-mail, not a name';
    if (JUNK_NAMES.test(s)) return `generic account name "${s}"`;
    if (/^[a-z0-9._-]+$/.test(s)) return `looks like a computer username "${s}"`;
    if (/\d{2,}/.test(latinDigits(s)) || /[{}<>=[\]]/.test(s)) return 'contains digits or code';
    if (/^(by|and|the|of|for|from|von|par|por|di)$/i.test(s)) return 'stop word';
    if (NOT_NAME.test(s) && !/^(april|june|august|may)\s+\p{Lu}/iu.test(s)) return 'date, label or button text, not a name';
    return null;
  }

  /** JANE O'NEILL -> Jane O'Neill; mixed-case names are left as they are. */
  function fixCase(s) {
    if (!/^[\p{Lu}\p{M}\s.'’\-]+$/u.test(s) || !/\p{Lu}{3}/u.test(s)) return s;
    let tr = /[İŞĞ]/.test(s);
    return s.split(' ').map((w, i) => (i && PARTICLES.test(w) ? w.toLowerCase() : /^(\p{Lu}\.)+$/u.test(w) || (w.length <= 2 && !/[AEIOUY]/.test(w)) ? w :
      (tr ? w.toLocaleLowerCase('tr') : w.toLowerCase()).replace(/(^|[-'’])(\p{L})/gu, (_, a, b) => a + (tr ? b.toLocaleUpperCase('tr') : b.toUpperCase())))).join(' ');
  }

  /** Scripts written without capital letters: Chinese, Japanese, Korean, Arabic, Persian, Hebrew, Indic, Thai … */
  const CASELESS = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Thai}\p{Script=Georgian}\p{M}\s・ー々·.'’\u200c-]+$/u;
  const SURNAMES_2 = /^(歐陽|欧阳|司馬|司马|諸葛|诸葛|上官|남궁|황보|제갈|선우|독고)/u;

  function parseCaseless(s) {
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s)) {
      let bare = s.replace(/\s+/g, '');
      if (bare.length < 2 || bare.length > (/[・ー]/.test(bare) ? 20 : 8) || (/^[\p{Script=Hiragana}ー]+$/u.test(bare) && bare.length > 6)) return { error: 'not a personal name' };
      let [last, first] = s.split(/\s+/);
      return first ? { firstName: first, lastName: last } : { name: s, org: false, native: true }; // unspaced: the split between family and given name is not stated
    }
    if (/\p{Script=Hangul}/u.test(s)) {
      if (!/^\p{Script=Hangul}{2,5}$/u.test(s)) return { error: 'not a personal name' };
      let n = SURNAMES_2.test(s) && s.length > 2 ? 2 : 1;
      return { firstName: s.slice(n), lastName: s.slice(0, n) };
    }
    let t = s.split(/\s+/);
    if (t.length < 2) return s.length > 2 ? { name: s, org: false, single: true } : { error: 'not a name' };
    if (t.length > 5) return { error: 'too many words for a name' };
    return { firstName: t[0], lastName: t.slice(1).join(' ') };
  }

  /** "Jane Doe", "Doe, Jane", "Ludwig van Beethoven", "Cher", "김진석", "مژگان غفاری" -> creator parts; organisations -> single field. */
  function parseName(raw, { forceOrg = false } = {}) {
    let s = cleanName(String(raw || '').replace(/(^|\s)@[\w.]+/g, ' '));
    let reason = rejectReason(s);
    if (reason) return { error: reason };
    if (forceOrg || looksLikeOrg(s)) return { name: s, org: true };
    s = stripRole(s) || s;
    reason = rejectReason(s);
    if (reason) return { error: reason };
    if (CASELESS.test(s)) return parseCaseless(s);
    s = fixCase(s);
    if (/^[^,]+,\s*[^,]+$/.test(s) && !SUFFIX.test(s.split(',')[1].trim())) {
      let [last, first] = s.split(',').map(x => x.trim());
      return validPerson(first.split(' '), last) ? { firstName: first, lastName: last } : { error: 'not a personal name' };
    }
    let tokens = s.split(' ').map(t => t.replace(/,$/, '')).filter(t => !HONORIFIC.test(t));
    let gen = '';
    while (tokens.length > 1 && (SUFFIX.test(tokens[tokens.length - 1]) || (tokens.length > 2 && DEGREE.test(tokens[tokens.length - 1])))) { let x = tokens.pop(); if (/^(jr|sr|ii|iii|iv)\.?$/i.test(x)) gen = ` ${x}`; }
    if (!tokens.length) return { error: 'empty' };
    if (tokens.length === 1) {
      return validToken(tokens[0]) ? { name: tokens[0], org: false, single: true } : { error: 'not a name' };
    }
    if (tokens.length > 6) return { error: 'too many words for a name' };
    let start = tokens.length - 1;
    while (start > 1 && PARTICLES.test(tokens[start - 1])) start--;
    let first = tokens.slice(0, start), last = tokens.slice(start).join(' ');
    if (!validPerson(first, last)) return { error: 'not a personal name' };
    return { firstName: first.join(' '), lastName: last + gen };
  }

  function validToken(t) {
    return /^(?:[\p{Lu}]|[dlo]['’]\p{Lu}|(?:mc|mac|de|al-|el-|ibn)\p{Lu})[\p{L}\p{M}'’.\-]*$/u.test(t) || /^(\p{Lu}\.)+$/u.test(t);
  }
  function validPerson(first, last) {
    return [...first, ...last.split(' ')].every(t => validToken(t) || PARTICLES.test(t));
  }

  /** Split "A, B and C" / "A & B" / "A; B" into name strings, keeping "Doe, Jane" whole. */
  function splitNames(s) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    if (!s) return [];
    if (/;/.test(s.replace(/&#?\w+;/g, ''))) return s.split(/\s*;\s*/).filter(Boolean);
    // one organisation ("Department for Health and Social Care") is not a list of people
    if (/^(the\s+)?(department|ministry|office|bureau|institute|centre|center|society|association|board|committee|council)\b/i.test(s) && !/[,;]/.test(s)) return [s];
    // "Victoria & Albert Museum", "Direction de la Recherche et du Développement": one body, not two people
    if (!/[,;|]/.test(s) && looksLikeOrg(s) && s.split(/\s+(?:and|und|et|y|e|&)\s+/i).some(p => { let n = parseName(p); return n.org ? false : !(n.firstName && n.lastName); })) return [s];
    let parts = s.split(/\s*(?:[,、，|]|(?<!\p{L})(?:and|und|et|y|e|ve|and|و|и|och|og|en|with)(?!\p{L})(?=\s+\p{Lu}|\s+[\p{Script=Arabic}\p{Script=Hebrew}])|&(?!\w+;))\s*/iu).filter(Boolean);
    // "García y Vega" / "Costa e Silva": single words around a link word are one surname
    if (parts.length === 2 && /\s(y|e)\s/.test(s) && parts[1].split(' ').length === 1 && !/,/.test(s)) return [s];
    if (parts.length === 2 && /,/.test(s) && !/\band\b|&/i.test(s) &&
        parts[0].split(' ').length === 1 && parts[1].split(' ').length <= 2) {
      return [s]; // "Doe, Jane" / "Doe, Jane A."
    }
    return parts.filter(p => !SUFFIX.test(p.replace(/,/g, '')));
  }

  return { findDates, parseDate, formatDate, compareDates, consistent, parseName, splitNames, looksLikeOrg, cleanName, rejectReason, stripRole, latinDigits, orderFor, jalali };
})();
if (typeof module === 'object' && module.exports) module.exports = BylineDates;
