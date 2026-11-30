  // ---------- the UI entry point's API and automatic mount ----------
  global.CanopyX = Object.freeze(Object.assign({ registerPart, setPartLoader, setNonce, setPdfFonts }, UI_API));

  // As the other entry points: wait for DOMContentLoaded unless the page has already been parsed.
  const navigation = global.performance?.getEntriesByType?.("navigation")[0] || global.performance?.timing;
  if (document.readyState === "loading" || (document.readyState === "interactive" && navigation?.domContentLoadedEventStart === 0)) {
    document.addEventListener("DOMContentLoaded", () => { if (PAGE.kind === ENTRY.kind) mountUi(document); }, { once: true });
  } else {
    mountUi(document);
  }
})(typeof window !== "undefined" ? window : this);
