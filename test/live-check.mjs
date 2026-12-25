// Asks the real registries once each, with the plugin's own queries. Fake servers cannot show that a query is refused. Usage: node test/live-check.mjs
import { createRequire } from 'module'; const require = createRequire(import.meta.url), L = require('../addon/content/lookup.js');
const seen = [], fetchJSON = async u => { await new Promise(r => setTimeout(r, 1200)); const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); seen.push([new URL(u).host, r.status]); if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status }); return r.json(); };
const a = await L.identify({ titles: ['Oldest Known Pantherine Skull and Evolution of the Tiger'], frontText: 'Oldest Known Pantherine Skull and Evolution of the Tiger Ji H. Mazák, Per Christiansen, Andrew C. Kitchener 2011' }, { fetchJSON });
await L.identify({ titles: ['Zzqx no such work exists anywhere at all'], frontText: 'x' }, { fetchJSON });
const ok = a.record?.registry === 'Crossref' && a.record.doi === '10.1371/journal.pone.0025483' && seen.every(([h, s]) => s === 200 || (h === 'api.openalex.org' && s === 429));
console.log(ok ? 'PASS' : 'FAIL', a.record?.doi, seen); process.exit(ok ? 0 : 1);
