  // These are use-site defaults only. No shared role is assigned to a component or its parent.
  const STATUS_FALLBACKS = __CX_STATUS_FALLBACKS__;

  const MODE_ATTRIBUTES = ["data-theme", "data-cx-theme", "data-hfx-mode", "data-bs-theme", "data-hfx-theme", "data-hfx-tokens"];
  const THEME_ATTRIBUTES = [...MODE_ATTRIBUTES, "data-hfx-style", "data-hfx-density", "data-cx-fallback-mode", "style", "class"];

  function watchTheme(host, signal) {
    const previous = host.getAttribute("data-cx-fallback-mode");
    const refresh = () => {
      const parent = host.parentElement && getComputedStyle(host.parentElement);
      const inherited = parent?.colorScheme;
      const surface = parent && ["--hfx-color-surface-card", "--hfx-color-surface"].some(name => parent.getPropertyValue(name).trim());
      let mode = null;
      if (!surface) {
        outer: for (let owner = host; owner; owner = owner.parentElement) for (const attribute of MODE_ATTRIBUTES) {
          const value = owner.getAttribute(attribute);
          if (value === "light" || value === "dark") { mode = value; break outer; }
        }
      }
      if (surface || !mode && inherited && inherited !== "normal") {
        if (host.hasAttribute("data-cx-fallback-mode")) host.removeAttribute("data-cx-fallback-mode");
      } else if (host.getAttribute("data-cx-fallback-mode") !== (mode || "auto")) host.setAttribute("data-cx-fallback-mode", mode || "auto");
    };
    const observer = new MutationObserver(refresh);
    for (let owner = host; owner; owner = owner.parentElement) observer.observe(owner, { attributes: true, attributeFilter: THEME_ATTRIBUTES });
    refresh();
    const dispose = () => { observer.disconnect(); if (previous === null) host.removeAttribute("data-cx-fallback-mode"); else host.setAttribute("data-cx-fallback-mode", previous); };
    signal?.addEventListener("abort", dispose, { once: true });
    return dispose;
  }

  function overlayTheme(host, element, inherit = false) {
    for (const name of ["data-hfx-style", "data-hfx-mode", "data-hfx-density"]) {
      const owner = host.closest("[" + name + "]");
      if (owner && !inherit) element.setAttribute(name, owner.getAttribute(name)); else element.removeAttribute(name);
    }
    const theme = getComputedStyle(host), parent = inherit && host.parentElement && getComputedStyle(host.parentElement);
    // The computed style is live: a write between two reads would recalculate the page's styles for every token, so all reads come first.
    const scheme = theme.colorScheme, tokens = [];
    for (const name of theme) if (name.startsWith("--cx-") || name.startsWith("--hfx-")) {
      const value = theme.getPropertyValue(name);
      if (!parent || value !== parent.getPropertyValue(name)) tokens.push([name, value]);
    }
    element.style.colorScheme = scheme;
    for (const [name, value] of tokens) element.style.setProperty(name, value);
    return tokens.map(([name]) => name);
  }

  // Persistent siblings and portals share scoped observation and teardown.
  function watchOverlayTheme(host, element, signal, refresh) {
    if (signal?.aborted) return () => {};
    let copied = [];
    refresh ||= () => {
      for (const name of copied) element.style.removeProperty(name);
      copied = overlayTheme(host, element, element.parentElement === host.parentElement);
    };
    const observer = new MutationObserver(refresh);
    for (let owner = host; owner; owner = owner.parentElement) if (owner !== element) observer.observe(owner, { attributes: true,
      attributeFilter: THEME_ATTRIBUTES });
    const media = ["(prefers-color-scheme:dark)", "(prefers-contrast:more)", "(forced-colors:active)"].map(query => matchMedia(query));
    for (const query of media) query.addEventListener("change", refresh);
    const dispose = () => { observer.disconnect(); for (const query of media) query.removeEventListener("change", refresh); signal?.removeEventListener("abort", dispose); };
    signal?.addEventListener("abort", dispose, { once: true });
    dispose.refresh = refresh; refresh(); return dispose;
  }
