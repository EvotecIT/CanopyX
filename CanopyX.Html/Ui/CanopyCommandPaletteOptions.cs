namespace CanopyX.Html.Ui;

/// <summary>Typed command palette options.</summary>
public sealed class CanopyCommandPaletteOptions {
    /// <summary>Gets or sets the text the search field and its trigger show before the reader types. Default "Search".</summary>
    public string Placeholder { get; set; } = "Search";
    /// <summary>
    /// Gets or sets whether Ctrl+K, and ⌘K on a Mac, opens the palette from anywhere on the page. Default true. Only the first
    /// palette on a page takes the shortcut.
    /// </summary>
    public bool Shortcut { get; set; } = true;
    /// <summary>Gets or sets the most results the palette lists for a query, 1 to 500. Default 50.</summary>
    public int Limit { get; set; } = 50;
}
