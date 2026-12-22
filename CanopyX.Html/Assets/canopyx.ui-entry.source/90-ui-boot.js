  // ---------- the UI entry point's API and automatic mount ----------
  global.CanopyX = Object.freeze(Object.assign({ registerPart, setPartLoader, setNonce, setPdfFonts }, UI_API));

  whenParsed(() => { if (PAGE.kind === ENTRY.kind) mountUi(document); });
})(typeof window !== "undefined" ? window : this);
