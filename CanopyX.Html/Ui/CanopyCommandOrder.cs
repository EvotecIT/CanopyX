namespace CanopyX.Html.Ui;

/// <summary>Where a command palette lists an item among the results of a query.</summary>
public enum CanopyCommandOrder {
    /// <summary>The palette ranks the item against the query: label matches first, then the closest label. The default.</summary>
    Ranked,
    /// <summary>
    /// The host has ranked the item: within its group it follows the ranked items, in the order the host supplied. Groups are
    /// still listed together, so supplied items in different groups keep their order only within each group.
    /// </summary>
    Supplied,
    /// <summary>
    /// When the item matches the query, it comes last in its group, its group moves to the end of the results, and the limit
    /// never drops it. Several such items in one group keep their supplied order, so a single matching one, such as a link to
    /// every result, is the final row.
    /// </summary>
    Last,
}
