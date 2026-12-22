using System.Text.RegularExpressions;

namespace CanopyX;

/// <summary>A bounded native pattern plus the browser's applicable input casing mode.</summary>
internal sealed class CanopyNativePattern {
    private readonly Regex? _pattern;
    private readonly string? _wildcard;
    private readonly bool _exact;

    internal CanopyNativePattern(Regex pattern, bool exact) { _pattern = pattern; _exact = exact; }

    /// <summary>A whole-text pattern where <c>*</c> stands for any text and <c>?</c> for one UTF-16 unit.</summary>
    internal CanopyNativePattern(string wildcard, bool exact) { _wildcard = exact ? wildcard : CanopyPattern.LowerNativeInput(wildcard); _exact = exact; }

    internal bool IsMatch(string text) => _pattern != null
        ? _pattern.IsMatch(_exact ? text : CanopyPattern.FoldNativeInput(text))
        : Wildcard(_wildcard!, _exact ? text : CanopyPattern.LowerNativeInput(text));

    // Only the last star ever takes more text, so the work is at most pattern times text and needs no time limit, which a
    // busy machine could reach on a simple pattern.
    private static bool Wildcard(string pattern, string text) {
        int at = 0, index = 0, star = -1, resume = 0;
        while (index < text.Length) {
            if (at < pattern.Length && pattern[at] == '*') { star = at++; resume = index; }
            else if (at < pattern.Length && (pattern[at] == '?' || pattern[at] == text[index])) { at++; index++; }
            else if (star >= 0) { at = star + 1; index = ++resume; }
            else return false;
        }
        while (at < pattern.Length && pattern[at] == '*') at++;
        return at == pattern.Length;
    }
}
