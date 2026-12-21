using System;
using System.Collections.Generic;

namespace CanopyX;

/// <summary>Typed access to parsed contract JSON (<see cref="Json.CanopyJsonReader"/>) that rejects unknown properties and wrong types.</summary>
internal static class CanopyFlowContract {
    private static readonly object?[] Empty = new object?[0];

    /// <summary>The node as an object whose properties are all among <paramref name="allowed"/>.</summary>
    internal static Dictionary<string, object?> Object(object? node, string what, params string[] allowed) {
        if (!(node is Dictionary<string, object?> map)) throw new InvalidOperationException(what + " must be an object.");
        foreach (var name in map.Keys) {
            if (Array.IndexOf(allowed, name) < 0) throw new InvalidOperationException(what + " has the unknown property '" + name + "'.");
        }

        return map;
    }

    internal static bool Has(Dictionary<string, object?> map, string name) => map.ContainsKey(name);

    /// <summary>An optional text property; null when it is missing.</summary>
    internal static string? Text(Dictionary<string, object?> map, string name, string what) {
        if (!map.TryGetValue(name, out var value)) return null;
        return value as string ?? throw new InvalidOperationException(what + " needs text in '" + name + "'.");
    }

    internal static string RequiredText(Dictionary<string, object?> map, string name, string what) =>
        Text(map, name, what) ?? throw new InvalidOperationException(what + " needs '" + name + "'.");

    /// <summary>An optional boolean property; null when it is missing.</summary>
    internal static bool? Boolean(Dictionary<string, object?> map, string name, string what) {
        if (!map.TryGetValue(name, out var value)) return null;
        return value is bool flag ? flag : throw new InvalidOperationException(what + " needs true or false in '" + name + "'.");
    }

    /// <summary>An optional whole number property within <see cref="int"/>; null when it is missing.</summary>
    internal static int? Integer(Dictionary<string, object?> map, string name, string what) {
        if (!map.TryGetValue(name, out var value)) return null;
        if (value is long whole && whole >= int.MinValue && whole <= int.MaxValue) return (int)whole;
        // JSON has one number type: 2.0 and 2e0 are the same whole number as 2, as the schema and the browser read them.
        if (value is double real && real == Math.Floor(real) && real >= int.MinValue && real <= int.MaxValue) return (int)real;
        throw new InvalidOperationException(what + " needs a whole number in '" + name + "'.");
    }

    /// <summary>An optional finite number property; null when it is missing.</summary>
    internal static double? Number(Dictionary<string, object?> map, string name, string what) {
        if (!map.TryGetValue(name, out var value)) return null;
        if (value is long whole) return whole;
        if (value is double real) return real;
        throw new InvalidOperationException(what + " needs a number in '" + name + "'.");
    }

    /// <summary>An optional array property of at most <paramref name="max"/> items; empty when it is missing.</summary>
    internal static IList<object?> Items(Dictionary<string, object?> map, string name, string what, int max) {
        if (!map.TryGetValue(name, out var value)) return Empty;
        if (!(value is List<object?> list)) throw new InvalidOperationException(what + " needs an array in '" + name + "'.");
        if (list.Count > max) throw new InvalidOperationException(what + " holds more than " + max + " items in '" + name + "'.");
        return list;
    }

    /// <summary>Writes parsed contract JSON back: objects, arrays, text, numbers, booleans and null.</summary>
    // anyNumber writes any finite number, as a stored draft keeps a hidden records cell's JSON as it came.
    internal static void WriteNode(Json.CanopyJsonWriter writer, object? node, bool anyNumber = false) {
        switch (node) {
            case null: writer.Null(); break;
            case string text: writer.String(text); break;
            case bool flag: writer.Boolean(flag); break;
            case long whole: if (anyNumber) writer.AnyNumber(whole); else writer.Number(whole); break;
            case double real: if (anyNumber) writer.AnyNumber(real); else writer.Number(real); break;
            case Dictionary<string, object?> map:
                writer.BeginObject();
                foreach (var entry in map) { writer.Name(entry.Key); WriteNode(writer, entry.Value, anyNumber); }
                writer.EndObject();
                break;
            case List<object?> list:
                writer.BeginArray();
                foreach (var item in list) WriteNode(writer, item, anyNumber);
                writer.EndArray();
                break;
            default: throw new InvalidOperationException("A contract value must be JSON.");
        }
    }

    /// <summary>Picks the enum member whose wire name is the text.</summary>
    internal static T Choose<T>(string? text, string what, string name, params (string Wire, T Value)[] members) {
        foreach (var member in members) if (member.Wire == text) return member.Value;
        throw new InvalidOperationException(what + " has an unknown value in '" + name + "'.");
    }
}
