using System;
using System.Collections.Generic;
using CanopyX.Json;

namespace CanopyX;

/// <summary>Identifies a row in the original records list, by typed key or by zero-based position.</summary>
public sealed class CanopyFlowRecordRow {
    private static readonly char[] KeyWhitespace = "\t\n\v\f\r \u0085\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff".ToCharArray();

    internal static bool IsBlankKey(string text) => text.Trim(KeyWhitespace).Length == 0;

    private CanopyFlowRecordRow(object? key, int? index) { Key = key; Index = index; }

    /// <summary>Gets the original scalar key of a keyed row.</summary>
    public object? Key { get; }

    /// <summary>Gets the original position of an unkeyed row.</summary>
    public int? Index { get; }

    /// <summary>Addresses a keyed row. The key is compared by value and type.</summary>
    public static CanopyFlowRecordRow ByKey(object key) {
        if (!CanopyFlowValues.TryScalar(key, out var scalar) || scalar is string text && IsBlankKey(text))
            throw new ArgumentException("A record row key must be a nonblank scalar.", nameof(key));
        return new CanopyFlowRecordRow(scalar, null);
    }

    /// <summary>Addresses an unkeyed row by zero-based position in the baseline.</summary>
    public static CanopyFlowRecordRow AtIndex(int index) => index >= 0
        ? new CanopyFlowRecordRow(null, index) : throw new ArgumentOutOfRangeException(nameof(index));

    internal static CanopyFlowRecordRow Read(object? node) {
        if (node is Dictionary<string, object?> map && map.Count == 1) {
            if (map.TryGetValue("index", out var index) && index is long number && number >= 0 && number <= int.MaxValue)
                return AtIndex((int)number);
            if (map.TryGetValue("key", out var key) && key != null && CanopyFlowValues.TryScalar(key, out var scalar) &&
                !(scalar is string text && IsBlankKey(text))) return ByKey(scalar);
        }

        throw new InvalidOperationException("A record row address has a nonblank key or a zero-based baseline index.");
    }

    internal void Write(CanopyJsonWriter writer) {
        writer.BeginObject();
        if (Index.HasValue) writer.Property("index", Index.Value);
        else { writer.Name("key"); CanopyFlowValues.Write(writer, Key); }
        writer.EndObject();
    }
}
