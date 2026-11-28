using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace CanopyX;

/// <summary>
/// The addresses a grid cell may link to, and the column URL templates that build them. The browser runtime applies the same
/// rules (<c>gridCellHref</c> in the grid runtime), so the static fallback and the interactive grid link the same cells.
/// </summary>
internal static class CanopyLinkAddress {
    internal const int MaxLength = 2048;

    /// <summary>
    /// Whether an address is an http or https address, a relative address, or a fragment (<c>#...</c>): 1 to 2,048 characters
    /// without spaces, controls or backslashes, and not protocol-relative (<c>//host</c>). Every other scheme, <c>javascript:</c>
    /// and <c>data:</c> among them, is refused.
    /// </summary>
    internal static bool IsSafe(string? url) {
        if (string.IsNullOrEmpty(url) || url!.Length > MaxLength) return false;
        foreach (var ch in url) if (char.IsWhiteSpace(ch) || char.IsControl(ch) || ch == '\\' || ch == '\ufeff') return false;
        if (url.StartsWith("//", StringComparison.Ordinal)) return false;
        var colon = url.IndexOf(':');
        var boundary = url.IndexOfAny(new[] { '/', '?', '#' });
        if (colon < 0 || boundary >= 0 && boundary < colon) return true;
        var scheme = url.Substring(0, colon);
        return scheme.Equals("http", StringComparison.OrdinalIgnoreCase) || scheme.Equals("https", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>The column ids a template names, in order; null when a brace is unbalanced or a placeholder is empty.</summary>
    internal static List<string>? Placeholders(string template) {
        var names = new List<string>();
        for (var index = 0; index < template.Length; index++) {
            var ch = template[index];
            if (ch == '}') return null;
            if (ch != '{') continue;
            var end = template.IndexOf('}', index + 1);
            var open = template.IndexOf('{', index + 1);
            if (end < 0 || end == index + 1 || open >= 0 && open < end) return null;
            names.Add(template.Substring(index + 1, end - index - 1));
            index = end;
        }
        return names;
    }

    /// <summary>
    /// Whether a template can only produce safe addresses: its literal text, with each placeholder standing for an encoded value,
    /// passes <see cref="IsSafe"/>. Encoded values never contain <c>:</c> or <c>/</c>, so they cannot add a scheme.
    /// </summary>
    internal static bool IsSafeTemplate(string template) {
        if (template.Length == 0 || template.Length > MaxLength || Placeholders(template) is not { } names) return false;
        var probe = new StringBuilder(template.Length);
        for (var index = 0; index < template.Length; index++) {
            if (template[index] == '{') { probe.Append('x'); index = template.IndexOf('}', index); }
            else probe.Append(template[index]);
        }
        return IsSafe(probe.ToString()) && names.Count <= 16;
    }

    /// <summary>
    /// Expands a template with the raw values of a row, each encoded as a URI component; null when a value is missing or the
    /// result is not a safe address.
    /// </summary>
    internal static string? Expand(string template, Func<string, CanopyCell?> cell) {
        var result = new StringBuilder(template.Length + 32);
        for (var index = 0; index < template.Length; index++) {
            if (template[index] != '{') { result.Append(template[index]); continue; }
            var end = template.IndexOf('}', index);
            var raw = RawText(cell(template.Substring(index + 1, end - index - 1))?.Value);
            if (string.IsNullOrEmpty(raw) || raw!.Length > MaxLength || !CanopyIdentifiers.IsWellFormed(raw)) return null;
            result.Append(Uri.EscapeDataString(raw));
            index = end;
        }
        var url = result.ToString();
        return IsSafe(url) ? url : null;
    }

    /// <summary>A raw cell value as a placeholder writes it, the way the browser reads the value from the protocol.</summary>
    private static string? RawText(object? value) => value switch {
        null => null,
        string text => text,
        bool flag => flag ? "true" : "false",
        long whole => whole.ToString(CultureInfo.InvariantCulture),
        double real => double.IsNaN(real) || double.IsInfinity(real) ? null : CanopyNumericValues.FormatNumber(real),
        decimal exact => CanopyNumericValues.FormatNumber(CanopyNumericValues.DecimalToDouble(exact)),
        DateTime date => CanopyCell.FormatIso(date),
        _ => Convert.ToString(value, CultureInfo.InvariantCulture)
    };
}
