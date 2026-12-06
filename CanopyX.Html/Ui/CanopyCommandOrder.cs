namespace CanopyX.Html.Ui;

/// <summary>Where a command palette lists an item among the results of a query.</summary>
public enum CanopyCommandOrder {
    /// <summary>The palette ranks the item against the query: label matches first, then the closest label. The default.</summary>
    Ranked,
    /// <summary>The host has ranked the item: it follows the ranked items, in the order the host supplied.</summary>
    Supplied,
    /// <summary>
    /// The item comes last in its group, its group moves to the end of the results, and the limit never drops it. A single such
    /// item, such as a link to every result, is therefore the final row.
    /// </summary>
    Last,
}
