  // ---------- small rules flat grids and trees share ----------
  // Grid entry points carry these; the tree-only parts around them come with the tree view part (Build/parts.json).
  /** URL-bound identifiers must be nonempty and contain complete UTF-16 surrogate pairs. */
  function isIdentifier(value) {
    return typeof value === "string" && /^(?:[^\uD800-\uDFFF]|[\uD800-\uDBFF][\uDC00-\uDFFF])+$/.test(value);
  }

  function requireIdentifier(value, name) {
    if (!isIdentifier(value)) {
      throw new Error("CanopyX: " + name + " must be a nonempty, well-formed Unicode identifier");
    }
  }

  function snapshotRevision(value, expected) {
    requireIdentifier(value && value.revision, "dataset revision");
    if (expected != null && value.revision !== expected) throw new Error("CanopyX: dataset revision changed; reload the roots before continuing.");
    return value.revision;
  }

  /** Whether an element lays out right to left, from its computed direction (the dir attribute or the stylesheet). */
  function isRtl(element) {
    return getComputedStyle(element).direction === "rtl";
  }

  /** Reads ArrowLeft and ArrowRight as the start and end keys of the grid's direction: swapped right to left. */
  function inlineKey(key, element) {
    if (key !== "ArrowLeft" && key !== "ArrowRight" || !isRtl(element)) return key;
    return key === "ArrowLeft" ? "ArrowRight" : "ArrowLeft";
  }

  function readStateColumn(c, seen) {
    requireIdentifier(c && c.id, "state column ID");
    if (seen.has(c.id) || !Number.isFinite(c.width) || c.width < 40 || c.width > MAX_COLUMN_WIDTH || typeof c.hidden !== "boolean")
      throw new Error("CanopyX: invalid state column.");
    seen.add(c.id); return { id: c.id, width: c.width, hidden: c.hidden };
  }
