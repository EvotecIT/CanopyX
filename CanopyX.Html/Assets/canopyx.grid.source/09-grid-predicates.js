  // ---------- bounded typed query expressions ----------
  const GRID_FILTER_LABELS = { eq: "=", ne: "≠", contains: "gridContains", startsWith: "gridStartsWith", in: "gridIn",
    notContains: "Does not contain", endsWith: "Ends with", notIn: "Is not in", olderThan: "Older than", withinLast: "Within the last", withinNext: "Within the next",
    gt: ">", ge: "≥", lt: "<", le: "≤", isNull: "gridIsNull", isNotNull: "gridIsNotNull" };
  function gridQueryRecord(input, record, strict, cursor) {
    // Saved cursor intent may name the first offset; cursor requests omit that field.
    if (strict && Object.keys(input).some(key => !Object.hasOwn(record, key) && !(cursor && key === "offset"))) throw new Error("CanopyX: invalid state query.");
    return gridFreeze(record);
  }
  function gridPredicate(filter, columns, budget) {
    if (++budget.predicates > 64) throw new Error("CanopyX: at most 64 grid predicates.");
    let column = filter && columns.get(filter.column);
    const values = filter && filter.values, bucket = filter?.bucket === undefined ? null : gridBucketDefinition(filter.bucket, column || {});
    if (bucket) column = { ...column, kind: "number" };
    if (!column || budget.filterable && column.filterable === false || typeof filter.operator !== "string" ||
        !(Object.hasOwn(GRID_FILTER_LABELS, filter.operator) || !bucket && /^[a-z][a-zA-Z\d]{0,31}$/.test(filter.operator)) ||
        !Array.isArray(values))
      throw new Error("CanopyX: invalid grid predicate.");
    const nullTest = filter.operator === "isNull" || filter.operator === "isNotNull";
    if (nullTest ? values.length !== 0 : ["in", "notIn"].includes(filter.operator) ? values.length < 1 || values.length > 1000 : values.length !== 1)
      throw new Error("CanopyX: invalid grid predicate arity.");
    if (["contains", "notContains", "startsWith", "endsWith"].includes(filter.operator) && (column.kind !== "text" || values.some(value => typeof value !== "string")) ||
        ["gt", "ge", "lt", "le"].includes(filter.operator) && !["number", "datetime"].includes(column.kind))
      throw new Error("CanopyX: predicate does not match the column kind.");
    if (gridRelativeDate(filter.operator)) {
      if (column.kind !== "datetime" || typeof values[0] !== "number" || !(values[0] >= 0 && values[0] <= 36500))
        throw new Error("CanopyX: relative date filters need a date column and a day count from 0 to 36500.");
    } else values.forEach(value => { if (value == null || typeof value === "object") throw new Error("CanopyX: predicate operands are non-null raw values."); gridScalar(value, column); });
    return gridQueryRecord(filter, { column: column.id, operator: filter.operator, values: values.slice(), ...(bucket ? { bucket } : {}) }, budget.strict);
  }

  function gridUsesRelativeDates(query) {
    const relative = filter => gridRelativeDate(filter.operator);
    const group = node => node.filters.some(relative) || node.groups.some(group);
    return query.filters.some(relative) || !!query.filterGroup && group(query.filterGroup);
  }

  function gridFilterGroup(group, columns, budget, depth) {
    if (depth > 8 || ++budget.groups > 64) throw new Error("CanopyX: grid filter groups exceed their depth or count limit.");
    if (!group || !["and", "or"].includes(group.operator) || !Array.isArray(group.filters) || !Array.isArray(group.groups) ||
        !group.filters.length && !group.groups.length)
      throw new Error("CanopyX: invalid or empty grid filter group.");
    const filters = group.filters.map(filter => gridPredicate(filter, columns, budget));
    const groups = group.groups.map(child => gridFilterGroup(child, columns, budget, depth + 1));
    return gridQueryRecord(group, { operator: group.operator, filters, groups }, budget.strict);
  }

  function gridMatchesGroup(row, group, columns, matches = gridMatches) {
    if (!group) return true;
    if (group.operator === "and") return group.filters.every(filter => matches(row, filter, columns.get(filter.column))) &&
      group.groups.every(child => gridMatchesGroup(row, child, columns, matches));
    return group.filters.some(filter => matches(row, filter, columns.get(filter.column))) ||
      group.groups.some(child => gridMatchesGroup(row, child, columns, matches));
  }

  function gridSearchTerms(text, mode) {
    if (mode === "regex") return text ? [{ pattern: boundedPattern(text, false), deadline: performance.now() + 50 }] : [];
    if (mode !== "words") return text ? [gridSearchTerm(foldText(text))] : [];
    // Quoted text is one phrase; an unfinished quote runs through the end of the input.
    return [...text.matchAll(/"([^"]*)(?:"|$)|([^\s"]+)/g)].map(match => foldText(match[1] === undefined ? match[2] : match[1])).filter(Boolean).map(gridSearchTerm);
  }

  // A term searches the raw text with a pattern instead of folding a copy of every cell: each of its code units matches
  // the units that fold onto it ("k" also the Kelvin sign), so the pattern finds exactly what folding would. Terms long
  // enough to strain the pattern engine fold the cells. Folding keeps a text's length, so a shorter cell cannot match, and
  // a term with any character numbers are not written with skips number cells, which would need a text of their own.
  let gridFoldSources = null;
  const gridUnitEscape = code => "\\u" + code.toString(16).padStart(4, "0");
  function gridSearchTerm(folded) {
    if (!gridFoldSources) {
      gridFoldSources = new Map();
      for (let code = 0; code < 65536; code++) {
        const unit = foldCode(code);
        if (unit !== code) gridFoldSources.set(unit, (gridFoldSources.get(unit) || "") + gridUnitEscape(code));
      }
    }
    let source = "";
    if (folded.length <= 256) for (let index = 0; index < folded.length; index++) {
      // A folded term can hold a unit that folds further on its own; a cell's own unit would not stay as it is either.
      const code = folded.charCodeAt(index);
      source += "[" + (foldCode(code) === code ? gridUnitEscape(code) : "") + (gridFoldSources.get(code) || "") + "]";
    }
    return { folded, pattern: source ? new RegExp(source) : null, numbers: /^[\d.e+-]*$/.test(folded) };
  }

  function gridMatchesSearch(row, terms, columns) {
    for (const term of terms) {
      const { pattern, folded, deadline } = term;
      let found = false;
      for (let index = 0; index < columns.length && !found; index++) {
        const cell = row.cells[columns[index].id];
        let text = isCellObject(cell) && cell.searchText !== undefined ? cell.searchText : cellValue(cell);
        if (deadline) {
          if (performance.now() > deadline) throw new Error("CanopyX: regex search exceeded its 50 ms evaluation budget.");
          const input = text == null ? "" : String(text);
          // Like the .NET providers, a cell over 4,096 code units never matches; the row can still match on its other cells.
          found = input.length <= 4096 && pattern.test(input);
        } else if (text != null && (term.numbers || typeof text !== "number")) {
          if (typeof text !== "string") text = String(text);
          found = text.length >= folded.length && (pattern ? pattern.test(text) : foldText(text).includes(folded));
        }
      }
      if (!found) return false;
    }
    return true;
  }
