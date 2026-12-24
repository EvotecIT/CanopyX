  // ---------- parts: runtime code loaded when a view needs it (Build/parts.json, docs/plugins.md) ----------
  // PARTS is this build's manifest: each part this entry point may load, as name -> [version, content-hashed script,
  // content-hashed stylesheet]. A part's script registers its code with registerPart (directly, or through the
  // CanopyXParts queue when it runs before the runtime) and installs on first use. A part the page carries (its own
  // <script> and an inert <style media="not all"> template, written by CanopyX.Html) has registered by then; any other part
  // uses the host loader or loads files beside the runtime. A content-hashed runtime uses the content-hashed names.
  // A part installs only when its version is this build's; a failed load can be retried. Its requires
  // install before it. The runtime never turns page text into script or style (docs/security.md).
  const PART_URL = typeof document !== "undefined" && document.currentScript?.src;
  // Where each accepted registration came from, which decides its stylesheet (docs/plugins.md#part-stylesheets): "entry" (the
  // entry point registered it while its own script still ran; a microtask ends that), "page" (an inline part script the page
  // carries; one with a src is the host's),
  // "file" (the loader's script for the part file) or "host" (a host preload).
  const PART_SOURCE = PAGE.partSource ||= new Map(), LOADER_SCRIPTS = PAGE.loaderScripts ||= new WeakSet();
  let drainingParts = false, entryRunning = true;
  Promise.resolve().then(() => { entryRunning = false; });
  const PARTS = __CX_PARTS__, PART_CODE = PAGE.partCode ||= new Map(), SHARED_PARTS = {}, partName = name => typeof name === "string" && /^[a-z][a-z\d-]{0,31}$/.test(name);
  const manifest = name => Object.hasOwn(PARTS, name) ? PARTS[name] : [];
  /**
   * Registers a part's code ({ version, requires?, install(context) }) under its name; parts of this build call it as they run.
   * A part file queued before the runtime passes the script element it ran from, so its origin is known when it registers.
   */
  function registerPart(name, part, from) {
    if (!partName(name) || !part || typeof part.version !== "string" || typeof part.install !== "function" ||
        part.requires !== undefined && !(Array.isArray(part.requires) && part.requires.every(partName))) throw new Error("CanopyX: invalid part.");
    // Fragments written without a shared document each carry the parts they need, so a part can register more than once,
    // and a page may hold a copy from another build. A registration of this build's version stays; another copy only
    // replaces a registration that is not this build's.
    const current = PART_CODE.get(name), [version, , styleFile] = manifest(name), wanted = version || part.version;
    const script = from !== undefined ? from : typeof document !== "undefined" ? document.currentScript : null;
    const source = LOADER_SCRIPTS.has(script) ? "file" : script?.dataset?.canopyxPart === name && !script.hasAttribute("src") ? "page" :
      entryRunning && !drainingParts ? "entry" : "host";
    const delivery = PART_DELIVERY.get(name);
    if (delivery?.awaitingHost) delivery.registered = true;
    if (delivery?.awaitingHost && source === "page" && part.version === version && script.dataset.cxVersion === version) {
      // The writer places the inert template immediately before the script. Keep that delivery even when a host script
      // already registered the same part and its loader then fails to provide a stylesheet.
      const style = script.previousElementSibling;
      if (!styleFile || style?.matches("style[data-canopyx-template]") &&
          style.dataset.canopyxPart === name && style.dataset.cxVersion === version) delivery.fragment ??= part;
    }
    if (!current || current.version !== part.version && current.version !== wanted) {
      PART_CODE.set(name, part); PART_SOURCE.set(name, source);
    }
  }
  // Part stylesheets (docs/plugins.md#part-stylesheets). The page's <style data-canopyx-part media="not all"
  // data-canopyx-template> elements are templates that never apply, so copies the page gains or loses (innerHTML, re-inserted
  // nodes, other builds) change nothing. Each part has one stylesheet, the runtime's, chosen on the first load and marked
  // data-canopyx-owned: a clone in document.head of a template the policy allowed (a refused one has no sheet), with its nonce
  // and without the media, or, with fallback, the part's file, linked. The runtime never adopts or watches a host's
  // stylesheets. A later load replaces the runtime's stylesheet only when it left the document (a link removed while it loads
  // is abandoned), retries a failed file load, and removes the runtime's other copies of the part. The last clone it applied is
  // kept in SPARE_SHEETS, so it applies again when the clone left the page and no template is left.
  // A search that finds nothing, because the host provides the stylesheet, also counts until the task ends: a page can start
  // thousands of components at once. A stylesheet element added meanwhile ends it, so a fragment inserted in the same task counts.
  const PART_SELECTOR = "style[data-canopyx-part],link[data-canopyx-part]", UNSTYLED = new Set();
  const addsPartSheet = node => node.nodeType === 1 && (node.matches(PART_SELECTOR) || node.firstElementChild && node.querySelector(PART_SELECTOR));
  const recheckUnstyled = records => { if (UNSTYLED.size && records.some(record => [...record.addedNodes].some(addsPartSheet))) UNSTYLED.clear(); };
  let addedNodes = null;
  function partUnstyled(name) { if (addedNodes) recheckUnstyled(addedNodes.takeRecords()); return UNSTYLED.has(name); }
  function rememberUnstyled(name) {
    if (!addedNodes) {
      addedNodes = new MutationObserver(recheckUnstyled);
      addedNodes.observe(document, { childList: true, subtree: true });
      setTimeout(() => { addedNodes.disconnect(); addedNodes = null; UNSTYLED.clear(); });
    }
    UNSTYLED.add(name);
  }
  const PART_SHEETS = PAGE.partSheets ||= new Map(), SPARE_SHEETS = PAGE.spareSheets ||= new Map(), MADE_SHEETS = PAGE.madeSheets ||= new Set();
  function partSheet(part, fallback) {
    const [version, , styleFile] = manifest(part.name);
    if (!styleFile || typeof document === "undefined") return;
    // One search per part per task, unless its sheet left the document or a copy the runtime made came back.
    const kept = PART_SHEETS.get(part.name);
    // Copies are held weakly: one the host dropped is collected, and one it kept can still come back.
    const back = [...MADE_SHEETS].some(ref => { const element = ref.deref(); if (!element) MADE_SHEETS.delete(ref);
      return element?.isConnected && element.dataset.canopyxPart === part.name && element !== kept?.element && element !== SPARE_SHEETS.get(part.name); });
    if (kept?.searched && kept.element.getRootNode() === document && !back) return kept.ready;
    if (!kept && !back && !fallback && partUnstyled(part.name)) return;
    const elements = [...document.querySelectorAll(PART_SELECTOR)].filter(element => element.dataset.canopyxPart === part.name);
    let owned = PART_SHEETS.get(part.name);
    // Disabling the runtime's own stylesheet or changing its media is outside the contract; leaving the document is not.
    if (owned && owned.element.getRootNode() !== document) {
      owned.abandon?.(Object.assign(new Error("CanopyX: " + part.label + " stylesheet replaced."), { abandoned: true }));
      owned.element.remove(); PART_SHEETS.delete(part.name); owned = undefined;
    }
    if (!owned) {
      const allowed = elements.filter(element => element.dataset.cxVersion === version && "canopyxTemplate" in element.dataset && element.sheet);
      const template = PAGE.nonce && allowed.find(style => style.nonce === PAGE.nonce) || allowed[0], spare = SPARE_SHEETS.get(part.name);
      if (template) {
        const copy = template.cloneNode(true); copy.removeAttribute("media"); copy.nonce = template.nonce; copy.dataset.canopyxOwned = "";
        MADE_SHEETS.add(new WeakRef(copy));
        document.head.appendChild(copy);
        if (copy.sheet) { owned = { element: copy }; SPARE_SHEETS.set(part.name, copy); } else copy.remove();
      } else if (spare) { document.head.appendChild(spare); if (spare.sheet) owned = { element: spare }; else spare.remove(); }
      if (!owned) {
        if (!fallback) return rememberUnstyled(part.name);
        const link = h("link"); link.rel = "stylesheet"; MADE_SHEETS.add(new WeakRef(link));
        Object.assign(link.dataset, { canopyxPart: part.name, cxVersion: version, canopyxOwned: "" });
        owned = { element: link };
        owned.ready = new Promise((resolve, reject) => { owned.abandon = reject; partFile(part, link, "href", styleFile).then(resolve, reject); })
          // Settled, later loads take the link as it is; a failed one is removed so the next load tries again.
          .then(() => { owned.abandon = null; owned.ready = undefined; }, error => {
            if (PART_SHEETS.get(part.name) === owned) PART_SHEETS.delete(part.name);
            link.remove(); throw error;
          });
      }
      PART_SHEETS.set(part.name, owned);
    }
    for (const element of elements) if ("canopyxOwned" in element.dataset && element !== owned.element && element !== SPARE_SHEETS.get(part.name)) element.remove();
    if (!owned.searched) { const sheet = owned; sheet.searched = setTimeout(() => { sheet.searched = 0; }); }
    return owned.ready;
  }
  /** The part's stylesheet (undefined once it applies), following a replacement when the link it waited for was removed. */
  async function partSheetReady(part, fallback) {
    for (;;) {
      try { return await partSheet(part, fallback); } catch (error) { if (!error.abandoned) throw error; }
    }
  }
  // A view kind's parts by name, each with the context its code installs into: definePart(TreeGrid, "tree-tools", ...).
  function definePart(View, name, label, context) {
    // Interactive wrappers inherit the same view kind. A later lazy registration must keep that kind's existing parts.
    const parts = View.prototype.parts ||= {};
    return parts[name] = { name, label, context, parts };
  }
  // Build/Sync-Assets.ps1 refuses requires that name no part of the same view kind or that form a cycle.
  /** Loads a part file beside the runtime into an element: the plain names, or the content-hashed ones beside a hashed runtime. */
  function partFile(part, element, attribute, hashedFile) {
    const base = global.CanopyXFilterEditorBase, runtime = PART_URL || typeof base === "string" && base || modulePartBase || document.baseURI;
    const script = attribute === "src", hashed = /\.[a-f\d]{16}\.js(?:[?#]|$)/.test(PART_URL);
    const file = hashed ? hashedFile : "canopyx-" + part.name + (script ? ".js" : ".css");
    return new Promise((resolve, reject) => { const url = new URL(file, runtime).href; element[attribute] = script ? trusted("ScriptURL", url) : url; element.onload = resolve;
      element.onerror = () => reject(new Error("CanopyX: " + part.label + (script ? " script" : " stylesheet") + " unavailable.")); document.head.appendChild(withNonce(element)); });
  }
  // One delivery per part and build, including across a same-build entry point upgrade. Installation can still be
  // per view kind. Only manifest entries reach the host loader or the part files.
  const PART_DELIVERY = PAGE.partDelivery ||= new Map();
  const PART_HOST_RETRY = PAGE.partHostRetry ||= new Map();
  function setPartLoader(loader) {
    if (loader !== null && typeof loader !== "function") throw new TypeError("CanopyX: part loader must be a function or null.");
    PAGE.partLoader = loader;
  }

  function hasPartCode(name) {
    const [version] = manifest(name);
    return !!version && PART_CODE.get(name)?.version === version;
  }

  async function deliverPart(part, loader, delivery) {
    const { name, label } = part, [version, scriptFile, styleFile] = manifest(name);
    if (!version) throw new Error("CanopyX: no " + label + ".");
    if (hasPartCode(name)) return;
    const checkVersion = () => {
      if (!hasPartCode(name)) throw new Error("CanopyX: " + label + " and runtime must come from the same build.");
    };
    if (loader) {
      const previous = PART_CODE.get(name), previousSource = PART_SOURCE.get(name);
      const retry = PART_HOST_RETRY.get(name);
      delivery.awaitingHost = true;
      try {
        const supplied = await loader(Object.freeze({ name, version, scriptFileName: "canopyx-" + name + ".js",
          styleFileName: styleFile ? "canopyx-" + name + ".css" : null }));
        if (supplied === true) {
          // A cached module does not register again. A new registration takes precedence, including a version mismatch.
          if (!delivery.registered && retry?.loader === loader) PART_CODE.set(name, retry.part);
          checkVersion();
          PART_HOST_RETRY.delete(name);
          // A host can mark its dynamically inserted script with the same attributes as a page part.
          PART_SOURCE.set(name, "host");
          return;
        }
        if (supplied !== false) throw new TypeError("CanopyX: part loader must resolve to true or false.");
      } catch (error) {
        // A loader can fail after running the script but before providing the stylesheet.
        if (delivery.fragment) {
          PART_HOST_RETRY.delete(name);
          PART_CODE.set(name, delivery.fragment); PART_SOURCE.set(name, "page");
        } else {
          if (hasPartCode(name)) PART_HOST_RETRY.set(name, { loader, part: PART_CODE.get(name) });
          if (previous) { PART_CODE.set(name, previous); PART_SOURCE.set(name, previousSource); }
          else { PART_CODE.delete(name); PART_SOURCE.delete(name); }
        }
        throw error instanceof Error ? error : new Error("CanopyX: " + label + " unavailable.", { cause: error });
      } finally { delivery.awaitingHost = false; }
    }
    PART_HOST_RETRY.delete(name);
    // A fragment can bring matching code while the host is deciding whether to supply it.
    if (hasPartCode(name)) return;
    const files = [partScriptFile(part, scriptFile), partSheetReady(part, true)];
    delivery.files = Promise.allSettled(files);
    await Promise.all(files);
    checkVersion();
  }

  function partScriptFile(part, file) {
    const script = h("script");
    LOADER_SCRIPTS.add(script);
    return partFile(part, script, "src", file).finally(() => script.remove());
  }

  function partDelivery(part) {
    const { name } = part, pending = PART_DELIVERY.get(name);
    if (pending || hasPartCode(name)) return pending;
    const loader = PAGE.partLoader;
    const delivery = {};
    // Let readiness reject immediately. A retry waits until the delivery's remaining file settles.
    delivery.ready = Promise.resolve().then(() => deliverPart(part, loader, delivery)).finally(() => {
      delivery.ready = null;
      delivery.files = Promise.resolve(delivery.files).then(() => PART_DELIVERY.delete(name));
    });
    PART_DELIVERY.set(name, delivery);
    return delivery;
  }

  function registeredPartSheet(part) {
    // A file needs its stylesheet. A page part can continue while its missing template falls back to the file.
    // For entry and host code, clone a template if present and otherwise leave styling to the host.
    const source = PART_SOURCE.get(part.name), sheet = partSheetReady(part, source === "page" || source === "file");
    if (source === "file") return sheet;
    sheet.catch(() => {});
  }

  // A required part the page already provides by other means (for example an OfficeIMO core) is skipped.
  const needed = registered => (registered.requires || []).filter(name => !registered.present?.[name]?.());
  const partRequirements = part => needed(PART_CODE.get(part.name)).map(name => {
    const required = manifest(name)[0] && (part.parts[name] || SHARED_PARTS[name]);
    if (!required) throw new Error("CanopyX: unknown part requirement '" + name + "'.");
    return required;
  });

  async function loadPart(part) {
    const delivery = partDelivery(part);
    // A joining view may replace a detached, pending link. The delivery's own stylesheet wait follows it.
    if (delivery?.files && PART_SHEETS.get(part.name)?.abandon) partSheet(part, true)?.catch(() => {});
    if (delivery) {
      if (!delivery.ready) return delivery.files.then(() => loadPart(part));
      await delivery.ready;
    }
    await registeredPartSheet(part);
    const requirements = partRequirements(part);
    await (part.ready ||= (async () => {
      for (const required of requirements) await loadPart(required);
      PART_CODE.get(part.name).install(part.context());
    })().catch(error => { part.ready = null; throw error; }));
    // Once installed, recheck dependencies' stylesheets when a new view needs the part.
    await Promise.all(requirements.map(loadPart));
  }
  // Parts that ran before the runtime left their registrations in a plain array; later ones register at once.
  const partQueue = global.CanopyXParts = global.CanopyXParts || [];
  drainingParts = true;
  partQueue.forEach(entry => registerPart(...entry));
  drainingParts = false;
  partQueue.length = 0;
  partQueue.push = (...entries) => { entries.forEach(entry => registerPart(...entry)); return 0; };
