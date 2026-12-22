  // ---------- parts only trees load ----------
  // The tree toolbar menus (Columns, Views, Export, more), column fitting and auto height. Trees on every runtime load it.
  const TREE_TOOLS = definePart(TreeGrid, "tree-tools", "tree tools", () => ({ PAGE, TreeGrid, h, setText, setBreakableText, fill, numberFormat, watchFlyout, columnWidth, prepareWidth, cellText, cellValue, isCellObject, foldText, formatting,
    sortKey, compareKeys, EXPORT_FORMATS, exportFormat, INDENT, MAX_PROTOCOL_INTEGER, hostControl, detailCell, HostCellContext, disposeHostSlot, loadPart, definePart, pluginItems,
    applyTone, toneOf, badgeElement, RECORD_IMPL, svgIcon, gridExportField, columnNumericTone, columnValueTone, overlayTheme, UI_IMPL, UI_TOOLS, FONT_METRICS, pagePdfFonts, checkPdfFonts, PDF_FACES }));
  // Compact node data (docs/data-protocol.md, "Node data"): a large inline tree's nodes, decoded before its first rows.
  const NODE_DATA_IMPL = {}, NODE_DATA = definePart(TreeGrid, "node-data", "node data", () => ({ NODE_DATA_IMPL, validStructuralCount }));
