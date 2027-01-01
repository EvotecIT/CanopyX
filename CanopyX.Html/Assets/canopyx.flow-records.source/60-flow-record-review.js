  // Edit-mode review compares values in the declared columns, including one level of nested lists.
  const FLOW_RECORD_REVIEW_LIMIT = 40;
  const FLOW_RECORD_TEXT_LIMIT = 160;

  function flowRecordShort(text) {
    return text.length > FLOW_RECORD_TEXT_LIMIT ? text.slice(0, FLOW_RECORD_TEXT_LIMIT).replace(/[\uD800-\uDBFF]$/, "") + "…" : text;
  }

  function flowRecordKeyTitle(view, key, row) {
    const value = key && flowRecordValue(row, key.id);
    return value == null || typeof value === "string" && !value.trim() ? "" : flowRecordShort(flowCellDisplay(view, key, value));
  }

  function flowRecordKeyIndex(rows, key) {
    const index = new Map();
    for (const [at, row] of rows.entries()) {
      const value = flowRecordValue(row, key.id);
      if (value === null || typeof value === "string" && !value.trim() || index.has(value)) return null;
      index.set(value, at);
    }
    return index;
  }

  function flowRecordPairs(columns, before, after) {
    const key = columns.find(column => column.key);
    const previous = key && flowRecordKeyIndex(before, key), current = key && flowRecordKeyIndex(after, key);
    if (!previous || !current) {
      return Array.from({ length: Math.max(before.length, after.length) }, (_, at) => ({
        from: at < before.length ? at : null, to: at < after.length ? at : null
      }));
    }
    // Compare the order of shared keys. Inserting or removing a row alone does not report moves for the remaining rows.
    const oldOrder = new Map();
    for (const id of previous.keys()) if (current.has(id)) oldOrder.set(id, oldOrder.size);
    let rank = 0;
    const pairs = [];
    for (const [id, to] of current) {
      const from = previous.get(id) ?? null;
      pairs.push({ key, from, to, moved: from !== null && from !== to && oldOrder.get(id) !== rank });
      if (from !== null) rank++;
    }
    for (const [id, from] of previous) if (!current.has(id)) pairs.push({ key, from, to: null });
    return pairs;
  }

  function flowRecordReviewText(view, column, value) {
    if (value == null) return view.labels.flowNotProvided;
    if (column.type === "records") return flowRecordsCount(view, value.length);
    if (column.type === "list" && value.length > 10) return flowRecordShort(flowCellDisplay(view, column, value.slice(0, 10)) + ", …");
    return flowRecordShort(flowCellDisplay(view, column, value));
  }

  function flowReviewRecordMore(list, view, label, count) {
    if (!count) return;
    const item = h("li", "cx-flow-record-review-more");
    setText(item, fill(plural(view.labels[label], count, view.lang), { count: numberFormat(view.lang, 0, 0).format(count) }));
    list.appendChild(item);
  }

  function flowRecordReview(view, columns, before, after, budget = { left: FLOW_RECORD_REVIEW_LIMIT }) {
    const list = h("ul", "cx-flow-record-review"), labels = view.labels, number = numberFormat(view.lang, 0, 0);
    let omitted = 0;
    for (const { key, from, to, moved } of flowRecordPairs(columns, before, after)) {
      const oldRow = before[from], row = after[to];
      const cells = columns.flatMap(column => {
        // The key already names added and removed rows. Hidden cells only travel with their rows.
        if (key === column && (from === null || to === null) || column.hidden) return [];
        const oldValue = flowRecordValue(oldRow, column.id), value = flowRecordValue(row, column.id);
        const sameShape = !oldRow || !row || Object.hasOwn(oldRow, column.id) === Object.hasOwn(row, column.id);
        const same = sameShape && flowSameValue(oldValue, value);
        return same ? [] : [{ column, oldValue, value }];
      });
      if (from !== null && to !== null && !moved && !cells.length) continue;
      if (!budget.left) { omitted++; continue; }
      budget.left--;
      const item = h("li"), name = h("strong", "cx-flow-record-review-name");
      setText(name, flowRecordKeyTitle(view, key, row ?? oldRow) || fill(labels.flowRecordDetails, { row: number.format((to ?? from) + 1) }));
      item.appendChild(name);
      if (from === null || to === null || moved) {
        const action = h("span", "cx-flow-record-review-action");
        setText(action, from === null ? labels.flowReviewRecordAdded : to === null ? labels.flowReviewRecordRemoved :
          fill(labels.flowReviewRecordMoved, { from: number.format(from + 1), to: number.format(to + 1) }));
        item.appendChild(action);
      }
      const details = h("ul", "cx-flow-record-review-cells");
      let omittedCells = 0;
      for (const { column, oldValue, value } of cells) {
        if (!budget.left) { omittedCells++; continue; }
        budget.left--;
        const detail = h("li"), label = h("strong", "cx-flow-record-review-column");
        setText(label, column.title); detail.appendChild(label);
        const nested = column.type === "records" && flowRecordReview(view, column.columns, oldValue ?? [], value ?? [], budget);
        if (nested) detail.appendChild(nested);
        else {
          const previous = flowRecordReviewText(view, column, oldValue), current = flowRecordReviewText(view, column, value);
          if (from !== null && to !== null && previous === current) {
            const note = h("span", "cx-flow-record-review-value");
            setText(note, labels.flowReviewRecordValueChanged);
            detail.appendChild(note);
          } else {
            if (from !== null) {
              const was = h("span", "cx-flow-was");
              setText(was, fill(labels.flowWas, { value: previous }));
              detail.appendChild(was);
            }
            if (to !== null) {
              const now = h("span", "cx-flow-record-review-value");
              setText(now, fill(labels.flowReviewRecordNow, { value: current }));
              detail.appendChild(now);
            }
          }
        }
        details.appendChild(detail);
      }
      flowReviewRecordMore(details, view, "flowReviewRecordMoreColumns", omittedCells);
      if (details.childElementCount) item.appendChild(details);
      list.appendChild(item);
    }
    flowReviewRecordMore(list, view, "flowReviewRecordMoreRows", omitted);
    return list.childElementCount ? list : null;
  }
