/* Byline Finder bootstrap (Zotero 7+ plugin lifecycle). */
var BylineEngine, BylineDates, BylinePage, BylineStructured, BylineVisible, BylineResolve, BylineRecover, BylineAcquire, BylineWayback, BylineLookup, BylineGather, BylineDiagnostics, BylineFront, BylinePDF, BylineOCR, BylineNet, BylinePdfRead, BylinePane;

function install() {}
function uninstall() {}

async function startup({ id, version, rootURI }) {
  await Zotero.initializationPromise;
  for (let f of ['dates', 'page', 'structured', 'visible', 'resolve', 'recover', 'acquire', 'wayback', 'lookup', 'gather', 'diagnostics', 'pdffront', 'pdfmeta', 'ocr', 'net', 'pdfread', 'pane', 'engine']) {
    // Zotero 11 refuses scripts from inside an XPI unless this is stated
    Services.scriptloader.loadSubScriptWithOptions(rootURI + `content/${f}.js`, { target: globalThis, allowUnsafeURL: true });
  }
  await BylineEngine.startup({ id, version, rootURI });
  for (let win of Zotero.getMainWindows()) onMainWindowLoad({ window: win });
}

function shutdown({ id }, reason) {
  if (reason === APP_SHUTDOWN) return;
  for (let win of Zotero.getMainWindows()) onMainWindowUnload({ window: win });
  BylineEngine && BylineEngine.shutdown();
  BylineEngine = BylineDates = BylinePage = BylineStructured = BylineVisible = BylineResolve = BylineRecover = BylineAcquire = BylineWayback = BylineLookup = BylineGather = BylineDiagnostics = BylineFront = BylinePDF = BylineOCR = BylineNet = BylinePdfRead = BylinePane = undefined;
}

// Menu labels and the item-pane header are Fluent strings: link the plugin's .ftl into each window
function onMainWindowLoad({ window }) {
  window.MozXULElement.insertFTLIfNeeded('byline-finder.ftl');
}
function onMainWindowUnload({ window }) {
  window.document.querySelector('[href="byline-finder.ftl"]')?.remove();
}
