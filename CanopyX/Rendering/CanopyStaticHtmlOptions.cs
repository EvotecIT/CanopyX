using System;
using System.Collections.Generic;
using System.Globalization;

namespace CanopyX.Rendering;

/// <summary>
/// Options for <see cref="CanopyStaticHtml"/>.
/// </summary>
public sealed class CanopyStaticHtmlOptions {
    private int _maxRows = 1000;
    private int _maxDepth = int.MaxValue;
    private CultureInfo _culture = CultureInfo.InvariantCulture;
    private CanopyStaticTheme _theme = new CanopyStaticTheme();

    /// <summary>Gets or sets the most data rows shown across the outer view and its nested grid or tree payloads.
    /// Detail wrappers do not consume additional rows. Later rows are counted in their view's overflow note. Defaults to 1,000.</summary>
    /// <exception cref="ArgumentOutOfRangeException">The value is below 1.</exception>
    public int MaxRows {
        get => _maxRows;
        set => _maxRows = value >= 1 ? value : throw new ArgumentOutOfRangeException(nameof(value), value, "Show at least one row.");
    }

    /// <summary>Gets or sets how many levels the outline shows, counting the top level as 1. Defaults to all levels.</summary>
    /// <exception cref="ArgumentOutOfRangeException">The value is below 1.</exception>
    public int MaxDepth {
        get => _maxDepth;
        set => _maxDepth = value >= 1 ? value : throw new ArgumentOutOfRangeException(nameof(value), value, "Show at least one level.");
    }

    /// <summary>
    /// Gets or sets whether only the children of nodes marked <see cref="CanopyNode.Expanded"/> are shown, so the
    /// outline matches the tree's initial state. Defaults to false (every level up to <see cref="MaxDepth"/>).
    /// </summary>
    public bool OnlyExpanded { get; set; }

    /// <summary>Gets or sets the caption above the table. Defaults to the view label; an empty string shows none.</summary>
    public string? Caption { get; set; }

    /// <summary>Gets or sets the accepted query's reference instant for relative grid highlights. Defaults to the grid clock or current UTC time.</summary>
    public DateTimeOffset? ReferenceTime { get; set; }

    /// <summary>
    /// Gets or sets the note shown when rows were left out, whether by <see cref="MaxRows"/>, <see cref="MaxDepth"/>,
    /// <see cref="OnlyExpanded"/>, or children a sidecar or remote source would load. <c>{shown}</c> is replaced by the
    /// rows shown and <c>{total}</c> by the rows in the tree. <see langword="null"/> (the default) takes
    /// <see cref="CanopyLabels.OverflowNote"/> from the view, which is where a host puts its translations; set it here
    /// only for a note that differs in this one outline.
    /// </summary>
    public string? OverflowNote { get; set; }

    /// <summary>Gets or sets the culture that formats the counts in the note and the row markers. Defaults to the invariant culture.</summary>
    /// <exception cref="ArgumentNullException">The value is null.</exception>
    public CultureInfo Culture {
        get => _culture;
        set => _culture = value ?? throw new ArgumentNullException(nameof(value));
    }

    /// <summary>
    /// Gets or sets the tooltip of the "(+N)" marker on a row whose children are not shown. <c>{count}</c> is replaced
    /// by the number of hidden rows. <see langword="null"/> (the default) takes <see cref="CanopyLabels.HiddenRows"/>
    /// from the view.
    /// </summary>
    public string? HiddenRowsTitle { get; set; }

    /// <summary>
    /// Gets or sets the colours of the outline. Defaults to the light theme; assign
    /// <see cref="CanopyStaticTheme.Dark"/> for a dark document, or set the colours a host's design tokens resolve to.
    /// </summary>
    /// <exception cref="ArgumentNullException">The value is null.</exception>
    public CanopyStaticTheme Theme {
        get => _theme;
        set => _theme = value ?? throw new ArgumentNullException(nameof(value));
    }

    /// <summary>
    /// Gets the structure of the table. A document without script has no toolbar, selection or current row, so only
    /// <see cref="CanopyAppearance.Header"/> and <see cref="CanopyAppearance.Rows"/> apply; the styles are inline, as every other
    /// style of the outline. Cards are drawn as separate bands, because a table row can't carry a frame in email.
    /// </summary>
    public CanopyAppearance Appearance { get; } = new CanopyAppearance();

    /// <summary>
    /// Gets or sets whether each colour is also written as the CSS custom property the browser runtime is themed
    /// with (<c>--hfx-color-surface</c>, <c>--hfx-color-text</c>, <c>--hfx-color-accent</c>, <c>--hfx-color-border</c>, <c>--hfx-color-status-&lt;name&gt;-fg</c>,
    /// and <c>--hfx-color-status-&lt;name&gt;-bg</c>), after the literal from <see cref="Theme"/> and <see cref="ToneColors"/>.
    /// The outline then follows the theme of the page it is in, without script: inside an element with the class
    /// <c>cx-static</c> it takes the light or dark palette of <c>canopyx.css</c> by the element's
    /// <c>data-cx-theme</c> (<c>light</c>, <c>dark</c>, or <c>auto</c> for the reader's system preference), and a
    /// host that sets those properties from its design tokens for the grid sets them for the outline with the same
    /// rule. Where the properties are not defined, and in clients that do not know custom properties (email, Word),
    /// the literals apply. Colours in <see cref="ToneColors"/> are literals of one theme: a page that can turn dark
    /// defines <c>--hfx-color-status-&lt;name&gt;-fg</c> for its own tones. Defaults to false, which writes literals only: the
    /// safest form for email.
    /// </summary>
    public bool UseThemeVariables { get; set; }

    /// <summary>
    /// Gets the text colours of the host's own tones (see <see cref="Tone.Named"/>), each as a hex colour such
    /// as <c>#b3261e</c>, to go with <see cref="Theme"/>. A host tone without an entry keeps the normal text colour,
    /// unless <see cref="UseThemeVariables"/> is on and the page defines it. The colours of the tones CanopyX ships
    /// belong to the theme. Rendering rejects a colour that is not <c>#</c> followed by three or six hex digits,
    /// because the value goes into an inline style.
    /// </summary>
    public IDictionary<Tone, string> ToneColors { get; } = new Dictionary<Tone, string>();

    /// <summary>
    /// Gets or sets the single stylesheet shared by the change lists, diffs and propagation tables in an HTML document.
    /// Add its CSS to the document after rendering those views. Null (the default) writes inline styles for email and Office.
    /// </summary>
    public CanopyStaticChangeStyleSheet? ChangeStyleSheet { get; set; }

    /// <summary>
    /// Gets or sets whether a static change list includes the diffs of its displayed items. Defaults to false.
    /// <see cref="MaxRows"/> limits the item count and also the line count of each included diff.
    /// </summary>
    public bool IncludeChangeDiffs { get; set; }

    /// <summary>Gets or sets an address added to the overflow note. Relative URLs and HTTP, HTTPS, or mailto links are allowed; other schemes are omitted.</summary>
    public string? FullReportUrl { get; set; }

    /// <summary>
    /// Gets or sets the text of the link to <see cref="FullReportUrl"/>. <see langword="null"/> (the default) takes
    /// <see cref="CanopyLabels.FullReport"/> from the view.
    /// </summary>
    public string? FullReportText { get; set; }
}
