using System;
using System.Collections.Generic;
using CanopyX.Json;

namespace CanopyX;

public sealed partial class CanopyColumn {
    private string? _linkTemplate;

    /// <summary>
    /// Gets or sets whether a flat grid draws this column's cells in the theme's monospace font (<c>--hfx-font-mono</c>), for
    /// identifiers, hashes, paths and other values that read better with fixed-width characters. It applies with any presenter;
    /// the header keeps the normal font and its alignment. Default false.
    /// </summary>
    public bool Monospace { get; set; }

    /// <summary>
    /// Gets or sets where a flat grid cuts text that doesn't fit its column. <see cref="CanopyTruncation.Middle"/> keeps the
    /// start and the end, for names that differ in either, such as host names and paths. The full text shows on hover and while
    /// the cell has the focus, and search, copying, exports and screen readers always have it whole. Default
    /// <see cref="CanopyTruncation.End"/>.
    /// </summary>
    /// <remarks>It has no effect on wrapped columns, cards and the static rendering, which show the whole text.</remarks>
    public CanopyTruncation Truncation { get; set; }

    /// <summary>
    /// Gets or sets a flat-grid URL template that turns each cell's text into a link, such as <c>/hosts/{id}</c>. Each
    /// <c>{column}</c> placeholder names a declared column and is replaced with that column's raw value in the same row, encoded
    /// as a URI component; a row with a missing or unencodable placeholder value keeps plain text. Null for no link.
    /// </summary>
    /// <remarks>
    /// Only http and https, relative and fragment (<c>#...</c>) addresses are accepted, at most 2,048 characters and 16
    /// placeholders. A cell's own <see cref="CanopyCell.Href"/> takes precedence over the template, and a
    /// <see cref="CanopyGridPresenter.Link"/> presenter, a host renderer, cell markup (<see cref="CanopyCell.Html"/>) or a record
    /// link (<see cref="CanopyCell.Ref"/>) takes precedence over both. See docs/data-protocol.md, "Cell links".
    /// </remarks>
    /// <exception cref="ArgumentException">The template is empty, has an unbalanced brace or an empty placeholder, or can produce another scheme.</exception>
    public string? LinkTemplate {
        get => _linkTemplate;
        set => _linkTemplate = value != null && !CanopyLinkAddress.IsSafeTemplate(value)
            ? throw new ArgumentException("A link template is an http(s), relative or # address of at most 2,048 characters with up to 16 {column} placeholders.", nameof(value))
            : value;
    }

    /// <summary>Gets or sets whether links from <see cref="LinkTemplate"/> and <see cref="CanopyCell.Href"/> open in a new window. Default false.</summary>
    public bool LinkNewWindow { get; set; }

    /// <summary>
    /// Gets or sets whether cells in this column may carry a <see cref="CanopyCell.Href"/> that the writer cannot see, such as
    /// rows a host adds after mount. The HTML writer then carries the cell formats part that paints those links, which a
    /// single-file page needs up front. It is a writer hint only and is not written to the view document. Default false.
    /// </summary>
    /// <remarks>
    /// Rows already in the view, a <see cref="LinkTemplate"/> and rows from an address, a shared dataset or a host source
    /// include the part without it. A page that serves parts as files loads the part on the first linked cell either way.
    /// </remarks>
    public bool CellLinks { get; set; }

    internal void ValidatePresentation(IEnumerable<CanopyColumn> columns) {
        if (!Enum.IsDefined(typeof(CanopyTruncation), Truncation)) throw new InvalidOperationException("Unknown truncation.");
        if (_linkTemplate == null) return;
        var declared = new HashSet<string>(StringComparer.Ordinal);
        foreach (var column in columns) declared.Add(column.Id);
        foreach (var name in CanopyLinkAddress.Placeholders(_linkTemplate)!) {
            if (!declared.Contains(name)) throw new InvalidOperationException("Column '" + Id + "' links with '{" + name + "}', which is not a declared column.");
        }
    }

    /// <summary>The address a cell of this column links to: the cell's own address, else the expanded template; null for none.</summary>
    internal string? LinkAddress(CanopyCell? cell, Func<string, CanopyCell?> rowCell) {
        if (cell?.Html != null || cell?.Ref != null) return null;
        if (cell?.Href != null) return cell.Href;
        return _linkTemplate == null ? null : CanopyLinkAddress.Expand(_linkTemplate, rowCell);
    }

    private void WritePresentationJson(CanopyJsonWriter writer, bool grid) {
        if (!grid) return;
        if (Monospace) writer.Property("monospace", true);
        if (Truncation == CanopyTruncation.Middle) writer.Property("truncate", "middle");
        writer.OptionalProperty("linkTemplate", _linkTemplate);
        if (LinkNewWindow) writer.Property("linkNewWindow", true);
    }
}
