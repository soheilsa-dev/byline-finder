/* Byline Finder: evidence a reader can see: bylines, datelines, labelled dates, publisher statements and site name.
 * Adds candidates to ctx (see recover.js); decides nothing. */
var BylineVisible = (function () {
  'use strict';
  const D = (typeof BylineDates !== 'undefined') ? BylineDates : require('./dates.js');
  const P = (typeof BylinePage !== 'undefined') ? BylinePage : require('./page.js');

  const L = '(?<![\\p{L}\\p{N}])', R = '(?![\\p{L}\\p{N}])';
  const rx = s => new RegExp(L + '(?:' + s + ')' + R, 'iu');
  // What a word next to a date says about it. Order does not matter: the label nearest to the date wins.
  const DATE_LABELS = [
    ['first', rx('(?:first|originally|initially)\\s+(?:published|posted|issued)|erstveröffentlich\\p{L}*|première publication')],
    ['published', rx('(?:date\\s+)?(?:published|posted|issued|publication\\s+date|date\\s+of\\s+publication|pub(?:lication)?\\s+date|publish\\s+date|post\\s+date|date\\s+posted|submitted\\s+on)|publié\\p{L}*|publicad[oa]|publicaci[oó]n|publicação|pubblicat[oa]|veröffentlicht\\p{L}*|erschienen|erstellt|gepubliceerd|geplaatst|publicerad|publisert|publiceret|udgivet|opublikowan\\p{L}*|data publikacji|dodano|zveřejněno|vydáno|publicat|megjelen\\p{L}*|közzétéve|julkaistu|опубликован\\p{L}*|дата публикации|опубліковано|yayınlan\\p{L}*|yayın tarihi|giriş(?: tarihi)?|eklenme(?: tarihi)?|δημοσίευση|نشر|تاريخ النشر|نُشر|تاریخ انتشار|انتشار|منتشر شده|تاریخ|פורסם')],
    ['published', /(公開日?|投稿日|掲載日?|発表日?|発売日|配信|發布(?:時間|日期)?|发布(?:时间|日期)?|發佈|发表(?:于|時間)?|發表|刊登|등록|입력|게시|작성일)/u],
    ['released', rx('released(?:\\s+on)?|release\\s+date')],
    ['modified', rx('(?:last\\s+|page\\s+)?(?:updated?|modified|edited|revised|amended|changed)|aktualisiert|geändert|stand|mis à jour|mise à jour|modifié\\p{L}*|actualizad[oa]|actualización|atualizad[oa]|aggiornat[oa]|bijgewerkt|gewijzigd|uppdaterad|oppdatert|opdateret|zaktualizowan\\p{L}*|aktualizacja|aktualizováno|frissítve|päivitetty|обновлен\\p{L}*|изменен\\p{L}*|оновлено|güncelle\\p{L}*|ενημέρωση|تحديث|آخر تحديث|به\\s?روزرسانی|بروزرسانی|עודכן')],
    ['modified', /(更新日?|最終更新|修改|수정|最近更新)/u],
    ['reviewed', rx('(?:last\\s+)?(?:clinically\\s+|medically\\s+)?reviewed|review\\s+date|date\\s+of\\s+review')],
    ['nextReview', rx('next\\s+review|review\\s+due|due\\s+for\\s+review')],
    ['effective', rx('effective|comes?\\s+into\\s+(?:force|effect)|valid\\s+(?:from|until)|applies\\s+from|in kraft|vigente')],
    ['accessed', rx('accessed|retrieved|viewed|downloaded|printed|abgerufen|consulté\\p{L}*|archived|captured')],
    ['copyright', /©|\bcopyright\b|\(c\)/i],
    ['meeting', rx('meeting|agenda|held\\s+on|minutes')],
    ['event', rx('event|webinar|deadline|closing|closes|opens|starts?|ends?|born|died|birth|death|geboren|gestorben|geburtsdatum|(?:fecha de )?nacimiento|né[e]? le|naissance|nascita|nato il|nascimento|geboortedatum|doğum(?: tarihi)?|родил\\p{L}*|дата рождения|تولد|متولد|الميلاد|founded|established|joined|member since|expires|kick-?off|when|air(?:ed|s)?|recorded|photo|photograph(?:ed)?|taken|filed|season|arrested|launched|opened')],
    ['received', rx('received|accepted|submitted')]
  ];
  const WEEKDAY = /(?<!\p{L})(mon|tue|tues|wed|wednes|thu|thur|thurs|fri|sat|satur|sun)(day)?\.?(?!\p{L})|(?<!\p{L})(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|lunes|martes|miércoles|jueves|viernes|sábado|domingo|segunda|terça|quarta|quinta|sexta|(segunda|terça|quarta|quinta|sexta)-feira|lunedì|martedì|mercoledì|giovedì|venerdì|sabato|domenica|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|poniedziałek|wtorek|środa|czwartek|piątek|sobota|niedziela|понедельник|вторник|среда|четверг|пятница|суббота|воскресенье|pazartesi|salı|çarşamba|perşembe|cuma|cumartesi|pazar|mo|di|mi|do|fr|sa|so|شنبه|یکشنبه|دوشنبه|سه.?شنبه|چهارشنبه|پنج.?شنبه|جمعه|الأحد|الاثنين|الإثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت)(?!\p{L})\.?|[(（][日月火水木金土一二三四五六월화수목금토일][)）]|(星期|週|周|曜日)[日一二三四五六]?|[월화수목금토일]요일/giu;
  const TIME = /(?<!\d)\d{1,2}\s?[:.h]\s?\d{2}(\s?[:.]\s?\d{2})?\s*([ap]\.?m\.?|uhr|hrs?|h)?|\b\d{1,2}\s?(am|pm|uhr)\b|\b(gmt|bst|est|edt|et|pst|pdt|pt|cet|cest|utc|ist|jst|kst|msk|a las|um|at|à)\b([+-]\d+)?|오전|오후|午前|午後|上午|下午/giu;
  const READ = /\b\d+\s*(min(ute)?s?|comments?|views?|shares?|reads?|words)(\s+(read|ago))?\b|\bshare\b|\bprint\b|\bemail\b/gi;

  function nearestLabel(tail, { atEnd = false } = {}) {
    let best = null, bestPos = -1;
    for (let [kind, re] of DATE_LABELS) {
      let g = new RegExp(re.source, 'giu'), m;
      while ((m = g.exec(tail))) {
        if (atEnd && !/^[\s:：,.–—\-|(\[]*(?:on|am|le|el|il|den|em|op|the|at|of|,)?\s*$/iu.test(tail.slice(m.index + m[0].length).replace(WEEKDAY, '').replace(TIME, ''))) continue;
        if (m.index + m[0].length > bestPos) { bestPos = m.index + m[0].length; best = kind; }
      }
    }
    return best;
  }
  const labelBefore = gap => nearestLabel(gap.slice(-70), { atEnd: true });

  // ---------------- people ----------------

  const BY_ANY = /^(?:(?:written|words|story|text|reporting|reported|authored|article|post(?:ed)?|report|analysis|opinion|interview|review|compiled|contributed)\s+by|by|authors?|auteurs?|autor(?:a|es|en|in)?|autore|écrit par|publié par|escrito por|yazar|yazan|haber|muhabir|автор(?:ы)?|текст|بقلم|كتبت?|نویسنده|نویسندگان|نوشته|به قلم|گزارش|خبرنگار|מאת|(?:par|por|von|di|door|av|af)(?=\s*:)|文\/|文・|文|作者|記者|记者|撰文|執筆者?|著者|取材・文|ライター|글|글쓴이|기자)(?:(?<=[\p{Script=Han}\p{Script=Hangul}\p{Script=Katakana}・／/])|(?![\p{L}\p{N}]))\s*[:：／/]?\s*(?=\S)/iu;
  const BY_LANG = { de: /^von\s+/i, fr: /^par\s*:?\s+/i, es: /^por\s*:?\s+/i, pt: /^por\s*:?\s+/i, it: /^di\s+/i, nl: /^door\s*:?\s+/i, sv: /^av\s*:?\s+/i, no: /^av\s*:?\s+/i, nb: /^av\s*:?\s+/i, da: /^af\s*:?\s+/i, pl: /^(?:przez|oprac\.?)\s*:?\s+/i, ro: /^de\s+/i, ca: /^per\s+/i };
  const NOT_BYLINE = /(?:reviewed|fact[- ]?checked|edited|illustrat\w*|photo\w*|image|picture|video|translated|music|lyrics|sponsored|powered|designed|developed|presented|produced)\s+by\b/i;
  const PERSON_ELEMENT = /(^|[\s_-])(by-?line\w*|author\w*|(\w+-)?byline|writer\w*|reporter\w*|journalist\w*|redactor\w*|autor\w*|auteur\w*|yazar\w*|contributor\w*|vcard|posted-by|entry-author|post-author|article-author|c-byline|signature|firma)([\s_-]|$)|(article|post|story|entry|news|content)_*(author|byline|writer)/i;

  const ROLE = /\b(correspondent|editor|reporter|writer|journalist|contributor|columnist|analyst|professor|lecturer|director|manager|president|officer|fellow|producer|chief|head of|founder|associate|strategist|specialist|consultant|engineer|researcher|scientist|lead|economist|attorney|partner|intern|photographer)\b/i;

  /** Names in a byline such as "By Jane Doe and John Smith, Health reporter | 3 May 2021". */
  function bylineNames(s, { lang = '', now } = {}) {
    s = String(s || '').replace(/\s+/g, ' ').replace(/^.{1,30}\s(?=(?:written|words|story) by\s)/i, '').replace(/^(by\s+)+/i, 'By ').trim();
    for (let d of D.findDates(s, { now })) s = s.replace(d.raw, ' | ');
    s = s.replace(READ, ' | ').replace(/\b(last\s+)?(updated|published|posted|modified|created)\b.*$/i, '').trim();
    let body = s, by = BY_LANG[lang.slice(0, 2).toLowerCase()];
    for (let i = 0; i < 2; i++) { body = body.replace(BY_ANY, ''); if (by) body = body.replace(by, ''); }
    body = body.split(/\s*[|•·●▪►»]\s*|\s+[-–—]\s+(?=\S)|\s{2,}|\s*\bfor\s+(?=\p{Lu})|\s+\bin\s+(?=\p{Lu})|\s*\/\s*|／|\s+(?:is|was)\s+(?:a|an|the)\s/u).filter(x => x && x.trim())[0] || '';
    let names = D.splitNames(body), role = names.findIndex((p, i) => i > 0 && (ROLE.test(p) || D.looksLikeOrg(p)));
    // "John Gever, Deputy Managing Editor, MedPage Today": what follows a job title is not another author
    if (role > 0 && !D.looksLikeOrg(names[0]) && /,/.test(body.slice(0, body.indexOf(names[role])))) names = names.slice(0, role);
    return names
      .filter(p => !/\b(correspondents?|editors?|reporters?|writers?|journalists?|contributors?|columnists?|analysts?|staff|desk|professor|lecturer|director|fellow|producer|university)\b/i.test(p) || /^[\p{Lu}][\p{L}.'’-]+\s+[\p{Lu}][\p{L}'’-]+\s+/u.test(p) || (D.looksLikeOrg(p) && !/correspondents|editors|reporters|writers/i.test(p)))
      .filter(p => p.split(' ').length <= 9);
  }

  /** Lines around the headline, before the first long paragraph: where bylines and datelines live. */
  function headLines(ctx) {
    let all = ctx.lines, i = ctx.h1 ? all.findIndex(l => l.el === ctx.h1 || ctx.h1.contains(l.el)) : -1;
    if (i < 0) i = ctx.h1 ? all.findIndex(l => l.t === P.text(ctx.h1)) : -1;
    // No usable <h1>: the line that repeats the page title is the headline
    let line = false;
    if (i < 0) { i = all.findIndex(l => l.t.length > 8 && l.t.length < 300 && P.words(l.t).length > 2 && ctx.titles.some(t => P.titleSimilarity(t, l.t) >= 0.8)); line = i >= 0; }
    if (i < 0) i = 0;
    let head = [], longSeen = 0;
    for (let k = i + (ctx.h1 || line ? 1 : 0); k < all.length && head.length < 16 && longSeen < 2; k++) {
      if (all[k].t.length > P.LONG_TEXT) { longSeen++; if (longSeen > 1) break; }
      head.push({ ...all[k], pos: head.length + 1, long: all[k].t.length > P.LONG_TEXT, afterLong: longSeen > 0 });
    }
    let above = all.slice(Math.max(0, i - 4), i).map((l, k, a) => ({ ...l, pos: k - a.length, long: l.t.length > P.LONG_TEXT }));
    return { head, above };
  }

  function authorElements(ctx) {
    let els = ctx.elements, h1At = ctx.h1 ? els.indexOf(ctx.h1) : 0, found = [];
    els.forEach((el, i) => {
      let strong = /(^|\s)author(\s|$)/.test(el.getAttribute('rel') || '') || /(^|\s)(author|creator)(\s|$)/.test(el.getAttribute('itemprop') || '') || /author|creator/.test(el.getAttribute('property') || '');
      if (!strong && !PERSON_ELEMENT.test(P.classIdOf(el)) && !/byline|author/i.test(el.getAttribute('data-testid') || '') && el.tagName !== 'ADDRESS') return;
      if (el.tagName === 'META' || /^(BODY|MAIN|ARTICLE|HTML|FORM)$/.test(el.tagName)) return;
      let t = P.text(el);
      if (t.length < 2 || t.length > 200 || /:$/.test(t) || /photo|image|caption|media-credit/i.test(P.classIdOf(el) + P.classIdOf(el.parentNode)) || (el.closest && el.closest('figure, figcaption'))) return;
      found.push({ el, t, strong, dist: i - h1At, cls: el.getAttribute('class') || '' });
    });
    // keep the outermost byline element only
    return found.filter(f => !found.some(o => o !== f && o.el !== f.el && o.el.contains(f.el)));
  }

  function collectAuthors(ctx) {
    let { add, lang, now } = ctx, opt = { lang, now }, { head, above } = ctx.headZone;
    let els = authorElements(ctx).map(f => ({ ...f, names: NOT_BYLINE.test(f.t) || /^(about the authors?|author information|authors?|more from.*|view all.*)$/i.test(f.t) ? [] : bylineNames(f.t, opt) }));
    for (let f of els) {
      let r = f.t.match(/\b((?:medically |clinically )?reviewed|fact[- ]?checked|edited|translated|illustrated|photographs?)\s+by\s+(.+)$/i);
      if (r) add({ field: 'author', role: /review|fact/i.test(r[1]) ? 'reviewer' : /edit/i.test(r[1]) ? 'editor' : 'contributor', names: D.splitNames(r[2]), source: 'credit on page', evidence: f.t, confidence: 80 });
    }
    els = els.filter(f => f.names.length && !/\b(published|posted)\s+by\b/i.test(f.t));
    // Three or more different bylines belong to other articles; only one right at the headline can be this page's
    if (new Set(els.map(f => f.names.join('|').toLowerCase())).size >= 3) {
      let near = els.filter(f => f.dist > -12 && f.dist < 45).sort((a, b) => Math.abs(a.dist) - Math.abs(b.dist));
      ctx.note(`${els.length} bylines on the page belong to several articles (listing)`);
      // The nearest byline sits in the same kind of box as the others: it belongs to a card, too
      let box = f => { let b = f.el.parentNode; return `${b.tagName}.${b.getAttribute('class') || ''}/${f.cls}`; };
      let card = near.length && els.filter(f => box(f) === box(near[0]) && f.el.parentNode !== near[0].el.parentNode).length > 1;
      els = ctx.h1 && near.length && !card && head.concat(above).some(l => l.t.includes(near[0].names[0])) ? near.slice(0, 1) : [];
    }
    let several = els.filter(f => f === els[0] || (Math.abs(f.dist - els[0].dist) < 30 && f.cls === els[0].cls)); // co-authors in separate elements
    let merged = several.length > 1 ? [{ ...several[0], names: [...new Set(several.flatMap(f => f.names))], t: several.map(f => f.t).join('; ') }, ...els.filter(f => !several.includes(f))] : els;
    for (let f of merged) {
      let near = f.dist > -15 && f.dist < 60, by = BY_ANY.test(f.t);
      add({ field: 'author', role: 'author', visible: true, names: f.names, source: 'byline on page', selector: f.el.tagName.toLowerCase() + (f.el.getAttribute('class') ? '.' + f.el.getAttribute('class').trim().split(/\s+/)[0] : ''), evidence: f.t, confidence: near ? (by ? 91 : 87) : (f.strong || by ? 82 : 74) });
    }

    let by = BY_LANG[lang.slice(0, 2).toLowerCase()];
    for (let l of [...head, ...above].map(x => ({ ...x, t: x.t.replace(/^.{0,60}[/|•·–—-]\s*(?=by:?\s+\p{Lu})/iu, '').replace(/^[\s/|•·–—-]+/, '') }))) {
      if (l.t.length > 130 || NOT_BYLINE.test(l.t)) continue;
      let m = l.t.match(BY_ANY) || (by && l.t.match(by));
      if (/^written by/i.test(l.t) && head.some(o => /^(recorded|released|producers?|genre|label|length|director)\b/i.test(o.t))) continue; // credits of a song or film
      if (m && l.t.length > m[0].length + 1 && !/^(text|글|文|haber|article|post|report|review|authors?)\s+\p{Ll}/iu.test(l.t)) {
        add({ field: 'author', role: 'author', visible: true, names: bylineNames(l.t, opt), source: 'byline under headline', evidence: l.t, confidence: 90 });
      } else if (!l.long && l.pos <= 7) unmarkedByline(ctx, l, opt);
    }
    asianBylines(ctx);
    statements(ctx, opt);
    fields(ctx);
  }

  /** "RICARDO AGUILERA", "Lynne Peeples | 3 May 2021": a bare name counts only beside a date. */
  function unmarkedByline(ctx, l, opt) {
    let hasDate = D.findDates(l.t, opt).length > 0, zone = ctx.headZone.head;
    let beside = zone.some(o => Math.abs(o.pos - l.pos) === 1 && !o.long && D.findDates(o.t, opt).length && o.t.length < 70);
    if (!hasDate && !beside) return;
    let names = bylineNames(l.t, opt);
    if (!names.length || names.length > 4) return;
    let people = names.map(n => D.parseName(n));
    if (!people.every(p => p.firstName && p.lastName) || l.t.length > 90 || !/^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{P}\p{M}\s\p{N}|]+$/u.test(l.t)) return;
    let share = names.join(' ').length / l.t.replace(/[\d:|•·,-]+/g, ' ').trim().length;
    if (!hasDate && share < 0.6) return;
    if (l.el.closest && l.el.closest('a') && /\/(tag|topic|category|section)s?\//.test(l.el.closest('a').getAttribute('href') || '')) return;
    ctx.add({ field: 'author', role: 'author', visible: true, names, source: 'name beside the date under the headline', evidence: l.t, confidence: 50 }); // supports other evidence, never enough alone
  }

  /** "김진석 기자", "記者王小明／台北報導", "文／王小明". */
  function asianBylines(ctx) {
    let n = ctx.lines.length, zone = ctx.lines.filter((l, i) => l.t.length < 260 && (i < 40 || i > n - 12)).map(l => l.t);
    for (let t of zone) {
      let m = t.match(/(?:^|[\s=\]\[(（·|])(\p{Script=Hangul}{2,4})\s*(?:선임|수습|인턴|전문)?\s*(?:기자|특파원)(?!\p{Script=Hangul})/u) || t.match(/(?:記者|记者|撰文|作者|編譯|编译)\s*[:：／/]?\s*(\p{Script=Han}{2,4})\s*(?:[／/╱|\s]|$)/u) || t.match(/^(?:文|取材・文|執筆|著者|ライター)\s*[:：＝=／/]\s*([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー・\s]{2,14})(?:$|[／/（(|])/u);
      if (!m || /^(본지|취재|사진|전문|편집|報導|報道|综合|綜合|特約|本報|本报)/.test(m[1])) continue;
      ctx.add({ field: 'author', role: 'author', visible: true, names: [m[1]], source: 'byline on page', evidence: t.slice(0, 120), confidence: 86 });
      return;
    }
  }

  const STATEMENT = /\b(?:this|the)\s+(?:page|article|content|information|leaflet|guide|resource|post|report|factsheet|fact sheet|publication|booklet|text)\s+(?:was|has\s+been|is|were)\s+(?:originally\s+)?(written|produced|authored|developed|created|prepared)\s+(?:by|with)\s+([^.;|\n]+)/i;
  const WRITTEN = /(?:^|[.|•]\s*)(?:written|authored|analysis|reported|reporting|text|words|story)\s+by\s*:?\s+([^.;|\n]+)/i;

  function statements(ctx, opt) {
    let { add } = ctx;
    for (let l of ctx.allLines) {
      if (l.length > 400) continue;
      let m = l.match(STATEMENT);
      if (m) { add({ field: 'author', role: 'author', visible: true, names: D.splitNames(m[2].replace(/\s+(in|on|for)\s+(partnership|association|collaboration).*$/i, '')), source: 'authorship statement', evidence: l, confidence: 88 }); continue; }
      m = l.match(WRITTEN);
      // Lyrics and film pages credit the writer of the work, not of the page
      if (m && l.length < 160 && !/\breviewed\b|\b(lyrics?|song|music|directed|produced)\b/i.test(l.slice(0, m.index) + ctx.titles.join(' '))) add({ field: 'author', role: 'author', visible: true, names: bylineNames('by ' + m[1], opt), source: 'authorship statement', evidence: l, confidence: 85 });
      let pb = l.length < 120 && l.match(/^(?:(?:[Ff]irst\s+)?[Pp]ublished|[Pp]ublisher)\s*(?:by)?\s*:?\s+(?:by\s+)?(?:the\s+)?(\p{Lu}[^.;|\n]{2,80})$/u);
      if (pb && !D.findDates(pb[1], { allowYearOnly: true, now: ctx.now }).length) add({ field: 'publisher', value: D.cleanName(pb[1]), org: true, source: '"Published by" statement', evidence: l, confidence: 76 });
      let r = l.match(/\b((?:(?:medically|clinically)\s+)?(?:reviewed|fact[- ]checked)|edited)\s+by\s*:?\s+([^.;|\n]+)/i);
      if (r) add({ field: 'author', role: /edited/i.test(r[1]) ? 'editor' : 'reviewer', names: D.splitNames(r[2]), source: 'credit on page', evidence: l, confidence: 80 });
    }
  }

  /** "From: Department for Education", "Author: …" in definition lists, tables and label/value pairs. */
  function fields(ctx) {
    let from = [], els = ctx.bodyElements, label = /^(from|authors?|written by|organi[sz]ation|published by|publisher|author\(s\)|autor(?:es|en)?|auteurs?|verfasser|автор|نویسنده|المؤلف|作者|著者|저자)$/i;
    for (let el of els) {
      if (!/^(DT|TH|TD|STRONG|B|SPAN|P|DIV|LABEL|H[2-6])$/.test(el.tagName) || (el.children.length && el.tagName !== 'DT')) continue;
      let raw = (el.textContent || '').trim(); if (raw.length > 24 || raw.length < 2) continue;
      let name = raw.replace(/\s*[:：]$/, '').toLowerCase();
      if (!label.test(name)) continue;
      let next = el.nextElementSibling || (el.parentNode && el.parentNode.nextElementSibling);
      if (!next || P.text(next).length > 300) continue;
      if (/^(P|DIV|H[2-6]|SPAN)$/.test(el.tagName) && !/[:：]$/.test(raw) && !/^(DD|TD)$/.test(next.tagName)) continue;
      let links = Array.from(next.querySelectorAll('a')).map(P.text).filter(Boolean);
      let vals = (links.length ? links : D.splitNames(P.text(next))).filter(v => v.length < 120 && !/^(and|\d+ more|home|contact.*)$/i.test(v));
      if (!vals.length) continue;
      if (/publish/.test(name)) ctx.add({ field: 'publisher', value: vals[0], org: true, source: `"${raw}" field on page`, confidence: 78 });
      else if (name === 'from' || /organi/.test(name)) from.push(...vals);
      else ctx.add({ field: 'author', role: 'author', visible: true, names: vals, source: `"${name}" field on page`, evidence: `${raw} ${vals.join('; ')}`, confidence: 88 });
    }
    if (from.length) ctx.add({ field: 'author', role: 'organisation', names: [...new Set(from)], org: true, source: '"From:" organisation on page (GOV.UK style)', evidence: 'From: ' + from.join(', '), confidence: 74 });
  }

  // ---------------- dates ----------------

  function collectDates(ctx) {
    let { add, now, order } = ctx, opt = { now, order };
    for (let t of ctx.elements.filter(e => e.tagName === 'TIME' || e.hasAttribute('pubdate')).slice(0, 60)) {
      let shown = P.text(t), v = t.getAttribute('datetime') || t.getAttribute('content') || shown;
      // The date a reader sees wins over a datetime attribute that says something else (migrated or templated pages)
      let seenDate = D.findDates(shown, { ...opt, shortYear: true }), attr = D.parseDate(v, opt);
      if (seenDate.length === 1 && seenDate[0].precision === 'day' && (!attr || Math.abs(Date.UTC(attr.y, (attr.m || 1) - 1, attr.d || 1) - Date.UTC(seenDate[0].y, seenDate[0].m - 1, seenDate[0].d)) > 2 * 864e5)) v = seenDate[0];
      let own = P.text(t.parentNode), at = own.indexOf(shown), prev = t.parentNode && t.parentNode.previousElementSibling;
      let before = `${prev ? P.text(prev).slice(-60) : ''} ${own.slice(0, Math.max(0, at))}`, cls = P.classIdOf(t) + ' ' + P.classIdOf(t.parentNode);
      let label = nearestLabel(before.slice(-60)) || nearestLabel(shown.slice(0, 30)) || (/publish|posted|pubdate|entry-date|post-date/i.test(cls) ? 'published' : /updat|modif/i.test(cls) ? 'modified' : null);
      if (t.hasAttribute('pubdate')) label = 'published';
      let nearHead = ctx.headZone.head.concat(ctx.headZone.above).some(l => !l.long && l.pos <= 9 && (t.contains(l.el) || l.el.contains(t)) && l.t.includes(shown.slice(0, 20)));
      if (label === 'first' || label === 'published') add({ field: 'date', role: label === 'first' ? 'first' : 'published', visible: true, near: nearHead, value: v, source: '<time> labelled as publication', selector: 'time', evidence: `${before.trim()} ${shown}`, confidence: label === 'first' ? 96 : nearHead ? 87 : 74 });
      else if (label) add({ field: 'date', role: label, visible: true, value: v, source: `<time> labelled ${label}`, selector: 'time', evidence: `${before.trim()} ${shown}`, confidence: 80 });
      else add({ field: 'date', role: 'published', visible: true, near: nearHead, value: v, source: nearHead ? '<time> under the headline' : 'unlabelled <time> on page', selector: 'time', evidence: shown, confidence: nearHead ? 80 : 44 });
    }
    // Labelled dates in short lines anywhere; "Published" / "4 June 2018" may sit in separate cells
    let join = ls => ls.map((l, i) => (/^[\p{L}\s]{3,40}[:：]?$/u.test(l) && ls[i + 1] && D.findDates(ls[i + 1].slice(0, 40), opt).length ? `${l} ${ls[i + 1]}` : l));
    let main = join(ctx.lines.map(l => l.t)), seen = new Set(), headText = new Set(ctx.headZone.head.concat(ctx.headZone.above).map(l => l.t));
    for (let l of main.concat(join(ctx.allLines))) {
      if (seen.has(l) || l.length > 170) continue; seen.add(l);
      let end = 0;
      for (let f of D.findDates(l, opt)) {
        let label = labelBefore(D.latinDigits(l).slice(end, f.index)); end = f.index + f.raw.length;
        if (!label && /^\s*[（(]?(公開|投稿|掲載|発表|发布|發布|입력|published|yayınlandı)/iu.test(l.slice(end, end + 16))) label = 'published';
        if (!label && /^\s*[（(]?(更新|updated|수정)/iu.test(l.slice(end, end + 12))) label = 'modified';
        if (!label && f.precision === 'day' && l.length < 120 && /(?:posted|submitted|published|added|written)\s+by\s+.{2,50}\s+on\s+(?:\p{L}+,\s*)?$/iu.test(l.slice(0, f.index))) label = 'published';
        if (!label) continue;
        let pub = label === 'first' || label === 'published';
        if (label === 'released') { add({ field: 'date', role: 'published', visible: true, value: f, source: 'visible "released" label', evidence: l, confidence: 50 }); continue; }
        add({ field: 'date', role: label, visible: true, near: headText.has(l), value: f, source: `visible "${label === 'first' ? 'first published' : label}" label`, evidence: l, confidence: label === 'first' ? 96 : pub ? 88 : 80 });
      }
    }
    collectDatelines(ctx, opt);
    fromAddress(ctx);
  }

  /** A date that stands alone, or with a place, name or time, next to the headline. */
  function collectDatelines(ctx, opt) {
    let { head, above } = ctx.headZone, found0 = [...head, ...above].filter(l => !l.long).flatMap(l => D.findDates(l.t, opt).filter(f => f.precision === 'day').map(D.formatDate));
    if (new Set(found0).size > 3) return ctx.note('several different dates by the headline: a list, not a dateline');
    let before = l => { let i = ctx.lines.findIndex(x => x.el === l.el && x.t === l.t); return i > 0 ? ctx.lines[i - 1].t : ''; };
    for (let l of [...head.filter(x => x.pos <= 9), ...above]) {
      let t = D.latinDigits(l.t), found = D.findDates(t, { ...opt, shortYear: t.length < 40 }).filter(f => f.precision !== 'year');
      if (l.long || t.length > 170) { // "LAGOS, Nigeria 15 June 2026 – …": date that opens the article
        let first = found[0]; if (!first || first.index > 60 || first.precision !== 'day') continue;
        let after = t.slice(first.index + first.raw.length, first.index + first.raw.length + 14), beforeText = t.slice(0, first.index);
        if (/^\s*(\([^)]{2,8}\)\s*)?[.:)/]?\s*[-–—:|]/.test(after) && !/[.!?]\s/.test(beforeText) && beforeText.split(/\s+/).length < 8) ctx.add({ field: 'date', role: 'published', visible: true, near: true, value: first, source: 'date that opens the article', evidence: t.slice(0, 100), confidence: 74 });
        continue;
      }
      if (!found.length || found.length > 2) continue;
      if (found.length === 2 && !D.consistent(found[0], found[1])) { if (!/\/|\||•|·|updated|–/i.test(t)) continue; }
      let f = found[0], rest = t.slice(0, f.index) + ' ' + t.slice(f.index + f.raw.length);
      if (found[1]) rest = rest.replace(found[1].raw, ' ');
      let label = labelBefore(t.slice(0, f.index)); if (label) continue; // handled above
      let prev = before(l), told = prev.length < 45 && f.index < 3 ? nearestLabel(prev, { atEnd: true }) : null;
      if (told && !/^(published|first)$/.test(told)) continue; // "Date of birth" in the cell before
      let other = nearestLabel(t.slice(0, f.index).slice(-40)); if (other && !/^(published|first)$/.test(other)) continue;
      rest = rest.replace(WEEKDAY, ' ').replace(TIME, ' ').replace(READ, ' ').replace(/[\s,|•·.:;()\[\]\/–—-]+/g, ' ').trim();
      let n = rest ? rest.split(' ').length : 0;
      let c = n === 0 ? 80 : n <= 3 ? 76 : n <= 7 && f.precision === 'day' ? 70 : 0;
      if (f.precision !== 'day' && n > 0) c = 0;
      let today = opt.now || new Date();
      if (!ctx.h1 && f.y === today.getUTCFullYear() && f.m === today.getUTCMonth() + 1 && Math.abs(f.d - today.getUTCDate()) <= 1) c = 0; // today's date in the page banner
      if (l.pos < 0) c -= 4; if (l.afterLong) c -= 10; if (f.precision !== 'day') c -= 8;
      if (c >= 55) ctx.add({ field: 'date', role: 'published', visible: true, near: true, extra: n, value: f, source: 'dateline by the headline', evidence: l.t, confidence: c });
    }
  }

  function fromAddress(ctx) {
    let u = ctx.url || '', add = (value, c) => ctx.add({ field: 'date', role: 'published', value, source: 'date in URL path', evidence: u, confidence: c });
    let m = u.match(/\/(\d{2})\/(\d{2})\/((?:19|20)\d{2})\//); // /09/06/2005/
    if (m) return add(`${m[1]}/${m[2]}/${m[3]}`, 57);
    m = u.match(/\/((?:19|20)\d{2})\/[A-Za-z.]{2,20}(?:\/[a-z]{2,12})?\/(\d{2})\/(\d{2})\//); // /2008/POLITICS/12/22/
    if (m) return add(`${m[1]}-${m[2]}-${m[3]}`, 57);
    m = u.match(/\/((?:19|20)\d{2})[/-](0?[1-9]|1[0-2])(?:[/-](0?[1-9]|[12]\d|3[01]))?(?=[/_-]|$)/);
    if (m) return add(m[3] ? `${m[1]}-${m[2]}-${m[3]}` : `${m[1]}-${m[2].padStart(2, '0')}`, 57);
    m = u.match(/\/((?:19|20)\d{2})\/([a-z]{3,9})\/(\d{1,2})\//i); // /2021/mar/12/
    if (m) return add(`${m[3]} ${m[2]} ${m[1]}`, 57);
    m = u.match(/[/_=-]((?:19[5-9]|20[0-3])\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?=[/_.?-]|\d{4,8}|$)/); // /20210315/ or AEN20210315001
    if (m) return add(`${m[1]}-${m[2]}-${m[3]}`, 52);
  }

  // ---------------- website name ----------------

  const GENERIC = /^(home|home ?page|news|blog|index|main|menu|logo|welcome|website|start|startseite|accueil|inicio|articles?|search|site|skip to.*|go to.*|back.*|[^\p{L}\p{N}]*|image|top|page|details?|print|login|the site|all rights reserved|crown copyright|online|official (web)?site|untitled|my site|my blog|wordpress|default|ホーム|トップ(ページ)?|首页|首頁|홈|صفحه اصلی|الرئيسية|главная|ana sayfa)$/iu;

  /** Parts of <title> that are not this page's headline: "Headline | Section | Site". */
  function titleParts(ctx) {
    let t = P.text(ctx.doc.querySelector('title')), out = [];
    let parts = t.split(/\s*[|｜»«•·]\s*|\s+[-–—:]{1,2}\s+|\s+::\s+|\s*(?:－|―|‐|--)\s*|\s+\/\/\s+|\s*[:：]\s+(?=[^:]{2,40}$)|_(?=[^_]{2,20}$)/).map(x => x.trim()).filter(Boolean);
    // A title that is nothing like the headline is usually just the name of the site
    if (parts.length < 2) return ctx.h1 && t.length < 60 && P.titleSimilarity(t, P.text(ctx.h1)) < 0.2 ? [[t, 66]] : parts.length && t.length < 60 ? [[t, 46]] : out;
    let h1 = P.text(ctx.h1) || (ctx.meta['og:title'] || [''])[0];
    [[parts[parts.length - 1], 74], [parts[0], 62], ...(parts.length > 2 ? [[parts[parts.length - 2], 48]] : [])].forEach(([p, c]) => {
      if (h1 && (P.titleSimilarity(p, h1) >= 0.75 || h1.toLowerCase().includes(p.toLowerCase()))) return;
      if (!h1 && c !== 74) c -= 12;
      out.push([p, c]);
    });
    return out;
  }

  function collectSite(ctx) {
    let { doc, add, url } = ctx, host = P.hostOf(url);
    for (let [p, c] of titleParts(ctx)) add({ field: 'site', value: p, source: 'page title', selector: 'title', confidence: c });
    // Logo or link that leads to the home page
    let home = 0;
    for (let a of Array.from(doc.querySelectorAll('a[href]')).slice(0, 80)) {
      let h = a.getAttribute('href'), x; try { x = new URL(h, url); } catch (e) { continue; }
      if (x.hostname.replace(/^www\./, '') !== host || !/^\/((index|home|default)\.\w+|[a-z]{2}(-[a-z]{2})?)?\/?$/i.test(x.pathname) || x.search || (x.hash && x.hash.length > 1)) continue;
      let img = a.querySelector('img[alt], svg[aria-label], svg title'), alt = img && (img.getAttribute('alt') || img.getAttribute('aria-label') || P.text(img)) || '';
      for (let v of [alt, P.text(a), a.getAttribute('title'), a.getAttribute('aria-label')]) add({ field: 'site', value: String(v || '').replace(/^(nuovo |new )?logo\s+/i, '').replace(/\s*[-–|]?\s*\b(logo|home ?page|home|main page|website)\b\s*$/i, '').replace(/^(back to|go to|return to|visit|logo( of)?|home ?[-–|:]?)\s+(the\s+)?/i, ''), source: 'link to the home page', selector: 'a[href="/"]', confidence: 58 });
      if (++home > 4) break;
    }
    let body = (doc.body && doc.body.textContent || '').slice(-6000).replace(/\s+/g, ' ');
    let c = body.match(/(?:©|\(c\)|copyright(?=\s*(?:©|\(c\)|(?:19|20)\d{2})))\s*(?:copyright\s*)?(?:©\s*)?(?:(?:19|20)\d{2}\s*(?:[-–]\s*(?:(?:19|20)?\d{2}|present))?)?,?\s*(?:by\s+)?(?:the\s+)?(\p{Lu}[\p{L}\p{N}&'’.\- ]{2,50}?)(?=\s*(?:[.|,;©–•]|all rights|(?:19|20)\d{2}|$|\s-\s|inc\b|ltd\b|llc\b|privacy|terms))/iu);
    if (c) add({ field: 'site', value: c[1], source: 'copyright line', evidence: c[0], confidence: 46 });
  }

  function collect(ctx) {
    ctx.headZone = headLines(ctx);
    ctx.add({ field: 'title', value: P.text(ctx.h1), source: 'headline on page', selector: 'h1', visible: true, confidence: 84 });
    collectAuthors(ctx); collectDates(ctx); collectSite(ctx);
  }

  return { collect, bylineNames, nearestLabel, GENERIC, BY_ANY };
})();
if (typeof module === 'object' && module.exports) module.exports = BylineVisible;
