  // These are use-site defaults only. No shared role is assigned to a component or its parent.
  const STATUS_FALLBACKS = __CX_STATUS_FALLBACKS__;

  const MODE_ATTRIBUTES = ["data-theme", "data-cx-theme", "data-hfx-mode", "data-bs-theme", "data-hfx-theme", "data-hfx-tokens"];
  // The structure a view takes from the attributes around it (docs/appearance.md).
  const APPEARANCE_ATTRIBUTES = ["toolbar", "header", "rows", "selection", "current-row", "corners"].map(name => "data-cx-" + name);
  const THEME_ATTRIBUTES = [...MODE_ATTRIBUTES, ...APPEARANCE_ATTRIBUTES, "data-hfx-style", "data-hfx-density", "data-cx-fallback-mode", "style", "class"];

  // Every watched host shares one observer, and hosts are read together before any is written: a page can hold thousands of
  // closed drawers, and an observer each on the same ancestors makes every attribute the page changes slower.
  const themeWatchers = new WeakMap(), themeStarts = new Set();
  let themeObserver = null;
  function fallbackMode(host) {
    const parent = host.parentElement && getComputedStyle(host.parentElement), inherited = parent?.colorScheme;
    if (parent && ["--hfx-color-surface-card", "--hfx-color-surface"].some(name => parent.getPropertyValue(name).trim())) return null;
    for (let owner = host; owner; owner = owner.parentElement) for (const attribute of MODE_ATTRIBUTES) {
      const value = owner.getAttribute(attribute);
      if (value === "light" || value === "dark") return value;
    }
    return inherited && inherited !== "normal" ? null : "auto";
  }
  function refreshThemes(hosts) {
    for (const [host, mode] of [...hosts].map(host => [host, fallbackMode(host)])) {
      if (mode === host.getAttribute("data-cx-fallback-mode")) continue;
      if (mode === null) host.removeAttribute("data-cx-fallback-mode"); else host.setAttribute("data-cx-fallback-mode", mode);
    }
  }
  // Keeps the host's fallback colours in step with the page. With together, the first read waits for the others of this task.
  function watchTheme(host, signal, together) {
    const previous = host.getAttribute("data-cx-fallback-mode"), watcher = { host }, owners = [];
    themeObserver ||= new MutationObserver(records => refreshThemes(new Set([...new Set(records.map(({ target }) => target))].flatMap(target => [...themeWatchers.get(target) || []].map(({ host }) => host)))));
    for (let owner = host; owner; owner = owner.parentElement) {
      let watchers = themeWatchers.get(owner);
      if (!watchers) {
        themeWatchers.set(owner, watchers = new Set());
        themeObserver.observe(owner, { attributes: true, attributeFilter: THEME_ATTRIBUTES });
      }
      watchers.add(watcher); owners.push(owner);
    }
    if (!together) refreshThemes([host]);
    else {
      if (!themeStarts.size) queueMicrotask(() => { const hosts = [...themeStarts].map(({ host }) => host); themeStarts.clear(); refreshThemes(new Set(hosts)); });
      themeStarts.add(watcher);
    }
    const dispose = () => {
      for (const owner of owners.splice(0)) themeWatchers.get(owner).delete(watcher);
      themeStarts.delete(watcher);
      if (previous === null) host.removeAttribute("data-cx-fallback-mode"); else host.setAttribute("data-cx-fallback-mode", previous);
    };
    signal?.addEventListener("abort", dispose, { once: true });
    return dispose;
  }

  function overlayTheme(host, element, inherit = false) {
    for (const name of ["data-hfx-style", "data-hfx-mode", "data-hfx-density"]) {
      const owner = host.closest("[" + name + "]");
      if (owner && !inherit) element.setAttribute(name, owner.getAttribute(name)); else element.removeAttribute(name);
    }
    // An unset property isn't among the computed ones, so a host that goes back to the theme's structure passes that on as its attribute.
    for (const name of APPEARANCE_ATTRIBUTES) {
      const owner = inherit ? host.hasAttribute(name) && host : host.closest("[" + name + "]");
      if (owner) element.setAttribute(name, owner.getAttribute(name)); else element.removeAttribute(name);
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
