using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using CanopyX.Bundles;

namespace CanopyX.Data;

/// <summary>Reads the decoded URL parameters of a hosted tree's requests (see "Remote" in docs/data-protocol.md).</summary>
internal static class CanopyTreeRequestParser {
    internal static CanopyTreeQuery Query(string? json, CanopyTreeSchema schema, CanopyTreeLimits limits) {
        if (string.IsNullOrEmpty(json)) return CanopyTreeQuery.Default;
        if (json!.Length > limits.MaxQueryLength) throw CanopyRequestException.Limit("The view query is too long.");
        try {
            using var document = JsonDocument.Parse(json, new JsonDocumentOptions { MaxDepth = 4 });
            return Query(document.RootElement, schema);
        } catch (JsonException) {
            throw new CanopyRequestException(CanopyRequestError.InvalidJson, "The view query is not valid JSON.");
        } catch (InvalidOperationException) {
            // JsonElement reports text with unpaired surrogates this way.
            throw new CanopyRequestException(CanopyRequestError.InvalidJson, "The view query has invalid text.");
        }
    }

    private static CanopyTreeQuery Query(JsonElement root, CanopyTreeSchema schema) {
        var members = Members(root, "version", "sort", "filters");
        if (!members.TryGetValue("version", out var version) || version.ValueKind != JsonValueKind.Number || !version.TryGetInt32(out var number) || number != 1 ||
            !members.TryGetValue("sort", out var sort) || !members.TryGetValue("filters", out var filters) || filters.ValueKind != JsonValueKind.Array)
            throw CanopyRequestException.Document("The view query needs version 1, sort and filters.");
        string? column = null;
        var descending = false;
        if (sort.ValueKind != JsonValueKind.Null) {
            var parts = Members(sort, "column", "direction");
            column = Text(parts, "column");
            var direction = Text(parts, "direction");
            if (direction != "asc" && direction != "desc") throw new CanopyRequestException(CanopyRequestError.InvalidSort, "The sort direction must be asc or desc.");
            if (!schema.HasColumn(column)) throw new CanopyRequestException(CanopyRequestError.UnknownColumn, "The sort column is not available.");
            if (!schema.SortableColumns.Contains(column, StringComparer.Ordinal)) throw new CanopyRequestException(CanopyRequestError.InvalidSort, "The column is not sortable.");
            descending = direction == "desc";
        }

        var named = new HashSet<string>(StringComparer.Ordinal);
        foreach (var filter in filters.EnumerateArray()) {
            if (filter.ValueKind != JsonValueKind.String || !schema.Filters.Contains(filter.GetString()!, StringComparer.Ordinal) || !named.Add(filter.GetString()!))
                throw CanopyRequestException.Document("The view query names an unknown or repeated filter.");
        }

        // Declaration order makes equal filter sets one query, so their continuations are interchangeable.
        return new CanopyTreeQuery(column, descending, schema.Filters.Where(named.Contains).ToList());
    }

    private static Dictionary<string, JsonElement> Members(JsonElement element, params string[] allowed) {
        if (element.ValueKind != JsonValueKind.Object) throw CanopyRequestException.Document("The view query must hold objects.");
        var members = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        foreach (var member in element.EnumerateObject()) {
            if (Array.IndexOf(allowed, member.Name) < 0 || members.ContainsKey(member.Name)) throw CanopyRequestException.Document("The view query has an unknown or repeated member.");
            members.Add(member.Name, member.Value);
        }

        return members;
    }

    private static string Text(Dictionary<string, JsonElement> members, string name) =>
        members.TryGetValue(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString()! : throw CanopyRequestException.Document("The view query's sort needs a column and a direction.");

    /// <summary>An optional identifier; the browser sends an empty value where it has none.</summary>
    internal static string? Reference(string? value, string what, CanopyTreeLimits limits) {
        if (string.IsNullOrEmpty(value)) return null;
        if (value!.Length > limits.MaxReferenceLength) throw CanopyRequestException.Limit("The " + what + " is too long.");
        if (!CanopyIdentifiers.IsWellFormed(value)) throw CanopyRequestException.Document("The " + what + " is not well-formed text.");
        return value;
    }

    /// <summary>The distinct folded words of a search text; empty when it holds separators only.</summary>
    internal static List<string> Words(string? text, CanopyTreeSchema schema, CanopyTreeLimits limits) {
        if (text == null) throw CanopyRequestException.Document("The search needs a text.");
        if (text.Length > limits.MaxSearchLength) throw CanopyRequestException.Limit("The search text is too long.");
        if (!CanopyIdentifiers.IsWellFormed(text)) throw CanopyRequestException.Document("The search text is not well-formed.");
        if (text.Length < schema.SearchMinLength) throw CanopyRequestException.Document("The search text is too short.");
        var words = new List<string>();
        CanopySearchFolding.Words(text, words, new StringBuilder());
        words = words.Distinct(StringComparer.Ordinal).ToList();
        if (words.Count > limits.MaxSearchWords) throw CanopyRequestException.Limit("The search has too many words.");
        return words;
    }

    /// <summary>Splits a decoded ids parameter on commas, then decodes each id once more, so an id may hold a comma.</summary>
    internal static List<string> Ids(string? text, CanopyTreeLimits limits) {
        var ids = new List<string>();
        if (string.IsNullOrEmpty(text)) return ids;
        var seen = new HashSet<string>(StringComparer.Ordinal);
        // One part more than the limit shows that the list is too long without splitting all of it.
        foreach (var part in text!.Split(new[] { ',' }, limits.MaxCountIds + 1)) {
            if (ids.Count == limits.MaxCountIds || part.IndexOf(',') >= 0) throw CanopyRequestException.Limit("The request names too many nodes.");
            // Uri.UnescapeDataString leaves malformed escapes in place, so such an id finds nothing.
            var id = Reference(Uri.UnescapeDataString(part), "node id", limits) ?? throw CanopyRequestException.Document("The request has an empty node id.");
            if (!seen.Add(id)) throw CanopyRequestException.Document("The request repeats a node id.");
            ids.Add(id);
        }

        return ids;
    }
}
