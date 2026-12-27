// The installed version finds and installs the published update through Zotero's own updater. TEST profile only. Usage: node test/update-check.mjs <expected version>
import { zeval } from './zeval.mjs';
const r = await zeval(`let { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs'), id = 'byline-finder@zotero-plugins', a = await AddonManager.getAddonByID(id), before = a && [a.version, a.isActive];
  let found = await new Promise(ok => { let got = null; a.findUpdates({ onUpdateAvailable: (x, i) => { got = i; }, onUpdateFinished: () => ok(got) }, AddonManager.UPDATE_WHEN_USER_REQUESTED); });
  if (!found) return { zotero: Zotero.version, before, found: null }; await found.install(); await Zotero.Promise.delay(3000); a = await AddonManager.getAddonByID(id);
  return { zotero: Zotero.version, before, from: found.sourceURI.spec, after: [a.version, a.isActive], running: Zotero.BylineFinder?.version };`);
const ok = r.after?.[0] === process.argv[2] && r.after[1] && r.running === process.argv[2]; console.log(ok ? 'PASS' : 'FAIL', JSON.stringify(r)); process.exit(ok ? 0 : 1);
