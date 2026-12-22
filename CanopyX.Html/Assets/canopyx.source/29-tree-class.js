  // ---------- tree grid: the class the source parts build up ----------
  // The base carries the row and cell helpers flat grids borrow (00-grid-helpers.js). The tree itself extends it
  // (30-model.js and the parts after it): the tree entry points hold that code, and the grid entry points load it as the tree
  // view part when a page shows its first tree (53-tree-shell.js).
  let TreeGrid = class {};
