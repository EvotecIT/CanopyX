  // ---------- tree tools: the details pane comes with a part ----------
  // A view with details loads the pane beside its tree (canopyx.tree-details.source, docs/tree-details.md) before its saved
  // state is restored, so the remembered row opens in it.
  const TREE_DETAILS = {}, TREE_DETAILS_PART = definePart(TreeGrid, "tree-details", "details pane", () => ({ TREE_DETAILS, RECORD_IMPL, h, setText, fill, hostControl,
    gridButton, gridIcon, gridDecorateButton, drawerCopyButton, focusDrawerTitle }));
  Object.assign(TreeGrid.prototype, {
    startDetails() { return loadPart(TREE_DETAILS_PART).then(() => this.destroyed || TREE_DETAILS.start(this)); },
    getDetails() { return null; },
    setDetails() { throw new Error("CanopyX: this view declares no details pane."); }
  });
