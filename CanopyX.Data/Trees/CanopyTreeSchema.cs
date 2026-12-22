using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.Linq;

namespace CanopyX.Data;

/// <summary>What the browser may ask of a hosted tree, read from its view: sortable columns, declared filters and search options.</summary>
/// <remarks>The schema is a snapshot. Later changes to the view do not widen what an endpoint accepts.</remarks>
public sealed class CanopyTreeSchema {
    private readonly HashSet<string> _columns;
    private readonly HashSet<string> _icons;

    /// <summary>Creates a schema.</summary>
    /// <param name="view">The view the page renders. Its source may be set later.</param>
    /// <exception cref="ArgumentNullException"><paramref name="view"/> is null.</exception>
    public CanopyTreeSchema(CanopyTreeView view) {
        if (view == null) throw new ArgumentNullException(nameof(view));
        ViewId = view.Id;
        PageSize = view.PageSize;
        _columns = new HashSet<string>(view.Columns.Select(column => column.Id), StringComparer.Ordinal);
        _icons = new HashSet<string>(view.Icons.Keys.Select(icon => icon.ToString()), StringComparer.Ordinal);
        HasRecord = view.Record != null;
        SortableColumns = List(view.Columns.Where(column => column.Sortable).Select(column => column.Id));
        Filters = List(view.Filters.Select(filter => filter.Id));
        HasSearch = view.Search != null;
        SearchMinLength = view.Search?.MinLength ?? 1;
        SearchKinds = List(view.Search?.Kinds ?? Enumerable.Empty<string>());
    }

    /// <summary>Gets the view's id.</summary>
    public string ViewId { get; }

    /// <summary>Gets the ids of the columns the browser may sort by.</summary>
    public IReadOnlyList<string> SortableColumns { get; }

    /// <summary>Gets the ids of the declared filters.</summary>
    public IReadOnlyList<string> Filters { get; }

    /// <summary>Gets whether the view has search options.</summary>
    public bool HasSearch { get; }

    /// <summary>Gets the node kinds search can find; empty finds every node.</summary>
    public IReadOnlyList<string> SearchKinds { get; }

    internal int PageSize { get; }

    internal int SearchMinLength { get; }

    private bool HasRecord { get; }

    internal bool HasColumn(string id) => _columns.Contains(id);

    /// <summary>The browser refuses a page with an undeclared column or icon, so the server fails first, where it is logged.</summary>
    internal void Validate(CanopyNode node) {
        if (!node.Icon.IsEmpty && !_icons.Contains(node.Icon.ToString())) throw new InvalidOperationException("Node '" + node.Id + "' uses an icon that view '" + ViewId + "' does not declare.");
        if (node.HasFields && !HasRecord) throw new InvalidOperationException("Node '" + node.Id + "' has record fields, which need a record panel on view '" + ViewId + "'.");
        Validate(node.Id, node.HasCells ? node.Cells.Keys : null);
    }

    internal void Validate(string id, IEnumerable<string>? cells) {
        foreach (var column in cells ?? Enumerable.Empty<string>())
            if (!_columns.Contains(column)) throw new InvalidOperationException("Node '" + id + "' has a cell for a column that view '" + ViewId + "' does not declare.");
    }

    private static IReadOnlyList<string> List(IEnumerable<string> values) => new ReadOnlyCollection<string>(values.ToList());
}
