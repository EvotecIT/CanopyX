namespace CanopyX.Html.Ui;

/// <summary>Where a command palette lists an item among the results of a query.</summary>
public enum CanopyCommandOrder {
    /// <summary>The palette ranks the item against the query: label matches first, then the closest label. The default.</summary>
    Ranked,
    /// <summary>The host has ranked the item: it follows the ranked items, in the order the host supplied.</summary>
    Supplied,
    /// <summary>The item comes after every other result and stays listed whatever the limit, such as a link to every result.</summary>
    Last,
}
