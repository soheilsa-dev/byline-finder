// Dev helper: run the extractor on live URLs and print the decision.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { parseHTML } = require('linkedom');
const X = require('../addon/content/extract.js');
for (const url of process.argv.slice(2)) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0' } });
    const { document } = parseHTML(await r.text());
    const m = X.extractWebMetadata(document, { url });
    console.log(url, '\n ', JSON.stringify({ author: m.author && [m.author.creators, m.author.source], authorReason: m.authorReason, date: m.date && [m.date.value, m.date.source], dateReason: m.dateReason, site: m.websiteTitle, other: m.otherDates.slice(0,3) }));
  } catch (e) { console.log(url, 'ERR', e.message); }
}
