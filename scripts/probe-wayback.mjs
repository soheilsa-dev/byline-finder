// Dev helper: run the Wayback fallback for a URL + title against the real archive.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { parseHTML } = require('linkedom');
const W = require('../addon/content/wayback.js');
const [url, itemTitle, needDate = 'true', needAuthor = 'true'] = process.argv.slice(2);
const r = await W.lookup(url, {
  fetchText: async u => { const res = await fetch(u); if (!res.ok) throw new Error('HTTP ' + res.status); return res.text(); },
  parse: h => parseHTML(h).document, itemTitle, need: { author: needAuthor === 'true', date: needDate === 'true' }
});
console.log(JSON.stringify({ author: r.author && [r.author.creators, r.author.source], date: r.date && [r.date.value, r.date.source], knownExistedBy: r.knownExistedBy && r.knownExistedBy.value, notes: r.notes }, null, 1));
