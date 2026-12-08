using System;
using System.Collections;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace CanopyX;

/// <summary>
/// The rules of file fields, as the browser's flow-file part applies them: the settings a field takes, the shape of its answer
/// (a list of <c>{ name, type, size, data }</c> with the bytes in standard base64) and which files it accepts.
/// </summary>
internal static class CanopyFlowFileValues {
    /// <summary>The largest file limit a field can set: 8 MiB, whose base64 leaves room in the 16 MiB a flow request holds at most.</summary>
    internal const long MaxFileBytes = 8388608;

    /// <summary>The file limit of a field that sets none: 4 MiB.</summary>
    internal const long DefaultMaxBytes = 4194304;

    /// <summary>The most files a field takes.</summary>
    internal const int MaxFiles = 20;

    /// <summary>The most accepted types a field lists.</summary>
    internal const int MaxAccept = 20;

    // An extension (.pem, .tar.gz) or a MIME type whose subtype may be * (image/*), as FLOW_FILE_ACCEPT in 10-flow-file.js.
    private static readonly Regex AcceptShape = new Regex(@"^(?:\.[A-Za-z0-9][A-Za-z0-9._+-]{0,31}|[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}/(?:\*|[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}))\z", RegexOptions.CultureInvariant);
    private static readonly Regex Base64 = new Regex(@"^[A-Za-z0-9+/]*={0,2}\z", RegexOptions.CultureInvariant);
    private static readonly string[] Keys = { "name", "type", "size", "data" };

    /// <summary>The limit a field applies to each file.</summary>
    internal static long Limit(CanopyFlowField field) => field.MaxBytes ?? DefaultMaxBytes;

    /// <summary>The most files a field takes: one, or its <see cref="CanopyFlowField.MaxItems"/> up to 20 when it takes several.</summary>
    internal static int MostFiles(CanopyFlowField field) => field.Multiple ? field.MaxItems ?? MaxFiles : 1;

    /// <summary>Checks the file settings: only a file field has them, and a file field has no parameter, setting path, default or more than 20 files.</summary>
    internal static void ValidateField(CanopyFlowField field, string what) {
        if (field.Kind != CanopyFlowFieldKind.File) {
            if (field.Accept.Count > 0 || field.MaxBytes.HasValue || field.Multiple) throw new InvalidOperationException(what + ": accepted types, a file limit and multiple apply to file fields.");
            return;
        }

        if (field.Parameter != null || field.Path != null || field.Default != null) throw new InvalidOperationException(what + ": a file field has no parameter, setting path or default.");
        if (field.Accept.Count > MaxAccept) throw new InvalidOperationException(what + " accepts more than 20 types.");
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var type in field.Accept) {
            if (type == null || !AcceptShape.IsMatch(type)) throw new InvalidOperationException(what + " accepts '" + type + "', which is not a MIME type such as application/pdf, a wildcard such as image/*, or an extension such as .pem.");
            if (!seen.Add(type)) throw new InvalidOperationException(what + " accepts '" + type + "' twice.");
        }

        if (field.MinItems > MaxFiles || field.MaxItems > MaxFiles) throw new InvalidOperationException(what + " takes at most 20 files.");
    }

    /// <summary>Whether a field accepts a file: an extension matches the end of its name in any case, a MIME type its type exactly or by a * subtype.</summary>
    internal static bool Accepts(CanopyFlowField field, string name, string type) {
        if (field.Accept.Count == 0) return true;
        foreach (var rule in field.Accept) {
            if (rule.StartsWith(".", StringComparison.Ordinal)) {
                if (name.Length > rule.Length && name.EndsWith(rule, StringComparison.OrdinalIgnoreCase)) return true;
            } else if (rule.EndsWith("/*", StringComparison.Ordinal)) {
                if (type.StartsWith(rule.Substring(0, rule.Length - 1), StringComparison.OrdinalIgnoreCase)) return true;
            } else if (string.Equals(type, rule, StringComparison.OrdinalIgnoreCase)) {
                return true;
            }
        }

        return false;
    }

    /// <summary>A file field's answer in canonical form (a list of <c>{ name, type, size, data }</c>), or null with the reason.</summary>
    internal static object? Canonical(CanopyFlowField field, object value, out string? error) {
        error = "must be a list of files: { name, type, size, data } with the bytes in base64.";
        if (value is string || value is IDictionary || !(value is IEnumerable items)) return null;
        var files = new List<object>();
        foreach (var item in items) {
            if (files.Count >= (field.Multiple ? MaxFiles : 1)) { error = field.Multiple ? "holds at most 20 files." : "holds at most one file."; return null; }
            var file = ReadFile(item);
            if (file == null) return null;
            files.Add(file);
        }

        error = null;
        return files;
    }

    private static Dictionary<string, object?>? ReadFile(object? item) {
        if (!(item is IDictionary<string, object?> map) || map.Count != Keys.Length) return null;
        foreach (var key in Keys) if (!map.ContainsKey(key)) return null;
        if (!(map["name"] is string name) || !IsName(name) || !(map["type"] is string type) || type.Length > 255 || HasControl(type)) return null;
        if (map["size"] is bool || map["size"] is string || !CanopyFlowValues.TryScalar(map["size"], out var number) || !(number is double size) ||
            size < 0 || size > MaxFileBytes || Math.Floor(size) != size) return null;
        if (!(map["data"] is string data) || !IsBase64Of(data, (long)size)) return null;
        return new Dictionary<string, object?>(StringComparer.Ordinal) { ["name"] = name, ["type"] = type, ["size"] = size, ["data"] = data };
    }

    /// <summary>A file name without a path: 1 to 255 characters, no slashes and no control characters.</summary>
    private static bool IsName(string name) => name.Length >= 1 && name.Length <= 255 && name.IndexOf('/') < 0 && name.IndexOf('\\') < 0 && !HasControl(name);

    private static bool HasControl(string text) {
        foreach (var ch in text) if (ch < ' ') return true;
        return false;
    }

    /// <summary>Whether text is standard base64 (with padding) of exactly <paramref name="size"/> bytes.</summary>
    private static bool IsBase64Of(string data, long size) {
        if (data.Length != (size + 2) / 3 * 4 || !Base64.IsMatch(data)) return false;
        var padding = (int)((3 - size % 3) % 3);
        var trailing = 0;
        for (var index = data.Length - 1; index >= 0 && data[index] == '='; index--) trailing++;
        return trailing == padding;
    }
}
