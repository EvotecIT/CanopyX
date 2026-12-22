using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;

namespace CanopyX.Data;

/// <summary>The order and the declared filters a tree request applies to the complete tree before paging.</summary>
public sealed class CanopyTreeQuery {
    internal static readonly CanopyTreeQuery Default = new CanopyTreeQuery(null, false, Array.Empty<string>());

    internal CanopyTreeQuery(string? sortColumn, bool descending, IList<string> filters) {
        SortColumn = sortColumn;
        Descending = descending;
        Filters = new ReadOnlyCollection<string>(filters);
    }

    /// <summary>Gets the id of the sortable column that orders siblings, or null for the tree's own order.</summary>
    public string? SortColumn { get; }

    /// <summary>Gets whether <see cref="SortColumn"/> orders siblings from high to low.</summary>
    public bool Descending { get; }

    /// <summary>Gets the ids of the active filters, in the order the view declares them. A node must match all of them, or be
    /// an ancestor of a node that does.</summary>
    public IReadOnlyList<string> Filters { get; }

    /// <summary>Gets whether a declared filter is active.</summary>
    /// <param name="id">The filter's id.</param>
    /// <returns>True when the request applies the filter.</returns>
    public bool HasFilter(string id) {
        foreach (var filter in Filters) if (string.Equals(filter, id, StringComparison.Ordinal)) return true;
        return false;
    }
}
