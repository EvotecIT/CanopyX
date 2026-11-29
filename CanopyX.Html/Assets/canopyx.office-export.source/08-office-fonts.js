  // The PDF writer draws WinAnsi text with its standard font and needs an embedded TrueType font for anything else, such
  // as "Łódź" or "Plzeň". A host supplies one through pdfFonts: { regular, bold? }, the grid or tree option first, else
  // the view definition's. A face is an OfficeIMO PdfFont, TrueType bytes (a Uint8Array or ArrayBuffer), an address, or
  // the protocol's { url } or { data } (base64). Only a PDF export prepares the faces, under the export's signal. Each
  // source is prepared once and reused by later exports; a source that fails to load or parse is dropped, so the next
  // export tries it again. Without a bold face the writer emboldens the regular one.
  const PDF_FACES = ["regular", "bold"], pdfFontsByKey = new Map(), pdfFontsByBytes = new WeakMap();
  function pdfFontSource(face, source) {
    if (typeof source === "string" && source) return { key: "url:" + source, url: source };
    if (source instanceof Uint8Array || source instanceof ArrayBuffer) return { key: source, bytes: new Uint8Array(source) };
    const keys = source && typeof source === "object" ? Object.keys(source) : [];
    if (keys.length === 1 && keys[0] === "url" && typeof source.url === "string" && source.url) return { key: "url:" + source.url, url: source.url };
    if (keys.length === 1 && keys[0] === "data" && typeof source.data === "string" && source.data) return { key: "data:" + source.data, data: source.data };
    throw new Error("CanopyX: pdfFonts." + face + " must be a PdfFont, TrueType bytes, an address, { url } or { data }.");
  }
  function pdfFontBase64(data) {
    if (typeof Uint8Array.fromBase64 === "function") return Uint8Array.fromBase64(data);
    const text = atob(data), bytes = new Uint8Array(text.length);
    for (let index = 0; index < text.length; index++) bytes[index] = text.charCodeAt(index);
    return bytes;
  }
  async function pdfFontLoad(source, signal) {
    let bytes = source.bytes;
    if (source.data !== undefined) bytes = pdfFontBase64(source.data);
    else if (source.url !== undefined) {
      const response = await fetch(source.url, { signal, credentials: "same-origin" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      bytes = new Uint8Array(await response.arrayBuffer());
    }
    return global.OfficeIMO.PdfFont.create(bytes, { signal });
  }
  async function pdfFontFace(face, value, signal) {
    if (value instanceof global.OfficeIMO.PdfFont) return value;
    const source = pdfFontSource(face, value), cache = typeof source.key === "string" ? pdfFontsByKey : pdfFontsByBytes;
    let font = cache.get(source.key);
    if (!font) {
      font = pdfFontLoad(source, signal);
      cache.set(source.key, font);
      font.catch(() => { if (cache.get(source.key) === font) cache.delete(source.key); });
    }
    try { return await font; } catch (error) {
      // Another export's cancellation ended a shared preparation; this export prepares the font again under its own signal.
      if (error?.name === "AbortError" && !signal.aborted) return pdfFontFace(face, value, signal);
      if (error?.name === "AbortError" || error?.name === "TimeoutError") throw error;
      throw new Error("CanopyX: the PDF font pdfFonts." + face + " could not be loaded" + (source.url ? " from " + source.url : "") + ": " + error?.message, { cause: error });
    }
  }
  async function pdfFonts(grid, signal) {
    const spec = grid && (grid.opts.pdfFonts ?? grid.view.pdfFonts);
    if (spec == null) return undefined;
    if (typeof spec !== "object" || spec.regular == null || Object.keys(spec).some(face => !PDF_FACES.includes(face)))
      throw new Error("CanopyX: pdfFonts needs a regular face and accepts regular and bold.");
    const faces = PDF_FACES.filter(face => spec[face] != null);
    const fonts = await Promise.all(faces.map(face => pdfFontFace(face, spec[face], signal)));
    return Object.fromEntries(faces.map((face, index) => [face, fonts[index]]));
  }
  // Without a font, the writer refuses text outside WinAnsi. The export then names the first such character and points to
  // pdfFonts. Any other writer error passes through unchanged.
  const PDF_FONT_REQUIRED = /Text U\+([0-9A-F]+) needs an embedded Unicode TrueType font/;
  function pdfFontError(grid, error) {
    const match = grid && error instanceof global.OfficeIMO.NotSupportedError && PDF_FONT_REQUIRED.exec(error.message);
    if (!match) return error;
    const values = { character: String.fromCodePoint(parseInt(match[1], 16)), code: match[1].padStart(4, "0") };
    return new Error(fill(grid.labels.gridExportPdfFontRequired, values), { cause: error });
  }
