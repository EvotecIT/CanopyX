using System;
using System.Text;

namespace CanopyX;

/// <summary>
/// The structure of a view, independent of its colours. Every property starts as null, which leaves the choice to the page: a host
/// theme sets the same attributes, or the custom properties they stand for, on any ancestor of its views. Without either, a view
/// has the standard look. Set the value that names the standard look to keep it inside a page whose theme chose another one.
/// Colours, fonts and density come from the theme's <c>--hfx-*</c> roles.
/// </summary>
/// <example>
/// <code>
/// var options = new CanopyHtmlOptions();
/// options.Appearance.Rows = CanopyRowStyle.Cards;
/// options.Appearance.Header = CanopyHeaderStyle.Quiet;
/// </code>
/// </example>
public sealed class CanopyAppearance {
    private CanopyToolbarStyle? _toolbar;
    private CanopyHeaderStyle? _header;
    private CanopyRowStyle? _rows;
    private CanopySelectionStyle? _selection;
    private CanopyCurrentRowStyle? _currentRow;
    private CanopyCornerStyle? _corners;

    /// <summary>Gets or sets how the toolbar sits above the rows, written as <c>data-cx-toolbar</c>.</summary>
    /// <exception cref="ArgumentOutOfRangeException">The value is not a known style.</exception>
    public CanopyToolbarStyle? Toolbar {
        get => _toolbar;
        set => _toolbar = Known(value, nameof(value));
    }

    /// <summary>Gets or sets how column headers are drawn, written as <c>data-cx-header</c>.</summary>
    /// <exception cref="ArgumentOutOfRangeException">The value is not a known style.</exception>
    public CanopyHeaderStyle? Header {
        get => _header;
        set => _header = Known(value, nameof(value));
    }

    /// <summary>Gets or sets how rows are separated, written as <c>data-cx-rows</c>.</summary>
    /// <exception cref="ArgumentOutOfRangeException">The value is not a known style.</exception>
    public CanopyRowStyle? Rows {
        get => _rows;
        set => _rows = Known(value, nameof(value));
    }

    /// <summary>Gets or sets how a selected row is marked, written as <c>data-cx-selection</c>.</summary>
    /// <exception cref="ArgumentOutOfRangeException">The value is not a known style.</exception>
    public CanopySelectionStyle? Selection {
        get => _selection;
        set => _selection = Known(value, nameof(value));
    }

    /// <summary>Gets or sets how the row that holds keyboard focus is marked, written as <c>data-cx-current-row</c>.</summary>
    /// <exception cref="ArgumentOutOfRangeException">The value is not a known style.</exception>
    public CanopyCurrentRowStyle? CurrentRow {
        get => _currentRow;
        set => _currentRow = Known(value, nameof(value));
    }

    /// <summary>Gets or sets the corners of the view, its cards and its toolbar controls, written as <c>data-cx-corners</c>.</summary>
    /// <exception cref="ArgumentOutOfRangeException">The value is not a known style.</exception>
    public CanopyCornerStyle? Corners {
        get => _corners;
        set => _corners = Known(value, nameof(value));
    }

    /// <summary>Appends the attributes of the styles that are set, each with a leading space.</summary>
    internal void WriteAttributes(StringBuilder builder) {
        Write(builder, "toolbar", Toolbar);
        Write(builder, "header", Header);
        Write(builder, "rows", Rows);
        Write(builder, "selection", Selection);
        Write(builder, "current-row", CurrentRow);
        Write(builder, "corners", Corners);
    }

    private static void Write<T>(StringBuilder builder, string name, T? value) where T : struct, Enum {
        if (value is T style) builder.Append(" data-cx-").Append(name).Append("=\"").Append(style.ToString().ToLowerInvariant()).Append('"');
    }

    private static T? Known<T>(T? value, string parameter) where T : struct, Enum =>
        value is T style && !Enum.IsDefined(typeof(T), style) ? throw new ArgumentOutOfRangeException(parameter, style, "Unknown style.") : value;
}
