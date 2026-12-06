using System.Collections.Generic;

namespace CanopyX.Html.Ui;

/// <summary>A place or thing a command palette finds: a page, a record, a test or any other target the host names.</summary>
public sealed class CanopyCommandItem {
    /// <summary>Creates an item with a palette-wide unique identity and a plain text label.</summary>
    public CanopyCommandItem(string id, string label) {
        Id = UiHtml.Id(id, nameof(id));
        Label = UiHtml.Text(label, nameof(label));
    }

    /// <summary>Gets the identity, unique within the palette. The select event reports it.</summary>
    public string Id { get; }
    /// <summary>Gets the label the palette shows and ranks first.</summary>
    public string Label { get; }
    /// <summary>
    /// Gets or sets the address the palette opens when the reader picks the item: a fragment such as <c>#users</c>, a relative
    /// page or an absolute address. Null leaves the choice to the host, which handles the select event.
    /// </summary>
    public string? Target { get; set; }
    /// <summary>Gets or sets the heading the item is listed under, such as <c>Pages</c> or <c>Tests</c>. Items keep their order within a group.</summary>
    public string? Group { get; set; }
    /// <summary>Gets or sets a second, muted line, such as an identifier or the page the item is on. The search matches it too.</summary>
    public string? Detail { get; set; }
    /// <summary>Gets words the search matches but the palette doesn't show, such as synonyms or a framework's control ids.</summary>
    public IList<string> Keywords { get; } = new List<string>();
    /// <summary>Gets or sets a short status shown at the end of the row, such as <c>Failed</c> or a count.</summary>
    public string? Badge { get; set; }
    /// <summary>Gets or sets the tone of <see cref="Badge"/>. <see cref="Tone.None"/>, the default, keeps the neutral badge.</summary>
    public Tone BadgeTone { get; set; }
    /// <summary>
    /// Gets or sets where the item is listed among the results of a query. <see cref="CanopyCommandOrder.Ranked"/>, the default,
    /// lets the palette rank it; <see cref="CanopyCommandOrder.Supplied"/> keeps the order of <see cref="CanopyCommandPalette.Items"/>
    /// within its group;
    /// <see cref="CanopyCommandOrder.Last"/> lists it after the other items in its group, in supplied order with any other
    /// <see cref="CanopyCommandOrder.Last"/> items, and moves that group to the end.
    /// </summary>
    public CanopyCommandOrder Order { get; set; }
}
