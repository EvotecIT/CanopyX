using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;

namespace CanopyX.Data;

/// <summary>One page of children, answered by an <see cref="ICanopyTreeProvider"/>.</summary>
public sealed class CanopyTreeChildren {
    /// <summary>Creates a page of a list whose length is known.</summary>
    /// <param name="items">The nodes from the request's offset on, exactly as many as the list still has, up to the request's limit.</param>
    /// <param name="total">The number of children in the complete list, after filters.</param>
    /// <exception cref="ArgumentNullException"><paramref name="items"/> is null.</exception>
    /// <exception cref="ArgumentOutOfRangeException"><paramref name="total"/> is negative.</exception>
    public CanopyTreeChildren(IEnumerable<CanopyNode> items, int total) : this(items) {
        if (total < 0) throw new ArgumentOutOfRangeException(nameof(total), total, "The total cannot be negative.");
        Total = total;
    }

    /// <summary>Creates a page of a list whose length is unknown or too costly to count.</summary>
    /// <param name="items">The nodes from the request's offset on, at most the request's limit.</param>
    /// <param name="hasMore">Whether the list continues after these nodes. Read one node more than the limit to find out.</param>
    /// <exception cref="ArgumentNullException"><paramref name="items"/> is null.</exception>
    public CanopyTreeChildren(IEnumerable<CanopyNode> items, bool hasMore) : this(items) {
        HasMore = hasMore;
    }

    private CanopyTreeChildren(IEnumerable<CanopyNode> items) {
        Items = new ReadOnlyCollection<CanopyNode>(new List<CanopyNode>(items ?? throw new ArgumentNullException(nameof(items))));
    }

    /// <summary>Gets the nodes of the page, in display order.</summary>
    public IReadOnlyList<CanopyNode> Items { get; }

    /// <summary>Gets the length of the complete list, or null when it is unknown.</summary>
    public int? Total { get; }

    /// <summary>Gets whether a list of unknown length continues after this page.</summary>
    public bool HasMore { get; }

    /// <summary>Gets or sets the id of the node these children belong to. Set it when nodes are requested by a
    /// <see cref="CanopyNode.Ref"/> that differs from their id; null takes the requested reference as the id.</summary>
    public string? ParentId { get; set; }
}
