/* Byline Finder: local OCR for image-only PDFs (first 3 pages). Nothing leaves the computer.
 *  - Windows 10/11: built-in Windows.Data.Pdf + Windows.Media.Ocr via PowerShell (no install needed)
 *  - macOS / Linux: poppler's pdftoppm + tesseract, if both are installed and on PATH */
var BylineOCR = {
  PAGES: 3,

  async run(pdfPath) {
    try {
      let { Subprocess } = ChromeUtils.importESModule('resource://gre/modules/Subprocess.sys.mjs');
      let tmp = await IOUtils.createUniqueDirectory(PathUtils.tempDir, 'byline-ocr');
      try {
        let lines = Zotero.isWin ? await this.windows(Subprocess, pdfPath, tmp) : await this.tesseract(Subprocess, pdfPath, tmp);
        if (!lines) return { error: Zotero.isWin ? 'Windows OCR returned no text' : 'Image-only PDF: install poppler (pdftoppm) and tesseract to enable local OCR' };
        return { pages: this.toPages(lines) };
      } finally {
        await IOUtils.remove(tmp, { recursive: true, ignoreAbsent: true });
      }
    } catch (e) {
      Zotero.logError(e);
      return { error: `Local OCR failed (${String(e.message || e).slice(0, 100)})` };
    }
  },

  /** "height<TAB>text" lines, pages separated by form feeds -> extractor pages. */
  toPages(out) {
    return out.split('\f').map(p => p.split(/\r?\n/).map(l => {
      let [h, ...t] = l.split('\t');
      return { text: t.join('\t').trim(), size: parseFloat(h) || 10 };
    }).filter(l => l.text));
  },

  async exec(Subprocess, command, args) {
    let proc = await Subprocess.call({ command, arguments: args, stderr: 'pipe' });
    let out = '', chunk;
    while ((chunk = await proc.stdout.readString())) out += chunk;
    await proc.wait();
    return out;
  },

  async windows(Subprocess, pdfPath, tmp) {
    let ps = await Subprocess.pathSearch('powershell.exe');
    let script = PathUtils.join(tmp, 'ocr.ps1');
    await IOUtils.writeUTF8(script, await Zotero.File.getResourceAsync(BylineEngine.rootURI + 'content/ocr-windows.ps1'));
    let outFile = PathUtils.join(tmp, 'out.txt');
    await this.exec(Subprocess, ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, pdfPath, outFile, String(this.PAGES)]);
    return (await IOUtils.exists(outFile)) ? (await IOUtils.readUTF8(outFile)).trim() : '';
  },

  async tesseract(Subprocess, pdfPath, tmp) {
    let pdftoppm, tess;
    try { pdftoppm = await Subprocess.pathSearch('pdftoppm'); tess = await Subprocess.pathSearch('tesseract'); }
    catch (e) { return ''; }
    await this.exec(Subprocess, pdftoppm, ['-r', '200', '-f', '1', '-l', String(this.PAGES), '-png', pdfPath, PathUtils.join(tmp, 'p')]);
    let pngs = (await IOUtils.getChildren(tmp)).filter(f => f.endsWith('.png')).sort();
    let pages = [];
    for (let png of pngs) {
      let tsv = await this.exec(Subprocess, tess, [png, 'stdout', 'tsv']);
      // group words by line, use word height as font-size proxy
      let lines = new Map();
      for (let row of tsv.split('\n').slice(1)) {
        let c = row.split('\t');
        if (c.length < 12 || !c[11].trim()) continue;
        let k = `${c[2]}-${c[3]}-${c[4]}`;
        let l = lines.get(k) || { h: 0, t: [] };
        l.h = Math.max(l.h, +c[9]); l.t.push(c[11]);
        lines.set(k, l);
      }
      pages.push([...lines.values()].map(l => `${l.h}\t${l.t.join(' ')}`).join('\n'));
    }
    return pages.join('\f');
  }
};
