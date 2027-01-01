using System;
using System.Collections.Generic;
using System.Globalization;

namespace CanopyX.Rendering;

/// <summary>
/// The inline styles of one static outline, resolved once from its options. Email clients drop stylesheets and ignore
/// CSS custom properties, so every colour is written as a literal. With
/// <see cref="CanopyStaticHtmlOptions.UseThemeVariables"/> each literal is followed by the same declaration in terms
/// of the runtime's custom properties: a client that does not know <c>var()</c> drops that declaration and keeps the
/// literal, and a modern browser takes the colours the page defines. The complete presets use <c>light-dark()</c>
/// at each base role's use site when the page defines no role; custom palettes keep their fixed fallbacks. Browsers
/// that know <c>var()</c> but lack the colour functions can invalidate those themed declarations.
/// </summary>
internal sealed partial class CanopyStaticStyles {
    private static readonly CanopyStaticTheme LightTheme = CanopyStaticTheme.Light();
    private static readonly CanopyStaticTheme DarkTheme = CanopyStaticTheme.Dark();

    private string BadgeShape => "display:inline-block;margin-left:6px;padding:0 6px;border-radius:4px;"
        + (_variables ? "border-radius:var(--hfx-radius-badge,4px);" : string.Empty) + "font-size:11px;";

    private readonly CanopyStaticHtmlOptions _options;
    private readonly bool _variables;
    private readonly bool _adaptive;
    private readonly Ink _surface;
    private readonly Ink _text;
    private readonly Ink _line;
    private readonly Ink _muted;
    private readonly Ink _quiet;
    private readonly Ink _stripe;
    private readonly bool _striped;
    private int _row;
    private readonly Dictionary<string, string> _toneColors = new Dictionary<string, string>(StringComparer.Ordinal);
    private readonly Dictionary<string, string> _badges = new Dictionary<string, string>(StringComparer.Ordinal);

    internal CanopyStaticStyles(CanopyStaticHtmlOptions options) {
        _options = options;
        _variables = options.UseThemeVariables;
        var theme = options.Theme;
        // A custom palette is a coherent set of host colours. Do not replace some of its colours with preset
        // fallbacks when the page changes scheme; only the two complete presets have a known companion palette.
        _adaptive = _variables && (IsPalette(theme, LightTheme) || IsPalette(theme, DarkTheme));
        _surface = Base("--hfx-color-surface", theme.Surface, LightTheme.Surface, DarkTheme.Surface);
        _text = Base("--hfx-color-text", theme.Text, LightTheme.Text, DarkTheme.Text);
        _line = Base("--hfx-color-border", theme.Line, LightTheme.Line, DarkTheme.Line);
        // The mixes of canopyx.css: --hfx-color-text-muted, --hfx-color-row-alt, --hfx-color-border-strong, and --hfx-color-surface-sunken.
        _muted = Role("--hfx-color-text-muted", Mix(_text, 66, _surface));
        _quiet = Role("--hfx-color-row-alt", Mix(_text, 2.5, _surface));
        _stripe = Mix(_text, 5, _surface);
        var strong = Role("--hfx-color-border-strong", Mix(_text, 22, _surface));
        var mutedColor = Declare("color", _muted);
        var rowLine = Border("border-bottom", _line);

        Table = "border-collapse:collapse;font-family:Archivo,'Segoe UI Variable Text','Segoe UI',system-ui,-apple-system,sans-serif;"
            + (_variables ? "font-family:var(--hfx-font-sans,Archivo,'Segoe UI Variable Text','Segoe UI',system-ui,-apple-system,sans-serif);" : string.Empty)
            + "font-size:13px;line-height:1.4;" + Declare("color", _text) + Declare("background", _surface);
        // A caption lies outside the table's own box, so it carries the surface itself.
        Caption = "text-align:left;font-weight:600;font-size:14px;padding:4px 8px 6px 8px;" + Declare("background", _surface);
        var header = Mix(_text, theme.Surface == DarkTheme.Surface ? 4.5 : 3.5, _surface);
        if (_adaptive) {
            header = new Ink(header.Literal, "light-dark(" + Mix(_text, 3.5, _surface).Css + "," + Mix(_text, 4.5, _surface).Css + ")");
        }
        Section = "text-align:left;font-size:12px;font-weight:600;line-height:1.35;vertical-align:middle;padding:4px 12px;"
            + (_variables ? "font-size:var(--hfx-table-header-size,var(--hfx-type-caption-size,12px));"
                + "font-weight:var(--hfx-table-header-weight,var(--hfx-weight-semibold,600));"
                + "line-height:var(--hfx-table-header-line-height,var(--hfx-type-caption-line-height,1.35));" : string.Empty)
            + Border("border-bottom", strong)
            + Declare("color", Role("--hfx-table-header-color", Role("--hfx-color-text-secondary", _text)))
            + Declare("background", Role("--hfx-table-header-background", Role("--hfx-color-surface-sunken", header))) + "white-space:nowrap;";
        Header = Section + HeaderStyle(options.Appearance.Header ?? CanopyHeaderStyle.Band);
        var rows = options.Appearance.Rows ?? CanopyRowStyle.Lines;
        _striped = rows == CanopyRowStyle.Striped;
        if (rows == CanopyRowStyle.Cards) Table += "border-collapse:separate;border-spacing:0 6px;";
        Cell = "padding:3px 8px;" + rows switch {
            CanopyRowStyle.Open or CanopyRowStyle.Striped => string.Empty,
            CanopyRowStyle.Grid => Border("border", _line),
            CanopyRowStyle.Cards => Border("border-top", _line) + rowLine,
            _ => rowLine
        } + "vertical-align:top;";
        Detail = "padding:4px 8px 6px 8px;" + rowLine + Declare("background", _quiet);
        DetailCaption = "text-align:left;" + mutedColor + "padding:0 0 2px 0;";
        InnerTable = "border-collapse:collapse;font-size:12px;";
        InnerHeader = "text-align:left;font-weight:600;padding:2px 6px;" + Border("border-bottom", strong);
        PropertyName = "text-align:left;padding:2px 6px;" + mutedColor + "font-weight:400;";
        InnerCell = "padding:2px 6px;" + rowLine + "vertical-align:top;";
        Note = "padding:6px 8px;font-size:12px;font-weight:400;text-align:left;" + mutedColor;
        Link = Declare("color", Base("--hfx-color-accent", theme.Accent, LightTheme.Accent, DarkTheme.Accent));
        Hidden = mutedColor + "font-weight:400;font-size:11px;";
        MonoCell = "font-family:ui-monospace,Consolas,monospace;" + (_variables ? "font-family:var(--hfx-font-mono,ui-monospace,Consolas,monospace);" : string.Empty);
    }

    internal string Table { get; }

    internal string Caption { get; }

    internal string Header { get; }

    /// <summary>A heading or a totals cell among the rows, which keeps one look under every header style.</summary>
    internal string Section { get; }

    internal string Cell { get; }

    internal string Detail { get; }

    internal string DetailCaption { get; }

    internal string InnerTable { get; }

    internal string InnerHeader { get; }

    internal string PropertyName { get; }

    internal string InnerCell { get; }

    internal string Note { get; }

    internal string Link { get; }

    internal string Hidden { get; }

    /// <summary>The background of the next row: a tint for every second one when the rows are striped, otherwise nothing.</summary>
    internal string NextRow() => _striped && _row++ % 2 == 1 ? Declare("background", _stripe) : string.Empty;

    private string HeaderStyle(CanopyHeaderStyle style) => style switch {
        CanopyHeaderStyle.Rule => Declare("background", _surface) + Declare("color", _text) + Border("border-bottom", _text) + "border-bottom-width:2px;",
        CanopyHeaderStyle.Quiet => Declare("background", _surface) + Declare("color", _muted) + Border("border-bottom", _line) + "font-weight:400;",
        CanopyHeaderStyle.Solid => Declare("background", _text) + Declare("color", _surface) + Border("border-bottom", _text),
        _ => string.Empty
    };

    /// <summary>The monospace font of a <see cref="CanopyColumn.Monospace"/> column's cells.</summary>
    internal string MonoCell { get; }

    /// <summary>The <c>color</c> declaration of a toned cell, or an empty string for a tone that keeps the normal colour.</summary>
    internal string ToneColor(Tone tone) {
        if (tone.WireName() == null) {
            return string.Empty;
        }

        if (!_toneColors.TryGetValue(tone.WireName()!, out var style)) {
            if (tone == Tone.Neutral) {
                style = string.Empty;
            } else if (tone.IsBuiltIn()) {
                style = Declare("color", BuiltIn(tone));
            } else {
                // A host tone takes the colour of the options and, with theme variables, the one the page defines; a
                // page that defines none leaves the normal text colour.
                var literal = HostColor(tone);
                style = (literal == null ? string.Empty : "color:" + literal + ";")
                    + (_variables ? "color:" + HostVariable(tone, literal ?? "inherit") + ";" : string.Empty);
            }

            _toneColors[tone.WireName()!] = style;
        }

        return style;
    }

    /// <summary>The style of a badge: the tone's colour on the tint the runtime gives it, inside a line that keeps the pill visible where backgrounds are dropped.</summary>
    internal string Badge(Tone tone) {
        var name = tone.WireName() ?? string.Empty;
        if (!_badges.TryGetValue(name, out var style)) {
            Ink text;
            Ink background;
            if (tone.WireName() == null || tone == Tone.Neutral) {
                text = _text;
                background = _quiet;
            } else if (tone == Tone.Muted) {
                text = _muted;
                background = _quiet;
            } else if (tone.IsBuiltIn()) {
                text = BuiltIn(tone);
                var status = tone.WireName() == "success" ? "good" : tone.WireName() == "warning" ? "warn" : tone.WireName() == "danger" ? "bad" : "info";
                background = Role("--hfx-color-status-" + status + "-bg", Mix(text, 12, _surface));
            } else {
                var literal = HostColor(tone);
                text = new Ink(literal ?? _text.Literal, _variables ? HostVariable(tone, literal ?? _text.Css!) : null);
                // The page can name the badge background of its tone; otherwise it is the tint of the tone's colour,
                // or of the text colour for a tone nobody gave one, as in the runtime.
                var tint = Mix(text, 12, _surface);
                background = new Ink(tint.Literal, _variables ? "var(--hfx-color-status-" + tone.WireName() + "-bg," + tint.Css + ")" : null);
            }

            style = BadgeShape + Border("border", _line) + Declare("background", background) + Declare("color", text);
            _badges[name] = style;
        }

        return style;
    }

    /// <summary>The colour of one of the five coloured tones CanopyX ships.</summary>
    private Ink BuiltIn(Tone tone) {
        switch (tone.WireName()) {
            case "info":
                return Base("--hfx-color-status-info-fg", _options.Theme.Info, LightTheme.Info, DarkTheme.Info);
            case "success":
                return Base("--hfx-color-status-good-fg", _options.Theme.Success, LightTheme.Success, DarkTheme.Success);
            case "warning":
                return Base("--hfx-color-status-warn-fg", _options.Theme.Warning, LightTheme.Warning, DarkTheme.Warning);
            case "danger":
                return Base("--hfx-color-status-bad-fg", _options.Theme.Danger, LightTheme.Danger, DarkTheme.Danger);
            default:
                return _muted;
        }
    }

    /// <summary>The colour the options give a host tone, or null.</summary>
    /// <exception cref="InvalidOperationException">The colour is not a hex colour.</exception>
    private string? HostColor(Tone tone) {
        if (!_options.ToneColors.TryGetValue(tone, out var color)) {
            return null;
        }

        // The value goes into an inline style.
        if (!CanopyStaticTheme.IsHexColor(color)) {
            throw new InvalidOperationException("The colour of tone '" + tone.WireName() + "' must be # followed by three or six hex digits.");
        }

        return color;
    }

    /// <summary>The theme's colour of a host tone, <c>--hfx-color-status-&lt;name&gt;-fg</c> as the runtime reads it. A tone name is safe in a style.</summary>
    private static string HostVariable(Tone tone, string fallback) => "var(--hfx-color-status-" + tone.WireName() + "-fg," + fallback + ")";

    /// <summary>Reads a base role, using both standalone palettes only when the options select a complete preset.</summary>
    private Ink Base(string variable, string literal, string light, string dark) =>
        new Ink(literal, _variables ? "var(" + variable + "," + (_adaptive ? "light-dark(" + light + "," + dark + ")" : literal) + ")" : null);

    private static bool IsPalette(CanopyStaticTheme theme, CanopyStaticTheme preset) =>
        string.Equals(theme.Surface, preset.Surface, StringComparison.OrdinalIgnoreCase)
        && string.Equals(theme.Text, preset.Text, StringComparison.OrdinalIgnoreCase)
        && string.Equals(theme.Line, preset.Line, StringComparison.OrdinalIgnoreCase)
        && string.Equals(theme.Accent, preset.Accent, StringComparison.OrdinalIgnoreCase)
        && string.Equals(theme.Info, preset.Info, StringComparison.OrdinalIgnoreCase)
        && string.Equals(theme.Success, preset.Success, StringComparison.OrdinalIgnoreCase)
        && string.Equals(theme.Warning, preset.Warning, StringComparison.OrdinalIgnoreCase)
        && string.Equals(theme.Danger, preset.Danger, StringComparison.OrdinalIgnoreCase);

    /// <summary>Reads a semantic role while retaining the inline literal for email and Word.</summary>
    private Ink Role(string variable, Ink fallback) => new Ink(fallback.Literal, _variables ? "var(" + variable + "," + fallback.Css + ")" : null);

    /// <summary><c>color-mix(in srgb, a percent%, b)</c>, as a literal and, with theme variables, as that expression.</summary>
    private Ink Mix(Ink a, double percent, Ink b) => new Ink(
        "#" + Channel(a.Literal, b.Literal, 0, percent) + Channel(a.Literal, b.Literal, 1, percent) + Channel(a.Literal, b.Literal, 2, percent),
        _variables ? "color-mix(in srgb," + a.Css + " " + percent.ToString(CultureInfo.InvariantCulture) + "%," + b.Css + ")" : null);

    private static string Channel(string a, string b, int channel, double percent) =>
        ((int)Math.Round((Value(a, channel) * percent + Value(b, channel) * (100 - percent)) / 100.0, MidpointRounding.AwayFromZero)).ToString("x2", CultureInfo.InvariantCulture);

    /// <summary>One channel of <c>#rgb</c> or <c>#rrggbb</c>, from 0 to 255.</summary>
    private static int Value(string hex, int channel) => hex.Length == 4
        ? Convert.ToInt32(new string(hex[channel + 1], 2), 16)
        : Convert.ToInt32(hex.Substring(channel * 2 + 1, 2), 16);

    /// <summary>A declaration with the literal, then, with theme variables, the same property from the page's theme.</summary>
    private static string Declare(string property, Ink ink) =>
        property + ":" + ink.Literal + ";" + (ink.Css == null ? string.Empty : property + ":" + ink.Css + ";");

    private static string Border(string property, Ink ink) =>
        property + ":1px solid " + ink.Literal + ";" + (ink.Css == null ? string.Empty : property + "-color:" + ink.Css + ";");

    /// <summary>A colour as a hex literal and, with theme variables, as the CSS expression that follows the page's theme.</summary>
    private readonly struct Ink {
        internal Ink(string literal, string? css) {
            Literal = literal;
            Css = css;
        }

        internal string Literal { get; }

        internal string? Css { get; }
    }
}
