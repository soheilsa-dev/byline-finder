/* Byline Finder bootstrap (Zotero 7+ plugin lifecycle). */
var BylineEngine, BylineDates, BylinePage, BylineStructured, BylineVisible, BylineResolve, BylineRecover, BylineAcquire, BylineExtract, BylineWayback, BylinePDF, BylineOCR;

function install() {}
function uninstall() {}

async function startup({ id, version, rootURI }) {
  await Zotero.initializationPromise;
  for (let f of ['dates', 'page', 'structured', 'visible', 'resolve', 'recover', 'acquire', 'extract', 'wayback', 'pdfmeta', 'ocr', 'engine']) {
    Services.scriptloader.loadSubScript(rootURI + `content/${f}.js`);
  }
  await BylineEngine.startup({ id, version, rootURI });
  for (let win of Zotero.getMainWindows()) onMainWindowLoad({ window: win });
}

function shutdown({ id }, reason) {
  if (reason === APP_SHUTDOWN) return;
  for (let win of Zotero.getMainWindows()) onMainWindowUnload({ window: win });
  BylineEngine && BylineEngine.shutdown();
  BylineEngine = BylineDates = BylinePage = BylineStructured = BylineVisible = BylineResolve = BylineRecover = BylineAcquire = BylineExtract = BylineWayback = BylinePDF = BylineOCR = undefined;
}

// Menu labels and the item-pane header are Fluent strings: link the plugin's .ftl into each window
function onMainWindowLoad({ window }) {
  window.MozXULElement.insertFTLIfNeeded('byline-finder.ftl');
}
function onMainWindowUnload({ window }) {
  window.document.querySelector('[href="byline-finder.ftl"]')?.remove();
}
