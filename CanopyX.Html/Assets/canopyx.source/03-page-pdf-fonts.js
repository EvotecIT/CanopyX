  const PDF_FACES = ["regular", "bold"];
  function checkPdfFonts(fonts) {
    if (!fonts || typeof fonts !== "object" || fonts.regular == null || Object.keys(fonts).some(face => !PDF_FACES.includes(face)))
      throw new TypeError("CanopyX: pdfFonts needs a regular face and accepts regular and bold.");
  }

  function capturePdfFontFace(face) {
    // Keep the identity of byte buffers, prepared faces and loaders for the preparation cache.
    if (face && typeof face === "object" && (Object.hasOwn(face, "url") || Object.hasOwn(face, "data")) &&
        !ArrayBuffer.isView(face) && !(face instanceof ArrayBuffer) && typeof face.toBytes !== "function") return { ...face };
    return face;
  }

  /** Sets the page's faces for future PDF exports. Null restores the built-in default. */
  function setPdfFonts(fonts) {
    if (fonts !== null) checkPdfFonts(fonts);
    PAGE.pdfFonts = fonts === null ? null : { regular: capturePdfFontFace(fonts.regular), bold: capturePdfFontFace(fonts.bold) };
  }

  function rememberPagePdfFonts() {
    // A replaced fragment may have carried the declaration. Keep its text and parse it only on the first PDF export.
    if (PAGE.pdfFonts === undefined) PAGE.pdfFonts = document.querySelector('script[type="application/json"][data-cx-pdf-fonts]')?.textContent;
  }

  function pagePdfFonts() {
    rememberPagePdfFonts();
    if (typeof PAGE.pdfFonts === "string") PAGE.pdfFonts = JSON.parse(PAGE.pdfFonts);
    return PAGE.pdfFonts;
  }
