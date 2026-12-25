// Collect candidate URLs from citations written by Wikipedia editors (independent of our extractor).
// Output: <corpusDir>/candidates.json  [{url, lang, cite:{title,authors,date,site,publisher}, kind}]
// Usage: node bench/corpus/collect.mjs <corpusDir>
import { writeFileSync, readFileSync, existsSync } from 'fs';
const dir = process.argv[2];
const UA = { 'User-Agent': 'MetadataBench/1.0 (metadata extraction research; generic client)' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
// wiki -> [template names, requests of 50 random articles]
const WIKIS = {
  en: [['cite web', 'cite news', 'cite report', 'cite magazine', 'cite thesis', 'cite press release'], 26],
  fa: [['cite web', 'cite news', 'یادکرد وب', 'یادکرد خبر'], 5], ar: [['استشهاد ويب', 'مرجع ويب', 'cite web', 'cite news', 'استشهاد بخبر'], 4],
  de: [['internetquelle'], 4], fr: [['lien web', 'article'], 4], es: [['cita web', 'cita noticia'], 4], it: [['cita web', 'cita news'], 3],
  pt: [['citar web', 'citar notícia', 'citar jornal'], 3], ja: [['cite web', 'cite news'], 4], ru: [['cite web', 'cite news', 'публикация'], 3],
  tr: [['web kaynağı', 'haber kaynağı'], 3], zh: [['cite web', 'cite news'], 3], nl: [['citeer web'], 3]
};
const P = { // parameter aliases
  url: ['url', 'نشانی', 'پیوند', 'مسار', 'lire en ligne', 'ссылка'], title: ['title', 'titel', 'titre', 'título', 'titulo', 'titolo', 'عنوان', 'başlık', 'заглавие'],
  date: ['date', 'datum', 'fecha', 'data', 'تاریخ', 'تاريخ', 'tarih', 'дата', 'year', 'año', 'ano', 'année'],
  site: ['website', 'work', 'werk', 'newspaper', 'site', 'périodique', 'obra', 'sitioweb', 'periódico', 'sito', 'opera', 'çalışma', 'وبگاه', 'موقع', 'magazine', 'journal', 'jornal'],
  publisher: ['publisher', 'hrsg', 'éditeur', 'editorial', 'editor', 'editore', 'publicado', 'yayıncı', 'ناشر', 'издательство', 'institution', 'agency'],
  author: ['author', 'author1', 'autor', 'auteur', 'auteur1', 'autore', 'yazar', 'نویسنده', 'مؤلف', 'автор', 'authors', 'auteurs'],
  last: ['last', 'last1', 'nom1', 'apellido', 'apellidos', 'apellido1', 'cognome', 'cognome1', 'último', 'ultimo', 'soyadı', 'soyadı1', 'نام خانوادگی', 'نام خانوادگی۱', 'الأخير', 'الأخير1', 'sobrenome', 'achternaam'],
  first: ['first', 'first1', 'prénom1', 'nombre', 'nombre1', 'nome', 'nome1', 'primeiro', 'ad', 'ad1', 'نام', 'نام۱', 'الأول', 'الأول1', 'voornaam'],
  last2: ['last2', 'nom2', 'apellido2', 'cognome2', 'soyadı2'], first2: ['first2', 'prénom2', 'nombre2', 'nome2', 'ad2']
};
function templates(text, names) {
  const out = []; const re = /\{\{\s*([^|{}\n]+?)\s*\|/g; let m;
  while ((m = re.exec(text))) {
    if (!names.includes(m[1].toLowerCase().replace(/_/g, ' '))) continue;
    let depth = 0, i = m.index;
    for (; i < text.length; i++) { if (text.startsWith('{{', i)) { depth++; i++; } else if (text.startsWith('}}', i)) { depth--; i++; if (!depth) break; } }
    const body = text.slice(m.index + 2, i - 1), parts = []; let cur = '', d = 0;
    for (let k = 0; k < body.length; k++) {
      const two = body.substr(k, 2);
      if (two === '{{' || two === '[[') { d++; cur += two; k++; } else if (two === '}}' || two === ']]') { d--; cur += two; k++; }
      else if (body[k] === '|' && !d) { parts.push(cur); cur = ''; } else cur += body[k];
    }
    parts.push(cur);
    const o = {};
    for (const p of parts.slice(1)) { const e = p.indexOf('='); if (e > 0) o[p.slice(0, e).trim().toLowerCase()] = p.slice(e + 1).trim().replace(/<!--.*?-->/gs, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/'''?/g, ''); }
    const g = k => { for (const a of P[k]) if (o[a]) return o[a]; return ''; };
    const url = g('url'); if (!/^https?:\/\//.test(url)) continue;
    const authors = [g('last') && [g('first'), g('last')].filter(Boolean).join(' '), g('last2') && [g('first2'), g('last2')].filter(Boolean).join(' ')].filter(Boolean);
    out.push({ url: url.split(/\s/)[0], template: m[1].toLowerCase(), cite: { title: g('title'), authors: authors.length ? authors : [g('author')].filter(Boolean), date: g('date'), site: g('site'), publisher: g('publisher') } });
  }
  return out;
}
const only = process.env.LANGS && process.env.LANGS.split(',');
const all = new Map(only && existsSync(`${dir}/candidates.json`) ? JSON.parse(readFileSync(`${dir}/candidates.json`, 'utf8')).map(x => [x.url, x]) : []);
for (const [lang, [names, n0]] of Object.entries(WIKIS)) {
  if (only && !only.includes(lang)) continue;
  const n = only ? Math.min(n0, 2) : n0;
  for (let i = 0; i < n; i++) {
    const t = names[i % names.length];
    const q = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrsearch: `hastemplate:"${t}" insource:"202"`, gsrsort: 'random', gsrlimit: '50', gsrnamespace: '0', prop: 'revisions', rvprop: 'content', rvslots: 'main' });
    try {
      const r = await fetch(`https://${lang}.wikipedia.org/w/api.php?${q}`, { headers: UA }); const j = await r.json();
      for (const p of (j.query && j.query.pages) || []) for (const c of templates(p.revisions?.[0]?.slots?.main?.content || '', names)) if (!all.has(c.url)) all.set(c.url, { lang, article: p.title, ...c });
      if (!j.query) console.log(lang, t, JSON.stringify(j).slice(0, 150));
    } catch (e) { console.log(lang, t, e.message); }
    await sleep(only ? 6000 : 3000);
  }
  console.log(lang, [...all.values()].filter(x => x.lang === lang).length);
}
writeFileSync(`${dir}/candidates.json`, JSON.stringify([...all.values()], null, 0));
console.log('total', all.size);
