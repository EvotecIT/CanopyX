using System;

namespace CanopyX;

public sealed partial class CanopyCell {
    /// <summary>
    /// Gets or sets the address a flat grid links this cell's text to: an http or https address, a relative address or a
    /// fragment (<c>#...</c>), at most 2,048 characters. Null for no link. It takes precedence over the column's
    /// <see cref="CanopyColumn.LinkTemplate"/>; a <see cref="CanopyGridPresenter.Link"/> presenter, a host renderer, markup
    /// (<see cref="Html"/>) and a record link (<see cref="Ref"/>) take precedence over it. The value, text and exports do not change.
    /// </summary>
    /// <exception cref="ArgumentException">The address has another scheme (such as <c>javascript:</c>), is protocol-relative, or holds spaces, controls or backslashes.</exception>
    public string? Href {
        get => _extras?.Href;
        set {
            if (value != null && !CanopyLinkAddress.IsSafe(value))
                throw new ArgumentException("A cell link is an http(s), relative or # address of at most 2,048 characters without spaces or controls.", nameof(value));
            if (value != null || _extras != null) Extras.Href = value;
        }
    }
}
