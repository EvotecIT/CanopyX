  const uiFocusSelector = 'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  // The roots UI_TOOLS.observe watches, each with its callbacks and the width each last saw; the roots resized since the last
  // frame; the frame that reads them.
  const uiSized = new Map(), uiSizedPending = new Set();
  let uiSizedObserver = null, uiSizedFrame = 0;
  const uiSizedFlush = () => {
    uiSizedFrame = 0;
    const widths = [...uiSizedPending].map(root => [root, root.getBoundingClientRect().width]);
    uiSizedPending.clear();
    for (const [root, width] of widths) {
      for (const watcher of [...(uiSized.get(root) ?? [])]) {
        if (watcher.width === width || width === 0 && !watcher.hidden || !uiSized.get(root)?.has(watcher)) continue;
        watcher.width = width;
        try { watcher.changed(width); } catch (error) { reportError(error); }
      }
    }
  };
  Object.assign(UI_TOOLS, {
    labels: values => Object.assign({}, UI_LABELS, values),
    /** The element's id, giving it the first free prefix-N when it has none; numbering follows page order, never chance. */
    id(element, prefix) {
      if (element.id) return element.id;
      let next = 0, id;
      do { id = prefix + "-" + ++next; } while (document.getElementById(id));
      return (element.id = id);
    },
    content: (element, value) => { if (value?.nodeType) element.replaceChildren(value); else hostHtml(element, value, null, "detail"); },
    emit: (root, prefix, name, detail, cancelable = false) => root.dispatchEvent(new CustomEvent("cx-" + prefix + ":" + name, { detail, bubbles: true, cancelable })),
    focusables: root => [...root.querySelectorAll(uiFocusSelector)].filter(element => element.checkVisibility() && !element.closest("[inert]")),
    /**
     * Calls changed with the root's width now and whenever it changes. Every root shares one observer and one frame: a page
     * switch resizes hundreds of tab strips and drawers at once, so their widths are all read first and only then handed to
     * their callbacks, instead of one frame and one forced layout each. A root hidden to width 0 keeps its last width, as
     * nothing lays out while hidden, so showing it again at the same width costs nothing; a caller that acts on being
     * hidden, such as a drawer that closes with its view, passes { hidden: true } to be told about width 0 too. A caller that
     * can wait for its first width, such as a closed drawer, passes { later: true } and gets it with the next frame's.
     */
    observe(root, changed, signal, { hidden = false, later = false } = {}) {
      const watcher = { width: later ? NaN : root.getBoundingClientRect().width, changed, hidden };
      let watchers = uiSized.get(root);
      if (!watchers) {
        uiSized.set(root, watchers = new Set());
        (uiSizedObserver ||= new ResizeObserver(entries => {
          for (const entry of entries) uiSizedPending.add(entry.target);
          // Layout writes wait for the frame, out of ResizeObserver delivery; a stepper can also change its own height.
          uiSizedFrame ||= requestAnimationFrame(uiSizedFlush);
        })).observe(root);
      }
      watchers.add(watcher);
      if (!later) changed(watcher.width);
      else { uiSizedPending.add(root); uiSizedFrame ||= requestAnimationFrame(uiSizedFlush); }
      const dispose = () => {
        if (!watchers.delete(watcher) || watchers.size) return;
        uiSized.delete(root); uiSizedObserver.unobserve(root);
      };
      signal?.addEventListener("abort", dispose, { once: true }); return dispose;
    },
    theme(host, element, changed) {
      const attributes = ["data-hfx-style", "data-hfx-mode", "data-hfx-density", ...["toolbar", "header", "rows", "selection", "current-row", "corners"].map(name => "data-cx-" + name)];
      const styles = () => new Map([...element.style].filter(name => name.startsWith("--hfx-") || name.startsWith("--cx-") || name === "color-scheme")
        .map(name => [name, [element.style.getPropertyValue(name), element.style.getPropertyPriority(name)]]));
      const attrs = () => new Map(attributes.map(name => [name, element.getAttribute(name)]));
      let previous = new Map(), written = new Map(), previousAttrs = new Map(), writtenAttrs = new Map();
      const restore = () => {
        for (const [name, [value, priority]] of written) if (element.style.getPropertyValue(name) === value && element.style.getPropertyPriority(name) === priority) {
          const original = previous.get(name);
          if (original) element.style.setProperty(name, ...original); else element.style.removeProperty(name);
        }
        for (const [name, value] of writtenAttrs) if (element.getAttribute(name) === value) {
          const original = previousAttrs.get(name);
          if (original === null) element.removeAttribute(name); else element.setAttribute(name, original);
        }
      };
      const watch = watchOverlayTheme(host, element, undefined, () => {
        restore(); previous = styles(); previousAttrs = attrs();
        overlayTheme(host, element);
        for (const [name, value] of previous) element.style.setProperty(name, ...value);
        for (const [name, value] of previousAttrs) if (value !== null) element.setAttribute(name, value);
        written = styles(); writtenAttrs = attrs(); changed?.();
      });
      return () => { watch(); restore(); };
    },
    position(element, anchor, placement = "bottom-start", point) {
      const viewport = global.visualViewport, width = viewport?.width || document.documentElement.clientWidth, height = viewport?.height || global.innerHeight;
      const offsetX = viewport?.offsetLeft || 0, offsetY = viewport?.offsetTop || 0;
      const style = getComputedStyle(element), gap = parseFloat(style.marginTop) || 0, marginX = parseFloat(style.marginLeft) || 0;
      const edge = Math.max(8, gap);
      // A surface that is still fading is drawn slightly smaller, so its own scale is taken out of the measured size. The scale of the
      // page or of an ancestor stays in, as it does for the anchor. Rounded to layout units, so the size is the same at any point of the fade.
      const drawn = element.getBoundingClientRect(), own = new DOMMatrix(style.transform), full = (size, scale) => Math.round(size / (scale || 1) * 64) / 64;
      const box = { width: full(drawn.width, Math.hypot(own.a, own.b)), height: full(drawn.height, Math.hypot(own.c, own.d)) };
      const target = point ? { left: point.x, right: point.x, top: point.y, bottom: point.y } : anchor.getBoundingClientRect();
      const rtl = getComputedStyle(anchor).direction === "rtl", side = placement.split("-")[0], align = placement.split("-")[1] || "center";
      let x = (target.left + target.right - box.width) / 2, y = target.bottom + gap, actual = side;
      if (side === "top") y = target.top - box.height - gap;
      if (side === "left" || side === "right") { x = side === "left" ? target.left - box.width - gap : target.right + gap; y = target.top; }
      else if (align !== "center") x = (align === "start") !== rtl ? target.left : target.right - box.width;
      if (side === "top" && y < offsetY) { y = target.bottom + gap; actual = "bottom"; }
      else if (side === "bottom" && y + box.height > height + offsetY) { y = target.top - box.height - gap; actual = "top"; }
      else if (side === "right" && x + box.width > width + offsetX) { x = target.left - box.width - gap; actual = "left"; }
      else if (side === "left" && x < offsetX) { x = target.right + gap; actual = "right"; }
      x = Math.max(offsetX + edge, Math.min(x, offsetX + width - box.width - edge));
      y = Math.max(offsetY + edge, Math.min(y, offsetY + height - box.height - edge));
      // Whole device pixels: content inside a scroller is snapped to them, so an overlay on a fractional position would shift a
      // list's rows against the rows outside it by a sub-pixel amount.
      const ratio = global.devicePixelRatio || 1, snap = value => Math.round(value * ratio) / ratio;
      element.style.left = snap(x) - marginX + "px"; element.style.top = snap(y) - gap + "px";
      element.dataset.side = actual;
    }
  });
