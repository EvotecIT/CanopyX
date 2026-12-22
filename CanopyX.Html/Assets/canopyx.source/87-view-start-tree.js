  // A tree starts its declared modes once its tree tools part (and so its toolbar menus) is installed.
  const MODES_TOOLBAR = TreeGrid.prototype.buildToolbar;
  TreeGrid.prototype.buildToolbar = function () {
    MODES_TOOLBAR.call(this);
    if (this.highlightOptions || this.layoutOptions) this.modesReady = Promise.resolve(this.toolsReady).then(() => this.destroyed || this.startViewModes());
    this.lifetime.signal.addEventListener("abort", () => this.host.removeAttribute("data-cx-layout"), { once: true });
  };
