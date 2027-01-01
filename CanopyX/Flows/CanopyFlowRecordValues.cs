using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;

namespace CanopyX;

/// <summary>The canonical values of records fields (rows of typed cells) and pick fields (chosen records as <c>{ id, label }</c>).</summary>
internal static class CanopyFlowRecordValues {
    private const int MaxCellText = 4096;

    /// <summary>The nested rows one records answer holds across all of its rows.</summary>
    private const int MaxNestedRows = 20000;

    /// <summary>The nested rows a stored, held value may have instead.</summary>
    private const int MaxHeldNestedRows = 100000;

    /// <summary>A records answer: at most 1,000 rows, each an object of the field's columns (every column, in column order).</summary>
    internal static object? Canonical(CanopyFlowField field, object value, out string? error) => Canonical(field, value, false, out _, out error);

    /// <summary>
    /// A records value; a <paramref name="stored"/> one may also hold cells outside their limits (a select value that is not an
    /// option, text over 4,096 characters, a list cell as a held list holds it), and <paramref name="held"/> says whether it does.
    /// </summary>
    internal static object? Canonical(CanopyFlowField field, object value, bool stored, out bool held, out string? error) =>
        CanonicalRows(new Cells(field.Columns), value, nestedMax: null, stored, new NestedRows(), out held, out error);

    private static object? CanonicalRows(Cells columns, object value, int? nestedMax, bool stored, NestedRows nestedRows, out bool held, out string? error) {
        error = null;
        held = false;
        if (value is string || !(value is IEnumerable rows) ||
            nestedMax.HasValue && IsObject(value)) {
            error = "must be a list of rows.";
            return null;
        }
        var max = nestedMax ?? CanopyFlowValues.MaxItems;
        var heldMax = nestedMax.HasValue ? CanopyFlowStoredValues.MaxHeldItems : CanopyFlowValues.MaxItems;
        var result = new List<object>();
        foreach (var row in rows) {
            if (nestedMax.HasValue && ++nestedRows.Count > MaxNestedRows) {
                var total = stored ? MaxHeldNestedRows : MaxNestedRows;
                if (nestedRows.Count > total) {
                    error = "brings the field to more than " + total.ToString(System.Globalization.CultureInfo.InvariantCulture) + " nested rows.";
                    return null;
                }

                held = true;
            }

            if (!(Entries(row) is IEnumerable<KeyValuePair<string, object?>> entries)) { error = "must be a list of rows, each an object of its columns."; return null; }
            // Every column, in column order.
            var record = new Dictionary<string, object?>(columns.Order.Count, StringComparer.Ordinal);
            foreach (var column in columns.Order) if (column.Kind != CanopyFlowRecordColumnKind.Secret) record[column.Id] = null;
            foreach (var entry in entries) {
                if (!columns.ById.TryGetValue(entry.Key, out var rules)) { error = "has a row with the unknown column '" + entry.Key + "'."; return null; }
                if (rules.Kind == CanopyFlowRecordColumnKind.Secret) { error = "cannot contain a secret cell in its values."; return null; }
                if (entry.Value == null) continue;
                if (rules.Hidden) {
                    record[entry.Key] = Opaque(entry.Value, 0, out var shape);
                    if (shape != null) { error = "has a row whose " + entry.Key + " " + shape; return null; }
                    continue;
                }
                var cell = rules.Field;
                if (nestedMax.HasValue && cell.Kind == CanopyFlowFieldKind.List && IsObject(entry.Value)) {
                    error = "has a row whose " + entry.Key + " must be a list of texts.";
                    return null;
                }
                object? canonical;
                string? problem;
                if (cell.Kind == CanopyFlowFieldKind.Records) {
                    canonical = CanonicalRows(rules.Nested!, entry.Value, cell.MaxItems ?? CanopyFlowRecordColumn.DefaultMaxItems, stored, nestedRows, out var nestedHeld, out problem);
                    held |= nestedHeld;
                } else {
                    canonical = CanopyFlowValues.TryCanonical(cell, entry.Value, out problem);
                }
                if (problem != null && stored && (canonical = CanopyFlowStoredValues.Held(cell, entry.Value)) != null) { problem = null; held = true; }
                if (problem != null) { error = "has a row whose " + entry.Key + " " + problem; return null; }
                // Text cells hold at most 4,096 characters, as the browser's records editor accepts.
                if (canonical is string text && cell.Kind == CanopyFlowFieldKind.Text && text.Length > MaxCellText) {
                    if (!stored) { error = "has a row whose " + entry.Key + " is longer than 4096 characters."; return null; }
                    held = true;
                }

                problem = CellShape(rules.Kind, cell, canonical);
                if (problem != null && stored && rules.Kind == CanopyFlowRecordColumnKind.List) { problem = null; held = true; }
                if (problem != null) { error = "has a row whose " + entry.Key + " " + problem; return null; }
                record[entry.Key] = canonical;
            }

            result.Add(record);
            if (result.Count > max) {
                if (!stored || result.Count > heldMax) {
                    error = "holds at most " + (stored ? heldMax : max).ToString(System.Globalization.CultureInfo.InvariantCulture) + " rows.";
                    return null;
                }
                held = true;
            }
        }

        return result;
    }

    /// <summary>The value rules of one set of columns, built once per value however many rows and nested lists it has.</summary>
    private sealed class Cells {
        internal Cells(IList<CanopyFlowRecordColumn> columns) {
            Order = columns;
            foreach (var column in columns) {
                var field = column.CellField();
                ById[column.Id] = new Cell(field, column.Kind, field.Kind == CanopyFlowFieldKind.Records ? new Cells(field.Columns) : null, column.IsHidden);
            }
        }

        internal IList<CanopyFlowRecordColumn> Order { get; }
        internal Dictionary<string, Cell> ById { get; } = new Dictionary<string, Cell>(StringComparer.Ordinal);
    }

    private sealed class Cell {
        internal Cell(CanopyFlowField field, CanopyFlowRecordColumnKind kind, Cells? nested, bool hidden) { Field = field; Kind = kind; Nested = nested; Hidden = hidden; }

        internal bool Hidden { get; }

        internal CanopyFlowField Field { get; }
        internal CanopyFlowRecordColumnKind Kind { get; }
        internal Cells? Nested { get; }
    }

    /// <summary>The nested rows read so far, across every row of one value.</summary>
    private sealed class NestedRows { internal int Count; }

    /// <summary>A hidden cell: any JSON value, copied in the shapes the writer writes, at most 32 levels deep.</summary>
    private static object? Opaque(object? value, int depth, out string? problem) {
        problem = null;
        if (depth > 32) { problem = "is nested more than 32 levels deep."; return null; }
        if (value == null) return null;
        if (CanopyFlowValues.TryScalar(value, out var scalar)) return scalar;
        // Any finite JSON number, also one past the range a field's number keeps exact; a whole number keeps every digit.
        if (value is long whole) return whole;
        if (value is ulong large && large <= long.MaxValue) return (long)large;
        if (value is double or float or decimal or long or ulong && CanopyNumericValues.ToDouble(value) is var number && !double.IsNaN(number) && !double.IsInfinity(number)) return number;
        if (IsObject(value) && Entries(value) is IEnumerable<KeyValuePair<string, object?>> entries) {
            var map = new Dictionary<string, object?>(StringComparer.Ordinal);
            foreach (var entry in entries) {
                map[entry.Key] = Opaque(entry.Value, depth + 1, out problem);
                if (problem != null) return null;
            }
            return map;
        }
        if (!(value is string) && value is IEnumerable items) {
            var list = new List<object?>();
            foreach (var item in items) {
                list.Add(Opaque(item, depth + 1, out problem));
                if (problem != null) return null;
            }
            return list;
        }
        problem = "must be a JSON value.";
        return null;
    }

    /// <summary>What the column kinds add to their field kind's value: whole bytes, and list items as long as text cells and among the options, when there are any.</summary>
    private static string? CellShape(CanopyFlowRecordColumnKind kind, CanopyFlowField cell, object? canonical) {
        if (kind == CanopyFlowRecordColumnKind.ByteSize && canonical is double bytes && (bytes < 0 || Math.Floor(bytes) != bytes)) return "must be a whole number of bytes, zero or more.";
        if (kind == CanopyFlowRecordColumnKind.List && canonical is IList items) {
            foreach (var item in items) if (item is string line && line.Length > MaxCellText) return "has an item longer than 4096 characters.";
            if (cell.Options.Count > 0) foreach (var item in items) if (!cell.Options.Any(option => Equals(option.Value, item))) return "has an item that is not one of its options.";
        }

        return null;
    }

    /// <summary>A pick answer: at most 1,000 distinct records, each <c>{ id, label }</c>.</summary>
    internal static object? CanonicalPick(object value, out string? error) {
        error = null;
        if (value is string || !(value is IEnumerable items)) { error = "must be a list of chosen records."; return null; }
        var result = new List<object>();
        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in items) {
            string? id = null, label = null;
            var other = false;
            if (Entries(item) is IEnumerable<KeyValuePair<string, object?>> entries) {
                foreach (var entry in entries) {
                    if (entry.Key == "id") id = entry.Value as string;
                    else if (entry.Key == "label") label = entry.Value as string;
                    else other = true;
                }
            }

            if (other || id == null || id.Length == 0 || id.Length > 256 || label == null || label.Length > 400 || !ids.Add(id)) { error = "must be distinct records of { id, label }."; return null; }
            result.Add(new Dictionary<string, object?>(StringComparer.Ordinal) { ["id"] = id, ["label"] = label });
            if (result.Count > CanopyFlowValues.MaxItems) { error = "holds at most 1000 records."; return null; }
        }

        return result;
    }

    /// <summary>The ids of a canonical pick answer, as conditions read it.</summary>
    internal static List<object?> PickIds(object? canonical) {
        var ids = new List<object?>();
        if (canonical is IEnumerable items) foreach (var item in items) if (item is IDictionary<string, object?> record && record.TryGetValue("id", out var id)) ids.Add(id);
        return ids;
    }

    private static bool IsObject(object value) => value is IDictionary || value is IReadOnlyDictionary<string, object?> || value is IReadOnlyDictionary<string, string>;

    private static IEnumerable<KeyValuePair<string, object?>>? Entries(object? row) {
        switch (row) {
            case IDictionary<string, object?> map: return map;
            case IReadOnlyDictionary<string, object?> map: return map;
            case IDictionary<string, string> texts: { var list = new List<KeyValuePair<string, object?>>(); foreach (var entry in texts) list.Add(new KeyValuePair<string, object?>(entry.Key, entry.Value)); return list; }
            default: return null;
        }
    }
}