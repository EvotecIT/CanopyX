  // ---------- revisioned full-query facets; no counts inferred from mounted or cached windows ----------
  function gridFacetKey(value, column) {
    if (value !== null && typeof value === "object" || value === undefined) throw new Error("CanopyX: facet values are raw scalars.");
    const scalar = gridScalar(value, column);
    if (scalar === null) return "null";
    return column.kind === "datetime" ? "d:" + scalar : typeof scalar === "string" ? "s:" + (gridExactTokens(column) ? scalar : foldText(scalar)) :
      typeof scalar === "boolean" ? "b:" + scalar : "n:" + scalar;
  }
  const GRID_FACET_RESPONSE = {};
