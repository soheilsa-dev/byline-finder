// Checks in the running TEST Zotero that Byline Finder's requests carry no cookies and do not follow redirects by themselves.
import { createServer } from 'http'; import { zeval } from './zeval.mjs';
const seen = []; const s = createServer((q, r) => { seen.push([q.url, q.headers.cookie || '']); if (q.url === '/go') { r.writeHead(302, { Location: '/target' }); return r.end(); } r.writeHead(q.url === '/busy' ? 503 : 200, { 'Set-Cookie': 'login=secret; Path=/', 'Content-Type': 'text/html' }); r.end('<title>x</title>'); });
await new Promise(ok => s.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${s.address().port}`;
const out = await zeval(`let scope = Zotero.BylineFinder.net, t = Date.now();
  await Zotero.HTTP.request('GET', '${base}/login'); await Zotero.HTTP.request('GET', '${base}/plain');
  await scope.once('${base}/ours'); let go = await scope.once('${base}/go'), busy = await scope.once('${base}/busy');
  let refused; try { await scope.get('${base}/x'); refused = 'NOT REFUSED'; } catch (e) { refused = e.message; }
  return { redirect: go.status, location: go.getResponseHeader('Location'), busy: busy.status, ms: Date.now() - t, refused };`);
s.close();
const cookie = p => (seen.find(x => x[0] === p) || [])[1];
const checks = { 'Zotero itself sends the cookie (test is meaningful)': /secret/.test(cookie('/plain')), 'our request sends no cookie': cookie('/ours') === '', 'redirect is reported, not followed': out.redirect >= 300 && out.redirect < 400 && !seen.some(x => x[0] === '/target'), 'a busy server is not retried in place': seen.filter(x => x[0] === '/busy').length === 1, 'local address refused': /local network/.test(out.refused) };
for (const [k, v] of Object.entries(checks)) console.log(v ? 'PASS ' : 'FAIL ', k); console.log(out); process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
