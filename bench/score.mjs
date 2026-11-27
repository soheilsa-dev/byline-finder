// Scores stock Zotero, Zotero + Byline Finder, and MyBib against bench/ground-truth.json.
// Author and date are scored separately: correct / incorrect / missed (blank but recoverable) / justified blank,
// plus "year only" for a correct year given without the month/day the page states.
import { readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
const D = createRequire(import.meta.url)('../addon/content/dates.js');

const gt = JSON.parse(readFileSync('bench/ground-truth.json', 'utf8')).items;
const zr = JSON.parse(readFileSync('bench/results-zotero.json', 'utf8'));
const MONTHS = 'Jan|Feb|Mar|Apr|May|June|July|Aug|Sept|Oct|Nov|Dec';
const mybib = readFileSync('bench/results-mybib.tsv', 'utf8').split(/\r?\n/).filter(Boolean).map(l => {
  const [i, , card = '', cit = ''] = l.split('\t');
  // card: "<title> <credibility> <Authors>·<year> <site>·<url>"
  const m = card.match(/(?:credible|caution)\s+(.*?)\s*·\s*((?:19|20)\d\d)?/i);
  let authors = m ? m[1] : '';
  if (/^Anon\b/i.test(authors)) authors = ''; // MyBib shows "Anon" when it has no author
  const head = cit.split('Accessed')[0];
  const dm = head.match(new RegExp(`(\\d{1,2} (?:${MONTHS})\\.? (?:19|20)\\d\\d|(?:${MONTHS})\\.? (?:19|20)\\d\\d|, ((?:19|20)\\d\\d),)`));
  let date = dm ? (dm[2] || dm[1].replace('.', '')) : (cit.trim() ? '' : (m && m[2]) || '');
  return { i: +i, authors: authors.split(/,\s*|\s+and\s+/).filter(Boolean), date, citation: cit.trim().slice(0, 300) };
});

const norm = s => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
const cname = c => typeof c === 'string' ? c : (c.name || [c.firstName, c.lastName].filter(Boolean).join(' '));
const lastOf = s => norm(s).split(' ').pop();

function scoreAuthor(got, acceptable) {
  got = got.map(cname).filter(Boolean);
  const blankOk = acceptable.some(a => a.length === 0);
  if (!got.length) return blankOk ? 'justified blank' : 'missed';
  for (const a of acceptable.filter(a => a.length)) {
    if (/et al/i.test(got.join(' '))) { if (lastOf(got[0].replace(/et al.*/i, '')) === lastOf(a[0])) return 'correct'; continue; }
    if (a.length === got.length && a.every((x, k) => norm(x) === norm(got[k]) || lastOf(x) === lastOf(got[k]))) return 'correct';
  }
  return 'incorrect';
}
function scoreDate(got, truth) {
  const g = got ? D.parseDate(got) : null;
  if (!g) return truth ? 'missed' : 'justified blank';
  if (!truth) return 'incorrect';
  const t = D.parseDate(truth);
  if (!D.consistent(g, t)) return 'incorrect';
  const rank = { year: 0, month: 1, day: 2 };
  return rank[g.precision] < rank[t.precision] ? 'year only' : 'correct';
}

const rows = gt.map(t => {
  const z = zr.find(o => o && o.i === t.i) || {};
  const mb = mybib.find(o => o.i === t.i) || { authors: [], date: '' };
  const tools = {
    stock: { authors: (z.stock && z.stock.creators) || [], date: (z.stock && z.stock.date) || '', error: z.error || (z.fallback && 'not run') },
    plugin: { authors: (z.plugin && z.plugin.creators) || [], date: (z.plugin && z.plugin.date) || '', error: z.error },
    mybib: { authors: mb.authors, date: mb.date }
  };
  const r = { i: t.i, url: z.url, truth: { author: t.author, date: t.date, note: t.note } };
  for (const [k, v] of Object.entries(tools)) {
    r[k] = v.error ? { error: v.error } : { author: v.authors.map(cname), date: v.date, authorScore: scoreAuthor(v.authors, t.author), dateScore: scoreDate(v.date, t.date) };
  }
  return r;
});

const cats = ['correct', 'year only', 'incorrect', 'missed', 'justified blank'];
const summary = {};
for (const k of ['stock', 'plugin', 'mybib']) {
  summary[k] = { author: Object.fromEntries(cats.map(c => [c, 0])), date: Object.fromEntries(cats.map(c => [c, 0])), errors: 0 };
  for (const r of rows) {
    if (r[k].error) { summary[k].errors++; continue; }
    summary[k].author[r[k].authorScore]++; summary[k].date[r[k].dateScore]++;
  }
}
writeFileSync('bench/scores.json', JSON.stringify({ summary, rows }, null, 1));
console.log(JSON.stringify(summary));
for (const r of rows) console.log(r.i, ['stock', 'plugin', 'mybib'].map(k => r[k].error ? `${k}:ERR` : `${k}:${r[k].authorScore}/${r[k].dateScore} [${r[k].author.join('; ').slice(0, 40)} | ${r[k].date}]`).join('  '));
