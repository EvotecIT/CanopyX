  // ---------- matrix view: createMatrix and the lazy matrix part (docs/matrix.md) ----------
  // The grid entry points carry this shell; the view itself ships in the matrix part (canopyx-matrix.js, Build/parts.json) and
  // loads when a matrix document mounts. createMatrix answers at once with the matrix's API; its ready promise settles once
  // the part is in and the first window is painted, and calls made before then wait for it.
  class MatrixHost {}
  const MATRIX_IMPL = {}, activeMatrices = PAGE.matrices ||= new WeakMap();
  const MATRIX_PART = definePart(MatrixHost, "matrix", "matrix view", () => ({ PAGE, MATRIX_IMPL, h, setText, fill, plural, foldText, numberFormat, gridFreeze, toneOf, applyTone, toneColors, AxisWindow, PROTOCOL }));
  const MATRIX_METHODS = ["sort", "group", "filter", "setSearch", "setAttentionOnly", "getState", "setState", "getVisible", "focusCell", "update"];

  /**
   * Creates a status matrix in a host element from a matrix document (docs/matrix.md).
   * @param {HTMLElement} host The element that receives the matrix.
   * @param {{ view: object, labels?: object, state?: object, onReady?: Function, onCell?: Function, onStateChange?: Function }} options
   */
  function createMatrix(host, options) {
    if (!host || !options || !options.view || typeof options.view !== "object") throw new Error("CanopyX: createMatrix needs a host element and a matrix document.");
    const existing = activeMatrices.get(host);
    if (existing) return existing;
    const addedClasses = ["cx-host", "cx-matrix-host"].filter(name => !host.classList.contains(name)), hadClass = host.hasAttribute("class");
    const previousError = host.getAttribute("data-cx-error");
    let stopTheme;
    let impl = null, destroyed = false, notice = null, errorText = null, failure = null, loaded = false;
    const cancelled = () => new DOMException("Matrix was destroyed.", "AbortError");
    const clearError = () => {
      notice?.remove(); notice = null;
      if (errorText !== null && host.getAttribute("data-cx-error") === errorText) {
        if (previousError === null) host.removeAttribute("data-cx-error"); else host.setAttribute("data-cx-error", previousError);
      }
      errorText = null;
    };
    const showError = error => {
      if (destroyed) return;
      impl?.destroy(); impl = null; failure = error; clearError();
      notice = h("div", "cx-mount-error"); notice.setAttribute("role", "alert");
      setText(notice, error && error.message ? error.message : String(error)); host.appendChild(notice);
      errorText = notice.textContent; host.setAttribute("data-cx-error", errorText);
      host.dispatchEvent(new CustomEvent("canopyx:error", { detail: { error }, bubbles: true }));
    };
    const ready = loadPart(MATRIX_PART).then(() => {
      if (destroyed) throw cancelled();
      loaded = true;
      impl = MATRIX_IMPL.create(host, options);
      return impl.ready;
    });
    // view is the document the matrix shows now: update replaces it.
    const api = { element: host };
    Object.defineProperty(api, "view", { enumerable: true, get: () => impl ? impl.document() : options.view });
    for (const name of MATRIX_METHODS) api[name] = (...args) => {
      const invoke = () => {
        if (destroyed) throw cancelled();
        if (!impl && name === "update") {
          clearError();
          try { impl = MATRIX_IMPL.create(host, { ...options, view: args[0] }); failure = null; return impl.ready.then(() => undefined); }
          catch (error) { showError(error); throw error; }
        }
        if (failure) throw failure;
        return impl[name](...args);
      };
      if (destroyed) throw cancelled();
      return loaded ? invoke() : ready.then(invoke);
    };
    api.ready = ready.then(() => { if (destroyed) throw cancelled(); return api; });
    api.ready.catch(() => {});
    api.destroy = () => {
      if (destroyed) return;
      destroyed = true;
      impl?.destroy();
      stopTheme?.();
      if (activeMatrices.get(host) === api) activeMatrices.delete(host);
      if (host.canopyx === api) delete host.canopyx;
      host.removeAttribute("data-canopyx-mounted");
      clearError();
      for (const name of addedClasses) host.classList.remove(name);
      if (!hadClass && !host.classList.length) host.removeAttribute("class");
    };
    ready.catch(showError);
    bindTimeSlider(api, options, "matrix", value => MATRIX_IMPL.validate(value), showError);
    Object.freeze(api);
    activeMatrices.set(host, api);
    host.classList.add("cx-host", "cx-matrix-host");
    stopTheme = watchTheme(host);
    host.setAttribute("data-canopyx-mounted", "true");
    host.canopyx = api;
    return api;
  }
  // CanopyX.matrix(table, options), and CanopyX.enhance on a table marked data-view="matrix", read a server-rendered table into
  // a matrix document with the matrix-table part and mount the matrix in its place (docs/matrix.md#a-table-from-the-server).
  const MATRIX_TABLE_IMPL = {}, MATRIX_TABLE = definePart(MatrixHost, "matrix-table", "matrix table", () => ({ PAGE, MATRIX_TABLE_IMPL, MATRIX_IMPL, createMatrix, h, PROTOCOL }));
  const matrixTable = target => (typeof target === "string" ? document.querySelector(target) : target)?.matches?.('table[data-view="matrix"]');
  const enhanceMatrix = (target, options) => Promise.all([loadPart(MATRIX_TABLE), loadPart(MATRIX_PART)]).then(() => MATRIX_TABLE_IMPL.create(target, options || {}));
  const MATRIX_API = { createMatrix, matrix: enhanceMatrix };
