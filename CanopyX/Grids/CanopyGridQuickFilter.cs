using System;
using CanopyX.Json;

namespace CanopyX;

/// <summary>A one-click filter chip shown above a flat grid.</summary>
/// <remarks>
/// Turning a chip on adds its predicate to the reader's filters, and turning it off removes it, so active chips combine
/// with each other and with the reader's own filters (all must match). The chip shows as on whenever the grid's query
/// holds its predicate, also after a saved view or the Filters menu added it. Hosted grids send the predicate with their
/// queries like any other filter.
/// </remarks>
public sealed class CanopyGridQuickFilter {
    private string _label;

    /// <summary>Creates a quick filter.</summary>
    /// <param name="id">A stable identity, unique within the grid.</param>
    /// <param name="label">The chip text.</param>
    /// <param name="filter">The predicate the chip adds.</param>
    public CanopyGridQuickFilter(string id, string label, CanopyGridFilter filter) {
        CanopyIdentifiers.Require(id, nameof(id));
        Id = id;
        _label = RequireLabel(label, nameof(label));
        Filter = filter ?? throw new ArgumentNullException(nameof(filter));
    }

    /// <summary>Gets the chip identity.</summary>
    public string Id { get; }

    /// <summary>Gets or sets the chip text, 1 to 100 characters.</summary>
    public string Label { get => _label; set => _label = RequireLabel(value, nameof(value)); }

    /// <summary>Gets the predicate the chip adds to the query.</summary>
    public CanopyGridFilter Filter { get; }

    /// <summary>Gets or sets whether the chip shows how many rows match its predicate. Grids holding their rows in the page
    /// count them; a hosted grid shows <see cref="Count"/> when set.</summary>
    public bool ShowCount { get; set; }

    /// <summary>Gets or sets a count the host already knows, shown instead of a counted one. Null lets the runtime count.</summary>
    public long? Count { get; set; }

    private static string RequireLabel(string? value, string parameter) {
        if (value == null || value.Trim().Length == 0 || value.Trim().Length > 100)
            throw new ArgumentException("A quick filter label needs 1 to 100 nonblank characters.", parameter);
        return value.Trim();
    }

    internal void Validate(CanopyDataGridView view) {
        var column = CanopyDataGridView.FindColumn(view, Filter.Column);
        if (column == null || !column.Filterable) throw new InvalidOperationException("A quick filter must target a declared filterable column.");
        Filter.Validate(column);
        if (Count.HasValue && (Count.Value < 0 || Count.Value > 9007199254740991L))
            throw new InvalidOperationException("A quick filter count is a non-negative protocol integer.");
        if (Count.HasValue && !ShowCount) throw new InvalidOperationException("A quick filter count is shown only with ShowCount.");
    }

    internal void WriteJson(CanopyJsonWriter writer) {
        writer.BeginObject().Property("id", Id).Property("label", Label).Name("filter");
        Filter.WriteJson(writer);
        if (ShowCount) writer.Property("showCount", true);
        if (Count.HasValue) writer.Property("count", Count.Value);
        writer.EndObject();
    }
}
