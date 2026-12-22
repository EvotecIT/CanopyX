using System;
using System.Collections.Generic;
using System.Linq;

namespace CanopyX.Html;

/// <summary>
/// A part of the browser runtime that loads when a view needs it: its script, optional stylesheet, version, file names and
/// markup for a single-file page. The parts come from <c>Build/parts.json</c>; <see cref="CanopyHtmlAssets.Parts"/> lists them.
/// </summary>
/// <remarks>
/// <para>
/// An entry point knows the parts of its build by name and version. A part installs only when its version is that build's:
/// from its markup in the page (<see cref="Markup"/>), or from the file beside the runtime, under the naming of the
/// runtime file (<see cref="GetScriptFileName"/>). <see cref="CanopyHtmlAssets.WriteTo(string, CanopyAssetNaming, CanopyRuntime)"/>
/// writes every part an entry point knows, and fragments written with inline assets carry the markup of the parts their view
/// needs (<see cref="CanopyHtmlAssets.GetRequiredParts(CanopyTreeView)"/>), once per <see cref="CanopyHtmlDocument"/>.
/// </para>
/// <para>
/// A host that writes its own pages handles every part the same way, so a new part needs no host code: it serves the files
/// of <see cref="CanopyHtmlAssets.GetParts(CanopyRuntime)"/> beside the runtime, or embeds the markup of the parts a view needs.
/// </para>
/// </remarks>
public sealed class CanopyHtmlPart {
    private readonly Lazy<string> _script;
    private readonly Lazy<string?> _style;
    private readonly Lazy<string> _scriptSha256;
    private readonly Lazy<string?> _styleSha256;
    private readonly string[] _views;
    private readonly string[] _sources;
    private readonly string[] _presenters;
    private readonly string[] _features;
    private readonly bool _deepLink;

    // The row count above which the browser searches and sorts a grid's own rows in slices (GRID_SLICED_ROWS in 11-grid-inline.js).
    internal const int LargeRows = 20000;

    // The view features a part can name in Build/parts.json (features); Uses maps each to the view settings that turn it on.
    private static readonly HashSet<string> KnownFeatures = new HashSet<string>(StringComparer.Ordinal) {
        "gridOptions", "pager", "presets", "editable", "rowData", "nodeData", "formatting", "formatEditor", "columnGroups", "rangeSelection", "grouping", "detail", "presenters", "officeExport", "pdfFonts",
        "searchHighlight", "layout", "record", "details", "live", "facets", "facetResponse", "calendar", "calendarResources", "calendarRecurrence", "calendarEditing", "calendarIcs", "calendarScreens",
        "flowHost", "flowChecks", "flowHostOptions", "flowPick", "flowRecords", "flowSignature", "flowFile", "flowDrafts", "flowPreview", "flowCommand", "flowTasks", "flowDialog", "flowLinks", "flowEndpoint", "flowConsent", "flowFacts", "contextActions", "columnMenus", "board", "plan", "path", "stack", "timeSlider", "compare", "viewIntents", "buckets", "aggregateValues", "pivot", "calculations", "charts", "rowActions", "richCells", "cellFormats", "urlRows", "datasets", "largeRows"
    };

    internal CanopyHtmlPart(IReadOnlyDictionary<string, object> entry) {
        Name = Text(entry, "name") ?? throw new InvalidOperationException("A CanopyX part has no name.");
        Label = Text(entry, "label") ?? Name;
        Version = Text(entry, "version") ?? throw new InvalidOperationException("The CanopyX part '" + Name + "' has no version.");
        ScriptFileName = Text(entry, "script") ?? throw new InvalidOperationException("The CanopyX part '" + Name + "' has no script.");
        StyleFileName = Text(entry, "style");
        var styleFile = StyleFileName;
        _scriptSha256 = new Lazy<string>(() => CanopyHtmlAssets.CspHash(Script));
        _styleSha256 = new Lazy<string?>(() => Style is string css ? CanopyHtmlAssets.CspHash(css) : null);
        _script = new Lazy<string>(() => Embeddable(CanopyHtmlResources.Read(ScriptFileName), ScriptFileName, "</script", "<!--"));
        _style = new Lazy<string?>(() => styleFile == null ? null : Embeddable(CanopyHtmlResources.Read(styleFile), styleFile, "</style"));
        Runtimes = List(entry, "runtimes").SelectMany(RuntimesOf).Distinct().ToList().AsReadOnly();
        Requires = List(entry, "requires").ToList().AsReadOnly();
        UiComponents = List(entry, "components").ToList().AsReadOnly();
        LibrarySha256 = Text(entry, "librarySha256");
        _views = List(entry, "views").ToArray();
        _sources = List(entry, "sources").ToArray();
        _presenters = List(entry, "presenters").ToArray();
        _features = List(entry, "features").ToArray();
        _deepLink = entry.TryGetValue("deepLink", out var deepLink) && deepLink is bool flag && flag;
        foreach (var feature in _features) {
            if (!KnownFeatures.Contains(feature)) throw new InvalidOperationException("The CanopyX part '" + Name + "' names the unknown view feature '" + feature + "'.");
        }
    }

    /// <summary>Gets the part's name, for example <c>tree-tools</c> or <c>export</c>.</summary>
    public string Name { get; }

    /// <summary>Gets the part's English description, as the runtime names it in errors.</summary>
    public string Label { get; }

    /// <summary>Gets the part's version: 16 lowercase hex digits shared with the entry points of its build.</summary>
    public string Version { get; }

    /// <summary>Gets the part's script, which registers it with <c>CanopyX.registerPart</c> when it runs.</summary>
    public string Script => _script.Value;

    /// <summary>Gets the part's stylesheet, or null for a part without one.</summary>
    public string? Style => _style.Value;

    /// <summary>Gets the CSP hash source of <see cref="Script"/>, as <c>sha256-</c> followed by Base64.</summary>
    public string ScriptSha256 => _scriptSha256.Value;

    /// <summary>Gets the CSP hash source of <see cref="Style"/>, or null for a part without a stylesheet.</summary>
    public string? StyleSha256 => _styleSha256.Value;

    internal IReadOnlyList<string> UiComponents { get; }

    /// <summary>Gets the plain file name of the script, <c>canopyx-&lt;name&gt;.js</c>.</summary>
    public string ScriptFileName { get; }

    /// <summary>Gets the plain file name of the stylesheet, <c>canopyx-&lt;name&gt;.css</c>, or null for a part without one.</summary>
    public string? StyleFileName { get; }

    /// <summary>Gets the script file name with its content hash, <c>canopyx-&lt;name&gt;.&lt;hash&gt;.js</c>.</summary>
    public string HashedScriptFileName => "canopyx-" + Name + "." + CanopyHtmlAssets.Hash(Script) + ".js";

    /// <summary>Gets the stylesheet file name with its content hash, or null for a part without a stylesheet.</summary>
    public string? HashedStyleFileName => Style == null ? null : "canopyx-" + Name + "." + CanopyHtmlAssets.Hash(Style) + ".css";

    /// <summary>Gets the entry points that know this part and ship it beside them.</summary>
    public IReadOnlyList<CanopyRuntime> Runtimes { get; }

    /// <summary>Gets the names of the parts this part loads, and installs, before itself.</summary>
    public IReadOnlyList<string> Requires { get; }

    /// <summary>
    /// Gets the SHA-256, as 64 lowercase hex digits, of the unmodified third-party script this part carries, or null for a part
    /// that carries none. The <c>officeimo</c> part carries OfficeIMO's <c>officeimo.min.js</c>, which other engines (for example
    /// chart exports) ship too. A page that already loads that exact file tells its document with
    /// <see cref="CanopyHtmlDocument.ProvideLibrary(CanopyHtmlPart)"/>, and the runtime uses the page's copy instead of this part.
    /// </summary>
    public string? LibrarySha256 { get; }

    /// <summary>
    /// Gets the part's markup for a single-file page: its stylesheet as a <c>&lt;style media="not all" data-canopyx-template&gt;</c> template and its
    /// script as a <c>&lt;script&gt;</c> element, both marked <c>data-canopyx-part</c> and <c>data-cx-version</c>. The script only
    /// registers the part, before or after the runtime, and the part installs when a view first needs it. The template never
    /// applies by itself, so copies of it in the page change nothing; the runtime applies one copy of it per part.
    /// </summary>
    public string Markup => GetMarkup(null);

    /// <summary>
    /// Returns the part's markup (<see cref="Markup"/>) marked with a Content Security Policy nonce, so a strict policy
    /// (<c>script-src 'nonce-…'; style-src 'nonce-…'</c>) runs the script and applies the stylesheet. Without a nonce, a policy
    /// allows them by their hashes or not at all; serve the part files beside the runtime
    /// (<see cref="CanopyAssetMode.External"/>) to need neither. The runtime never turns page text into script or style.
    /// </summary>
    /// <param name="nonce">The response's nonce, or null for none (the same as <see cref="Markup"/>).</param>
    /// <returns>The part's markup.</returns>
    /// <exception cref="ArgumentException"><paramref name="nonce"/> is not a valid nonce.</exception>
    public string GetMarkup(string? nonce) {
        var attributes = " data-canopyx-part=\"" + Name + "\" data-cx-version=\"" + Version + "\"" + CanopyContentSecurity.Attribute(nonce);
        // The stylesheet is a template that never applies by itself (media="not all"): the runtime applies one copy per part.
        return (Style == null ? string.Empty : "<style" + attributes + " media=\"not all\" data-canopyx-template>" + Style + "</style>") + "<script" + attributes + ">" + Script + "</script>";
    }

    // The markup writes the text raw inside its element, so a sequence that ends the element early, or that changes how a
    // script element is parsed, would spill the rest into the page.
    private static string Embeddable(string text, string file, params string[] refused) {
        foreach (var sequence in refused) {
            if (text.IndexOf(sequence, StringComparison.OrdinalIgnoreCase) >= 0) throw new InvalidOperationException("The CanopyX part file '" + file + "' contains '" + sequence + "', which cannot be written inside its element.");
        }

        return text;
    }

    /// <summary>Returns the script file name under a naming.</summary>
    /// <param name="naming">Content-hashed or plain; the naming of the runtime file that loads the part.</param>
    /// <returns><see cref="HashedScriptFileName"/> or <see cref="ScriptFileName"/>.</returns>
    public string GetScriptFileName(CanopyAssetNaming naming) => naming == CanopyAssetNaming.Plain ? ScriptFileName : HashedScriptFileName;

    /// <summary>Returns the stylesheet file name under a naming, or null for a part without a stylesheet.</summary>
    /// <param name="naming">Content-hashed or plain; the naming of the runtime file that loads the part.</param>
    /// <returns><see cref="HashedStyleFileName"/>, <see cref="StyleFileName"/>, or null.</returns>
    public string? GetStyleFileName(CanopyAssetNaming naming) => naming == CanopyAssetNaming.Plain ? StyleFileName : HashedStyleFileName;

    /// <summary>Returns whether an entry point knows this part and ships it beside it.</summary>
    /// <param name="runtime">The entry point.</param>
    /// <returns>True when <see cref="Runtimes"/> contains the entry point.</returns>
    public bool IsShippedWith(CanopyRuntime runtime) => Runtimes.Contains(runtime);

    /// <summary>Whether this part serves a view feature (<c>features</c> in <c>Build/parts.json</c>), for example <c>rowData</c>.</summary>
    internal bool Serves(string feature) => Array.IndexOf(_features, feature) >= 0;

    /// <summary>Whether a tree loads this part: a part for trees, limited to the source kinds, deep links and view features it names.</summary>
    internal bool IsNeededBy(CanopyTreeView view) => Array.IndexOf(_views, "tree") >= 0 && _presenters.Length == 0 &&
        (_sources.Length == 0 || Array.IndexOf(_sources, WireName(view.Source.Kind.ToString())) >= 0) && (!_deepLink || view.DeepLink) &&
        (_features.Length == 0 || _features.Any(feature => Uses(view, feature)));

    /// <summary>Whether a flat grid loads this part: a part for grids, limited to the presenters and view features it names.</summary>
    internal bool IsNeededBy(CanopyDataGridView view) => Array.IndexOf(_views, "grid") >= 0 && _sources.Length == 0 && !_deepLink &&
        // Record fields present their values in the record panel with the same presenters as columns.
        (_presenters.Length == 0 || view.Columns.Concat(view.Record?.Fields ?? Enumerable.Empty<CanopyColumn>()).Any(column => column?.Presenter != null && Array.IndexOf(_presenters, WireName(column.Presenter.Kind.ToString())) >= 0)) &&
        (_features.Length == 0 || _features.Any(feature => Uses(view, feature)));

    /// <summary>Whether a flow loads this part: a part for flows (<c>"views": ["flow"]</c>), such as the flow and forms parts, limited
    /// to the host-connected features it names (a feature part loads only for a flow that uses its feature).</summary>
    internal bool IsNeededBy(CanopyFlow flow) => flow != null && Array.IndexOf(_views, "flow") >= 0 && (_features.Length == 0 || _features.Any(feature => Uses(flow, feature)));

    /// <summary>Whether a flow uses a host-connected feature, as the browser's flowFeatures (50-flow-shell.js) decides from the document.</summary>
    private static bool Uses(CanopyFlow flow, string feature) {
        var steps = flow.Steps.Where(step => step != null).ToList();
        var fields = steps.SelectMany(step => step.Fields.Concat(step.Sections.Where(section => section != null).SelectMany(section => section.Fields))).Where(field => field != null);
        var review = steps.LastOrDefault(step => step.Kind == CanopyFlowStepKind.Review);
        return feature switch {
            "flowFacts" => steps.Any(step => step.Facts.Count > 0),
            "flowChecks" => steps.Any(step => step.Checks.Count > 0),
            "flowHostOptions" => fields.Any(field => field.OptionsSource != CanopyFlowOptionsSource.Document || field.DependsOnIds.Count > 0) || steps.Any(step => step.Sections.Any(section => section != null && section.IsFromHost)),
            "flowPick" => steps.Any(step => step.Picker != null),
            "flowRecords" => fields.Any(field => field.Kind == CanopyFlowFieldKind.Records),
            "flowSignature" => fields.Any(field => field.Kind == CanopyFlowFieldKind.Signature),
            "flowFile" => fields.Any(field => field.Kind == CanopyFlowFieldKind.File),
            "flowDrafts" => flow.Draft != CanopyFlowDraftStore.None || flow.Presets.Count > 0,
            "flowPreview" => review?.ShowsPreview == true || flow.Endpoint != null && (flow.Endpoint.Routes & CanopyFlowRoutes.Preview) != 0,
            "flowCommand" => flow.Command != null,
            "flowTasks" => flow.Mode == CanopyFlowMode.Tasks,
            "flowDialog" => flow.Container != CanopyFlowContainer.Inline,
            "flowLinks" => flow.DeepLinks,
            "flowEndpoint" => flow.Endpoint != null,
            "flowConsent" => review != null && (review.Confirmation != null || review.Acknowledgement != null),
            // flowHost: the shared runtime of the host-connected parts, which the parts that need it require.
            _ => false
        };
    }

    /// <summary>Whether a matrix loads this part: a part for matrices (<c>"views": ["matrix"]</c>).</summary>
    internal bool IsNeededBy(CanopyMatrix matrix) => matrix != null && Array.IndexOf(_views, "matrix") >= 0 && (_features.Length == 0 || _features.Contains("timeSlider") && matrix.TimeSlider != null);

    internal bool IsNeededBy(CanopyPropagation view) => view != null && (IsNeededByChangeView || Array.IndexOf(_views, "propagation") >= 0 && (_features.Length == 0 || _features.Contains("timeSlider") && view.TimeSlider != null));

    /// <summary>Whether a change view (a diff, a change list or a propagation view) loads this part: the changes part.</summary>
    internal bool IsNeededByChangeView => Array.IndexOf(_views, "changes") >= 0;

    /// <summary>
    /// Whether a grid uses a view feature: pager settings, an editable column, formatting rules or the rule editor, column
    /// groups, cell ranges, grouping or aggregates, detail rows, search highlighting, layout modes, the record panel, live data, a facet panel, or a calendar and its resources. Compact
    /// row data (<c>rowData</c>) is a writer option, not a view setting: the HTML writer adds the parts that serve it.
    /// </summary>
    private static bool Uses(CanopyDataGridView view, string feature) {
        var reporting = view.Reporting;
        return feature switch {
            "gridOptions" => view.Selection == CanopySelectionMode.Multiple || view.Reporting?.SelectionControls == true || view.Footers.Count > 0 || view.PreSort.Count > 0 || view.ColumnDefaults.Count > 0 || view.Columns.Any(column => column.OrderData.Count > 0 || column.OrderSequence.Count > 0 || column.SortComparator != null) || view.Query?.Filters.Any(filter => filter.CustomOperator != null) == true || HasNamedFilter(view.Query?.FilterGroup) ||
                view.ViewPresets.Any(preset => preset.Filters.Concat(preset.Scope).Any(filter => filter.CustomOperator != null) || HasNamedFilter(preset.FilterGroup)) ||
                view.QuickFilters.Any(quick => quick.Filter.CustomOperator != null),
            "presenters" => view.Columns.Concat(view.Record?.Fields ?? Enumerable.Empty<CanopyColumn>()).Any(column => column.Presenter != null || column.Wrap),
            "columnMenus" => view.Toolbar.ColumnMenus,
            "compare" => view.Compare != null,
            "viewIntents" => view.ViewIntents,
            "rowActions" => view.RowActions.Actions.Count > 0,
            // Rows read from an address, a shared dataset or a host may hold markup the writer cannot see, so those grids carry it too.
            "richCells" => view.Source.Url != null || view.Source.Dataset != null || view.Source.Kind == CanopyGridSourceKind.Host || view.Rows.Any(row => row != null && row.Cells.Values.Any(cell => cell?.Html != null)),
            // Datetime columns support switching to a named zone after mount. Rows from a source, or rows a column declares may
            // link (CellLinks), can supply their own links.
            "cellFormats" => view.TimeZoneName != null || view.Columns.Any(column => column.Kind == CanopyColumnKind.DateTime || column.LinkTemplate != null || column.Truncation == CanopyTruncation.Middle || column.CellLinks || HasUnitFormat(column.Format)) ||
                view.Footers.Any(footer => footer.Aggregates.Any(aggregate => HasUnitFormat(aggregate.Format))) ||
                view.Reporting?.Aggregates.Any(aggregate => HasUnitFormat(aggregate.Format)) == true ||
                view.Source.Url != null || view.Source.Dataset != null || view.Source.Kind == CanopyGridSourceKind.Host || view.Rows.Any(row => row != null && row.Cells.Values.Any(cell => cell?.Href != null)),
            "urlRows" => view.Source.Url != null,
            // Rows read from an address may be as many as the page's own.
            "largeRows" => view.Rows.Count > LargeRows || view.Source.Url != null,
            "datasets" => view.Source.Dataset != null,
            "pager" => view.Presentation == CanopyGridPresentation.Paged && !view.Pager.IsDefault,
            "presets" => view.ViewPresets.Count > 0 || view.QuickFilters.Count > 0 || view.ExportFileName != null,
            "editable" => view.Columns.Any(column => column.Editable) || view.Calendar != null && (view.Calendar.Editing != null || view.Calendar.Create != null || view.Calendar.Drop),
            "formatting" => view.FormatRules.Count > 0 || view.Formatting != null,
            "formatEditor" => view.Formatting?.Editor == true,
            "columnGroups" => view.ColumnGroups.Count > 0,
            "rangeSelection" => view.RangeSelection != null,
            "officeExport" => view.ExportFormats.Contains("xlsx") || view.ExportFormats.Contains("pdf"),
            // PDF exports embed the default Archivo faces unless the view brings its own.
            "pdfFonts" => view.ExportFormats.Contains("pdf") && view.PdfFonts == null,
            "grouping" => reporting != null && (reporting.Grouping != null || reporting.GroupBy.Count != 0 || reporting.Groupable || reporting.Aggregates.Count != 0),
            "detail" => reporting?.Detail != null || reporting?.ResponsiveDetails == CanopyResponsiveDetails.Inline,
            "searchHighlight" => view.SearchHighlight != null,
            "layout" => view.Layout != null || view.StickyHeader,
            "record" => UsesRecordPanel(view),
            "facetResponse" => reporting?.FacetColumns.Count > 0,
            "live" => view.Live != null || view.Source.Dataset != null && view.Source.Kind == CanopyGridSourceKind.Inline,
            "facets" => view.FacetPanel != null,
            "aggregateValues" => reporting?.Aggregates.Count > 0,
            "pivot" => reporting?.Pivot != null || reporting?.Pivotable == true,
            "charts" => reporting?.Chartable == true,
            "calculations" => view.CalculatedColumnsEditable || view.Columns.Any(column => column.Calculation != null),
            "buckets" => reporting?.Groupable == true && view.Columns.Any(column => column.Kind == CanopyColumnKind.DateTime || column.Kind == CanopyColumnKind.Number) || reporting?.GroupBy.Any(level => level.Bucket != null) == true || view.Query?.GroupBy?.Any(level => level.Bucket != null) == true || view.FacetPanel?.Facets.Any(facet => facet.Bucket != null) == true || UsesBucketFilters(view.Query) ||
                view.ViewPresets.Any(preset => preset.Filters.Concat(preset.Scope).Any(filter => filter?.Bucket != null) || UsesBucketGroup(preset.FilterGroup, 1)) ||
                view.QuickFilters.Any(quick => quick.Filter.Bucket != null),
            "calendar" => view.Calendar != null,
            "path" => view.Path != null,
            "stack" => view.Stack != null,
            "board" => view.Board != null,
            "plan" => view.Plan != null,
            "calendarResources" => view.Calendar != null && (view.Calendar.Resources != null || view.Calendar.View == CanopyCalendarView.Timeline || view.Calendar.Views.Contains(CanopyCalendarView.Timeline)),
            "calendarRecurrence" => view.Calendar != null && (view.Calendar.Recurrence != null || view.Calendar.Ranges.Any(range => range.Recurrence != null) || view.Calendar.Sources.Any(source => source.Ics != null || source.Url != null)),
            "calendarEditing" => view.Calendar != null && (view.Calendar.Editing != null || view.Calendar.Create != null || view.Calendar.Drop),
            "calendarIcs" => view.Calendar != null && UsesCalendarIcs(view.Calendar),
            "calendarScreens" => view.Calendar != null && UsesCalendarScreens(view.Calendar),
            _ => false
        };
    }

    private static bool HasUnitFormat(CanopyGridNumberFormat? format) => format != null && format.Style != CanopyGridNumberStyle.Number;

    /// <summary>Whether a calendar uses the shared-screen part: faces, merging, fading, day notes, fitted days or Reset.</summary>
    private static bool UsesCalendarScreens(CanopyCalendar calendar) =>
        calendar.Merge != null || calendar.FadePast.HasValue || calendar.DayNotes.Count > 0 || calendar.Faces.Count > 0 || calendar.ListDays.HasValue ||
        calendar.DayWidth.HasValue || calendar.ListBelow.HasValue || calendar.Reset ||
        calendar.Sources.Any(source => source != null && (source.Avatar != null || source.Initials != null || source.Mark != null));

    /// <summary>
    /// Whether a calendar uses the iCalendar part: an iCalendar source, or the Export menu (which offers iCalendar) in its
    /// toolbar, so a page written as one file can still export.
    /// </summary>
    private static bool UsesCalendarIcs(CanopyCalendar calendar) =>
        calendar.Sources.Any(source => source.Ics != null) ||
        calendar.Toolbar && (calendar.ToolbarItems.Count == 0 || calendar.ToolbarItems.Contains(CanopyCalendarToolbarItem.Export));

    /// <summary>Whether a tree uses a view feature: search highlighting, layout modes, the record panel or the details pane.</summary>
    private static bool Uses(CanopyTreeView view, string feature) => feature switch {
        "contextActions" => view.ContextActions.Count > 0 || view.DragDrop || view.Columns.Any(column => column.Editable),
        "searchHighlight" => view.SearchHighlight != null,
        "layout" => view.Layout != null,
        "officeExport" => view.ExportFormats.Contains("xlsx") || view.ExportFormats.Contains("pdf"),
        "pdfFonts" => view.ExportFormats.Contains("pdf") && view.PdfFonts == null,
        "record" => UsesRecordPanel(view),
        "details" => view.Details != null,
        _ => false
    };

    /// <summary>Whether a grid uses the record panel part: a record panel, a structured summary column, or structured cells or record links.</summary>
    private static bool UsesRecordPanel(CanopyDataGridView view) {
        if (view.Record != null || view.Path != null || view.Stack != null || view.Source.Kind == CanopyGridSourceKind.Host) return true;
        foreach (var column in view.Columns) if (column?.Presenter?.Kind == CanopyGridPresenterKind.Structured) return true;
        foreach (var row in view.Rows) if (row != null && (row.HasFields || Structured(row.Cells.Values))) return true;
        return false;
    }

    /// <summary>Whether a tree uses the record panel part: a record panel, or nodes with record fields, structured cells or record links.</summary>
    private static bool UsesRecordPanel(CanopyTreeView view) {
        if (view.Record != null || view.Source.Kind != CanopySourceKind.Inline) return true;
        var pending = new Stack<CanopyNode>(view.Roots);
        while (pending.Count > 0) {
            var node = pending.Pop();
            if (node == null) continue;
            if (node.HasFields || node.HasCells && Structured(node.Cells.Values)) return true;
            if (node.HasInlineChildren) foreach (var child in node.Children) pending.Push(child);
        }
        return false;
    }

    private static bool HasNamedFilter(CanopyGridFilterGroup? group) => group != null &&
        (group.Filters.Any(filter => filter.CustomOperator != null) || group.Groups.Any(HasNamedFilter));

    private static bool UsesBucketFilters(CanopyGridQuery? query) => query != null &&
        (query.Filters.Any(filter => filter?.Bucket != null) || UsesBucketGroup(query.FilterGroup, 1) ||
         query.TupleFilters.Any(tuple => tuple != null && tuple.Columns.Any(column => column.Bucket != null)));

    private static bool UsesBucketGroup(CanopyGridFilterGroup? group, int depth) => group != null && depth <= 8 &&
        (group.Filters.Any(filter => filter?.Bucket != null) || group.Groups.Any(child => UsesBucketGroup(child, depth + 1)));

    private static bool Structured(IEnumerable<CanopyCell> cells) => cells.Any(cell => cell != null && (cell.IsStructured || cell.Ref != null));

    /// <summary>The wire name of an enum member: its name with a lowercase first letter (<c>StatusStrip</c> is <c>statusStrip</c>).</summary>
    private static string WireName(string name) => name.Length == 0 ? name : char.ToLowerInvariant(name[0]) + name.Substring(1);

    private static IEnumerable<CanopyRuntime> RuntimesOf(string kind) => kind switch {
        "tree" => new[] { CanopyRuntime.TreeGrid, CanopyRuntime.InteractiveTreeGrid },
        "grid" => new[] { CanopyRuntime.DataGrid, CanopyRuntime.ReportingGrid },
        "flow" => new[] { CanopyRuntime.Flow },
        "ui" => new[] { CanopyRuntime.Ui },
        _ => throw new InvalidOperationException("Unknown CanopyX part runtime '" + kind + "'.")
    };

    private static string? Text(IReadOnlyDictionary<string, object> entry, string name) => entry.TryGetValue(name, out var value) ? value as string : null;

    private static IEnumerable<string> List(IReadOnlyDictionary<string, object> entry, string name) =>
        entry.TryGetValue(name, out var value) && value is List<object> list ? list.OfType<string>() : Enumerable.Empty<string>();
}
