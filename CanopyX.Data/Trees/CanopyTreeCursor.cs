using System;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace CanopyX.Data;

/// <summary>
/// The continuations of one list: an offset and a fingerprint of everything the offset depends on (view, revision, order,
/// filters and parent). An offset into any other list is refused as stale instead of answering a page with gaps.
/// </summary>
/// <remarks>The fingerprint detects a changed list; it grants nothing. A caller who forges one reads a page they could have paged to.</remarks>
internal sealed class CanopyTreeCursor {
    /// <summary>More than any continuation needs: an offset of up to ten digits, a dot and sixteen characters.</summary>
    internal const int MaxLength = 64;

    private readonly string _suffix;

    internal CanopyTreeCursor(string viewId, string revision, CanopyTreeQuery query, string? nodeRef) {
        var text = new StringBuilder();
        // Lengths keep the parts apart: no two different lists produce the same text.
        void Part(string? value) => text.Append(value == null ? -1 : value.Length).Append(':').Append(value);
        Part(viewId);
        Part(revision);
        Part(query.SortColumn);
        Part(query.Descending ? "desc" : "asc");
        foreach (var filter in query.Filters) Part(filter);
        Part(null);
        Part(nodeRef);
        byte[] hash;
        using (var sha = SHA256.Create()) hash = sha.ComputeHash(Encoding.UTF8.GetBytes(text.ToString()));
        _suffix = "." + Convert.ToBase64String(hash, 0, 12).Replace('+', '-').Replace('/', '_');
    }

    internal string At(int offset) => offset.ToString(CultureInfo.InvariantCulture) + _suffix;

    /// <summary>Reads the offset of a continuation of this list.</summary>
    /// <exception cref="CanopyRequestException">The text is not a continuation, or it continues another list or revision.</exception>
    internal int Read(string cursor) {
        var dot = cursor.IndexOf('.');
        if (dot < 1 || cursor.Length - dot != _suffix.Length ||
            !int.TryParse(cursor.Substring(0, dot), NumberStyles.None, CultureInfo.InvariantCulture, out var offset) || offset < 1)
            throw CanopyRequestException.Document("The continuation is not valid.");
        if (string.CompareOrdinal(cursor, dot, _suffix, 0, _suffix.Length) != 0) throw CanopyTreeHandler.Stale();
        return offset;
    }
}
