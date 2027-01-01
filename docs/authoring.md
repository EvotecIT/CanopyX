# CanopyX authoring reference

Detailed configuration and integration examples for .NET and JavaScript hosts. For installation and the first report, see [the README](../README.md).

## Display and formatting

### Report columns: identifiers, links, sizes, durations and time zones

```csharp
var grid = new CanopyDataGridView("hosts", "Hosts") { TimeZone = CanopyTimeZone.Named("Europe/Warsaw") };
grid.Columns.Add(new CanopyColumn("name", "Host") { RowHeader = true, LinkTemplate = "/hosts/{id}" });
grid.Columns.Add(new CanopyColumn("id", "Id") { Monospace = true });
grid.Columns.Add(new CanopyColumn("disk", "Disk used") { Kind = CanopyColumnKind.Number, Format = CanopyGridNumberFormat.Bytes(binary: true) });
grid.Columns.Add(new CanopyColumn("uptime", "Uptime") { Kind = CanopyColumnKind.Number, Format = CanopyGridNumberFormat.Duration() });
grid.Columns.Add(new CanopyColumn("seen", "Last seen") { Kind = CanopyColumnKind.DateTime });
row.Cells["name"] = new CanopyCell("dc01") { Href = "https://inventory.example/dc01" };
```

The row header column's cells are real row headers in the browser and the static outline. `Monospace` draws a column's cells in the
theme's monospace font with any presenter. `LinkTemplate` links each cell's text with the row's encoded raw values, and a cell's own
`Href` takes precedence; both accept only http(s), relative and `#` addresses ([cell links](data-protocol.md#cell-links)). Set
`CellLinks` on a column whose cells only get an `Href` in rows added after mount, so the page carries the part that paints them. `Bytes`
shows `1.5 KB` stepping by 1,024 (or by 1,000 with `binary: false`), `Duration` shows `2 h 05 m` from seconds (or milliseconds),
and their unit names are labels. `TimeZone` shows dates in UTC (the default), the reader's own time (`CanopyTimeZone.Local`) or an IANA zone with its offset (`2026-01-15 13:00 UTC+1`). Values stay
raw for sorting, filters and raw exports.

### Wrapped grid rows

Set a grid column's `wrap: true` and the grid's `rowHeight: "auto"` to display complete multiline notes. Fixed rows remain the default. In .NET, set `CanopyColumn.Wrap = true` and `CanopyDataGridView.AutoRowHeight = true`; `RowHeight` supplies the minimum and initial estimate. Rendered records are measured as they enter the viewport, with stable scroll anchoring and pixel-based keyboard paging. The generated `wrapped-grid.html` examples demonstrate continuous, paged and grouped views. Grids created inside hidden tabs, accordions and details render automatically when shown; see `contained-grids.html`.

### Highlight records by raw values

Grid rows accept optional `tone` and `className`. Declare ordered `highlightRules` to decorate records without a callback:

```javascript
highlightRules: [
  { column: "status", operator: "eq", values: ["Failed"], tone: "danger" },
  { column: "size", operator: "gt", values: [1000000], target: "cell", className: "large-value" }
]
```

In .NET, add `new CanopyGridHighlightRule(new CanopyGridFilter("status", CanopyGridFilterOperator.Equal, "Failed"), Tone.Danger)` to `view.HighlightRules`. The default target is the row; `CanopyGridHighlightTarget.Cell` decorates the condition column's cell. The first match wins separately for the row and each cell. Rules use typed raw values and the existing filter semantics; display text is independent. Row tones use the existing theme palette, and script-free fallback tables retain the rules and classes. The content-sized example demonstrates these rules.

### Shipped languages

Polish, German, Spanish, French and Italian packs cover all browser controls and static-fallback labels. Set `view.Labels = CanopyLabels.Polish()` (or `German()`, `Spanish()`, `French()` / `Italian()`) in .NET. JavaScript hosts import labels from `@evotecit/canopyx/locales/pl`, `/de`, `/es`, `/fr` or `/it` and pass them as `labels` on the definition or host options. Individual host overrides still take precedence. The packs are optional assets; the runtime bundles retain their English defaults and existing size budgets. See [label packs](labels.md) for offline classic scripts, placeholders and page language, and the generated `localized-grid-pl.html`, `localized-grid-de.html`, `localized-grid-es.html`, `localized-grid-fr.html` and `localized-grid-it.html` examples.

### JavaScript Hosts

The optional `@evotecit/canopyx` package contains the complete interactive runtime, CSS, and TypeScript declarations. It has no runtime dependencies. The module and classic scripts are assembled from the same JavaScript source; .NET consumers keep their existing build with no JavaScript compiler or bundler.

```javascript
import { createTreeGrid } from "@evotecit/canopyx";
import "@evotecit/canopyx/styles.css";

const grid = createTreeGrid(document.getElementById("files"), {
  view: {
    protocol: "canopyx/2", type: "view", id: "files", label: "Files",
    rowHeight: 28, pageSize: 100, selection: "single",
    columns: [{ id: "name", title: "Name", kind: "text", width: 320 }],
    source: { kind: "inline" }, roots: [{ id: "plans", label: "Plans" }]
  }
});
await grid.ready;
```

The CSS import above uses the host's existing asset pipeline. A host without a bundler serves the exported stylesheet through a `<link>` and imports `CanopyX.Html/Assets/canopyx-module.mjs` from a module script. `classic.js` and `core.js` export the complete interactive and smaller readonly scripts as assets; their matching styles are `styles.css` and `core.css`. Classic scripts expose `window.CanopyX`.

Module imports are safe during server rendering and leave the server's globals unchanged. Mounting, configuration, and DOM helpers run in the browser. On a page that mixes module and classic hosts, load the module or complete interactive script first; an already-loaded core script cannot be upgraded to support interaction methods. The module rejects that loading order explicitly. Include one matching runtime and stylesheet for the page.

Typed hosts use `InlineView`, `SidecarView`, or `RemoteView` with the matching source factory. Inline roots use the recursive `InlineNode` shape; `CanopyNode` also supports lazy branches. A node chooses complete children or a lazy reference, and detail rows remain leaves. Query-aware custom sources return a dataset `revision` with every page, search result, and count update. Custom link parsers and formatters are supplied together.

Build the local JavaScript archive with `npm pack --ignore-scripts --pack-destination <output-directory>` at the repository root, then install that tarball in a host. This packs the checked-in assets and declarations; it performs no compilation. Reassemble assets with `Build/Sync-Assets.ps1` after editing their canonical source. The browser quality loop packs and installs an isolated consumer, checks its types, and verifies server imports and browser module behavior.

### Building Against Local Source

A released consumer references the packages. A consumer that needs work that is not released yet (a bridge, a host under development) builds against a checkout of this repository instead:

- Reference `CanopyX.Html/CanopyX.Html.csproj` with a `ProjectReference`; it brings `CanopyX/CanopyX.csproj` with it. A consumer that needs only the model, the bundle writer, and the static outline references `CanopyX/CanopyX.csproj` alone. A host that queries data on the server also references `CanopyX.Data/CanopyX.Data.csproj`, and an ASP.NET Core host `CanopyX.AspNetCore/CanopyX.AspNetCore.csproj`. These four projects are the whole product: `Build/project.build.json` names them in `ExpectedVersionMap` and excludes the examples and test projects, which a consumer never builds.
- Check out the whole repository, not one project folder. `CanopyX.Html` compiles three shared files from `CanopyX/Bundles`, and the projects take their version from `Directory.Build.props` in the repository root.
- The build needs the .NET 10 SDK, because both projects also target `net10.0`. Nothing else has to run before the consumer's build: the runtime a consumer embeds, `CanopyX.Html/Assets/canopyx.js`, is checked in assembled, and there is no npm step. (`Build/Sync-Assets.ps1` reassembles it for someone who edits CanopyX itself. Minifying a changed script needs Node.js, and the script restores the pinned esbuild in `Build/node_modules`; checking the assets does not.)
- Keep the project reference behind a switch that names the checkout, and the package reference for every other build. A root that is set but wrong fails the build instead of silently taking the package:

```xml
<!-- dotnet build -p:CanopyXRoot=C:\Source\CanopyX -->
<ItemGroup Condition="'$(CanopyXRoot)' != ''">
  <ProjectReference Include="$(CanopyXRoot)\CanopyX.Html\CanopyX.Html.csproj" />
</ItemGroup>
<ItemGroup Condition="'$(CanopyXRoot)' == ''">
  <PackageReference Include="CanopyX.Html" Version="0.1.0" />
</ItemGroup>
<Target Name="CheckCanopyXRoot" BeforeTargets="CollectPackageReferences;ResolveProjectReferences" Condition="'$(CanopyXRoot)' != ''">
  <Error Condition="!Exists('$(CanopyXRoot)\CanopyX.Html\CanopyX.Html.csproj')" Text="CanopyXRoot ('$(CanopyXRoot)') does not contain CanopyX.Html\CanopyX.Html.csproj." />
</Target>
```

Use a project reference only when developing against changes beyond the published package. Keep the runtime assets and generated data from the same build.

A consumer with a solution or build list of its own adds the CanopyX projects it references to it; otherwise the project reference builds them implicitly. The runtime and the data it reads must come from the same build: pages reference the runtime by a name that carries its content hash, and a consumer that serves it under the plain name `canopyx.js` instead republishes every page and its data whenever it rebuilds against a newer checkout ([Assets and Caching](architecture.md#assets-and-caching)).

## Names in .NET and in JavaScript

A .NET property has the name of its field in the `canopyx/2` document, in camel case: `RowHeader` is `rowHeader`. These differ:

| .NET | JavaScript and JSON |
| --- | --- |
| `Header` of a grid column, column group, record field or records column | `title` |
| `CanopyRecordPanel.HeaderTitle`, `HeaderStatus` | `header.title`, `header.status` |
| `CanopyFlowSubmit.Emphasis`, `CanopyFlow.LaunchEmphasis` | `tone`, `launchTone` |
| `CanopyFlow.LaunchLabel` | `launch` |
| `Minimum`, `Maximum` of editors, validation and flow fields | `min`, `max` |
| `CanopyCellEditor.LookupColumn` | `lookup.column` |
| `CanopyColumn.DateFormat` | `format` |
| `CanopyColumnSizing.FlexWeight` | `flex` |
| `CanopyGridPager.PageNumbers` | `numbers` |
| `CanopyTimeSlider.IntervalMilliseconds` | `interval` |
| `CanopyDataGridView.TimeZone` with a named zone | `timeZoneName`; `timeZone` holds `utc` or `local` |
| `Descending = true` of a sort or group | `direction: "desc"` |

The upgrade guides list the names of older versions.

## Flat Data Grid

Toolbar layout, header style, row separation, selection and corners are separate from colours: see [appearance](appearance.md).

Flat grids use the [Graphite design](design/data-grid-spec.html). Choose `density: "compact"`, `"default"`, or `"comfortable"` in JavaScript, or `CanopyDataGridView.Density` in .NET, for 32 pixel (`compact`) or 40 pixel rows. An explicit row height takes precedence. `zebra: true` / `Zebra = true` enables alternate-row backgrounds. Hosts can set the existing colour tokens and the typography, spacing and radius inputs documented in [architecture](architecture.md#theming).

Columns size to their header and content and fill the grid width; the identity column (the row header, or the first column) takes spare width and stays pinned left when the grid scrolls sideways. When space is short, normal columns shrink, columns with a priority of 10000 or greater hide, and only then the grid scrolls; essential columns are never trimmed. `CanopyColumnSizing.Preferred`, `Fixed`, `Content` and `Flex` express immutable width intent and bounds. `ResponsivePriority`, `Pinned`, `AlwaysVisible` and `RowHeader` belong to the column; see [column sizing, priority and pinning](column-layout.md). A grid whose rows fit is as tall as its rows. In a host with `height: auto` and no maximum height it grows to 50 rows and scrolls inside beyond that; `AutoHeightRows` (`autoHeightRows` in JavaScript) sets another limit, up to 1000, and since every row it shows is drawn, a large limit makes a long list slow. A plain row click never selects (`RowAction` can open details or follow the row link), row tones stay quiet unless `RowAccents` is set, enum and state presenters render the tones in `WithQuietTones(...)` as plain muted text, and scrollbars follow the theme.

Every view starts from `Canopy`: `Canopy.DataGrid`, `TreeView`, `Calendar`, `Matrix`, `Flow`, `ChangeList`, `Propagation` and
`TextDiff` take an id and a name and an optional callback that configures the view. They return the same types the constructors
below create.

Define typed columns and complete inline records with `CanopyDataGridView`, then write a page or host fragment:

```csharp
var inventory = new CanopyDataGridView("inventory", "Inventory");
inventory.Columns.Add(new CanopyColumn("name", "Name") { Sortable = true });
inventory.Columns.Add(new CanopyColumn("size", "Size") { Kind = CanopyColumnKind.Number, Sortable = true });
var row = new CanopyGridRow("record-17");
row.Cells["name"] = "Archive";
row.Cells["size"] = new CanopyCell(2048L) { Text = "2 KiB" };
inventory.Rows.Add(row);
inventory.Save("inventory.html");
```

Every model also has fluent methods, generated at build time from its properties, so the same view reads as a chain. They
set the property and return the same object, so chains, object initializers and property access all edit one definition:

```csharp
var inventory = new CanopyDataGridView("inventory", "Inventory")
    .Density(CanopyGridDensity.Compact)
    .Column(new CanopyColumn("name", "Name").Sortable())
    .Column(new CanopyColumn("size", "Size").Kind(CanopyColumnKind.Number).Sortable())
    .Layout(layout => layout.Mode(CanopyLayoutMode.Auto));
```

A collection property gets a method per item (`Column(...)`) and one for several (`Columns(...)`); its items are built first,
with their constructor arguments, as the columns above are. A settings object gets a method that configures it
(`Layout(l => ...)`). CanopyX shares the `ThemeMode`, `Tone` and `Icon`
types with ChartForgeX, ConsoleMonster and HtmlForgeX, so hosts pass them between the engines unchanged: `Tone.Danger` or
`Tone.Named("severity-high")`, `ThemeMode.Dark`, and `Icon.Named("folder")` for a catalog key. Characters of a style's own
(an emoji, `!`) are a `Mark`, not an icon.

For typed records there are two routes, both returning a `CanopyDataGridView<T>` ([typed grids](typed-grids.md)):

```csharp
// Every public property becomes a column; [CanopyKey], [CanopyColumn] and [CanopyIgnore] adjust them.
CanopyDataGridView.From(records, x => x.Id).Save("inventory.html");

// Or declare each column from its member, with any column setting.
Canopy.DataGrid<FileRecord>("inventory", "Inventory", record => record.Id)
    .Column(x => x.Name, configure: column => column.Sortable = true)
    .Column(x => x.Bytes, "Size", column => column.Sizing = CanopyColumnSizing.Preferred(140),
        cell: bytes => new CanopyCell(bytes) { Text = bytes / 1024 + " KiB" })
    .View(view => view.Density = CanopyGridDensity.Compact)
    .Rows(records)
    .Save("inventory.html");
```

`FileRecord` and `records` are host-owned. `ToRow(record)` writes the same cells into a hosted result page, and `View(...)`
changes every other grid setting. `CanopyDataGridView.From(dataTable)` and `CanopyDataGridView.From(rows, "Name")`
over dictionaries (a `Dictionary<string, object?>` or a PowerShell hashtable per row) build the same grid from untyped data.

Choose `CanopyGridSource.Inline()`, `HostedOffset()` or `HostedCursor()` through `view.Source`. Cursor sources select paged presentation and reject continuous presentation. Call `view.Validate()` to check a definition before writing it. `CanopyStaticHtml.RenderGrid(view, cursorPage)` accepts a cursor snapshot, including unknown totals, for script-free fallback.

Before 1.0, the C# authoring API uses `CanopyTreeView` and `CanopyDataGridView` in place of `CanopyView` and `CanopyGridView`. Replace column `Width` and the separate layout fields with `CanopyColumnSizing`; put presenters and ordering directly on the column instead of `Reporting.Presenters`, `Reporting.Ordering` or `Reporting.Layout`. Use numeric `ResponsivePriority` instead of the priority enum. Grid source factories replace separate source/navigation assignments. HTML extension methods retain their names and live in `CanopyHtmlExtensions`. JavaScript hosts use `setColumnPinned(id, "left" | "right" | "none")`; the `pinColumn` alias is removed. These changes have no compatibility aliases. Existing `canopyx/2` documents retain their meaning.

JavaScript export rows now contain normalized cells with both `value` and `text`. Use `row.cells[id].value` for typed data and `row.cells[id].text` for captured display text. The `onExport` event supplies `capture`; enumerate `capture.rows({ signal: event.signal })` directly instead of preparing another export from current UI state. Reporting captures also carry semantic tones, links and diagnostics; ordinary grid captures declare `presentation: "text"`.

Sorting, search and typed predicates use raw values; display text and badges remain presentation. Missing values sort last in either direction, with record identity as the final tie-breaker (canonical integer ids as numbers, before other ids in code-unit order). Filters and sort keys apply to the full dataset before returning a window.

Set `inventory.Presentation = CanopyGridPresentation.Paged` and `inventory.PageLength = 50` to show pages with first/previous/next/last controls, direct page entry and a visible range. `PageSize` remains the source fetch size; it does not set the visible page length. Continuous mode remains the default. The `inventory-grid-paged.html` example uses the same full-query results and exports as the continuous inventory.

Browser hosts use `getPaging()`, `goToPage(index)` and `setPageLength(length)` over known-count offset sources. Page indices are zero based; displayed ranges are one based. Saved views retain page length and position, and restoration clamps to the refreshed matching count. `scrollToRow(index)` returns a promise so a host can await navigation across pages. Sources must provide complete offset windows and exact counts; cursor-only and unknown-count sources require a separate host/navigation contract.

Set a query's `SearchMode` to `CanopyGridSearchMode.Words` to match every word or quoted phrase across searchable columns. `inventory.SearchColumns` restricts the searched columns, and a cell's `SearchText` supplies alternate keywords without changing its display, sorting or export value. Existing queries keep substring matching. An optional `CanopyGridFilterGroup` combines typed predicates with nested AND/OR rules; search, flat filters and that group all apply before sorting and paging. `inventory-grid-query.html` demonstrates these contracts on the complete inventory.

The toolbar shows the accepted matching and total row counts, removable search/filter chips, and a clear action. Inline search input applies immediately; hosted input waits 300 ms to avoid a request on every keystroke. Set `SearchDelayMilliseconds` in C# or `searchDelayMs` in browser options to choose a delay from 0 to 5,000 ms. Enter applies immediately, and input-method composition completes before submitting. Programmatic queries apply immediately. Counts and chips retain the accepted conditions while a new query is loading or fails.

JavaScript hosts import `createDataGrid` from `@evotecit/canopyx/grid` and the matching `@evotecit/canopyx/grid.css`. A host source receives a frozen query and cancellation signal and returns a complete requested `gridPage` window. The host owns data access and authorization; CanopyX keeps accepted rows during a replacement request, rejects stale responses and bounds its page cache. See [the grid protocol](data-protocol.md) for query operators and revision semantics.

Use `CanopyX.mount(host, { rows })` when trusted host code already has the initial static rows for one inline grid fragment.
Write the fragment with `AutoMount = false` or `data-cx-mount="manual"` and an empty inline row source. Pass deeply frozen
row objects, including their cell maps and any structured cells. The grid keeps the row objects by reference across sorting
and filtering and can also keep a frozen input array by reference. This option does not load the live part. It is for
read-only inline rows without calculated columns, a sidecar, a dataset, or a custom source. Use the normal view configuration
or a query source for those cases. Invalid rows produce the usual mount error on the fragment. When your supplied rows add
rich cell HTML, include `rich-cells` through `CanopyHtmlOptions.Parts` or your host loader. For cell-level links, declare
`CellLinks` on those columns or supply `cell-formats`. The writer discovers these assets from the definition and any rows it
serializes.

The grid toolbar provides typed filters, column visibility and ordering, and named saved views. A column's menu sorts, filters, pins, fits or hides it; arrow keys move through the menu. Its filter popover applies changes after 200 ms, with full-query value counts or typed number/date conditions and calendar presets in the grid's time zone. The Filters button opens a sentence builder with All/Any groups. The UI allows two nesting levels; deeper saved expressions remain intact and can be edited as text. Builder values are single-line typed fields: text, number, and date/time, whose condition list also offers Today, Yesterday, Last 7 days, Last 30 days and This month (stored as an inclusive `ge` and exclusive `lt` pair). "Is any of" opens a checkable list of full-query values with counts; Enter in its search adds a typed value for sources without facets. Date operands use ISO timestamps in UTC or with an explicit offset. A tall builder scrolls its conditions between a fixed header and footer within the viewport, and becomes a full-screen sheet on phones. Paged grids show the range on the left, with rows per page and the pager grouped on the right. Reset view lives in Views. Columns resize by dragging their separators or using Left/Right when a separator has focus. Headers stay visible while rows scroll.

Column menus and filter editing load `canopyx-filter-editor.js` and `.css` on first use. The .NET page and asset writers include matching companions automatically. JavaScript hosts serve those files beside the grid script or module; the package also exports `@evotecit/canopyx/filter-editor.js` and `filter-editor.css`. Query execution and export work without opening the editor. See [asset loading](architecture.md#browser-runtime) for single-file embedding and content-hashed output.

Enable reporting selection after defining the inventory above, before writing the page:

```csharp
inventory.Reporting = new CanopyGridReporting { SelectionControls = true };
inventory.Selection = CanopySelectionMode.Multiple;
```

This adds row checkboxes, whole-page selection, Shift ranges and a selected-record summary. “Select all matching” captures the accepted query and revision with bounded exclusions, so a large selection does not allocate every record ID. `api.getSelectionDescriptor()` distinguishes explicit identities from that query scope; `getSelection()` is available for explicit identities. Selected CSV/copy exports use the captured scope, and host export hooks receive `request.querySelection` when active. Hosts validate that descriptor and its authorization. Paging preserves selection; changed criteria clear query selection and a new revision clears both modes. Query selection is not retained in saved preferences. See [record selection scopes](data-protocol.md#record-selection-scopes) for range, cancellation and cursor behavior.

Reporting grids also offer direct header moves with `inventory.Reporting.ColumnReorder = true`. Drag a header's move handle or use Left/Right while that handle has focus. Hidden columns, sorting, saved state and export order follow stable column IDs. `inventory.GetColumn("name").Sizing = CanopyColumnSizing.Flex(1, 120, 600)` constrains its width and allocates spare viewport space. A manual resize disables that column's flex sizing; resetting or restoring a saved view restores its sizing intent.

Press Enter on a reporting-grid resize separator, double-click it, or call `api.autoFitColumn("name")` to fit loaded values. The method measures at most 200 cached records from the accepted query, limits each measured display value to 512 code units, and caps its estimate at 420 pixels or the column's `maxWidth`. It does not fetch unseen records or inspect a custom renderer's DOM. The result states the sampled count and `scope: "loaded"`.

Omit a grid column's JavaScript `width`, or use its default .NET `CanopyColumnSizing.Content()` policy, to fit the header and the first loaded sample automatically. Declared widths and saved views take precedence. Initial fitting keeps flex sizing; an explicit auto-fit counts as a manual width choice. Use the per-column fit buttons or **Fit all columns** in Columns, or call `api.autoFitColumns()`, to fit every declared column, including hidden ones. This uses the same bounded sample and constraints as `autoFitColumn`. See `content-grid.html` for an example without configured widths.

Reporting layouts can retain important fields at the edges and adapt the rest to the available width:

```csharp
inventory.Reporting.Responsive = true;
var name = inventory.GetColumn("name");
name.Sizing = CanopyColumnSizing.Flex(1, 120, 600);
name.Pinned = CanopyGridColumnPin.Left;
name.ResponsivePriority = 0;
name.AlwaysVisible = true;
```

Lower priorities remain visible longer. Temporary responsive hiding preserves the user's saved visibility choices, search, full record details and default export columns. The column chooser can pin fields left or right; pins suspend when they cannot leave the configured scrolling center and return when space permits. `api.getColumnLayout()` distinguishes requested pins and temporary layout decisions. The generated `responsive-grid.html` example combines pinning, rich cells and a host-owned record dialog in paged/continuous and light/dark variants.

Use `api.getState()` and `await api.setState(state)` to save and restore the accepted query, column layout, time zone, selection IDs and scroll position. `api.saveView("Archives")` saves a named snapshot; `await api.applySavedView("Archives")` restores it, and `api.removeSavedView("Archives")` removes it. A grid's `StateKey` remembers the current settings and up to 20 named views in session storage. `await api.resetView()` restores the original definition and clears selection while retaining named views. A host that supplies its own toolbar passes `toolbar: false` and uses these same controller methods.

Grid pages choose the entry point required by their definition, which also hosts interactive trees. For mixed fragments known at page creation, use `CanopyHtmlAssets.GetRuntime(view)` with `CanopyHtmlAssets.WriteTo` and include the largest required entry point once. A fragment inserted later can use a larger entry point from the same build that includes the current one. See [Upgrading the entry point](architecture.md#upgrading-the-entry-point). `CanopyStaticHtml.RenderGrid` supplies a script-free fallback, with an explicit accepted page for hosted results.

For print or export metadata, call `CanopyStaticHtml.RenderGridWithResult(view, acceptedPage)`. Its `Html` is the same fallback table; `Rows` captures the displayed cells in document order, including presenter text and badges. `TotalRows` is the accepted matching count before the static row limit. When a cursor page omits that count, `HasUnknownTotal` stays true and `TotalRows` is a lower bound including the page offset and all accepted rows. Both existing `RenderGrid` overloads continue returning the table directly.

Reporting grids add natural or case-folded text ordering, category order and typed filter controls without enlarging the ordinary grid entry point:

The reporting filter editor provides inclusive number/date ranges, category suggestions from declared ordering policies, and translated boolean choices. A filled accent filter button appears beside the title of each filtered column and reopens its filter; unfiltered headers show only the column menu, which offers Filter…. Escape returns focus to the button that opened the filter. `HeaderFilters` remains accepted for existing hosts. Ranges remain two ordinary typed predicates, so hosted queries and exports keep their existing meaning. Category suggestions leave free-text filtering available for values outside the declared list. Active-condition chips and counts describe the accepted full query, including predicates on hidden columns. `Labels.GridBetween`, `GridTrue`, `GridFalse` and `GridHeaderFilter` customize the new controls.

```csharp
view.Reporting = new CanopyGridReporting { HeaderFilters = true };
view.GetColumn("name").Ordering = new CanopyGridOrdering(CanopyGridTextOrder.FoldedNatural);
view.GetColumn("status").Ordering = new CanopyGridOrdering(CanopyGridTextOrder.FoldedOrdinal,
    new[] { "Critical", "Warning", "Healthy" });
```

The columns identify declared sortable text fields. Complete-page writers select `CanopyRuntime.ReportingGrid` automatically. JavaScript hosts import from `@evotecit/canopyx/reporting` with its matching `reporting.css`, and supply `reporting: { ordering: { name: { text: "foldedNatural" } } }` in the grid definition. Host query engines can reuse `CanopyGridOrdering`; sorting precedes result windows and export order remains the accepted query order. See the [protocol's ordering and precision rules](data-protocol.md#flat-grid-documents) for categories, missing values, exact text representations and UTC millisecond dates.

The export menu distinguishes filtered results, selected records and all results. Exports use the accepted query, stable record IDs and ordered columns, independently of the virtual rows on screen. `await api.toCsv({ scope: "filtered" })` produces CSV text and `await api.exportAs("csv", { scope: "all" })` streams a CSV file; `await api.copy({ scope: "selected" })` copies tab-separated records with spreadsheet formula protection. Client exports have explicit row limits. For larger Office files, configure `onExport` and call `api.exportToHost("xlsx", { scope: "all" })`; the host owns authorization, document generation and delivery.

`api.refresh()` repaints accepted data. `await api.reload()` requests a fresh source revision using the accepted filters and ordering and restarts at the first page; a failed request keeps the last accepted query and rows. A prepared export remains bound to its original revision.

`prepareExport()` captures an immutable request and a fresh `rows({ signal })` enumeration factory. Each exported cell contains `value` and resolved `text`. The reporting runtime marks the request as `presentation: "semantic"` and also captures presenter intent, CSS pixel width bounds, wrapping, alignment, first-match highlight tones, safe absolute links and diagnostics for presentation that needs host policy. Ordinary grids mark text-only captures as `presentation: "text"`. `recordCount` includes selected-query exclusions and stays null for unknown counts. The `onExport` event supplies this exact `capture` alongside `request` and its cancellation signal; hosts map semantic tones to their output palette and own format generation. See [export contracts](data-protocol.md#export-clipboard-and-record-details) for precision, unsupported presentation and memory limits.

Enter on a row, double-click or Record details opens a drawer with every field, including hidden columns. The drawer uses the column presenters and optional `CanopyColumn.Section` labels, with previous/next records, Escape and focus return. Its subtitle comes from the identity column's secondary text (a presenter's `SecondaryColumn` or a cell's secondary text) and is left out when there is none. F2 enters the row's cells. On phones, tapping a row opens the full-screen drawer; a +N indicator shows how many fields are hidden. Configure `onDetails` to use a host-owned record view instead. The hook retains its immutable row, accepted query, cancellation signal and return-focus element. To take over row activation itself (a double click, Enter, Ctrl/Command+Enter, a click with `RowAction` `Details` or `Link`, or a tap on a phone), listen for the cancelable `canopyx:rowActivate` event (`{ id, row, keyboard }`) on the host element and call `preventDefault()`, or return `false` from `onRowActivate`; the grid then opens neither its drawer nor the row's link, and the host opens its own drawer for `id`. Trees dispatch the same event for Enter and a double click on a node row, with `{ id, node, keyboard }` and `onRowActivate(node, { keyboard })`. With `RowAction` `Link`, Enter follows the row's link. A link presenter cell asks the host before the browser follows it: the cancelable `canopyx:link` event (`{ id, row, column, href }`) and `onLink` returning `false` let a host route the address itself. A changed query or newer details request cancels an unfinished opening operation. See [export and details contracts](data-protocol.md#export-clipboard-and-record-details) for revision checks and limits.

The generated `inventory-grid.html` example contains 5,000 records and starts with a typed category predicate and numeric descending sort. It exercises the shared viewport, toolbar, saved views and export controls. Consumer adoption and scrolling performance follow-ups remain in [TODO.md](../TODO.md).

The sentence builder composes All/Any condition groups in ordinary and reporting grids. `Reporting.FilterGroups` remains accepted for existing hosts. Flat conditions remain an outer conjunction. Groups use the same typed predicates, saved query state and whole-result export semantics as API-authored queries. Inclusive ranges inside an Any group stay one condition, represented by an inner AND group. Live editing validates the complete expression before requesting data; invalid input retains the accepted results. The engine still supports eight levels, 64 groups and 64 total predicates. Saved expressions deeper than the UI's two levels open read-only until Edit as text is chosen. Group editing does not enable hosted facet counts.

Inline text columns offer a value list with full-query counts in their column filter popover. Declare `Reporting.FacetColumns.Add("status")` and supply `source.facet(request, { signal })` for hosted facets. The control searches available values and preserves raw types; counts exclude the current column's predicates and include the other accepted conditions. Changes apply after 200 ms. Counts never come from just the visible page. `api.getFacets("status", { search: "review", limit: 100, includeCurrentFilter: false })` retains the explicit projection option; see the [facet protocol](data-protocol.md#flat-grid-documents) for snapshot rules.

Saved reporting views can survive browser sessions with `inventory.StateKey = "inventory-reader"` and `inventory.Reporting.ViewStorage = CanopyGridViewStorage.Local`. The Saved views menu offers rename and default choices; Reset view restores the definition while keeping named views. JavaScript hosts can supply `viewStore.load/save` hooks for governed preference storage instead. Use `api.flushViewSettings()` before disposal when the host must acknowledge a save. `api.getShareState()` keeps layout and sorting while removing searches, filters, selected IDs and dataset positions. See the [preference contract](data-protocol.md#flat-grid-documents) for bounds, schema evolution, cancellation and privacy.

Ship named views with the grid, listed in the Views menu under **Suggested views** above the reader's own, and one-click quick filter chips above the rows:

```csharp
var disabled = new CanopyGridViewPreset("disabled", "Disabled accounts") { IsDefault = true };
disabled.Columns.Add("name"); disabled.Columns.Add("lastLogon");
disabled.Filters.Add(new CanopyGridFilter("enabled", CanopyGridFilterOperator.Equal, new CanopyCell(false)));
disabled.Sort.Add(new CanopyGridSort("lastLogon"));
users.ViewPresets.Add(disabled);
users.QuickFilters.Add(new CanopyGridQuickFilter("stale", "Stale passwords",
    new CanopyGridFilter("passwordAge", CanopyGridFilterOperator.GreaterThan, new CanopyCell(90L))) { ShowCount = true });
```

The default declared view is where the grid opens and where Reset view returns; it replaces `Query`. Readers apply declared views but can't rename or remove them; saving keeps a copy under their own name. A quick filter adds its predicate to the reader's filters, so chips combine with each other and with the Filters menu, and saved views keep them. `ShowCount` counts the matching rows of an inline grid; a hosted grid shows the `Count` the host sets. In JavaScript: `getViewPresets()`, `applyViewPreset(id)`, `getQuickFilters()` and `setQuickFilter(id, active)`. See the [contract](data-protocol.md#declared-views-and-quick-filters).

A column formatted for people can export what they see: with `column.ExportAs = CanopyColumnExport.Text`, a score of 99.5 shown as "99.5 %" sorts and filters as the number and exports "99.5 %" as text in CSV, copy, XLSX and PDF, while the other columns keep exporting raw values.

Reporting exports offer progress and cancellation for full filtered, selected or all-result scopes. Optional `fileName`, `locale` and `timeZone` options stay with the captured request. A host can call `api.materializeExport({ scope: "filtered", maxRows: 1000 })` for a complete bounded snapshot, or configure `onPrint({ snapshot, signal })` and call `api.print({ scope: "filtered" })`. The host uses its existing renderer and honors cancellation before delivery. Larger Office or print reports use `exportToHost`, with authorization and generation governed by that host. See the [delivery contract](data-protocol.md#export-clipboard-and-record-details) for bounds, progress and offline choices.

Grouped reporting views retain record-based paging and export scope:

```csharp
inventory.Reporting = new CanopyGridReporting {
    Grouping = new CanopyGridGrouping("category"), SelectionControls = true
};
inventory.GetColumn("amount").Format = CanopyGridNumberFormat.Fixed(2);
inventory.Reporting.Aggregates.Add(new CanopyGridAggregate(
    "total", "amount", CanopyGridAggregateOperation.Sum, "Total"));
inventory.Reporting.Aggregates.Add(new CanopyGridAggregate(
    "smallest", "amount", CanopyGridAggregateOperation.Minimum, "Smallest"));
```

A number column's `Format` / `format` formats raw cell values without host `Text` and the aggregates over that column; a `CanopyGridAggregate` format overrides it for one aggregate. Counts and distinct counts default to whole numbers. Declare `Fixed(0, suffix: "%")` instead of writing per-cell text such as `88%`, so the grid, summaries, record details and display exports use the same format. Headings and the totals row keep their translated operation labels (`sum`, `avg`, and so on); tooltips and accessible names carry the full configured labels. Aggregate cells stay within their columns and shorten with an ellipsis when necessary; activate an aggregate to read its complete configured labels and values. The same dialog works with a keyboard or touch, including phone summaries of hidden columns.

The grouping column leads ordering, followed by user sorts and stable record IDs. Group headings show full group counts, column-aligned totals and the worst declared state tone; collapsing a group hides its rows without removing records from selections or exports. Hosted summaries supply optional `CanopyGridGroup.Cells` / `groups[].cells` for group display facts. The pinned summary row follows the complete filtered query. Inline data computes generic aggregates; hosted sources provide revisioned `gridSummary` metadata through `source.summary`. See the [group and summary contract](data-protocol.md#flat-groups-and-complete-query-totals) for ordering, bounds and host validation. The generated `grouped-grid.html` and continuous/dark variants combine grouping with responsive columns, filters, saved views and selection.

Set `CanopyDataGridView.StatusBar = true` / `statusBar: true` for matching and selected counts. Numeric columns marked `Aggregatable` / `aggregatable` show selected sums and a tooltip with count, average, minimum and maximum. These use complete selected records rather than visible rows. Hosted aggregates read through the accepted export contract, cancel when selection or query changes, and stop at 50,000 records; unavailable values display the translated no-data message. Inline All in the paging footer uses the complete dataset; `api.setPageLength("all")` selects it programmatically and saved paging state retains that choice.

Safe cell presenters can be declared on any flat-grid column. For example, `new CanopyColumn("state", "State") { Presenter = CanopyGridPresenter.State() }` uses each cell's host-supplied tone. JavaScript uses `presenter: { kind: "state" }`. The existing reporting configuration remains supported:

Graphite adds enum pills, quiet healthy states, directional deltas, period strips, bar and line sparklines, identifiers with secondary text, tags and missing-value dashes. History metadata lives in `CanopyCell.Series` / `cell.series`; the cell's raw value retains its search, sorting and export meaning. [The protocol reference](data-protocol.md#safe-cell-presenters) describes thresholds and shared scales. The generated `graphite-grid.html` and dark variant show the presenters together, including 90 daily periods and clamped text.

Scheduler-style views have four more. `CanopyGridPresenter.State(tones).WithPill()` sets a dot and the text in a tone pill ("● Active"), and `WithMarks(...)` swaps the dot for a glyph on the values it names (a lock for "Read-only"); the mark is decorative and the text carries the meaning. `SparklineBars().WithSlots()` turns a bar history into a run history: one slot per period, a faint baseline where no run happened, failed (danger) runs taller, height by duration. `RelativeTime(secondaryColumn)` shows a date column as "in 3 hr." or "27 sec. ago" in the page language, with the exact time in the grid's time zone as its tooltip; one timer per grid keeps the visible cells current, pauses while the page is hidden and stops with the grid. `Log(lines, split, levelTones)` shows monospace lines of time, level and message from the cell's `Events` (or its text lines), previews the first line in fixed-height rows and shows bounded lines with Show all and Copy in rows that size to content and in the record drawer. Static output shows the exact time, the mark before the state text and the log as a preformatted block. The generated `scheduled-jobs.html` shows them together.

```csharp
view.GetColumn("name").Presenter = CanopyGridPresenter.Link("address", newWindow: true);
view.GetColumn("status").Presenter = CanopyGridPresenter.Icon("●");
view.GetColumn("completion").Presenter = CanopyGridPresenter.Progress(maximum: 100);
view.GetColumn("score").Presenter = CanopyGridPresenter.Rating(maximum: 5);
view.GetColumn("enabled").Presenter = CanopyGridPresenter.Boolean();
view.GetColumn("owners").Presenter = CanopyGridPresenter.List(", ", limit: 2);
view.GetColumn("notes").Presenter = CanopyGridPresenter.LongText();
```

The referenced columns must be declared; progress and rating use numeric columns, while links, booleans and lists use text columns with typed raw cells. Links allow HTTP(S), mailto and relative offline files; invalid destinations remain text. Icons accompany text alternatives. Lists and notes open plain-text dialogs outside fixed-height rows, retaining keyboard focus and query cancellation. Custom host renderers take precedence. A rating shows the value rounded to whole filled stars, then empty ones up to its maximum (2 to 10), and reads as "4.3 / 5"; static output writes the stars and the number. These presenters preserve search, sort and export values. The generated `rich-grid.html` example shows every presenter in paged and continuous, light and dark views.

### Export formats

Opt into offline Excel and PDF exports through the optional OfficeIMO integration:

```csharp
inventory.ExportFormats = CanopyExportFormats.Office();
```

JavaScript definitions use `exportFormats: ["xlsx", "pdf"]`. The Export menu offers Excel, PDF and Print alongside CSV and Copy,
with the same filtered/selected/all scope picker, progress meter and Cancel export action. Office writers default to raw typed
values. An explicit `values` option takes precedence. DataGrid can export Office files with widths, pins, tones, numeric
formats, conditional formatting and presenter links. Formatting rules stay live in the workbook as native Excel conditional formatting
([what each rule becomes](conditional-formatting.md#rules-in-an-excel-workbook)). Column alignment follows the authored setting and the grid's reading direction. Columns hidden only by viewport fitting still export, while the
column chooser and the view's export settings control intentionally hidden columns. Leave `Reporting` unset when
generating a grid page that needs Office export but uses none of the reporting features. The `office-export.html` gallery
example uses ReportingGrid for its grouped costs.

The document engines stay outside the base runtimes. They load on the first Office export from `canopyx-office-export.js`
(OfficeIMO's CanopyX adapter and the CanopyX bridge) and the part it requires, `canopyx-officeimo.js` (OfficeIMO's writer core,
unmodified). CSV uses OfficeIMO's smaller CSV writer from `canopyx-csv-export.js`, which
every grid and tree page carries beside the export part. Menu exports stream records into the file, so CSV, Excel and PDF have no
client row limit; `toCsv` keeps its 50,000-row default because it returns a string.
The C# writers include the part's markup only for views that opt in, so single-file exports work offline. JavaScript hosts serve
that companion beside the runtime, or embed the matching markup. A host or page registration with the same format id takes
precedence over the built-in writer.

A page that already loads OfficeIMO's `officeimo.min.js` for another engine (chart Excel and PDF downloads, for example) needs
only one copy. When the page's file is the build CanopyX carries (`CanopyHtmlAssets.GetPart("officeimo").LibrarySha256` is its
SHA-256), call `document.ProvideLibrary(CanopyHtmlAssets.GetPart("officeimo"))` on the page's `CanopyHtmlDocument` before writing
the page or its fragments, so CanopyX leaves the core part out. For a standalone CanopyX page, set `Document` and load the
matching script through `HeadHtml`. At the first export the writers use the core already on the page when its module
cache holds every module the CanopyX adapter takes, and otherwise load `canopyx-officeimo.js` beside the runtime. The
`office-export-shared-core.html` example loads the core beside the page this way.

PDF exports embed Archivo Regular and Bold by default. They are static TrueType subsets of the interface font that cover Latin,
Latin-1 Supplement and Latin Extended-A, B and Additional (Polish, Czech, Hungarian, Romanian, Turkish, the Baltic languages,
Vietnamese and more), so text such as "Łódź", "Plzeň" or "Győr" exports as it reads. They come from the `pdf-fonts` part
(about 70 KB gzip), which a PDF export loads beside the Office writers. A single-file page carries the part for views with PDF
enabled that rely on the default fonts. When JavaScript configures the list of formats on a single-file grid or tree, add
`office-export` to `CanopyHtmlOptions.Parts` to include the writers. Greek, Cyrillic and other scripts need
a font of their own: when the active font can't draw a
character, the PDF export stops with a message that names it (label `GridExportPdfFontRequired`) and points to the Excel
workbook.

Give `CanopyHtmlDocument` the page's PDF fonts and pass that document to `CanopyHtmlOptions.Document` for the standalone page or to each
fragment you write for the page. Every grid or tree on that page can use the same faces, including a nested view or a fragment
mounted later. CanopyX writes the setting once as JSON and leaves out the default font part when assembling inline markup.

```csharp
var document = new CanopyHtmlDocument(new CanopyPdfFonts {
    Regular = CanopyPdfFont.FromBytes(File.ReadAllBytes("NotoSans-Regular.ttf"))
});
inventory.Save("inventory.html", new CanopyHtmlOptions { Document = document });
```

For a single view, set its own fonts instead:

```csharp
inventory.PdfFonts = new CanopyPdfFonts {
    Regular = CanopyPdfFont.FromBytes(File.ReadAllBytes("NotoSans-Regular.ttf")),
    Bold = CanopyPdfFont.FromUrl("/fonts/NotoSans-Bold.ttf"),
};
```

`FromBytes` writes the font into the view document as base64, so a single-file page exports offline and under a strict content
security policy. Use static TrueType files (`.ttf`) with `glyf` outlines. Instantiate variable fonts as static faces first.
The PDF writer allows up to 16 MiB across distinct faces. Subset large fonts to the scripts your data uses. `FromUrl` keeps
the document small. The browser fetches the file with same-origin credentials on the first PDF export, so the page's
`connect-src` must allow the address. `Bold` is optional; without it the
writer emboldens the regular face. JavaScript definitions use `pdfFonts: { regular: { url } | { data }, bold? }`. The runtime
looks for fonts in the view's JavaScript options first, then in the view definition, then on the page, then uses Archivo.
Both the JavaScript option and `CanopyX.setPdfFonts` accept a `Uint8Array` or `ArrayBuffer` of TrueType bytes, an address
string, an `OfficeIMO.PdfFont`, an object whose `toBytes()` returns a `Uint8Array`, or a function that returns the bytes or a
promise. Use a function as the `regular` or `bold` face to load it on the first PDF export.

```js
CanopyX.setPdfFonts({
  async regular({ signal }) {
    const response = await fetch("/fonts/NotoSans-Regular.ttf", { signal });
    if (!response.ok) throw new Error("Could not load the PDF font");
    return response.arrayBuffer();
  }
});
```

`CanopyX.setPdfFonts` can replace the page's faces for the next export, including on already mounted views. Pass `null` to
restore Archivo for views that use the page setting. If you need that reset offline in a single-file page that declares its own
page fonts, include `pdf-fonts` explicitly in `CanopyHtmlOptions.Parts` so Archivo is available after the reset.
Only PDF exports load fonts. Exports across the page reuse prepared fonts. The browser checks host-provided bytes again on each export and prepares a new face if they
change. A font that fails to load or parse rejects that export. If a load fails or is cancelled, the next export that needs
the font tries again.

`CanopyHtmlAssets.ArchivoPdfFonts()` returns the two default faces as inline `PdfFonts`, for a host that wants them in the view
document itself (about 92 KB of base64 per face, `inventory.PdfFonts = CanopyHtmlAssets.ArchivoPdfFonts();`); the page then
leaves the `pdf-fonts` part out. `CanopyHtmlAssets.GetArchivoPdfFont(bold)` returns the bytes for hosts that serve the file, and the npm package carries them
as `@evotecit/canopyx/fonts/Archivo-Regular.ttf` and `Archivo-Bold.ttf`. ChartForgeX ships the same two files byte for
byte, so a page with both engines can serve one copy. `Build/Build-PdfFonts.ps1` rebuilds them from the recorded Archivo
source; `CanopyX.Html/Assets/Fonts/font-sources.json` records their hashes.

Every flat grid also has `await api.print({ scope: "filtered" })`. It reads the complete captured record scope into a bounded,
script-free document with repeating table headings, or stacked records for cards. The report header records the scope,
row count, grouping, active query and print time. Group subtotals and query totals follow the captured scope. Numeric
columns fit their values and align right; links print in the body colour. A4 pages have margins and page numbers where
the browser supports page-margin counters; reports with more than six columns use landscape pages. Card templates remain literal text. The
default bound is 1,000 records; `maxRows` can raise it to 10,000, within 4 Mi UTF-16 units of snapshot text. A larger result
fails without truncation. Included table and property details follow their records. Set `includeDetails: false` to omit them;
otherwise the detail definition's print policy applies. HTML details require an `onPrint` hook, since the default document
never interprets host markup. The browser owns the print dialog. The optional `onPrint({ snapshot, signal, layout })` hook replaces
that delivery when the host has its own renderer. `exportMenu: { print: true }` offers Print without enabling Office files;
`print: false` hides it while retaining `api.print`.

Register additional export formats when a host needs another writer. They appear above CSV in the vertical format list with the same scope,
progress, cancellation and error controls:

```js
import { registerExportFormat } from "@evotecit/canopyx/reporting"; // also CanopyX.registerExportFormat for classic scripts

registerExportFormat({
  id: "xlsx",                       // 1–32 lowercase letters, digits and hyphens; "csv" is built in
  label: "Download Excel",          // the button text
  extension: "xlsx",
  mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  async write(capture, { signal, progress, fileName }) {
    const sheet = startWorkbook(capture.request.columns);
    for await (const row of capture.rows({ signal })) sheet.add(row.cells); // typed value, display text, tone
    progress(sheet.length);
    return sheet.toBlob();          // a Blob, ArrayBuffer or typed array, or a promise of one
  }
});
```

The writer receives the same immutable capture as `prepareExport`: the accepted query and sort, the visible columns in their current order, typed `value`, formatted `text` and, on the reporting runtime, semantic tones, links and column intent. CanopyX names the file `fileName` plus the format's extension (a writer that returns a `File` names it itself) and starts the download; `await api.exportAs("xlsx", { scope: "selected", download: false })` returns `{ blob, fileName, format }` instead, for a host that delivers the file itself.

A registered format is offered by every grid on the page that does not choose its own. A grid chooses with the `exportFormats` option (ids of registered formats or provider objects, in order; `[]` offers none) or, from C#, `inventory.ExportFormats.Add("archive")`; an unknown id is skipped. The browser option wins over the view's list. Formats registered after a grid mounted appear the next time its Export menu opens. The built-in `xlsx` and `pdf` formats are offered only when explicitly listed.

Set `showInMenu: false` on a provider when a host draws its own export button. The provider stays available through `api.exportAs(id, options)`, with the same capture, cancellation and timeout behavior, but adds no button to the native Export menu. Omit the option or set it to `true` to show the provider. CSV, Copy and other providers keep their existing controls.

Use `exportMenu: { csv: false, copy: false, values: "raw" }` when registered providers supply the complete menu. This removes the built-in CSV and clipboard actions and captures raw numeric/date values for the remaining menu actions. Combine it with `exportFormats` to offer only the chosen providers. The native scope picker, immutable query capture, progress, cancellation and error status remain in use. Defaults retain built-in CSV, Copy and display values. These options affect menu actions; calls such as `api.toCsv({ scope: "all", values: "display" })` keep their explicit value choice.

Page reads keep their own `requestTimeoutMs` deadline. The writer runs under a separate safety timeout, `exportTimeoutMs` (10 minutes by default, also per call as `timeoutMs`; checked when an export runs), so long workbook or PDF generation is not cut off at 30 seconds; Cancel export, the timeout and grid destruction abort its `signal` and settle the menu even when a writer ignores it. A writer error is shown in the menu status and dispatched as the grid's `error` event. `onExport`/`exportToHost` use the same export timeout.

Name the downloaded files and choose whether the columns a reader hid still export:

```csharp
inventory.ExportFileName = "inventory";                               // inventory.csv, inventory.xlsx, inventory.pdf
inventory.ViewPresets.Add(new CanopyGridViewPreset("stale", "Stale devices") { ExportFileName = "stale-devices" });
inventory.ExportHiddenColumns = CanopyExportHiddenColumns.Ask;         // Include hidden columns checkbox in the Export menu
```

JavaScript definitions use `exportFileName`, a declared view's own `exportFileName`, and
`exportHidden: "never" | "declared" | "ask" | "always"`. The applied declared view's name wins over the grid's; on the reporting
runtime a call's `fileName` option wins over both. Without a setting the name comes from the grid id, as before.

| `ExportHiddenColumns` | Started hidden (`CanopyColumn.Hidden`) | Hidden by a declared view or the reader |
| --- | --- | --- |
| `Never` (default) | left out | left out |
| `Declared` | exported | left out |
| `Ask` | exported while the Export menu's Include hidden columns checkbox is on | same |
| `Always` | exported | exported |

Use `Declared` for report columns that start hidden but belong in the file, such as identifiers. Columns hidden only to fit a
narrow screen always export, columns with `Exportable = false` never do, and hosted exports receive the chosen columns and file
name in their request. A printed card can use exportable hidden values in the author's template text while keeping the
printed fields limited to the chosen columns.

Tree grids list the same formats in their own Export menu, after Download CSV, with the scopes Visible rows, Selected rows and All rows. Hosts capture with `api.prepareExport({ scope: "visible" })` (the rows the reader can see), `{ scope: "selected" }` (the loaded selected nodes in tree order, including collapsed branches) or `{ scope: "all" }` (every node in sort order: the whole inline tree, or the loaded nodes of a lazy source). Each record carries `level` (1 for a root) and `path` (the id path ending with its own id) beside its cells, so a writer can indent or add Level and Path columns; the built-in CSV indents the tree column by level. `api.exportAs("xlsx", { scope: "visible" })` runs the same writers. Every tree runtime has tree exports once the tree is ready (captures come with the tree tools part, the menu body and writers with the export part on first use); `CanopyTreeView.ExportFormats` chooses which registered formats the menu offers. A host that drew its own export buttons above a tree can drop them and use the tree's Export menu.

The Export menu body, copy and the writers ship in `canopyx-export.js`, loaded on first use (the menu, an export method, Ctrl/Command+C or reading a capture). The CSV writer ships in `canopyx-csv-export.js`, loaded on the first CSV. The .NET page, fragment and asset writers include both automatically; JavaScript hosts serve both beside every runtime or module, or embed their matching payloads (trees load them as flat grids do), also when the Export menu is switched off.

### Toolbar controls, slots and menu entries

Every toolbar control can be switched off; a control switched off is removed from the page (it is not built, or is taken out before the grid appears), and the methods behind it stay available. C# views set `Toolbar` switches (the search box keeps its `Search` switch); browser hosts pass `toolbar` to `createDataGrid` or `CanopyX.configure`, which overrides the definition and also accepts `search`:

```csharp
inventory.Toolbar.Export = false; // the host offers its own export
inventory.Toolbar.Count = false;  // the host shows its own count
```

```js
createDataGrid(host, { view, toolbar: { views: false, more: true } }); // search, filters, columns, views, export, more, count
```

The reporting runtime (`@evotecit/canopyx/reporting`) adds host slots and content entries. Four slots hold host elements in the toolbar: `start`, `afterSearch`, `afterViews` and `end` (the start of the right-hand group, before Export and ⋯). `afterSearch` follows `start` directly when the grid has no search box. `api.toolbarSlot(name)` returns the slot's element (it carries `data-cx-toolbar-slot`), the same one for the grid's lifetime whatever the phone layout moves. Children of the host element marked `data-cx-slot` move into their slot when the grid mounts and return to the host element when it is destroyed, so a remount picks them up again; a misspelt slot name fails the mount and leaves them in place. A replacement grid on another host takes host elements with `next.toolbarSlot("end").append(count)`. Slots add no box of their own; host elements that use the `cx-button` and `cx-grid-field` classes match the grid's controls. The ordinary grid entry point has no slots, to stay within its budget; use the reporting runtime for slots, and [export formats](#export-formats) rather than extra toolbar buttons for additional file types.

```html
<div data-canopyx-host>
  <span data-cx-slot="end" class="my-count">1,204 devices</span>
  <script type="application/json" class="cx-config">…</script>
</div>
```

`actions` entries run a handler (`{ label, run }`) or, in the reporting runtime, disclose host content inside the more menu (`{ label, render }`). `render(container, { close, signal })` fills the container on first open (again after a render that threw); focus moves to its first control, Escape folds the entry back to its label, closing the menu folds it, and `close()` closes the menu and returns focus to ⋯. `signal` aborts when the grid is destroyed:

```js
actions: [{ label: "Save view…", render(container, { close }) {
  const field = document.createElement("label"), name = document.createElement("input"), save = document.createElement("button");
  field.className = "cx-grid-field"; field.append("View name", name);
  save.type = "button"; save.className = "cx-button"; save.textContent = "Save";
  save.onclick = () => { grid.saveView(name.value); close(); };
  container.append(field, save);
} }]
```

`selectionActions` adds host buttons to the selection bar, after Copy and Chart and before Clear selection. Each is `{ label, icon?, run }`; `icon` names a toolbar icon (`check`, `pause`, `play`, `retry`, `close`, `chart` and so on), and on a phone a button with an icon shows the icon alone. The buttons show while rows are selected and are disabled while a query is pending, like the rest of the bar. `run({ rows, selection, query, signal, api })` runs as other host actions do: an error reaches `onError`, and `signal` aborts when a new query starts, the grid is destroyed or `requestTimeoutMs` passes. The selection and query are captured when the button is pressed.

- `rows` lists the selected records in selection order, each `{ key, values }` with its cell values by column ID.
- `selection` is the selection descriptor `onChart` receives: `{ kind: "ids", ids, revision }`, or for Select all matching `{ kind: "query", query, revision, matched, excludedIds }`.
- Selected IDs resolve from the loaded records and, for inline rows (compact row data included, once it is decoded), from all of the grid's rows.
- A query selection over inline rows resolves to the rows that match its query, in its order, minus `excludedIds`. More than 10,000 matching rows are read in pages; if the rows change between pages (a live update or an inserted row), the action stops with an `AbortError` and `run` is not called. Over a host source the grid cannot list the matching records, so `rows` is `null` and the host resolves `selection` itself. `rows` is also `null` for selected IDs from a host source whose records are no longer loaded.

```js
CanopyX.configure("jobs", { selectionActions: [
  { label: "Pause", icon: "pause", run: ({ rows, selection }) => jobs.pause(rows ? rows.map(row => row.key) : selection) },
  { label: "Resume", icon: "play", run: ({ rows, selection }) => jobs.resume(rows ? rows.map(row => row.key) : selection) }
] });
```

Toolbar menus (Filters, Columns, Views, Export, ⋯ and the header selection menu) open in the browser's top layer as popovers, so a short grid or a host with `overflow: hidden` no longer clips them. They stay inside the grid's DOM, so themes, focus order and events are unchanged, and list menus keep their 320-pixel height cap. Browsers without the popover API give them viewport-fixed positioning instead, which escapes `overflow: hidden` but not an ancestor with a `transform`, `filter` or `contain` that captures fixed positioning.

One CanopyX menu is open at a time, from the mouse or the keyboard. A menu (including a column popover and a tree's actions menu) closes on a pointer press or focus outside it and when another CanopyX menu opens; the opening menu dispatches `canopyx:closemenus` on the document with itself as `detail.source`. Hosts with popovers of their own coordinate through the same event:

```js
// Before the host opens its popover: close every CanopyX menu on the page (or call grid.closeMenus() for one view;
// dispatched on an element that holds views, the event needs bubbles: true).
document.dispatchEvent(new CustomEvent("canopyx:closemenus"));
// When a CanopyX menu opens: close the host's popover.
document.addEventListener("canopyx:closemenus", event => { if (event.detail?.source) hostPopover.hidePopover(); });
```

### Editable grids

`Editable = true` on a flat-grid column loads the editing part: typed editors, checks, a change set with marks, undo and
redo, and row and batch commits the host saves. Editors and validation are typed:

```csharp
grid.Columns.Add(new CanopyColumn("cost", "Cost") { Kind = CanopyColumnKind.Number, Editable = true,
    Editor = CanopyCellEditor.Number(minimum: 0, step: 0.01), Validation = new CanopyCellValidation { Required = true } });
grid.Columns.Add(new CanopyColumn("owner", "Owner") { Editable = true, Editor = CanopyCellEditor.Lookup() });
grid.Columns.Add(new CanopyColumn("tag", "Tag") { Editable = true, Validation = new CanopyCellValidation { Pattern = "[A-Z]{2}-\\d{4}", MaxLength = 7 } });
grid.Editing.Mode = CanopyGridEditMode.Row;   // ReadOnly, Drawer and EditBar too
```

`CanopyCellEditor` offers `Text()`, `Number(minimum, maximum, step)`, `Date()`, `DateTime()`, `Time()`, `Select(...)`,
`Toggle()`, `Lookup(column)` and `Custom(name)` for an editor a page plugin registers. `CanopyCellValidation` has
`Required`, `Minimum`/`Maximum` (number columns), `Earliest`/`Latest` (date-and-time columns), `MinLength`/`MaxLength`
and `Pattern` (text columns) and `Message`. The definition is checked when the grid is written: an editor must fit its
column's kind and validation needs an editable column. The browser mirrors the same checks; the host's writer still
validates and authorizes every change. See [editing.md](editing.md) for the browser options, events, commit protocol and
keyboard model.

### Column groups and cell ranges

`CanopyDataGridView.ColumnGroups` draws up to three levels of header rows above the columns, and `RangeSelection` with
`Clipboard` turns on cell ranges, copy, paste and the fill handle. Each loads its own part only on the grids that use it.

```csharp
grid.ColumnGroups.Add(new CanopyColumnGroup("q1", "Q1", "jan", "feb", "mar") { Pinned = CanopyGridColumnPin.Left });
grid.RangeSelection = new CanopyGridRangeSelection { FillHandle = true };
grid.Clipboard.CopyHeaders = true;
```

See [column-groups.md](column-groups.md) and [cell-ranges.md](cell-ranges.md).

## Tree Grid Features

Trees have the flat grid's toolbar: the search box and filter switches on the left (each with the number of nodes it
matches, "Has risks · 1": an inline tree counts them, `CanopyFilter.Count` gives the number for a tree that loads on
demand; see [filter semantics](data-protocol.md#filter-semantics)), then **Columns** (show, hide and
reorder; the tree column stays first and shown), **Views** (named session views and Reset view, with `StateKey`), and on
the right **Export** (Visible rows, Selected rows or All rows as CSV or a registered format, with progress, Cancel export
and status) and the **⋯** menu (host `actions` run with the selected nodes, and Print). On phones Views and Export move
into ⋯, as on flat grids; a narrow tree on a wider screen keeps Export, and Views while the toolbar fits on one line. Columns size to their content: the tree column measures each visible row with its indent,
expander, icon and badges, stays pinned while the others scroll and takes spare width; priorities hide optional columns
first. A tree with few visible rows is only as tall as its rows (`AutoHeight`), and grows to the host height when expanded.
`Height` gives a tree fragment a fixed height such as `400px` or `50vh`. The tree scrolls inside that height.
A percentage needs a containing block with a definite height. A fragment's `CanopyHtmlOptions.Height` takes precedence.
Use `"auto"` in those options to size the fragment to its rows. With `AutoHeight = false`, the tree keeps its fixed or
default host height. Full pages and nested detail trees use their own sizing rules.
The controls, fitting and exports come from the tree tools part every tree runtime loads (`canopyx-tree-tools.js` and
`.css`; single-file pages embed it).

```csharp
var view = new CanopyTreeView("org", "Organisation") { StateKey = "org", Search = new CanopySearchOptions() };
view.Columns.Add(new CanopyColumn("name", "Name"));
view.Columns.Add(new CanopyColumn("email", "Email") { ResponsivePriority = 10000 }); // optional: hides first
view.ExportFormats.Add("xlsx");   // a writer the page registers with CanopyX.registerExportFormat
view.Toolbar.More = false;        // per-control switches: Filters, Columns, Views, Export, More
view.AutoHeight = true;           // the default
view.Height = "400px";            // or a fixed height of its own
```

JavaScript hosts pass `toolbar` (`false`, or switches including `search`), `actions` and `exportFormats` to
`createTreeGrid` or `configure`. Once `ready` has resolved the tree API also has `prepareExport`, `exportAs`,
`getSavedViews`, `saveView`, `applySavedView`, `removeSavedView`, `resetView`, `setColumnOrder`, `resetColumns`,
`setColumnPinned`, `openDetails` and a filled `toOutline()`; before that the methods that return a promise reject it and the
others throw. `closeMenus()` and the `canopyx:closemenus` document event close its menus, and `onRowActivate` (the cancelable
`canopyx:rowActivate` event) lets a host take over Enter and double-click activation.

- Lazy children from inline data, sidecar script files, or an HTTP endpoint, with long child lists paged behind a "show more" row.
- Virtual scrolling over a fixed row height; only the rows near the viewport exist in the DOM. Large logical heights map to a bounded native scrollbar, keeping every loaded row reachable through scrolling, keyboard navigation, and saved anchors.
- Columns with per-level sort, resize, hide and reorder, content-sized to fill the width, and a tree column that stays pinned while the others scroll; dates in UTC or the reader's time zone, switchable at run time.
- Search that returns id paths and expands the tree to the match, optionally limited to the node kinds worth finding; the bundle writer stores every node once and files its words in shards by prefix, so a query loads only the shards of its words and the entries of the matches it shows.
- "Only matching" filters that keep the ancestors of matching rows.
- Cells with host-supplied values, display text, tones, and badges; icons declared once per view. `CanopyStockIcons.AddTo(view.Icons)` declares outline icons for directory trees under the keys `domain`, `organizational-unit`, `site`, `policy` and `link`, drawn in the runtime's own icon style; a host's own icon under one of those keys wins. Six tones are built in, and a host adds its own (a severity scale, a maintenance state) with a name and two theme colours.
- Node links: `CanopyNode.Href` links the label to an http(s), relative or `#fragment` address (`NewWindow` opens another window), and a tree column with `CanopyGridPresenter.Link` links its cells, to their raw text or to the text of its `hrefColumn`. A click, or Enter on the row, follows the link, so `#ou-sales` changes the hash and the host's panel for it opens; Right and Left still open and close the row, and cell navigation (Right on a leaf, or F2) reaches the links of other columns. Other schemes such as `javascript:` are refused, and the static outline keeps the links.

  ```csharp
  var ou = new CanopyNode("ou-sales", "Sales") { Href = "#ou-sales" };
  view.Columns.Add(new CanopyColumn("managerUrl", "Manager address") { Hidden = true });
  view.Columns.Add(new CanopyColumn("manager", "Manager") { Presenter = CanopyGridPresenter.Link("managerUrl") });
  ou.Cells["manager"] = "Alex";
  ou.Cells["managerUrl"] = "/directory/alex";
  ```
- Detail rows that hold a table, a property list, or host HTML: as tall as their content (measured in the browser) or a fixed number of row slots, and always inside the visible width of the grid.
- Single and multi-select, selection events for a drawer, deep links that expand a path (in the default scheme or the host's own), and versioned view state remembered for the session.
- Light and dark themes from a handful of CSS custom properties.
- Every text CanopyX writes itself (search hints, "show more" and error rows, the toolbar menus, screen-reader announcements, date marks, the outline's notes) comes from `CanopyTreeView.Labels`: English by default, translated once per view.
- A script-free outline table for email, print, and Word, in the light or dark palette or the host's own colours.

JavaScript hosts can save a view with `const state = api.getState()` and restore it with `await api.setState(state)`. The JSON snapshot includes columns (in their order, with `sized` for widths the reader chose), sort, declared filters, selection, expansion, timezone, focus, and a scroll anchor. Existing expansion-only snapshots remain readable. `stateKey` remembers the same settings in session storage. Host predicates and callbacks stay with the host and are not serialized.

Use `await api.reload()` to reread roots, or `await api.reload(parentId, { signal })` to reread a loaded parent's children. Reload reads through the range already loaded, validates the replacement before applying it, and preserves surviving selection, expansion, focus, and scroll position. A newer reload supersedes an older one. Failed validation retains the old data; cancellation returns `false`. `api.refresh()` repaints the current nodes, and `api.refreshCounts()` updates rollup values and child counts.

The generated `live-records.html` example replaces an inline snapshot and provides save and restore controls for the view. An inline host can assign a new array to `api.view.roots` and then call `await api.reload()`; stable node IDs retain the reader's selection and open branches.

The generated `long-document.html` example loads 20,000 tall sections and provides jumps and saved positions across their full range. The height mapping preserves each section's size; it does not load additional pages or bound the memory of rows the host has already supplied.

Sorting an inline list orders its complete sibling array before choosing the loaded page. Selected and expanded identities remain available when they move outside that prefix. `retainedNodeLimit` is a JavaScript host option, defaulting to 1,024 nodes, that bounds unpinned wrappers retained after inline reordering. Selection, expansion, focus, anchors, and pending operations pin their subtrees. The host's inline arrays remain unchanged. For remote and sidecar lists this API orders loaded siblings; ordering the complete dataset remains the host's responsibility.

## Quick Start

Build a view, add nodes, and save a single-file page:

```csharp
using CanopyX;
using CanopyX.Html;

var view = new CanopyTreeView("files", "File shares");
view.Columns.Add(new CanopyColumn("name", "Name") { Sizing = CanopyColumnSizing.Preferred(320), Sortable = true });
view.Columns.Add(new CanopyColumn("size", "Size") { Kind = CanopyColumnKind.Number, Sortable = true });
view.Columns.Add(new CanopyColumn("owner", "Owner"));

var projects = new CanopyNode("projects", @"\\files\projects");
projects.Cells["size"] = 5_368_709_120;
projects.Cells["owner"] = "Engineering";

var plans = new CanopyNode("projects/plans", "plans");
plans.Cells["size"] = 1_048_576;
plans.Badges.Add(new CanopyBadge("stale", Tone.Warning));
projects.Children.Add(plans);

view.Roots.Add(projects);
view.Save("files.html");
```

The first column shows each node's label; the other columns show the node's cells by column id.

For large trees, write a bundle instead. The data is split into sidecar files that the page loads on demand, and the page works when opened straight from a file share. Small child lists share pack files, so a tree with hundreds of thousands of rows is a few thousand files. The page references the runtime under a name that carries its content hash (`assets/canopyx.<hash>.js`), so it always loads the runtime it was written for and the file can be cached for good; publish the page and its data folder together:

```csharp
CanopyBundleResult bundle = view.SaveBundle("report");
Console.WriteLine($"{bundle.NodeCount:N0} nodes in {bundle.FileCount:N0} files ({bundle.PackCount:N0} packs), largest {bundle.LargestFileBytes:N0} bytes");
```

When the tree is too large to build in memory, hand the writer the nodes while it walks the tree. It asks for the children of each node once, depth first, and releases a node when its subtree is written:

```csharp
var view = new CanopyTreeView("files", "File shares");   // columns as above, no roots
CanopyBundleResult bundle = view.SaveBundle("report", ReadShares(), node => ReadChildren(node.Id));
```

`ReadShares` and `ReadChildren` are the host's own queries and return `IEnumerable<CanopyNode>`; an empty or null result makes the node a leaf. A node that already carries inline `Children` is written as it is.

Local external assets in an HTML bundle use a separate directory tree from its sidecar data. Bundle folders cannot occupy `index.html` or a runtime asset file path. Local asset folders use portable names without internal `.` or `..` segments; a leading `./` is allowed. These layout checks run before any bundle files are written. URLs outside the bundle remain host-served.

For email, print, or Word, render the static outline:

```csharp
using CanopyX.Rendering;

string outline = CanopyStaticHtml.Render(view, new CanopyStaticHtmlOptions { MaxRows = 500 });
```

The outline is light by default. `Theme = CanopyStaticTheme.Dark()` writes the dark palette, a host sets the colours of its own design tokens on the theme, and `UseThemeVariables` lets an outline inside a page follow that page's theme without script ([Theming the Outline](architecture.md#theming-the-outline)).

JavaScript hosts can create a tree grid directly from a view document:

```js
const grid = CanopyX.createTreeGrid(document.getElementById("files"), {
  view,
  // The host draws the columns it names and returns true; every other column keeps the default painting.
  renderers: { owner: (node, element, context) => drawOwnerChip(node, element) },
  onSelect: (node) => showDrawer(node)
});
await grid.expandPath(["projects", "projects/plans"]);
// Pass { signal: controller.signal } to cancel navigation promptly, even while a page is still loading.
```

A renderer that draws badges or chips uses `CanopyX.badge({ text, tone, title })`, which returns the badge element the grid itself draws (the `cx-badge` class, the classes of a named tone, and for a host tone its `--hfx-color-status-<name>-fg` colours), so a host cell matches the cells CanopyX paints:

```js
renderers: { finding: (node, element) => {
  if (!node.data || !node.data.severity) return false;
  element.append(CanopyX.badge({ text: node.data.severity, tone: node.data.severity.toLowerCase() }), " " + node.label);
  return true;
} }
```

A renderer gets the node, a fresh element to fill, and `{ column, level, expanded, index }`. Name only the columns the host really draws: a cell the renderer draws (returns true) or decorates is rebuilt whenever its row is painted, while the other columns, and the rows where the renderer returns false without adding children or attributes to the element (which is then dropped, so put listeners on content you add, or on the grid), reuse their cells, which is what keeps scrolling smooth on slow machines.

A page that embeds a fragment from `ToHtmlFragment` hands it the same options before the runtime mounts it, from a script that runs before the page has loaded:

```js
const releaseOptions = CanopyX.configure("files", { renderers: { owner: drawOwnerChip }, onSelect: showDrawer });
// When the host retires this view, destroy its grid and call releaseOptions().
```

With `CanopyHtmlOptions.AutoMount = false` the fragment waits until the host calls `CanopyX.mount()`.

A complete page from `ToHtml` or `Save` carries such a script, or host styles, in `CanopyHtmlOptions.HeadHtml`: it is
written as given at the end of the page's `head`, after the inline runtime, so `CanopyX.configure` is available to it. With
external assets the runtime script is deferred; configure from a `DOMContentLoaded` listener there. Put only host-authored
markup in it, with the response's `Nonce` on its elements under a Content Security Policy.

Repeated creation on a live host returns its existing grid. Call `grid.destroy()` before creating a replacement. Destruction releases loaded rows, selection, caches, and the row pool. A caller-held retired API retains its view metadata; the host no longer exposes the destroyed grid.

Registered fragment options persist for remounting until their disposer is called or `CanopyX.unconfigure(viewId)` removes them. Removing a registration leaves a mounted grid intact, and an older disposer cannot remove a newer registration.

Built-in remote requests have a 30-second deadline, including reading the response body. Set `requestTimeoutMs` in grid options to change it; destroying the grid cancels its built-in requests. A separately owned source created with `CanopyX.sources.remote(view, { timeoutMs, signal })` follows its owner's signal, and `page(node, cursor, { signal })`, `search(query, limit, { signal })`, and `counts(ids, { signal })` accept individual request signals. Cancelling navigation releases that caller without cancelling a shared page load. Custom sources own their transport cancellation and deadlines.

Selection is independent of focus. `grid.setSelection(["projects", "archive"])` replaces the selection with loaded node ids, `grid.clearSelection()` clears it, and `grid.selectAll({ scope: "visible" })` selects eligible rows in the current expanded/filtered view. The alternative `scope: "loaded"` includes loaded collapsed descendants. Select-all requires multiple selection and never fetches unloaded data; invalid ids and single-selection overflow leave the existing selection intact. Call `expandPath` to load an id before selecting it directly.

Hosts can pass `isSelectable(node)` to keep rows focusable while preventing selection additions, and `beforeSelect(node, nodes, { previous, reason })` to synchronously veto a whole proposal by returning false. The cancelable `canopyx:beforeselect` event offers the same veto. Reasons are `row`, `range`, `api`, `clear`, or `all`. Selection methods return whether their proposal was accepted. A successful clear emits `canopyx:select` and calls `onSelect` with `null` and an empty array; hosts that handle clearing should account for that nullable node. Removal of data reconciles selection directly and cannot be vetoed.

Bundle folder and asset constraints are described in the [data protocol](data-protocol.md#sidecar).

Collapsed branches retain up to 4,096 loaded descendants by default (`inactiveNodeLimit`); unpinned older data is evicted and loaded again when needed. Selection, focus, expansion, state restoration, active requests, and local filters keep their required data. `retainedNodeLimit` separately bounds identities kept outside an inline page after sorting. Both are nonnegative integer host options; pins and host input arrays can exceed these retention limits. The [architecture reference](architecture.md#rendering-model) describes their ownership and the sidecar pack limits.

## Checking Lazy Branches

Checkboxes are independent of row selection. A hierarchical check applies to a complete branch, including children that have not loaded; a deeper rule creates an exception. Checking does not fetch children or perform a host operation.

```csharp
view.Checkboxes = CanopyCheckboxMode.Hierarchical;
view.CheckIntents.Add(new CanopyCheckIntent(new[] { "project-a" }, true));
view.CheckIntents.Add(new CanopyCheckIntent(new[] { "project-a", "task-1" }, false));
```

`CanopyCheckboxMode.Independent` checks individual nodes. Page and bundle writers choose the interactive runtime automatically for checkbox views. Fragment hosts use `CanopyHtmlAssets.GetRuntime(view)` to select the script and matching stylesheet through `GetScript` and `GetStyle`. If any view on a page requires `CanopyRuntime.InteractiveTreeGrid`, include that entry point once for all views. It includes the standard tree runtime.

In the browser, `api.setChecked(id, checked)` changes a loaded node. `api.setCheckIntents([{ path, checked }])` replaces the complete intent without loading paths. `getCheckState(id)` returns `true`, `false`, `"mixed"`, or `null` for an unavailable node; `getCheckIntents()` returns a copied snapshot suitable for the host to interpret. A complete loaded sibling set can combine into one branch rule; partial pages preserve exceptions without claiming unseen siblings. Rules survive sorting, reload, and cache eviction. Saved views include them, and both outline renderers show readonly check states.

Space checks the focused row; Control+Space or Command+Space keeps row selection. F2 enters the native checkbox. `isCheckable(node)` disables direct changes to a node's control. It does not restrict an ancestor's branch intent: the host evaluates its own eligibility and authorization when interpreting that intent. `beforeCheck(node, intents, { previous, reason })` and the cancelable `canopyx:beforecheck` event can veto a complete proposal, including saved-state restoration. Vetoes return synchronously. `onCheck` and `canopyx:check` report accepted changes. Checking controls pause while a saved view restores.

The generated `checkboxes.html` example demonstrates lazy branches, paging, exceptions, keyboard controls, and saved choices.

## Host Actions, Editing, and Moving Nodes

The interactive runtime presents operations to hooks supplied by the host. It sends immutable IDs, complete paths, and proposed values; the host validates authorization and executes the operation against its own data. (Flat grids edit through the editing part instead; see [Editable grids](#editable-grids).)

```csharp
view.Columns[0].Editable = true;
view.DragDrop = true;
view.ContextActions.Add(new CanopyContextAction("inspect", "Inspect record"));
```

Page and bundle writers choose the interactive assets automatically. Fragment hosts include the interactive script and matching stylesheet once. Configure hooks before mounting:

```js
CanopyX.configure("records", {
  canEdit: (node, column) => node.kind === "task",
  canDrag: node => node.kind === "task",
  onEdit: async (proposal, request) => {
    // The host validates the path, column, value, and current authorization.
    return await records.acceptEdit(proposal, request.signal);
  },
  onDrop: (proposal, request) => records.acceptMove(proposal, request.signal),
  onAction: (proposal, request) => records.runAction(proposal, request.signal)
});
```

Hooks return `true` for acceptance or `false` for rejection, directly or through a promise. Exceptions report failure. Each request supplies an abort signal, its reason, and the current remote query and dataset revision when applicable. The default deadline is 30 seconds; `interactionTimeoutMs` sets a positive deadline. Cancellation, a newer proposal, destruction, or replacement of affected data retires pending work. Hosts observe cancellation before committing their own writes.

Alt+Enter opens the editor for the focused editable cell. With focus on the row, it opens the first visible column eligible for editing. F2 retains cell navigation. Right-click, the Menu key, or Shift+F10 opens actions. The menu provides move destinations, including before and after a node. Control+Shift+X marks a node or its selected group for moving; Control+Shift+V proposes moving into the destination. Native internal drag offers the same placements. A missing hook makes its operation unavailable. `canEdit`, `canDrag`, `canDrop`, and `isActionEnabled` provide synchronous eligibility; the host still enforces authorization.

The API exposes `beginEdit(nodeId, columnId)`, `openActions(nodeId)`, `requestEdit(nodeId, columnId, value)`, `requestDrop(nodeIds, targetId, placement)`, `requestAction(nodeId, actionId)`, and `cancelInteraction()`. `beginEdit` returns true when the editor opens and false when editing is unavailable. Request methods resolve to an acceptance boolean and accept an optional `{ signal, reason }` argument. Edit values are finite JSON scalars. A drop uses loaded nodes, excludes nested sources when their ancestor is also moved, and rejects a destination within the source subtree. An API drop into the root uses `null` with `"inside"`.

Cancelable `canopyx:beforeedit`, `canopyx:beforedrop`, and `canopyx:beforeaction` events can veto a proposal before execution. `canopyx:edit`, `canopyx:drop`, and `canopyx:action` report `{ proposal, accepted, reason }`. After acceptance, the host supplies fresh data through `applyCounts` or `reload`; return from the hook before refreshing affected data so the operation can report its accepted result. The `interactions.html` example demonstrates this flow, host rejection, and keyboard controls. Translations for these controls are properties of `CanopyLabels`.


## Hosted filtering

Host filter bars use `grid.updateActiveFilters({ remove: ["day", "week"], add: ["week"] })` to replace one choice while retaining unrelated selections, including changes in a pending query. The grid commits the final filter set atomically; failed queries retain accepted rows and controls.

For hosted data, `CanopySource.RemoteQuery` lets endpoints sort and filter the complete dataset before paging. Every supplied endpoint receives `{viewQuery}` and returns its dataset revision. In the browser, `await grid.sort("value", "desc")` or `await grid.setActiveFilters(["flagged"])` stages a replacement while accepted rows remain visible. Failed queries keep the old view, and stale pages cannot mix revisions. The [remote query contract](data-protocol.md#queries-before-remote-paging) describes request fields, events, cancellation, and selection semantics; `query-records.html` demonstrates the host source.

