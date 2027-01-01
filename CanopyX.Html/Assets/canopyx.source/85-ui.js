  // Standalone UI uses the same versioned, nonce-aware parts loader as data views and plugins.
  function UiHost() {}
  // One set of UI components and one overlay stack per page, also after a larger entry point took the page over.
  const UI_IMPL = PAGE.uiImpl ||= {}, UI_TOOLS = PAGE.uiTools ||= {}, uiInstances = PAGE.uiInstances ||= new WeakMap(), UI_PARTS = PAGE.uiParts ||= {};
  // The same component names and owning parts drive CanopyHtmlAssets.GetRequiredUiParts.
  const UI_KINDS = __CX_UI_COMPONENTS__;
  const uiContext = () => ({ PAGE, UI_IMPL, UI_TOOLS, h, setText, fill, typedNumber, watchTheme, overlayTheme, watchOverlayTheme, hostHtml });
  for (const name of Object.keys(PARTS).filter(part => part.startsWith("ui-"))) SHARED_PARTS[name] = UI_PARTS[name] ||= definePart(UiHost, name, name.replace("ui-", "UI "), uiContext);

  function createUi(kind, target, options = {}) {
    const root = typeof target === "string" ? document.querySelector(target) : target;
    if (root?.nodeType !== 1) throw new Error("CanopyX: " + kind + " needs an element.");
    let registrations = uiInstances.get(root);
    if (!registrations) uiInstances.set(root, registrations = new Map());
    if (registrations.has(kind)) {
      if (kind === "palette" && Object.keys(options).length)
        throw new Error("CanopyX: palette options apply at mount. Use setItems to replace the mounted palette's items.");
      return registrations.get(kind);
    }
    const lifetime = new AbortController();
    watchTheme(root, lifetime.signal, true);
    let instance = null;
    const ready = loadPart(SHARED_PARTS[UI_KINDS[kind]]).then(() => {
      if (lifetime.signal.aborted) throw new DOMException("UI component destroyed.", "AbortError");
      instance = UI_IMPL[kind](root, options, lifetime.signal);
      return instance.ready || instance;
    });
    const api = { element: root, ready: ready.then(() => api), destroy() {
      if (lifetime.signal.aborted) return;
      lifetime.abort(); instance?.destroy?.(); registrations.delete(kind);
    } };
    for (const name of "select getSelected refresh setBadge preparePrint open close setContent next back skip finish setStepState getState toggle getOpen filter show play pause clear zoom focus setItems".split(" ")) api[name] = (...args) => {
      if (lifetime.signal.aborted) throw new Error("CanopyX: UI component destroyed.");
      return instance ? instance[name]?.(...args) : ready.then(() => instance[name]?.(...args));
    };
    api.ready.catch(error => {
      // A component whose part did not load, or did not start, is not kept: a later call for this element tries again.
      if (!instance && registrations.get(kind) === api) { registrations.delete(kind); lifetime.abort(); }
      if (error.name !== "AbortError") root.dispatchEvent(new CustomEvent("canopyx:error", { detail: { error }, bubbles: true }));
    });
    registrations.set(kind, Object.freeze(api));
    return api;
  }

  function bindContextMenu(target, items, options = {}) {
    if (typeof target !== "string" && target?.nodeType !== 1) throw new Error("CanopyX: contextMenu needs an element or selector.");
    if (typeof target === "string") document.documentElement.matches(target);
    let disposed = false, cleanup = null;
    const dispose = () => { disposed = true; cleanup?.(); };
    dispose.ready = loadPart(SHARED_PARTS[UI_KINDS.menu]).then(() => { if (!disposed) cleanup = UI_IMPL.contextMenu(target, items, options); });
    dispose.open = (...args) => disposed ? false : cleanup ? cleanup.open(...args) : dispose.ready.then(() => !disposed && cleanup.open(...args));
    dispose.close = (...args) => cleanup?.close(...args);
    return dispose;
  }

  function mountUi(root = document) {
    const mounted = [];
    for (const kind of Object.keys(UI_KINDS)) {
      const selector = "[data-cx-" + kind + "]", nodes = [...root.querySelectorAll(selector)];
      if (root.matches?.(selector)) nodes.unshift(root);
      for (const element of nodes) {
        if (kind === "menu" && element.parentElement?.closest(selector)) continue;
        if (kind === "stepper" && ["report", "static"].includes(element.dataset.mode)) continue;
        mounted.push(createUi(kind, element));
      }
    }
    return mounted;
  }
  /** Shows a toast in the page's notification region, creating one at the end of the body when the page has none. */
  // The region notify used last keeps its toasts even while a modal that holds it is briefly out of the page; otherwise the first
  // region a reader can see, never one inside a closed dialog or hidden content, else a new one at the end of the body.
  function notify(options) {
    // Not rendered: inside a closed dialog, hidden content or anything a stylesheet hides.
    const usable = region => !region.closest("dialog:not([open]),[hidden]") && region.checkVisibility?.() !== false;
    // A region out of the page is reused only while its home is still in the page; a removed container takes it for good.
    const recoverable = region => region.isConnected ? usable(region) : !!UI_TOOLS.toastHomes?.get(region)?.isConnected;
    const last = PAGE.notifyRoot;
    let root = last && uiInstances.get(last)?.has("toasts") && recoverable(last) ? last : [...document.querySelectorAll("[data-cx-toasts]")].find(usable);
    if (!root) { root = h("section"); root.setAttribute("data-cx-toasts", ""); document.body.appendChild(root); }
    PAGE.notifyRoot = root;
    const api = createUi("toasts", root);
    return api.ready.then(() => api.show(options));
  }
  const UI_API = { mountUi, contextMenu: bindContextMenu, notify };
  for (const kind of Object.keys(UI_KINDS)) UI_API[kind] = (target, options) => createUi(kind, target, options);

  // Fragments are mounted once the document is parsed. A deferred runtime script or a module runs just before that moment, and
  // the host's own scripts, which may call configure, run after it: so wait for DOMContentLoaded whenever it has not been
  // dispatched yet, and mount at once only when the runtime is added to a page that is already parsed.
  // Firefox may expose the navigation entry only after deferred scripts finish. Its document timing is available earlier.
  // Prefer the modern entry when available: Firefox can disable legacy document timing independently.
  // In a new tab Firefox sometimes keeps the time at which its initial blank page was parsed until this document's own event
  // replaces it; that time lies before this document became interactive.
  function whenParsed(run) {
    const navigation = performance.getEntriesByType("navigation")[0] || performance.timing || {}, parsed = navigation.domContentLoadedEventStart;
    if (document.readyState === "loading" || document.readyState === "interactive" && (parsed === 0 || parsed < navigation.domInteractive))
      document.addEventListener("DOMContentLoaded", run);
    else run();
  }
