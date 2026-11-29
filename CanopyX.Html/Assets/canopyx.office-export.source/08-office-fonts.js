  // The PDF writer embeds a TrueType font for its text. Without the host's pdfFonts: { regular, bold? } (the grid or tree option
  // first, else the view definition's) it uses Archivo Regular and Bold from the pdf-fonts part, which cover Latin scripts such as
  // "Łódź" or "Plzeň"; Greek, Cyrillic and other scripts need a host font. A face is an OfficeIMO PdfFont, TrueType bytes (a
  // Uint8Array or ArrayBuffer), an address, the protocol's { url } or { data } (base64), a host object with toBytes(), or a function ({ signal }) that returns the bytes or
  // a promise of them, so a page loads a font only when its first PDF export runs. Only a PDF export prepares the faces. Each
  // unchanged source is prepared once and reused by later exports. A source that fails to load or parse is dropped, so the next
  // export tries it again. Without a bold face the writer emboldens the regular one.
  const PDF_FACES = ["regular", "bold"], pdfFontsByKey = new Map(), pdfFontsByBytes = new WeakMap();
  const PDF_FONT_MAX_BYTES = 16 * 1024 * 1024;
  function pdfFontAddress(url) {
    let resolved;
    try { resolved = new URL(url, document.baseURI).href; }
    catch { resolved = url; }
    return { key: "url:" + resolved, address: resolved, url };
  }
  function pdfFontSource(face, source) {
    if (typeof source === "string" && source) return pdfFontAddress(source);
    if (source instanceof Uint8Array || source instanceof ArrayBuffer) return { key: source, bytes: source };
    if (source && typeof source === "object" && typeof source.toBytes === "function") return { key: source, provider: source };
    if (typeof source === "function") return { key: source, loader: source };
    const keys = source && typeof source === "object" ? Object.keys(source) : [];
    if (keys.length === 1 && keys[0] === "url" && typeof source.url === "string" && source.url) return pdfFontAddress(source.url);
    if (keys.length === 1 && keys[0] === "data" && typeof source.data === "string" && source.data) return { key: "data:" + source.data, data: source.data };
    throw new Error("CanopyX: pdfFonts." + face + " must be a PdfFont, TrueType bytes, an address, { url }, { data } or a function that returns bytes.");
  }
  function pdfFontBase64(data) {
    if (typeof Uint8Array.fromBase64 === "function") return Uint8Array.fromBase64(data);
    const text = atob(data), bytes = new Uint8Array(text.length);
    for (let index = 0; index < text.length; index++) bytes[index] = text.charCodeAt(index);
    return bytes;
  }
  function pdfFontTooLarge() {
    return new RangeError("A PDF font face must not exceed 16 MiB.");
  }
  async function fetchPdfFont(url, signal) {
    const response = await fetch(url, { signal, credentials: "same-origin" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    if (!response.body) return new Uint8Array();
    const reader = response.body.getReader(), chunks = [];
    let length = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > PDF_FONT_MAX_BYTES) throw pdfFontTooLarge();
        chunks.push(value);
      }
    } catch (error) {
      void reader.cancel().catch(() => {});
      throw error;
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  }
  function pdfFontSnapshot(source, cached) {
    let bytes = source.bytes;
    if (source.provider) {
      bytes = source.provider.toBytes();
      if (!(bytes instanceof Uint8Array)) throw new TypeError("toBytes() must return a Uint8Array.");
    }
    if (!bytes) return undefined;
    if (bytes.byteLength > PDF_FONT_MAX_BYTES) throw pdfFontTooLarge();
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (cached?.length === view.length && view.every((byte, index) => byte === cached[index])) return cached;
    return view.slice();
  }
  async function pdfFontLoad(source, signal) {
    let bytes = source.bytes;
    if (source.data !== undefined) {
      if (source.data.length > Math.ceil(PDF_FONT_MAX_BYTES / 3) * 4) throw pdfFontTooLarge();
      bytes = pdfFontBase64(source.data);
    } else if (source.url !== undefined) {
      bytes = await fetchPdfFont(source.address, signal);
    } else if (source.loader) {
      // A loader runs once per export that needs it until one succeeds; its face is then reused like a prepared address.
      bytes = await source.loader({ signal });
      signal.throwIfAborted();
      if (!(bytes instanceof Uint8Array || bytes instanceof ArrayBuffer)) throw new TypeError("The font function must return a Uint8Array or ArrayBuffer.");
    }
    if (bytes.byteLength > PDF_FONT_MAX_BYTES) throw pdfFontTooLarge();
    return global.OfficeIMO.PdfFont.create(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes, { signal });
  }
  function preparePdfFont(source, cache, signal) {
    const pending = { signal, waiters: new Set(), bytes: source.bytes, font: null };
    cache.set(source.key, pending);
    let settled = false;
    const complete = (ready, value) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", abort);
      if (ready) {
        pending.signal = null;
        pending.font = value;
      } else if (cache.get(source.key) === pending) cache.delete(source.key);
      for (const finish of pending.waiters) finish(ready, value);
    };
    // Release other exports immediately, even when a host loader does not settle on cancellation.
    const abort = () => complete(false, signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    pdfFontLoad(source, signal).then(font => complete(true, font), error => complete(false, error));
    return pending;
  }
  function waitForPdfFont(pending, signal) {
    signal.throwIfAborted();
    if (pending.font) return pending.font;
    return new Promise((resolve, reject) => {
      const stop = () => finish(false, signal.reason);
      const finish = (ready, value) => {
        pending.waiters.delete(finish);
        signal.removeEventListener("abort", stop);
        (ready ? resolve : reject)(value);
      };
      pending.waiters.add(finish);
      signal.addEventListener("abort", stop, { once: true });
    });
  }
  async function pdfFontFace(face, value, signal) {
    signal.throwIfAborted();
    if (value instanceof global.OfficeIMO.PdfFont) return value;
    const source = pdfFontSource(face, value), cache = typeof source.key === "string" ? pdfFontsByKey : pdfFontsByBytes;
    try {
      source.bytes = pdfFontSnapshot(source, cache.get(source.key)?.bytes);
      while (true) {
        const cached = cache.get(source.key);
        const pending = cached && cached.bytes === source.bytes ? cached : preparePdfFont(source, cache, signal);
        try {
          return await waitForPdfFont(pending, signal);
        } catch (error) {
          signal.throwIfAborted();
          // A shared preparation can end with the export that started it. Other exports retry the same source snapshot.
          if (!pending.signal?.aborted) throw error;
        }
      }
    } catch (error) {
      signal.throwIfAborted();
      throw new Error("CanopyX: the PDF font pdfFonts." + face + " could not be loaded" + (source.url ? " from " + source.url : "") + ": " + error?.message, { cause: error });
    }
  }
  async function pdfFonts(grid, signal) {
    const spec = grid && (grid.opts.pdfFonts ?? grid.view.pdfFonts ?? EXPORT_IMPL.defaultPdfFonts);
    if (spec == null) return undefined;
    if (typeof spec !== "object" || spec.regular == null || Object.keys(spec).some(face => !PDF_FACES.includes(face)))
      throw new Error("CanopyX: pdfFonts needs a regular face and accepts regular and bold.");
    const faces = PDF_FACES.filter(face => spec[face] != null);
    // If a face fails, stop any sibling preparation owned by this export before its timeout is cleared.
    const controller = new AbortController(), loading = AbortSignal.any([signal, controller.signal]);
    try {
      const fonts = await Promise.all(faces.map(face => pdfFontFace(face, spec[face], loading)));
      return Object.fromEntries(faces.map((face, index) => [face, fonts[index]]));
    } finally {
      controller.abort();
    }
  }
  // The writer refuses a character its font cannot draw: text outside WinAnsi without an embedded font, or one the embedded font has
  // no glyph for. The export then names the first such character and points to pdfFonts. Any other writer error passes through.
  const PDF_FONT_REQUIRED = /Text U\+([0-9A-F]+) needs an embedded Unicode TrueType font|font has no glyph for U\+([0-9A-F]+)/;
  function pdfFontError(grid, error) {
    const match = grid && error instanceof global.OfficeIMO.NotSupportedError && PDF_FONT_REQUIRED.exec(error.message);
    if (!match) return error;
    const code = match[1] || match[2], values = { character: String.fromCodePoint(parseInt(code, 16)), code: code.padStart(4, "0") };
    return new Error(fill(grid.labels.gridExportPdfFontRequired, values), { cause: error });
  }
