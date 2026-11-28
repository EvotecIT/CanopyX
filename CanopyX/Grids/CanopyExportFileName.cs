using System;
using System.Text.RegularExpressions;

namespace CanopyX;

/// <summary>Checks an author's suggested export file name: the same safe basename the browser accepts for reporting exports.</summary>
internal static class CanopyExportFileName {
    private static readonly Regex Unsafe = new Regex("[\\\\/:*?\"<>|\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069]", RegexOptions.CultureInvariant);
    private static readonly Regex Reserved = new Regex("^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\\.|$)", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);

    internal static string? Check(string? value, string parameter) {
        if (value == null) return null;
        if (value.Length == 0 || value.Length > 100 || value != value.Trim() || Unsafe.IsMatch(value) || value.StartsWith(".", StringComparison.Ordinal) ||
            value.EndsWith(".", StringComparison.Ordinal) || Reserved.IsMatch(value) || !CanopyIdentifiers.IsWellFormed(value))
            throw new ArgumentException("An export file name is a basename of 1 to 100 characters without path separators, control or bidirectional formatting characters, surrounding spaces, a leading or trailing dot or a reserved device name.", parameter);
        return value;
    }
}
