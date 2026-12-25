// Evaluate JS inside a running *test* Zotero (needs the test bridge plugin). Usage: node test/zeval.mjs "<code>"
export async function zeval(code) {
  const r = await fetch(`http://127.0.0.1:${process.env.ZOTERO_PORT || 23120}/byline-test/eval`, { method: 'POST', headers: { 'Content-Type': 'text/plain', Connection: 'close' }, body: code });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error + '\n' + j.stack);
  return j.result;
}
if (process.argv[1].endsWith('zeval.mjs')) console.log(JSON.stringify(await zeval(process.argv[2]), null, 1));
