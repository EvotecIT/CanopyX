using System;
using System.Collections;
using System.Collections.Generic;
using CanopyX.Json;

namespace CanopyX;

/// <summary>
/// Stored values outside a field's value limits (docs/flow.md#stored-values-outside-the-limits): an initial value the value
/// rules refuse, of a shape the browser can still show read-only. Such a value is held: the document writes it as stored and
/// lists its field in <c>held</c>, and an answer that gives it back unchanged keeps it. Held are a choice that is not one of
/// the field's options, a list over 1,000 items or with null items, and records cells of those kinds or with text over 4,096
/// characters, or nested records above their column limit. Everything else (a value of the wrong type, more than <see cref="MaxHeldItems"/> list items, more than 1,000
/// top-level records rows) is refused as before.
/// </summary>
internal static class CanopyFlowStoredValues {
    /// <summary>The most items a held list (a list field or a list cell of a records field) can carry.</summary>
    internal const int MaxHeldItems = 10000;

    /// <summary>A stored value in its canonical form, held or not; throws when even a held value cannot carry it.</summary>
    internal static object? Canonical(CanopyFlowField field, object? value, string what, out bool held) {
        held = false;
        if (value == null) return null;
        var canonical = TryCanonical(field, value, out var error, out held);
        if (error != null) throw new InvalidOperationException(what + " of field " + field.Id + " " + error);
        return canonical;
    }

    /// <summary>A stored value in its canonical form, or null with the reason in <paramref name="error"/>; <paramref name="held"/> when the value rules refuse it.</summary>
    internal static object? TryCanonical(CanopyFlowField field, object value, out string? error, out bool held) {
        held = false;
        var canonical = CanopyFlowValues.TryCanonical(field, value, out error);
        if (error == null) return canonical;
        object? kept;
        string? problem = null;
        if (field.Kind == CanopyFlowFieldKind.Records) kept = CanopyFlowRecordValues.Canonical(field, value, true, out held, out problem);
        else held = (kept = Held(field, value)) != null;
        if (!held || problem != null) { held = false; return null; }
        error = null;
        return kept;
    }

    /// <summary>The held form of a choice outside the options or of a list over its limits, or null when it cannot be held.</summary>
    internal static object? Held(CanopyFlowField field, object value) {
        switch (field.Kind) {
            case CanopyFlowFieldKind.Select:
            case CanopyFlowFieldKind.Choice:
            case CanopyFlowFieldKind.Lookup:
                return field.OptionsSource == CanopyFlowOptionsSource.Document && CanopyFlowValues.TryScalar(value, out var scalar) ? scalar : null;
            case CanopyFlowFieldKind.List: {
                if (value is string || !(value is IEnumerable items)) return null;
                var list = new List<object?>();
                foreach (var item in items) {
                    if (item != null && !(item is string) || list.Count >= MaxHeldItems) return null;
                    list.Add(item);
                }

                return list;
            }
            default: return null;
        }
    }

    /// <summary>
    /// A held answer: the canonical value of <paramref name="raw"/> when it is the field's held stored value unchanged, else
    /// null. An answer the value rules refuse is accepted only this way.
    /// </summary>
    internal static object? Unchanged(CanopyFlow flow, CanopyFlowField field, object raw) {
        if (!flow.Initial.TryGetValue(field.Id, out var stored) || stored == null) return null;
        // The host's own value first: an answer is read under the wider held limits only when that value is held.
        var initial = TryCanonical(field, stored, out var error, out var held);
        if (error != null || !held) return null;
        var answer = TryCanonical(field, raw, out error, out held);
        return error == null && held && Same(answer, initial) ? answer : null;
    }

    /// <summary>Whether two canonical values are the same, as their JSON.</summary>
    internal static bool Same(object? left, object? right) {
        var a = new CanopyJsonWriter(64);
        CanopyFlowValues.Write(a, left);
        var b = new CanopyJsonWriter(64);
        CanopyFlowValues.Write(b, right);
        return string.Equals(a.ToString(), b.ToString(), StringComparison.Ordinal);
    }
}
