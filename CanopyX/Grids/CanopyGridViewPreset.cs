using System;
using System.Collections.Generic;
using CanopyX.Json;

namespace CanopyX;

/// <summary>A named view an author ships with a flat grid: its visible columns, search, filters and sort.</summary>
/// <remarks>
/// Declared views are listed in the grid's Views menu above the views a reader saves. Applying one replaces the reader's
/// current columns and query; it never changes the data. A reader can't rename or remove a declared view, and saving
/// keeps a separate copy under the reader's own name.
/// </remarks>
public sealed class CanopyGridViewPreset {
    private string _label;
    private string? _exportFileName;
    private string? _scopeLabel;

    /// <summary>Creates a declared view.</summary>
    /// <param name="id">A stable identity, unique within the grid. Saved state and the <c>applyViewPreset</c> call use it.</param>
    /// <param name="label">The name shown in the Views menu.</param>
    public CanopyGridViewPreset(string id, string label) {
        CanopyIdentifiers.Require(id, nameof(id));
        Id = id;
        _label = RequireLabel(label, nameof(label));
    }

    /// <summary>Gets the view identity.</summary>
    public string Id { get; }

    /// <summary>Gets or sets the name shown in the Views menu, 1 to 100 characters.</summary>
    public string Label { get => _label; set => _label = RequireLabel(value, nameof(value)); }

    /// <summary>Gets the visible columns in display order. Columns not listed are hidden; an empty list keeps the grid's own columns.</summary>
    public IList<string> Columns { get; } = new List<string>();

    /// <summary>Gets or sets the quick-search text. Null or empty leaves the search empty.</summary>
    public string? Search { get; set; }

    /// <summary>Gets the column predicates, all of which must match.</summary>
    public IList<CanopyGridFilter> Filters { get; } = new List<CanopyGridFilter>();

    /// <summary>Gets the predicates that always apply while this view is active.</summary>
    public IList<CanopyGridFilter> Scope { get; } = new List<CanopyGridFilter>();

    /// <summary>Gets or sets the description of the scope, up to 100 characters. Null uses the default label.</summary>
    public string? ScopeLabel {
        get => _scopeLabel;
        set => _scopeLabel = value == null ? null : RequireLabel(value, nameof(value));
    }

    /// <summary>Gets or sets a nested AND/OR predicate group combined with <see cref="Filters"/>.</summary>
    public CanopyGridFilterGroup? FilterGroup { get; set; }

    /// <summary>Gets the ordered sort keys.</summary>
    public IList<CanopyGridSort> Sort { get; } = new List<CanopyGridSort>();

    /// <summary>Gets or sets whether the grid opens in this view. At most one declared view is the default; it replaces
    /// <see cref="CanopyDataGridView.Query"/>, and Reset view returns to it.</summary>
    public bool IsDefault { get; set; }

    /// <summary>Gets or sets the grouping levels this view applies, outermost first, on a definition with runtime grouping
    /// (<see cref="CanopyGridReporting.GroupBy"/> or <see cref="CanopyGridReporting.Groupable"/>). Null keeps the grid's own
    /// grouping; an empty list shows the rows ungrouped.</summary>
    public IList<CanopyGridGroupLevel>? GroupBy { get; set; }

    /// <summary>Gets or sets the suggested export file name, without an extension, while this view is the one applied. Null uses
    /// the grid's <see cref="CanopyDataGridView.ExportFileName"/>.</summary>
    /// <remarks>The same safe basename rules apply. Applying a reader's saved view, or another declared view, stops using it.</remarks>
    /// <exception cref="ArgumentException">The name is not a safe basename.</exception>
    public string? ExportFileName {
        get => _exportFileName;
        set => _exportFileName = CanopyExportFileName.Check(value, nameof(value));
    }

    private static string RequireLabel(string? value, string parameter) {
        if (value == null || value.Trim().Length == 0 || value.Trim().Length > 100)
            throw new ArgumentException("A view label needs 1 to 100 nonblank characters.", parameter);
        return value.Trim();
    }

    internal void Validate(CanopyDataGridView view) {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var id in Columns) {
            if (id == null || CanopyDataGridView.FindColumn(view, id) == null || !seen.Add(id)) throw new InvalidOperationException("A declared view lists each declared column once.");
        }
        if (Search != null && Search.Length > 4096) throw new InvalidOperationException("A declared view's search is bounded to 4096 characters.");
        // The view's query is checked by the grid query rules: declared sortable and filterable columns, typed operands.
        var query = new CanopyGridQuery(view.Id) { Search = Search, FilterGroup = FilterGroup, GroupBy = GroupBy };
        foreach (var filter in Scope) query.Filters.Add(filter);
        foreach (var filter in Filters) query.Filters.Add(filter);
        foreach (var sort in Sort) query.Sort.Add(sort);
        query.Validate(view);
    }

    internal void WriteJson(CanopyJsonWriter writer) {
        writer.BeginObject().Property("id", Id).Property("label", Label);
        if (Columns.Count > 0) {
            writer.Name("columns").BeginArray();
            foreach (var column in Columns) writer.String(column);
            writer.EndArray();
        }
        if (!string.IsNullOrEmpty(Search)) writer.Property("search", Search);
        if (Sort.Count > 0) {
            writer.Name("sort").BeginArray();
            foreach (var sort in Sort) sort.WriteJson(writer);
            writer.EndArray();
        }
        WriteFilters(writer, "filters", Filters);
        WriteFilters(writer, "scope", Scope);
        writer.OptionalProperty("scopeLabel", ScopeLabel);
        if (FilterGroup != null) { writer.Name("filterGroup"); FilterGroup.WriteJson(writer); }
        if (GroupBy != null) {
            writer.Name("groupBy").BeginArray();
            foreach (var level in GroupBy) level.WriteJson(writer);
            writer.EndArray();
        }
        if (IsDefault) writer.Property("default", true);
        writer.OptionalProperty("exportFileName", ExportFileName);
        writer.EndObject();
    }

    private static void WriteFilters(CanopyJsonWriter writer, string name, IList<CanopyGridFilter> filters) {
        if (filters.Count == 0) return;
        writer.Name(name).BeginArray();
        foreach (var filter in filters) filter.WriteJson(writer);
        writer.EndArray();
    }
}
