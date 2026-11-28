  // Density and loaded fonts affect measured rows; nested views observe both through their own lifetime.
  const FONT_METRICS = new Map(), DENSITY_SCOPE = "data-hfx-density";
  // The page's density: the nearest data-hfx-density, reading the host's own value from before the view scoped it.
  function sharedDensity(view) {
    const host = view.host, own = view.densityScoped ? view.hostDensity : host.getAttribute(DENSITY_SCOPE);
    const value = own ?? host.parentElement?.closest("[" + DENSITY_SCOPE + "]")?.getAttribute(DENSITY_SCOPE);
    return value === "compact" || value === "comfortable" ? value : null;
  }

  // A declared or chosen density wins over the page's; "default" follows it. The view scopes its density with its host's
  // data-hfx-density, so the inherited shared roles and the standalone --cx-compact fallbacks match its rows.
  function scopeDensity(view) {
    const host = view.host, own = view.density !== "default" && view.density;
    if (own) {
      if (!view.densityScoped) { view.hostDensity = host.getAttribute(DENSITY_SCOPE); view.densityScoped = true; }
      if (host.getAttribute(DENSITY_SCOPE) !== own) host.setAttribute(DENSITY_SCOPE, own);
    } else if (view.densityScoped) unscopeDensity(view);
    const density = own || sharedDensity(view);
    host.style.setProperty("--cx-compact", density === "compact" ? "1" : density ? "0" : "");
  }
  function unscopeDensity(view) {
    view.densityScoped = false;
    if (view.hostDensity === null) view.host.removeAttribute(DENSITY_SCOPE); else view.host.setAttribute(DENSITY_SCOPE, view.hostDensity);
  }

  function watchSharedDensity(view) {
    // Loaded views retain their cells; pending and future font loads refresh geometry.
    view.watchFonts = () => {
      if (document.fonts.status !== "loading" || view.fontReady === document.fonts.ready) return;
      view.fontReady = document.fonts.ready;
      view.fontReady.then(() => {
        FONT_METRICS.clear();
        refreshSharedDensity(view);
      });
    };
    document.fonts.addEventListener("loading", view.watchFonts, { signal: view.lifetime.signal });
    view.watchFonts();
    let previous = sharedDensity(view);
    scopeDensity(view);
    const observer = new MutationObserver(() => {
      if (view.destroyed) return;
      // A page write to a scoped host's own attribute becomes the value the host gets back.
      const value = view.host.getAttribute(DENSITY_SCOPE);
      if (view.densityScoped && value !== view.density) view.hostDensity = value;
      scopeDensity(view);
      const current = sharedDensity(view);
      if (current === previous) return;
      previous = current;
      refreshSharedDensity(view);
    });
    for (let owner = view.host; owner; owner = owner.parentElement) {
      observer.observe(owner, { attributes: true, attributeFilter: [DENSITY_SCOPE] });
    }
    view.lifetime.signal.addEventListener("abort", () => { observer.disconnect(); if (view.densityScoped) unscopeDensity(view); }, { once: true });
  }

  // The first row in view and how far into it the view starts, as a share of its height.
  function layoutAnchor(view) {
    const rows = view.rowProjection || view, top = view.logicalTop(), count = rows.rowCount();
    if (!count) return null;
    const index = rows.rowAt(top), height = (view.autoRows ? null : view.rowH) || 1;
    const offset = Math.max(0, top - rows.rowTop(index));
    return { index, offset, share: Math.max(0, Math.min(1, offset / height)) };
  }
  // Applies a new fixed row height to a flat grid's rows and scroll range, keeping the anchor row in view.
  function layoutRows(view, anchor) {
    const rows = view.rowProjection || view;
    for (const row of [...view.rowCache.values(), ...view.placeholders.values()]) row.hpx = view.rowH;
    if (view.autoRows) {
      // Previous measurements keep a tall anchor row reachable until it is measured at the new density.
      for (const [index, height] of view.rowHeights) if (height < view.rowH) view.rowHeights.set(index, view.rowH);
      view.rowOffsets = null; view.measureNeeded = true; view.render();
    }
    else {
      const bounds = view.rowBounds(), count = view.rowProjection ? rows.rowCount() : Math.max(0, bounds.last - bounds.first + 1);
      view.total = count * view.rowH;
      view.syncScrollRange(anchor ? rows.rowTop(anchor.index) + anchor.share * view.rowH : 0);
    }
    if (anchor && view.autoRows) {
      const top = rows.rowTop(anchor.index), height = rows.rowTop(anchor.index + 1) - top;
      view.setLogicalTop(top + Math.min(anchor.offset, Math.max(0, height - 1)));
    }
    view.render();
  }

  function layoutApplyTree(view) {
    const before = view.rowH, after = densityRowHeight(view, view.density);
    if (before !== after) {
      const anchor = view.captureScrollAnchor();
      view.rowH = after;
      const status = row => { if (row && row.hpx === before) row.hpx = after; };
      status(view.root._status);
      for (const row of view.keyMap.values()) { if (!row.h?.detail && row.hpx === before) row.hpx = after; status(row._status); }
      for (const row of view.rows) if (row.status) status(row);
      view.retop();
      if (anchor) view.restoreScrollAnchor(anchor);
    }
    view.fitKey = null; view.version++;
    if (view.fitReady) view.applyWidths();
    view.render();
  }

  // Density changes update geometry without rebuilding header controls or loading optional layout UI.
  function refreshSharedDensity(view) {
    if (!view.grid || view.destroyed) return;
    if (view.kind === "grid") {
      view.fitKey = null; view.fitFont = null;
      if (view.layoutMode === "cards" && VIEW_MODES.refreshCardDensity) VIEW_MODES.refreshCardDensity(view);
      else {
        const anchor = layoutAnchor(view);
        view.rowH = densityRowHeight(view, view.density);
        view.version++;
        layoutRows(view, anchor);
        view.applyWidths();
      }
    } else layoutApplyTree(view);
    view.host.style.setProperty("--cx-row-h", view.rowH + "px");
    view.fitHeight?.();
  }
