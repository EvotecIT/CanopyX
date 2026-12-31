# Row grouping and detail rows

Reporting grids (`canopyx-reporting.js`, `@evotecit/canopyx/reporting`) group records by one or more columns, show
labelled aggregates in group headings and a totals row, and expand any record into a detail row that holds a host
template, trusted HTML or a nested CanopyX grid or tree. Both arrive as lazy parts (see [plugins.md](plugins.md)):

| Part | Loads when | Content |
| --- | --- | --- |
| `detail-rows` | a grid with detail rows or grouping requests its first page | the row projection shared by headings and detail rows, detail rows, their keyboard, export and print |
| `grouping` | a grid with grouping or aggregates requests its first page | complete-query summaries, nested headings, aggregates, the group-by bar, group keys and outlines in exports |

The grid's first page waits for its parts, so the first rows it paints already show headings and expanders. Single-file
pages written by `CanopyX.Html` carry the parts a grid needs (`CanopyHtmlAssets.GetRequiredParts`); hosts that serve files
serve `canopyx-detail-rows.*` and `canopyx-grouping.*` beside the runtime. A grid whose detail rows come only from a
JavaScript `detail` option is unknown to the .NET writers: embed `CanopyHtmlAssets.GetPart("detail-rows").Markup` once in
such a page, or serve the files.

The example `orders-by-region.html` (CanopyX.Examples) groups orders by region and status with sum, average, count and
distinct-count aggregates and expands each order into a nested grid of its order lines.

For two-axis analysis, reporting grids also offer [pivots](pivot.md): bounded row and column fields, exact prefix
totals, TopN/Other columns and correlated record drill-through. Ordinary grouping and pivot analysis share the
declared aggregate and bucket contracts.

## Grouping

Date and number columns offer a bucket choice in their grouping chip. Calendar choices are day, week, month, quarter,
year, hour of day and weekday. Weeks start on Monday by default and use ISO week years; definitions can select another
first weekday or time zone. Numeric ranges accept a positive width and origin or explicit ascending edges. Bounds are
half-open, with separate underflow and overflow buckets for explicit edges. Choices travel with `groupBy` in queries,
saved views and shared views. The underlying record values keep their original types.

Bucket predicates use the built-in numeric comparisons against bucket keys. Named custom filters receive raw cell
values, so a predicate cannot combine a custom operator with a bucket.

```csharp
view.Reporting.GroupBy.Add(new CanopyGridGroupLevel("observed",
    bucket: CanopyBucket.Calendar(CanopyBucketKind.Month)));
view.FacetPanel = new CanopyFacetPanel();
view.FacetPanel.Facets.Add(new CanopyFacet("amount") {
    Bucket = CanopyBucket.ExplicitEdges(0, 100, 1000)
});
```

The optional `buckets` part evaluates the same numeric keys in the browser that `CanopyBucket.Key` produces in C#.
`CanopyX.Data` groups UTC calendar parts in the store. A host maps its provider's named-zone conversion through
`BucketTimeZone(CanopyTimeZone.Named("Europe/Warsaw"), …)`; it must preserve daylight-saving rules. `CanopyStaticHtml.RenderGridSummary(view, summary)` writes
the accepted group labels and totals as a script-free inline-styled table. The gallery includes `analysis-buckets.html`
and `analysis-summary.html`.

### Declaring it

A fixed grouping (`grouping: { column, direction }`, `CanopyGridReporting.Grouping`) keeps one level the reader cannot
change, as before. Runtime grouping is declared with `groupBy` (the initial levels, outermost first) and `groupable`
(readers may group by any sortable column):

```csharp
var view = new CanopyDataGridView("orders", "Orders") { Reporting = new CanopyGridReporting { Groupable = true } };
view.Reporting.GroupBy.Add(new CanopyGridGroupLevel("region"));
view.Reporting.GroupBy.Add(new CanopyGridGroupLevel("status", descending: true));
view.Reporting.Aggregates.Add(new CanopyGridAggregate("total", "amount", CanopyGridAggregateOperation.Sum, "Total amount"));
view.Reporting.Aggregates.Add(new CanopyGridAggregate("average", "amount", CanopyGridAggregateOperation.Average, "Average order"));
```

```json
"reporting": {
  "groupBy": [{ "column": "region", "direction": "asc" }, { "column": "status", "direction": "desc" }],
  "groupable": true,
  "aggregates": [{ "id": "total", "column": "amount", "operation": "sum", "label": "Total amount" }]
}
```

At most four levels. A level's column must be sortable. A fixed grouping cannot be combined with `groupBy` or `groupable`.

A fixed grouping can close each group with a footer row: `footerTemplate` (`CanopyGridGrouping.FooterTemplate`) is plain text
with `{column}`, `{value}` and `{count}`, and the group's aggregates move from its heading to that row
([data-protocol.md](data-protocol.md#column-defaults-ordering-hooks-and-footer-rows)).

The levels belong to the query: every accepted query of such a grid carries `groupBy` (an empty list when ungrouped),
the levels' columns lead its sort and the reader's own sorts apply inside the innermost groups. A query given without
`groupBy` uses the declared levels; `[]` ungroups. Saved views, remembered state and shared state keep the levels;
collapsed groups are saved too, but sharing leaves them out because their keys belong to one result.

### Group order

A level orders its groups by value (`direction`), or by one of the declared aggregates:

```js
grid.setGroupBy([{ column: "region", direction: "desc", aggregate: "total" }, { column: "status", direction: "asc" }]);
```

Groups whose aggregate is missing come last; groups with equal values follow their value. The records of such a level
stay together by value, so its sort entry in the query is ascending. Missing values always form one last group.

### Reader controls

- **The group-by bar** shows a chip per level: the column, its direction, the group order (value or an aggregate),
  collapse or expand of that level, and removal. Alt+Left and Alt+Right move a level; chips can be dragged. Expand all and
  Collapse all close the bar. An empty bar asks the reader to drag a column header onto it. On phones the bar wraps and each chip keeps
  its column, direction and removal.
- **Column menus** offer *Group by this column* (the new innermost level) and *Stop grouping by this column*.
- **Headers** dragged onto the bar add a level when the definition has `columnReorder` (whose move handles start the drag).
- **Sorting** a grouped column (its header or its menu) turns its groups around.

### Headings

A heading shows its expander, the value (with the column name when there is more than one level), the complete group's
record count, the group's aggregates under their columns and host display cells such as the worst state of the group.
Aggregates of columns out of view (hidden, or left out on a phone) follow the heading's text, so nothing is lost. A
heading's text runs on over the empty cells beside it.

With more than one level the grid is a `treegrid`: headings carry `aria-level` and `aria-expanded`, records the level
under the innermost heading. One level keeps the flat-grid contract (`role="grid"`, the expander's `aria-expanded`).

Keys on a heading: Right expands, or on an expanded heading of a treegrid moves to its first row; Left collapses, or on a
collapsed inner heading moves to its outer heading; Enter and Space toggle; Up, Down and the Page keys walk headings,
records and detail rows; Home and End stay on the row, Ctrl+Home and Ctrl+End reach the first and last record. A record
that becomes the focus opens the collapsed groups around it; a collapse that hides the focused record moves focus to its
heading.

### Aggregates

| Operation | Column | Value |
| --- | --- | --- |
| `count` | any | nonmissing values |
| `distinctCount` | any | distinct nonmissing raw values |
| `sum`, `average`, `minimum`, `maximum` | number | over finite values; null for no values |
| `median`, `percentile` | number | interpolated between the closest ranks (below); null for no values |
| any other name | any | a custom aggregate (below) |

Every aggregate cell shows its function: `sum 12.7M`, `avg 36.2`, `distinct 16`, `Median 410`, `P95 1,250`. The templates
are translatable labels with a `{value}` placeholder (`gridAggregateCount`, `gridAggregateSum`, `gridAggregateAverage`,
`gridAggregateMinimum`, `gridAggregateMaximum`, `gridAggregateMedian`, `gridAggregateDistinct`); `gridAggregatePercentile`
(`p{percentile} {value}`) also names the percentile. Values use the aggregate's or the column's declared `format`; a
`progress` column shows its totals as a share of the presenter's maximum (`avg 77%`). Without either, a value shows the
fraction digits it needs, at most two (`sum 717`, `avg 77.04`); counts show none. The tooltip and the cell's accessible
name give the declared label and the full value. Columns with aggregates are measured with them, so the labelled values
fit; a narrower cell keeps one line and breaks only between whole aggregates.

**Medians and percentiles.** `percentile` names its percentile, greater than 0 and less than 100; `median` is the 50th:

```js
{ id: "p95", column: "duration", operation: "percentile", percentile: 95, label: "Duration" },
{ id: "median", column: "duration", operation: "median", label: "Duration" }
```

```csharp
view.Reporting.Aggregates.Add(CanopyGridAggregate.AtPercentile("p95", "duration", 95, "Duration"));
view.Reporting.Aggregates.Add(new CanopyGridAggregate("median", "duration", CanopyGridAggregateOperation.Median, "Duration"));
```

Both use one method everywhere (browser, static output, `CanopyX.Data`): missing values are left out, the remaining *n*
values are sorted, and the value at rank *h* = (*n* − 1) × *p* / 100 is interpolated linearly between the values at the
closest ranks ⌊*h*⌋ and ⌈*h*⌉ (zero based). It is Excel's `PERCENTILE.INC` and NumPy's default `linear` method, so the
median of an even count is the mean of the middle two. For `[1, 2, 3, 4, 10]`: median 3, P90 7.6 (rank 3.6, between 4 and
10), P25 2. Group and total values are always computed from the records, never combined from inner groups. A database
behind `CanopyQueryableProvider` answers them only in pivots ([provider support](remote-dotnet.md#grouping-levels)).

**Custom aggregates** are registered by a plugin and named by an aggregate's `operation`:

```js
CanopyX.use({ name: "mode", aggregates: { mode: { label: "mode {value}", compute(values) {
  const counts = new Map(); for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return values.length ? [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0] : null;
} } } });
```

`compute(values, { column, aggregate })` receives the raw nonmissing values of a group (or of the whole result) and returns
a finite number within the safe-integer magnitude, or null. `label` is the cell template (default `<name> {value}`). In
C# use `new CanopyGridAggregate(id, column, "mode", label)`. Inline data needs the plugin (a grid without it reports an
error); a host source computes the value itself.

### Working with the rest of the grid

- **Search and filters** narrow the records; the summary is recomputed for every accepted query.
- **Selection**: with `selectionControls`, a heading's checkbox selects or clears its group's records (up to 10,000 at a
  time, like other ranges); it reads mixed while only some are selected.
- **Paging and scrolling** count records. A page that starts inside a group repeats its headings; collapsed groups are
  skipped without loading their pages. A million hosted records keep sparse headings.
- **Export**: records stay records. Exports of the filtered result add `request.grouping`: the levels (with titles), the
  declared aggregates, the totals and the nested groups with their record ranges (`offset`, `count`), values, display
  text and aggregates, from which a format writes outline levels. Exports of the selection or of all records carry none.
- **Print**: the browser's Print writes the groups with their headings, totals, footers and the grand total, all of them open,
  also the ones the reader collapsed. The print limit (`printRows`) counts records. A hosted grid prints the records it has
  loaded under the headings of all groups. Print snapshots (`print()` with an `onPrint` hook) carry the export's request.

### API and events

| Member | Meaning |
| --- | --- |
| `setGroupBy(levels)`, `getGroupBy()` | Runtime levels; `setGroupBy` resolves with the accepted query. |
| `setGroupCollapsed(key, collapsed)`, `getCollapsedGroups()` | One group, by its summary key, at any level. |
| `setGroupLevelCollapsed(level, collapsed)` | Every group of a level (1 is the outermost), or of all levels for 0. |
| `expandAllGroups()`, `collapseAllGroups()` | Every group. |
| `getSummary()` | The accepted complete-query summary, with nested `groups`. |
| `canopyx:group` | `{ key, collapsed }` for one group, `{ level, collapsed, keys }` for a level or all groups. |

### Remote data

A hosted grid answers the summary hook with nested groups; [data-protocol.md](data-protocol.md#flat-groups-and-complete-query-totals)
specifies the request and response and lists what a server adapter implements.
When an unpinned read fails with an error whose `code` is `staleRevision`, the grid reads the page and summary again once.
Custom sources can pass the server's JSON `error` field through as the error's `code`, as the ASP.NET Core adapter does.

## Detail rows

### Declaring them

A detail row sits under its record. Its content loads the first time the record expands and stays while the record is
expanded, also while its row scrolls out of view, so a nested grid keeps its own sort, scroll and focus. A collapse, a
new result without the record or the grid's destruction aborts the content's signal and destroys a nested view. A new
result keeps the expanded records it still contains among its loaded rows.

The content comes from one source, declared in `reporting.detail` (`CanopyGridReporting.Detail`) or passed as the grid's
`detail` option:

| Source | Declaration | Content |
| --- | --- | --- |
| Record payloads | `detail: {}` with each row's `detail` (`CanopyGridRow.Detail`) | a table, property list or trusted HTML, drawn as a tree's detail rows are |
| A nested grid or tree | `detail: { view }` (`CanopyGridDetail.View` / `TreeView`) | each row's `{ "type": "grid", "rows": [...] }` (`CanopyGridRowsDetail`) or `{ "type": "tree", "roots": [...] }` (`CanopyTreeDetail`) as its inline data |
| A page template | `detail: { template: "order-detail" }` | a clone of `<template id="order-detail">`; elements with `data-cx-field="column"` receive the record's cell text |
| A plugin renderer | `detail: { renderer: "order-lines" }` | `detailRenderers["order-lines"](row, element, context)` of a page plugin |
| Host callbacks | the `detail` option | `render(row, element, context)`, `html(row, context)`, `grid(row, context)`, `tree(row, context)` or `source(row, context)` |

```js
CanopyX.configure("orders", { detail: {
  grid: (row, { signal }) => ({ view: linesView, source: linesSourceFor(row.id) }), // a nested grid with its own data source
  hasDetail: row => row.cells.items > 0
} });
```

Callbacks may return promises; the detail shows *Loading…* meanwhile and a message with Retry when they fail. A nested
view starts without its own toolbar (its headers still sort); `options` in the returned object restore it. Nested views of
different records never share remembered state. `hasDetail(row)` limits which records offer an expander; without it
record payload details are offered by the records that carry a payload.

**Trusted input.** `html` callbacks and `html` payloads are inserted as HTML without sanitising, as tree detail rows are:
encode the record text you put into them. Templates, cells and every other text are inserted as text. Host callbacks own
the safety of any markup they produce.

### Sizing

A detail row is as tall as its content and is measured again when its content or the grid's width changes; rows below
move and the reader's place stays. The content stays inside the visible width of the grid, however wide its columns are.
A nested grid or tree is bounded (320 pixels, 280 on phones) and follows its rows when they are fewer.

### Keyboard and focus

The expander leads the record's first cell. Like other cell controls it is reached with F2 (or Enter on a cell) and the
arrow keys, and Enter or Space presses it; its `aria-expanded` tells whether the detail row follows. Down from an
expanded record reaches its detail row (`role="row"` with one cell spanning the columns). On the detail row, Enter or F2
moves into the content (a nested grid's current row, or the first control); Escape on the detail row returns to the
record. Inside the content, Escape that the content does not use (or Escape on a nested grid's row) returns to the
detail row. Keys, clicks and focus inside the content never reach the outer grid, so a nested grid's Space or Enter never
selects or activates the outer record. Controls in expanded content follow the page's Tab order.

### Phones

On phones a detail row stays an **inline section** under its record rather than opening in the record drawer. The drawer
is a single modal sheet: a nested grid or tree inside it would open its own drawer, menus and popovers on top of it (and
the drawer closes the sheet it would be opened from), and the reader would lose their place in the list. Inline, the
detail keeps reading order and scroll position, a nested grid uses its own phone layout, and the drawer stays the place
for the record's hidden fields.

### Print and export

The browser's own Print and `CanopyStaticHtml.RenderGrid` write a heading row for each group of a fixed grouping. The static
output keeps the supplied row order, so it writes headings only when each group's rows are together. It adds record counts
only when it has the complete result.

Exports and print snapshots carry data, never the live page: each record's detail rides on the record as a table, a
property list or trusted HTML. Nested grid rows and tree roots become a table of the nested view's visible columns (tree
levels indented); `detail.export(row)` supplies the payload for host-drawn content. The request says `details: true`.
`includeDetails: false` on an export or print call, or `print: false` in the definition, leaves details out. The static
fallback (`CanopyStaticHtml.RenderGrid`) prints detail payloads under their records unless the definition excludes them,
keeping HTML payloads as text.

### API and events

| Member | Meaning |
| --- | --- |
| `expandDetail(id)`, `collapseDetail(id)`, `toggleDetail(id)` | A loaded record of the accepted result; resolves when the content is drawn. |
| `getExpandedDetails()` | The expanded record IDs. |
| `canopyx:detail` | `{ id, expanded }`. |

## Show values as

An aggregate's menu chooses its display mode: value, percent of grand total or parent, running total, rank, difference
from the preceding sibling, or percent change. Pivot views also supply row and column percentages. A muted caption names
the active mode. Changing it preserves the accepted query and the raw aggregates used by grouping order and later calculations.
Modes are saved as `aggregateShowAs`, keyed by aggregate identity. `setAggregateShowAs(id, mode)` changes the presentation;
`getDisplaySummary()` returns numeric values and spreadsheet number formats for totals and groups.

```csharp
var total = new CanopyGridAggregate("total", "amount", CanopyGridAggregateOperation.Sum, "Total")
    .ShowValuesAs(CanopyShowAs.PercentGrandTotal);
var display = CanopyAggregateDisplay.FromSummary(view, acceptedSummary);
// display.Groups[groupKey]["total"].Value stays a numeric fraction.
// Its NumberFormat is "0.00%", suitable for a numeric spreadsheet cell.
```

Ranks use descending competition order (`1, 1, 3`). Running totals follow accepted sibling order and leave missing values
empty without advancing the total. Differences and percent changes use the immediately preceding sibling; a missing
predecessor leaves the result empty. A zero or missing denominator leaves a percentage empty. Percent change divides
the difference by the preceding value, including its sign. Empty groups stay empty. The optional `values` part owns
browser mathematics and the menu; C# and JavaScript share the conformance vectors in `tests/fixtures/aggregate-display.json`.
`CanopyStaticHtml.RenderGridSummary` applies declared modes and captions to the script-free output.
Its corner names the grouping fields; group rows show plain values and counts, with indentation for nested levels.

## Labels

`gridGroupBy`, `gridUngroup`, `gridGroupDrop`, `gridExpandAll`, `gridCollapseAll`, `gridExpandLevel`, `gridCollapseLevel`,
`gridGroupMove`, `gridGroupSortBy`, `gridGroupSortValue`, `gridGroupSortAggregate`, `gridSelectGroup`, `gridAggregateDistinct`, `gridAggregateMedian`, `gridAggregatePercentile`, `gridShowDetail`,
`gridHideDetail`, `gridDetailOf` and `gridDetailFailed` join the existing grouping and aggregate labels, with Polish, German, Spanish, French and Italian translations in the shipped packs.
