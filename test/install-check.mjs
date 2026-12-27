// Installs an XPI through Zotero's own installer (what "Install Plugin From File..." uses) in the running TEST Zotero.
// Copying a file into the profile skips this step, so it cannot show that an installation is refused.
// Usage: node test/install-check.mjs <xpi> [refused]
import { zeval } from './zeval.mjs'; import { resolve } from 'path';
const [xpi, expect = 'installed'] = process.argv.slice(2);
const r = await zeval(`let { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs'), file = Zotero.File.pathToFile(${JSON.stringify(resolve(xpi))});
  let i = await AddonManager.getInstallForFile(file), err = null; try { await i.install(); } catch (e) { err = String(e); } await Zotero.Promise.delay(5000);
  let a = await AddonManager.getAddonByID('byline-finder@zotero-plugins');
  return { zotero: Zotero.version, compatible: i.addon && i.addon.isCompatible, file: i.addon && i.addon.version, err, error: i.error, installed: a && { version: a.version, active: a.isActive, appDisabled: a.appDisabled }, running: Zotero.BylineFinder ? Zotero.BylineFinder.version : null };`);
const works = !!r.installed && r.installed.active && r.installed.version === r.file && r.running === r.file, ok = expect === 'refused' ? !works : works;
console.log(ok ? 'PASS' : 'FAIL', `expected ${expect}:`, JSON.stringify(r)); process.exit(ok ? 0 : 1);
