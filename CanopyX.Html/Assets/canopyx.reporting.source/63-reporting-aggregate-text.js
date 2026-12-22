  // ---------- aggregate cells: function labels and the same declared precision on every aggregate surface ----------
  const AGGREGATE_LABELS = { count: "gridAggregateCount", sum: "gridAggregateSum", average: "gridAggregateAverage", minimum: "gridAggregateMinimum", maximum: "gridAggregateMaximum",
    distinctCount: "gridAggregateDistinct", median: "gridAggregateMedian", percentile: "gridAggregatePercentile" };
  const reportingCounting = operation => operation === "count" || operation === "distinctCount";
  // The operation's {value} template; a percentile names its percentile with invariant digits ("p95", "p99.9"), as static output does.
  const reportingOperationTemplate = (grid, aggregate) => (grid.labels[AGGREGATE_LABELS[aggregate.operation]] ||
    grid.groupAggregates?.get(aggregate.operation)?.label || aggregate.operation + " {value}").replace("{percentile}", aggregate.percentile === undefined ? "{percentile}" : String(aggregate.percentile));
  function reportingAggregateName(grid, aggregate) {
    const operation = reportingOperationTemplate(grid, aggregate).replace("{value}", "").trim() || aggregate.operation;
    return aggregate.label + " · " + operation.charAt(0).toLocaleUpperCase(grid.lang) + operation.slice(1);
  }
  function reportingValueText(grid, aggregate, value, mode = "value") {
    if (value === null || value === undefined) return "—";
    const column = grid.view.columns.find(column => column.id === aggregate.column);
    if (GRID_SHOW_AS.percent?.(mode)) return new Intl.NumberFormat(grid.lang, { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value).replace(/[\s\u00a0\u202f]+%/g, "%");
    const counting = reportingCounting(aggregate.operation), format = aggregate.format || (!counting && column?.format);
    if (mode === "rank" || counting && !format) return numberText(value, grid.lang, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    if (format) return numberText(value, grid.lang, format, grid.labels);
    // A progress column reads as a share of its maximum, so its totals do too; other values show the digits they need, up to two.
    const presenter = column?.presenter;
    if (presenter?.kind === "progress") return numberText(value / (presenter.maximum || 100) * 100, grid.lang, { maximumFractionDigits: 1, suffix: "%" });
    return numberText(value, grid.lang, { maximumFractionDigits: 2 });
  }
  function reportingAggregateParts(grid, column, aggregates, values) {
    const text = [], titles = [], numbers = [];
    for (const aggregate of aggregates) {
      const mode = showAsMode(grid, aggregate), display = mode === "value" ? null : GRID_SHOW_AS.entry?.(grid, values, aggregate);
      const value = display ? display.value : values[aggregate.id];
      if ((value === null || value === undefined) && mode === "value") continue;
      const shown = reportingValueText(grid, aggregate, value, mode), caption = showAsCaption(grid, mode);
      const template = reportingOperationTemplate(grid, aggregate), labelled = fill(template, {value: shown});
      const at = template.indexOf("{value}");
      text.push(mode === "value" ? labelled.charAt(0).toLocaleUpperCase(grid.lang) + labelled.slice(1) : shown + " " + caption.replace(/^% /, ""));
      // Counted from the end: a first letter can become two in upper case ("ß").
      numbers.push([mode === "value" ? at < 0 ? at : text.at(-1).length - labelled.length + at : 0, shown.length]);
      titles.push(reportingAggregateName(grid, aggregate) + ": " + shown + (caption ? " (" + caption + ")" : ""));
    }
    return { text: text.join(" · "), parts: text, numbers, title: titles.join(" · "), caption: "" };
  }
  /**
   * Writes aggregate texts as unbreakable parts joined by " · ", so a one-line cell breaks only between whole aggregates.
   * On a right-to-left page (numbers given, as [start, length] in each part) a number is isolated from its label, which keeps
   * the sign of "-27" in front.
   */
  function reportingAggregateSpans(element, parts, numbers) {
    element.replaceChildren(...parts.flatMap((part, index) => {
      const item = h("span", "cx-aggregate-part"); let from = 0;
      for (const [at, length] of numbers?.[index] || []) {
        if (at < 0) continue;
        const value = h("bdi"); setText(value, part.slice(at, at + length)); item.append(part.slice(from, at), value); from = at + length;
      }
      item.append(part.slice(from)); return index ? [" · ", item] : [item];
    }));
  }
