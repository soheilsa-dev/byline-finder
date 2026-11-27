/* TEST ONLY: lets the test runner evaluate JS in Zotero over localhost. Never ship or install in a real profile. */
var AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
function install() {} function uninstall() {}
async function startup() {
  await Zotero.initializationPromise;
  let E = function () {};
  E.prototype = {
    supportedMethods: ['POST'], supportedDataTypes: ['text/plain', 'application/json'],
    init: async function (req) {
      try {
        let code = typeof req.data === 'string' ? req.data : req.data.code;
        let r = await new AsyncFunction('Zotero', code)(Zotero);
        return [200, 'application/json', JSON.stringify({ ok: true, result: r === undefined ? null : r })];
      } catch (e) { return [200, 'application/json', JSON.stringify({ ok: false, error: String(e), stack: e.stack })]; }
    }
  };
  Zotero.Server.Endpoints['/byline-test/eval'] = E;
}
function shutdown() { delete Zotero.Server.Endpoints['/byline-test/eval']; }
