# Plugins and Parts

CanopyX grows through two kinds of extension that share one loader:

- **Plugins** are what page and application code writes. A plugin is a plain object with a name, lifecycle hooks and extension points (cell renderers, toolbar items, menu entries, export formats, event handlers). `CanopyX.use(plugin)` registers one for every grid and tree created afterwards; the `plugins` option adds one to a single grid or tree.
- **Parts** are pieces of the runtime itself that load only when a view needs them: the tree tools, the export menu and writers, the filter editor, the history presenters, the pager controls, table enhancement, compact row data, the forms (editors and field checks), flows, editing, column groups, cell ranges, conditional formatting, deep links, the sidecar search, linked views, detail rows, row grouping, search highlighting, layout modes, the record panel, live data, the facet panel, the calendar and the resource timeline. Each is a separate file (`canopyx-<name>.js`, sometimes with a stylesheet) that registers its code with `CanopyX.registerPart`. A plugin can require a part.

Both work on every entry point (`canopyx.js`, `canopyx-interactive.js`, `canopyx-grid.js`, `canopyx-reporting.js` and the ES modules). The core of every entry point stays within its size budget because new capability lives in parts.

## Writing a plugin

```js
const unregister = CanopyX.use({
  name: "load-meter",                        // 1–32 lowercase letters, digits and hyphens, starting with a letter
  views: ["grid", "tree"],                   // optional: the view kinds it applies to (both by default)
  requires: ["export"],                      // optional: plugins that start first, or parts that load before init
  cellRenderers: { "load-meter": drawMeter },// columns choose a renderer by name ("renderer": "load-meter")
  toolbarItems: [{ label: "Busiest first", run: ({ api }) => api.sort([{ column: "load", direction: "desc" }]) }],
  menuItems: [{ label: "Clear selection", run: ({ api }) => api.clearSelection() }],
  exportFormats: [markdownFormat],           // the same providers registerExportFormat takes
  events: { select(event, context) { /* canopyx:select on the host */ } },
  init(context) { /* once per grid or tree */ },
  destroy(context) { /* when it is destroyed */ }
});
```

Every member except `name` is optional. `use` validates the plugin and throws for an invalid one or for a name already registered; the disposer it returns removes the registration for grids created later; grids that already exist keep their plugins, but the export formats the plugin registered for the page are removed at once, as `registerExportFormat`'s disposer removes its format. A plugin name cannot be the name of a part. Toolbar items and menu entries are checked when the plugin is registered.

Register page plugins before the views mount: in a script that runs before `DOMContentLoaded` (an inline script in the body, or a deferred script after the runtime), or before calling `createTreeGrid`/`createDataGrid`/`mount`. Fragments marked `data-cx-mount="manual"` mount when the host calls `CanopyX.mount`, so a host can register plugins first.

A plugin for one grid only goes into its options, directly or through `CanopyX.configure(viewId, { plugins: [...] })`. It joins the page plugins and replaces a page plugin with the same name:

```js
CanopyX.createDataGrid(host, { view, plugins: [auditTrail] });
```

## Lifecycle

When a grid or tree is created, its plugins are resolved at once: the page plugins in registration order, then its own, each once, and filtered by `views`. `requires` orders them (a required plugin starts first); a required name that is neither a plugin nor a part of the runtime, or a plugin that requires itself through others, fails the creation with an error naming the plugin.

Cell renderers, toolbar items and menu entries take effect as the grid builds itself, and every plugin's `events` handlers and `destroy` hook are attached as it is created, so no event of the grid is missed. Then, once the grid's API exists, each plugin in order:

1. loads the parts it requires (`requires: ["export"]`), waiting for the tree tools part on a tree, which defines a tree's export part;
2. runs `init(context)` and waits for a returned promise.

The grid's `ready` promise waits for its plugins. A plugin whose part cannot load, or whose `init` throws or rejects, is reported through the grid's `error` event (`canopyx:error`, and `onError` on a flat grid); the grid and its other plugins keep working. Destroying the grid aborts `context.signal`, removes the event subscriptions and runs `destroy(context)`.

The context is frozen and the same object for every hook and handler of a plugin on one grid:

| Field | Meaning |
| --- | --- |
| `api` | The grid's public API, as `createTreeGrid` or `createDataGrid` returns it (also `element.canopyx`). |
| `element` | The host element. |
| `view` | The view document the grid was created from. |
| `kind` | `"tree"` or `"grid"`. |
| `labels` | The texts the grid writes itself, with the view's and the host's translations. |
| `signal` | Aborts when the grid is destroyed. Put listeners, timers and requests on it. |
| `part(name)` | Loads a part of the runtime and resolves once it is installed, for code that needs one only sometimes. |

## Extension points

**Cell renderers.** `cellRenderers` maps a renderer name to a function with the host renderer contract. A column chooses one with its `renderer` field (`CanopyColumn.Renderer` in .NET, `renderer` in the view document, on trees and flat grids). A tree calls `renderer(node, element, context)` and expects `true` when it drew the cell, with `context` `{ column, level, expanded, index }`; a flat grid calls `renderer(row, element, context)` with `context` `{ column, index, signal, onDispose }`. A host's own `renderers` option for the column wins, and a name no plugin registers keeps the built-in painter, so a view can name a renderer a page provides only sometimes. Renderers draw the live view only: exports, print outlines and the static fallback keep the cell text.

**Toolbar items.** `toolbarItems` are buttons `{ label, run }` in the toolbar's left-hand group, after the Columns menu and before Views. `run` receives what the host actions of the more menu receive, plus the API: `{ nodes, signal, api }` on a tree (the selected nodes) and `{ query, signal, api }` on a flat grid. Errors are reported through the grid's `error` event. A tree builds its toolbar with the tree tools part, so its items appear once that part is installed.

**Menu entries.** `menuItems` join the more menu after the host's `actions`, with the same shape and run context. On the reporting runtime a menu entry can disclose content with `render(container, { close, signal })` instead of `run`, as host actions can.

**Export formats.** `exportFormats` takes the providers of [Export formats](data-protocol.md#export-formats). `CanopyX.use` registers them for the page (as `registerExportFormat` does, replacing a format with the same id); a plugin given to one grid offers its formats on that grid only, where they replace a registered format with the same id. The grid's `exportFormats` option and the view's `exportFormats` ids still choose and order what the Export menu shows.

**Events.** `events` maps an event name without the `canopyx:` prefix to a handler `(event, context)`: `select`, `query`, `load`, `toggle`, `filter`, `state`, `error`, `rowActivate`, `link` and the rest that [the protocol](data-protocol.md) lists. The handler receives the DOM event, so it can read `event.detail` and call `preventDefault()` on a cancelable event such as `rowActivate`.

**Aggregates.** `aggregates` maps an operation name (a lowercase letter and up to 31 letters and digits, not a built-in operation) to `{ label, compute(values, context) }` or to the compute function alone. A reporting aggregate whose `operation` is that name uses it for inline data: `compute` receives the raw nonmissing values of a group or of the whole result and `{ column, aggregate }`, and returns a finite number or null; `label` is the cell template with `{value}` (default `<name> {value}`). See [grouping.md](grouping.md#aggregates).

**Filter operators and sort comparators.** `filterOperators` maps names to `(rawValue, operands, {column, signal}) => boolean`; `sortComparators` maps names to `(leftSortValue, rightSortValue, {column, signal}) => finiteNumber`. Both run over the complete inline result through the lazy `grid-options` part. Built-in filter operators remain reserved. A column chooses a comparator with `sortComparator`; a predicate chooses a filter with `operator`. Custom names start with a lowercase letter and contain at most 32 ASCII letters or digits. Hooks are per-grid, including per-grid plugin overrides. Hosted queries keep server-owned filter and sorting execution. See [column options and footers](data-protocol.md#column-defaults-ordering-hooks-and-footer-rows).

**Detail renderers.** `detailRenderers` maps a name to `renderer(row, element, context)`, which draws a reporting grid's detail row into `element` when the definition names it (`reporting.detail.renderer`). `context` has `id`, `signal` (aborted when the detail is disposed), `onDispose(cleanup)`, `api` and `labels`. See [grouping.md](grouping.md#detail-rows).

**Editors.** `editors` maps an editor name to `{ create(context) }`. An editable flat-grid column chooses one by name (`"editor": { "type": "stars" }`, `CanopyCellEditor.Custom("stars")` in .NET); a host's `editing.editors` for the grid wins, and a plugin editor replaces a built-in one with the same name. A flow's `custom` field chooses one the same way (`"type": "custom", "editor": "stars"`), and the flow's own `editors` option wins over plugins. See [Custom editors](editing.md#custom-editors) for the contract.

**Column types.** `columnTypes` is a map a plugin can register today; CanopyX validates that it is an object and keeps it on the plugin. Later features read it.

**Drawer sections and record actions.** `drawerSections` maps a name to `renderer(record, element, context)`, which draws content (a chart, for example) into a record panel section whose `renderer` names it; `context` has `section`, `view`, `api`, `labels`, `signal`, `payload`, `values` (every field's value by id), `print`, `width` and `onDispose(cleanup)`. `recordActions` are entries `{ label, run }` of the record panel's actions menu, after the built-in ones and the host's; `run` receives `{ record, view, api, payload, signal }`. See [record-panel.md](record-panel.md).

## Example: a third-party cell renderer

The `plugins.html` and `plugins-tree.html` examples register this plugin before their views mount. The view names the renderer in its column; nothing else in the page changes.

```csharp
grid.Columns.Add(new CanopyColumn("load", "Load") { Kind = CanopyColumnKind.Number, Renderer = "load-meter" });
```

```js
function meter(record, element, context) {
  // A flat grid passes the column id, a tree the column; both records carry cells by column id.
  const id = typeof context.column === "string" ? context.column : context.column.id;
  const cell = record.cells[id];
  const value = Math.max(0, Math.min(100, Number(cell !== null && typeof cell === "object" ? cell.value : cell) || 0));
  const wrap = document.createElement("span"), track = document.createElement("span"),
    fill = document.createElement("span"), text = document.createElement("span");
  wrap.className = "load-meter"; track.className = "load-meter-track"; fill.className = "load-meter-fill";
  fill.style.width = value + "%"; text.textContent = value + "%"; track.setAttribute("aria-hidden", "true");
  track.appendChild(fill); wrap.append(track, text); element.appendChild(wrap);
  return true;
}

CanopyX.use({
  name: "load-meter",
  cellRenderers: { "load-meter": meter },
  // A flat grid sorts by a list of column sorts, a tree by one column.
  toolbarItems: [{ label: "Busiest first", run: ({ api }) => api.getSelection ? api.sort([{ column: "load", direction: "desc" }]) : api.sort("load", "desc") }],
  menuItems: [{ label: "Clear selection", run: ({ api }) => api.clearSelection() }],
  events: { select(event, { api }) { /* update a status line */ } }
});
```

Write text with `textContent`, never `innerHTML`, and theme with the runtime's custom properties (`--hfx-color-text`, `--hfx-color-accent`, `--hfx-color-border`) so the renderer follows the light and dark palettes.

In TypeScript the types are `CanopyPlugin`, `CanopyPluginContext`, `CanopyCellRenderer`, `CanopyPluginItem` and `CanopyPluginItemContext` from `@evotecit/canopyx`; `use` and `registerPart` are named exports of the modules and members of `window.CanopyX`.

## Parts

A part is runtime code that loads when a view needs it. The runtime's build manifest names each part it knows with its version and content-hashed file names. When a view first needs a part, the loader:

1. uses the part's code if a script of the same version already registered it: a single-file page carries each part it needs as its own `<script>` and an inert `<style media="not all">` template (`data-canopyx-part="<name>" data-cx-version="…"`), whose script registers the part as it runs (only where the browser runs scripts: not in markup set through `innerHTML`), and a host may preload part scripts the same way. The stylesheet follows [Part stylesheets](#part-stylesheets);
2. otherwise asks the [host part loader](#host-part-loader) when one is configured. If it declines or no loader is set, the runtime loads `canopyx-<name>.<hash>.js` (and `.css`) beside a content-hashed runtime, or `canopyx-<name>.js` beside a plainly named one or the ES module;
3. installs the part only when its registered version is the runtime's, after the parts it requires; a failed load can be retried. A part's registration can name a check for a required part (`present`), which skips that part when the page already provides it: the Office writers skip the `officeimo` core when the page's OfficeIMO module cache holds every core module their adapter takes (`libraryModules` in `Build/parts.json`).

| Part | Loads when | Content |
| --- | --- | --- |
| `tree-view` | the first tree on a grid entry point | trees on `canopyx-grid.js` and `canopyx-reporting.js`; the tree entry points hold this code themselves |
| `tree-tools` | a tree mounts | the tree toolbar menus, column fitting, auto height, named views, pins, details and tree captures |
| `export` | an Export menu opens, an export method runs, or a grid copies | the Export menu body, CSV and clipboard text, record enumeration and format writers |
| `filter-editor` | a grid opens a column menu, filter editor, drawer or selected aggregate | grid menus, editors, record drawer, text dialogs |
| `history` | a grid with a status strip or sparkline column starts | the history presenters |
| `grid-options` | a grid declares footers, alternate sort keys or comparator hooks, or has query-hook plugins | footer rows, page and matching totals, and per-grid filter/sort hooks |
| `pager` | a paged grid whose view has pager settings starts, or `CanopyX.enhance`/`CanopyX.grid` runs | numbered pages, page-size choices and the result sentence ([paging.md](paging.md)) |
| `enhance` | `CanopyX.enhance` or `CanopyX.grid` runs | reading tables, records and URL sources into a grid, state saving and the controller ([enhance.md](enhance.md)); it loads the pager part itself |
| `data` | a grid with compact row data (`rowData`) runs its first query | decoding row data chunks, gzip inflation and the first windows before the last chunk ([large-data.md](large-data.md)) |
| `column-groups` | a grid that declares `columnGroups` starts, or calls a column group method | multi-level headers, group pins, moves and resizing, the nested Columns menu ([column-groups.md](column-groups.md)) |
| `cell-range` | a grid with `rangeSelection` starts, or calls a cell range method | cell ranges by mouse, keyboard and touch, copy, paste, the fill handle and the cell menu ([cell-ranges.md](cell-ranges.md)) |
| `links` | a tree with `deepLink` is created | deep links in the default scheme or the host's own |
| `search` | a sidecar source answers its first query | the bundle's search index reader |
| `forms` | a part that needs it loads: editing or a flow | the typed editors, number and date parsing, the lookup combobox and the field checks every form shares ([editing.md](editing.md), [flow.md](flow.md)) |
| `flow` | `CanopyX.createFlow` runs, or a flow fragment mounts | steps, the flow's own field types, conditions, validation, the review page and the proposal ([flow.md](flow.md)); it requires forms |
| `editing` | a grid with an editable column starts, or an editing method runs | validation, the change set, row and batch commit, undo and redo, the phone edit form ([editing.md](editing.md)); it requires the filter editor and forms |
| `formatting` | a grid with `formatRules` or `formatting` starts, or a formatting API method runs | rule evaluation, painting, the legend, saved-view rules and export record formats ([conditional formatting](conditional-formatting.md)) |
| `format-editor` | the rule editor opens | the rule editor, on the filter editor part's condition rows |
| `link` | a host calls a link method (`setExternalFilter`, `setHighlight`, …) or creates a view with `linkEvents` | external filter chips, highlights and `canopyx:linkchange` ([Linked views](linked-views.md)) |
| `detail-rows` | a reporting grid with detail rows or grouping requests its first page | the row projection shared by headings and detail rows; detail rows, their keys, export and print |
| `grouping` | a reporting grid with grouping or aggregates requests its first page (requires `detail-rows`) | summaries, nested headings, aggregates, the group-by bar, group outlines in exports |
| `highlight` | a tree or grid with `searchHighlight` starts, or its highlight API is first called | search-hit marks, the match count and navigator, the Highlight matches switch ([search highlighting](search-highlight.md)) |
| `layouts` | a tree or grid with `layout` starts, or `setLayout` is first called | the Layout menu, the card layout and tree densities ([layout modes](layout-modes.md)) |
| `live` | a grid whose view or options declare `live` starts, or a live method (`applyTransaction`, `updateRows`, `refreshRows`, `poll`, …) is first called | transactions, the stable order and its prompt, flashing cells, the batched update rate, polling and the revision-aware refresh of hosted grids ([live data](live-data.md)) |
| `facets` | a grid whose view or options declare `facets` starts | the facet panel: value lists and range histograms, the frame beside or above the grid, the phone sheet and its saved open state ([facet panel](facets.md)) |
| `calendar` | a grid whose view declares `calendar` starts (before its first query), or a calendar method runs | month, week, day, N-day, agenda and year views, time zones, recurrence, range loading, the keyboard models, editing by drag and keys, linked selections, iCalendar export and print ([calendar](calendar.md)) |
| `timeline` | a calendar with `resources` starts (requires `calendar`) | the resource timeline beside its resource tree, zoom levels, capacity, aggregates, resource columns in day and week views and its print copy ([resource timeline](resource-timeline.md)) |
| `record-panel` | a grid or tree whose view has a record panel opens a drawer (with record deep links, when it is created), a grid with a structured summary column requests its first page, or a drawer shows structured values | the record panel: record fields, sections and tabs, structured values, collections, related records and the back stack, timelines and changes, record deep links, record actions and details loaded on demand |
| `tree-details` | a tree whose view has `details` starts (requires `record-panel`) | the details pane beside the tree, its divider and toolbar button, the phone sheet with Back, and its saved state ([details beside a tree](tree-details.md)) |

A part script registers itself whether it runs before or after the runtime: it pushes `[name, definition]` onto `window.CanopyXParts`, which the runtime drains and then turns into a direct call of `CanopyX.registerPart(name, definition)`. The definition is `{ version, requires?, install(context) }`; `install` receives the runtime's internals that the part declared, so parts are built with the runtime, not separately.

### Host part loader

Call `CanopyX.setPartLoader(async request => …)` before the first view or UI component needs a host-supplied part. It is also a named export of the ES modules. The loader is shared by the page, including when a larger entry point from the same build takes over and when the host mounts a fragment later. Call `setPartLoader(null)` to restore companion-file loading for future requests.

The request contains `name`, `version`, `scriptFileName` and `styleFileName` (null for a part without CSS). The names are the build's plain file names. Several views requesting a part at once share one delivery. Required parts go through the same loader. Resolve to `true` after the part's matching script has run and any host stylesheet is ready. For styles, either apply your own sheet or make a versioned style template available for the runtime to clone. A script the loader runs counts as host code even if it carries a part marker. Resolve to `false` to decline the part. The runtime uses any matching registration that arrived while the loader was pending and otherwise tries its companion files.

A thrown error, rejected promise or script from another build reaches the usual part error and can be retried. If the script registered matching code before the loader rejected, the same loader can finish delivery on retry even when the browser caches the script's module. The runtime asks the loader again and waits for `true` before using that registration. If a generated fragment independently registered the part during the failed attempt, its code and stylesheet remain available on retry.

.NET hosts read the exact script, stylesheet, version, dependencies and CSP hash sources from `CanopyHtmlAssets.GetPart(name)`. Use `ScriptSha256` and `StyleSha256` in the relevant CSP directives when inserting those exact texts. Quote each value in the policy, for example `'sha256-…'`. With inline output, add the names the host will provide to `CanopyHtmlOptions.HostLoadedParts` and set `HasPartLoader = true` to declare that the page installs a loader. The writer omits those scripts and styles and embeds other parts as usual. For a standalone page, the host can configure the loader in `HeadHtml` after the inline entry point. A single offline file with no loader, or a loader that declines an omitted part, can only use that part if its companion files are available and the browser permits their use.

A host assembling its own page can also carry the entry point. Write the view with `ToHtmlFragment` and include the stylesheet and the script of the matching runtime from `CanopyHtmlAssets`. If that script runs after the document has loaded, mark the fragments for manual mount with `AutoMount = false`. Mountable UI markup also needs to stay outside the document until the loader is configured. Once the script has executed, configure the loader, insert any deferred UI markup and call `CanopyX.mount(container)`. The host owns the bootstrap that waits for the entry point and can use the same CSP and Trusted Types policy as for its parts.

### Part stylesheets

A single-file page carries a part's stylesheet as a template, `<style data-canopyx-part="<name>" data-cx-version="…" media="not all" data-canopyx-template>`, which never applies by itself; only elements marked `data-canopyx-template` are cloned. Each part has one stylesheet, the runtime's, chosen on the part's first load: it marks it `data-canopyx-owned` and keeps it in `document.head`, a clone of a template the policy allowed (with its nonce, without the media) or the part's file, linked. A host that moves the part markup a fragment carries into one block of its page, the template and its script together, keeps it a page part. Every later load of the part, by any view, checks that the stylesheet is still in the document, and so do the loads of the parts it requires. A part script records the element it ran from when it registers, also when it queues itself before the runtime, so where the code came from is known even after its fragment is gone. `tests/browser/specs/part-copies.spec.mjs` has a row for each transition and checks that exactly one stylesheet of the part, and of a part it requires, applies.

| Transition | Result |
| --- | --- |
| A part registers and a view loads it | The runtime clones a template the policy allowed, or links the file when the registered code came from the part file or from a part script the page carries. Code from the part file waits for its stylesheet on every load. |
| A fragment is inserted, removed (by element or node by node), replaced through `innerHTML` or re-inserted | Nothing applies twice: its templates are inert, and the runtime's stylesheet is its own. |
| Fragments carry repeated copies, or copies from another build | Inert. Only a template of this build's version is cloned; a registration of this build's version stays, another build's copy replaces only one that is not. |
| A host preloads a part's script (a classic script, also one with a `src` that carries the part's marker, or a module beside the module runtime) | The host provides the stylesheet and the runtime leaves it alone; without a template the runtime adds none. The part installs without waiting for a stylesheet. |
| An entry point registers a part itself | It takes a template when the page has one; otherwise the entry point's styles cover it. |
| A policy refused a template (hash or nonce) | It has no sheet and is never cloned; another template, or the file, is used. |
| The file fails to load | Every view waiting for it fails; the next load tries a template again, then the file. |
| A link is removed while it loads | The next load replaces it, and the views waiting for it take the replacement. |
| The runtime's stylesheet leaves the document (removed, or the head rewritten) | The next load replaces it, from a template, the runtime's last applied copy (so a single file whose fragment is gone keeps its rules) or the file, and removes the runtime's other copies. |
| A view is destroyed | Nothing changes: the stylesheet stays for the page's other and later views. |

The contract covers what hosts do with fragments: inserting, removing, replacing and re-inserting fragments, two builds on one page, host preloads and teardown. These are outside it:

- **Host stylesheets.** The runtime never adopts, watches or removes a host's stylesheet, also one marked `data-canopyx-part`. A page that carries a part's template, or loads code from the part's file, gets the runtime's stylesheet beside the host's, and a host's rules override it through the cascade. A host that wants to provide a part's stylesheet alone preloads the part's script and carries no template.
- **The runtime's own stylesheets.** Disabling the elements it marks `data-canopyx-owned`, changing their media, or editing their rules through the CSSOM leaves the part as the host left it; only an element that leaves the document is replaced.
- **Imports in inline font stylesheets when printing.** The print copy waits for linked font stylesheets and the faces declared in the inline stylesheet itself. It can print before an inline `<style data-font-source>` finishes its imports. A hash-only page with no authorised inline style free of imports can still wait for imports in Firefox. Link a stylesheet when its imported faces must be ready before print.

### Serving parts

C# hosts that write whole pages or parse fragments into them need nothing new. A host that inserts inline fragments later through `innerHTML` does: the browser never runs a script set that way, so those fragments' embedded parts stay inert. Write such fragments with `AssetMode = CanopyAssetMode.External` and serve the matching part files beside the runtime, or insert them with `Range.createContextualFragment`. `CanopyHtmlAssets.WriteTo` writes every part an entry point knows beside it, `SaveBundle` does the same, and fragments written with inline assets carry the `<style>` and `<script>` elements of the parts their view needs, once per `CanopyHtmlDocument`. Parts are handled generically:

- `CanopyHtmlAssets.Parts`, `GetPart(name)` and `GetParts(runtime)` list them as `CanopyHtmlPart` objects with `Script`, `Style`, `Version`, the plain and content-hashed file names and `Markup`.
- `CanopyHtmlAssets.GetRequiredParts(view)` names the parts a tree or flat grid loads, for a host that assembles single-file pages itself; `CanopyHtmlDocument.EmbedOnce(part)` returns a part's markup the first time a document asks for it.

JavaScript hosts serve the `canopyx-*.js` and `canopyx-*.css` part files of the package beside the runtime or module they load, or include the markup of the parts they need once in the page.

### Adding a part

A part is a listing in `Build/parts.json`; the assembly, the runtimes' manifests, the .NET writers and embedding pick it up from there:

```json
{
  "name": "inline-charts",
  "label": "inline charts",
  "runtimes": ["grid"],
  "views": ["grid"],
  "key": "DataGrid.prototype",
  "context": ["DataGrid", "h", "setText", "gridButton"],
  "requires": ["filter-editor"],
  "scripts": ["CanopyX.Html/Assets/canopyx.inline-charts.source"],
  "styles": ["CanopyX.Html/Assets/canopyx.inline-charts.source/inline-charts.css"]
}
```

| Field | Meaning |
| --- | --- |
| `name`, `label` | The part's name (file `canopyx-<name>.js`, page marker `data-canopyx-part="<name>"`) and the words its errors use. |
| `runtimes` | `tree` (the two tree entry points) and/or `grid` (the two grid entry points): which manifests name the part and beside which entry points `WriteTo` writes it. |
| `views` | Which views' single-file fragments carry its payload. `sources` (tree source kinds), `presenters` (grid presenter kinds), `deepLink` and `features` narrow that further. |
| `key`, `context` | The object that marks the part as installed for one runtime context, and the names `install` destructures from the context the runtime hands it. |
| `start`, `end` | Optional statements before and after the part's scripts inside `install`. |
| `features` | Optional: the view features that make a view's single-file fragments carry the part; a view that uses any of them does. Grids: `pager` (a paged view with pager settings), `editable` (an editable column), `formatting` (rules or formatting options), `formatEditor` (the rule editor option), `columnGroups`, `rangeSelection`, `grouping` (fixed or runtime grouping, or aggregates), `detail` (detail rows), `searchHighlight`, `layout` and `record` (a record panel, a structured presenter or structured cells). Trees: `searchHighlight`, `layout`, `record` and `details`. `rowData` marks the part the HTML writer adds when it writes compact row data. A part without `features` serves every view its other fields allow; the assembly refuses the retired single-purpose flags. |
| `requires` | Parts that load and install first. The assembly refuses a name that is not a part of every entry point and view this part has, and requires that form a cycle. |
| `scripts`, `shared` | Source files or folders in order. Entry points leave out every script a part lists, unless the part also lists it under `shared` (the tree tools share the toolbar panels with the grid entry points). |
| `styles`, `styleScope` | Stylesheets in order, and an optional selector rename for this copy. |

Then, in the runtime, define the part for its view kind with the same context and load it where the view needs it:

```js
const CHARTS = definePart(DataGrid, "inline-charts", "inline charts", () => ({ DataGrid, h, setText, gridButton }));
DataGrid.prototype.chartRange = function (...args) { return loadPart(CHARTS).then(() => this.chartRange(...args)); };
```

`Build/Sync-Assets.ps1` assembles the part, writes its registration and version, adds it to the manifests, and writes `canopyx-parts.json`, which `CanopyHtmlAssets.Parts` reads. Add the files to the npm package's `exports` beside the other parts, keep the part under a gzip guard test like the others, and test the loading paths (payload, plain file, hashed file, module) as the existing parts do.
