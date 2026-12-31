using System;
using CanopyX.Json;

namespace CanopyX;

/// <summary>
/// A typed column shared by tree and flat-grid views. The first column of a tree view shows the node label,
/// indent, and expander; flat-grid columns all display cell values.
/// </summary>
public sealed partial class CanopyColumn {
    /// <summary>The narrowest width a column can have, in CSS pixels.</summary>
    public const int MinWidth = 40;

    private CanopyColumnSizing _sizing = CanopyColumnSizing.Content();

    /// <summary>Creates a column.</summary>
    /// <param name="id">The id that node cells use as their key.</param>
    /// <param name="header">The header text.</param>
    /// <exception cref="ArgumentException"><paramref name="id"/> or <paramref name="header"/> is null or empty, or the header is whitespace.</exception>
    public CanopyColumn(string id, string header) {
        CanopyIdentifiers.Require(id, nameof(id));

        if (string.IsNullOrWhiteSpace(header)) {
            throw new ArgumentException("A column header is required.", nameof(header));
        }

        Id = id;
        Header = header;
    }

    /// <summary>Gets the id that node cells use as their key.</summary>
    public string Id { get; }

    /// <summary>Gets the header text. The documents write it as <c>title</c>.</summary>
    public string Header { get; }

    /// <summary>Gets or sets the full header explanation shown as a tooltip and accessibility description. Null uses the header text.</summary>
    public string? HeaderDescription { get; set; }

    /// <summary>Gets or sets the column's immutable sizing intent. The default fits content in flat grids and trees; trees write 160 pixels, within the bounds, as the width a tree uses until its columns are measured.</summary>
    public CanopyColumnSizing Sizing {
        get => _sizing;
        set => _sizing = value ?? throw new ArgumentNullException(nameof(value));
    }

    internal int InitialWidth => Sizing.Width ?? Math.Max(Sizing.Minimum, Math.Min(Sizing.Maximum, 160));

    /// <summary>Gets or sets the deterministic text order for a sortable text grid column. Requires reporting capabilities.</summary>
    public CanopyGridOrdering? Ordering { get; set; }

    /// <summary>Gets or sets how values are formatted, aligned, and sorted.</summary>
    public CanopyColumnKind Kind { get; set; }

    /// <summary>Gets or sets whether the column can sort cell values; tree views sort siblings.</summary>
    public bool Sortable { get => _sortable ?? Defaults?.Sortable ?? false; set => _sortable = value; }

    /// <summary>Gets or sets whether a flat-grid column supports query predicates and filter controls. Default true.</summary>
    /// <remarks>This capability does not hide cell values or change search, supported read-only facets, formatting, or highlight rules.</remarks>
    public bool Filterable { get => _filterable ?? Defaults?.Filterable ?? true; set => _filterable = value; }

    /// <summary>Gets or sets whether a flat-grid column can be included in grid exports. Default true.</summary>
    /// <remarks>Default exports omit disabled columns; explicit requests reject them. This is an operation capability, not a data-access restriction.</remarks>
    public bool Exportable { get; set; } = true;

    /// <summary>Gets or sets whether readers can edit this column.</summary>
    /// <remarks>
    /// <para>
    /// In a tree view the interactive runtime offers an editor that raises one edit proposal per change; the host edit hook
    /// validates and executes it, and the runtime never changes the node value itself.
    /// </para>
    /// <para>
    /// In a flat grid the editing part offers the column's typed <see cref="Editor"/> with its <see cref="Validation"/>. Edits
    /// stay in the grid's change set (marked and undoable) until a row or batch commit hands them to the host, which saves them
    /// and confirms each row. See docs/editing.md.
    /// </para>
    /// </remarks>
    public bool Editable { get; set; }

    /// <summary>Gets or sets whether the column starts hidden. Tree views cannot hide their tree column.</summary>
    public bool Hidden { get => _hidden ?? Defaults?.Hidden ?? false; set => _hidden = value; }

    /// <summary>Gets or sets whether flat-grid cell text wraps within the column and enables measured row heights.</summary>
    public bool Wrap { get; set; }

    /// <summary>Gets or sets a safe flat-grid presenter. Raw values still drive search, sort and export.</summary>
    /// <remarks>Tree views honour <see cref="CanopyGridPresenter.Link"/> with http, https, relative and fragment addresses.
    /// A number or date column needs a text column for the address. Other presenters apply to flat grids.</remarks>
    public CanopyGridPresenter? Presenter { get; set; }

    /// <summary>Gets or sets the flat-grid display format of raw numbers in a number column. Cell display text takes precedence.</summary>
    /// <remarks>Summary aggregates and selection totals use the same format. Raw values still drive search, sort and export.</remarks>
    public CanopyGridNumberFormat? Format { get; set; }

    /// <summary>Gets or sets how a flat grid writes the raw dates of a date column. Cell display text takes precedence.</summary>
    /// <remarks>The static renderer has no reader's language, so it writes the reader formats as ISO dates.</remarks>
    public CanopyDateFormat DateFormat { get; set; }

    internal bool IsDay => DateFormat == CanopyDateFormat.Date || DateFormat == CanopyDateFormat.ReaderDate;

    /// <summary>Gets or sets whether selected raw numeric values contribute to the optional status bar.</summary>
    public bool Aggregatable { get; set; }

    /// <summary>Gets or sets the record drawer section label. Null uses the default details section.</summary>
    public string? Section { get; set; }

    /// <summary>Gets or sets whether the record drawer shows this column. Default true; false keeps a column (an internal key, a
    /// value the summary already shows) out of the drawer and the record panel while the grid keeps it.</summary>
    public bool ShowInDrawer { get; set; } = true;

    /// <summary>
    /// Gets or sets the name of a cell renderer a browser plugin registers (<c>cellRenderers</c> in docs/plugins.md), which
    /// draws this column's cells in trees and flat grids. Null, or a name no plugin on the page registers, keeps the built-in
    /// painter; a host's own renderer for the column wins. The static fallback and exports keep the cell text.
    /// </summary>
    /// <exception cref="ArgumentException">The name is not 1 to 64 ASCII letters, digits, hyphens or underscores starting with a letter.</exception>
    public string? Renderer {
        get => _renderer;
        set {
            if (value != null && !IsRendererName(value)) throw new ArgumentException("A renderer name is 1 to 64 ASCII letters, digits, hyphens or underscores starting with a letter.", nameof(value));
            _renderer = value;
        }
    }

    private string? _renderer;

    private static bool IsRendererName(string value) {
        if (value.Length == 0 || value.Length > 64 || !((value[0] >= 'a' && value[0] <= 'z') || (value[0] >= 'A' && value[0] <= 'Z'))) return false;
        foreach (var ch in value) {
            if (!((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch == '-' || ch == '_')) return false;
        }
        return true;
    }

    internal void WriteJson(CanopyJsonWriter writer, bool grid = false, bool tree = false) {
        if (Calculation != null && !grid) throw new InvalidOperationException("Calculated columns apply to flat grids only.");
        writer.BeginObject()
            .Property("id", Id)
            .Property("title", Header);
        writer.OptionalProperty("headerDescription", HeaderDescription);
        writer.Property("width", InitialWidth);
        if (Sizing.Minimum != MinWidth) writer.Property("minWidth", Sizing.Minimum);
        if (Sizing.Maximum != int.MaxValue) writer.Property("maxWidth", Sizing.Maximum);
        if (!Sizing.Width.HasValue) writer.Property("autoWidth", true);
        writer.Property("kind", CanopyJsonNames.ColumnKind(Kind));
        if (Sortable || grid && HasDefaultRules && _sortable.HasValue) {
            writer.Property("sortable", Sortable);
        }
        if (grid && (!Filterable || HasDefaultRules && _filterable.HasValue)) writer.Property("filterable", Filterable);
        if (grid && !Exportable) writer.Property("exportable", false);
        WriteExportJson(writer, grid);
        if (grid && Calculation != null) writer.Property("calculation", Calculation.Expression);
        if (Editable) writer.Property("editable", true);
        if (grid && Editor != null) { writer.Name("editor"); Editor.WriteJson(writer); }
        if (grid && Validation != null) { writer.Name("validation"); Validation.WriteJson(writer); }
        if (Wrap) writer.Property("wrap", true);
        WriteValuesJson(writer);
        if (grid && Format != null) { writer.Name("format"); Format.WriteJson(writer); }
        if (grid && DateFormat != CanopyDateFormat.DateTime) writer.Property("format", DateFormat == CanopyDateFormat.Date ? "date" : DateFormat == CanopyDateFormat.ReaderDate ? "readerDate" : "readerDateTime");
        if (Presenter != null && (grid || tree && Presenter.Kind == CanopyGridPresenterKind.Link)) { writer.Name("presenter"); Presenter.WriteJson(writer); }
        if (grid && Aggregatable) writer.Property("aggregatable", true);
        WriteLayoutJson(writer, grid);
        WritePresentationJson(writer, grid);
        writer.OptionalProperty("section", Section);
        if (!ShowInDrawer) writer.Property("drawer", false);
        writer.OptionalProperty("renderer", Renderer);

        if (Hidden || grid && HasDefaultRules && _hidden.HasValue) {
            writer.Property("hidden", Hidden);
        }

        if (grid) WriteGridDefaultsJson(writer);
        writer.EndObject();
    }
}
