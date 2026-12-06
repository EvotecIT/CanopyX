using System;
using System.Collections.Generic;
using System.Text;
using CanopyX.Json;

namespace CanopyX.Html.Ui;

/// <summary>
/// Builds a command palette: a search field in a bar that opens a dialog listing the pages and items the host registers,
/// ranked with the same folding and ranking as tree search, and opens the one the reader picks (docs/ui-command-palette.md).
/// </summary>
/// <remarks>Hosts load the CanopyX UI stylesheet and runtime once per page. The items travel as an inert JSON block beside the
/// trigger, so the palette works under a strict content security policy and in a single offline file. No assets or executable
/// code are emitted.</remarks>
[PowerForge.Fluent.Fluent]
public sealed class CanopyCommandPalette {
    /// <summary>Creates a palette with a page-unique identity and a plain text title, which names its dialog and result list.</summary>
    public CanopyCommandPalette(string id, string title, CanopyCommandPaletteOptions? options = null) {
        Id = UiHtml.Id(id, nameof(id));
        Title = UiHtml.Text(title, nameof(title));
        Options = options ?? new CanopyCommandPaletteOptions();
    }

    /// <summary>Gets the root identity. The trigger, dialog, field and list take it as a prefix.</summary>
    public string Id { get; }
    /// <summary>Gets the accessible name of the palette's dialog and result list.</summary>
    public string Title { get; }
    /// <summary>Gets the items in the order the palette lists them before the reader types.</summary>
    public IList<CanopyCommandItem> Items { get; } = new List<CanopyCommandItem>();
    /// <summary>Gets the typed options.</summary>
    public CanopyCommandPaletteOptions Options { get; }
    /// <summary>Gets the identity of the button that opens the palette.</summary>
    public string TriggerId => Id + "-trigger";

    /// <summary>Renders the trigger, the closed dialog and the items. All text is encoded.</summary>
    /// <exception cref="ArgumentException">An item is null or two items share an identity.</exception>
    /// <exception cref="ArgumentOutOfRangeException">The limit is not 1 to 500.</exception>
    public string ToHtmlFragment() {
        UiHtml.Text(Options.Placeholder, nameof(Options.Placeholder));
        if (Options.Limit < 1 || Options.Limit > 500) throw new ArgumentOutOfRangeException(nameof(Options.Limit), "A palette lists 1 to 500 results.");
        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var suffix in new[] { "", "-trigger", "-dialog", "-input", "-list", "-status" }) UiHtml.Unique(ids, Id + suffix);
        var json = new CanopyJsonWriter().BeginArray();
        var local = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in Items) {
            if (item == null) throw new ArgumentException("A palette cannot contain null items.");
            if (!local.Add(item.Id)) throw new ArgumentException("Duplicate palette item identity: " + item.Id);
            json.BeginObject().Property("id", item.Id).Property("label", item.Label)
                .OptionalProperty("target", item.Target).OptionalProperty("group", item.Group).OptionalProperty("detail", item.Detail);
            if (item.Keywords.Count > 0) json.StringArray("keywords", item.Keywords);
            if (!string.IsNullOrEmpty(item.Badge)) json.Property("badge", item.Badge).OptionalProperty("tone", item.BadgeTone.WireName());
            if (item.Order != CanopyCommandOrder.Ranked) json.Property("order", UiHtml.Token(item.Order));
            json.EndObject();
        }
        json.EndArray();

        var html = new StringBuilder("<div class=\"cx-palette\" data-cx-palette data-cx-part=\"palette\"");
        UiHtml.Attribute(html, "id", Id);
        if (!Options.Shortcut) UiHtml.Attribute(html, "data-shortcut", "false");
        UiHtml.Attribute(html, "data-limit", UiHtml.Number(Options.Limit));
        html.Append("><button type=\"button\" class=\"cx-palette-trigger\" data-cx-part=\"trigger\" aria-haspopup=\"dialog\" aria-expanded=\"false\"");
        UiHtml.Attribute(html, "id", TriggerId);
        UiHtml.Attribute(html, "aria-controls", Id + "-dialog");
        html.Append("><span class=\"cx-palette-glass\" aria-hidden=\"true\"></span>");
        UiHtml.Span(html, "cx-palette-placeholder", Options.Placeholder, "placeholder");
        if (Options.Shortcut) html.Append("<kbd class=\"cx-palette-key\" data-cx-part=\"shortcut\" aria-hidden=\"true\" hidden></kbd>");
        html.Append("</button><dialog class=\"cx-palette-dialog\" data-cx-part=\"dialog\" data-state=\"closed\" hidden");
        UiHtml.Attribute(html, "id", Id + "-dialog");
        UiHtml.Attribute(html, "aria-label", Title);
        UiHtml.Attribute(html, "data-cx-trigger", TriggerId);
        html.Append("><div class=\"cx-palette-search\" data-cx-part=\"search\"><span class=\"cx-palette-glass\" aria-hidden=\"true\"></span>")
            .Append("<input type=\"text\" role=\"combobox\" aria-autocomplete=\"list\" aria-expanded=\"true\" autocomplete=\"off\" spellcheck=\"false\"");
        UiHtml.Attribute(html, "id", Id + "-input");
        UiHtml.Attribute(html, "aria-controls", Id + "-list");
        UiHtml.Attribute(html, "aria-label", Title);
        UiHtml.Attribute(html, "placeholder", Options.Placeholder);
        html.Append("></div><div class=\"cx-palette-list\" role=\"listbox\" data-cx-part=\"list\"");
        UiHtml.Attribute(html, "id", Id + "-list");
        UiHtml.Attribute(html, "aria-label", Title);
        html.Append("></div><p class=\"cx-palette-status\" role=\"status\" data-cx-part=\"status\"");
        UiHtml.Attribute(html, "id", Id + "-status");
        html.Append("></p></dialog><script type=\"application/json\" data-cx-part=\"items\">").Append(json).Append("</script></div>");
        return html.ToString();
    }
}
