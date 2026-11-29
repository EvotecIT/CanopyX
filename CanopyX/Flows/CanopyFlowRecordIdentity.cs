using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace CanopyX;

/// <summary>Resolves row addresses against one canonical records list.</summary>
internal sealed class CanopyFlowRecordIdentity {
    internal const int MaxSecrets = 65536;
    private readonly IList? _rows;
    private readonly Dictionary<object, int>? _keys;
    private readonly bool _durationKey;

    internal CanopyFlowRecordIdentity(IList<CanopyFlowRecordColumn> columns, IList? rows, bool validateKeys = true) {
        _rows = rows;
        var key = validateKeys ? columns.FirstOrDefault(column => column.IsKey) : null;
        if (key == null) return;
        _durationKey = key.Kind == CanopyFlowRecordColumnKind.Duration;
        _keys = new Dictionary<object, int>();
        for (var i = 0; i < Count; i++) {
            var value = Cell(i, key.Id);
            if (!CanopyFlowValues.TryScalar(value, out var scalar) || scalar is string text && CanopyFlowRecordRow.IsBlankKey(text) || _keys.ContainsKey(scalar))
                throw new InvalidOperationException("Row keys must be nonblank and unique for records with secrets.");
            _keys.Add(scalar, i);
        }
    }

    internal int Count => _rows?.Count ?? 0;

    internal int Find(CanopyFlowRecordRow address) {
        if (_keys == null && address.Index is int index && index < Count) return index;
        var key = CanonicalAddress(address).Key;
        if (_keys != null && key != null && _keys.TryGetValue(key, out var at)) return at;
        throw new InvalidOperationException("A record secret address does not name a row in the baseline.");
    }

    internal CanopyFlowRecordRow CanonicalAddress(CanopyFlowRecordRow address) =>
        _durationKey && address.Key is string text && CanopyFlowValues.TryParseDuration(text, out var duration)
            ? CanopyFlowRecordRow.ByKey(CanopyFlowValues.FormatDuration(duration))
            : address;

    internal object? Cell(int index, string id) => index >= 0 && index < Count && _rows![index] is IDictionary<string, object?> row &&
        row.TryGetValue(id, out var value) ? value : null;

    internal static bool HasSecrets(IList<CanopyFlowRecordColumn> columns) =>
        columns.Any(column => column.Kind == CanopyFlowRecordColumnKind.Secret || column.Kind == CanopyFlowRecordColumnKind.Records && HasSecrets(column.Columns));

    internal static string RowPath(string prefix, int index) => prefix + "/" + index.ToString(CultureInfo.InvariantCulture);

    internal static HashSet<string> StoredPaths(CanopyFlow flow, IEnumerable<CanopyFlowField> fields) {
        var stored = new HashSet<string>(StringComparer.Ordinal);
        var markers = flow.StoredRecordSecrets.ToLookup(marker => marker?.FieldId, StringComparer.Ordinal);
        foreach (var field in fields) {
            if (field.Kind != CanopyFlowFieldKind.Records || !HasSecrets(field.Columns)) continue;
            var rows = new CanopyFlowRecordIdentity(field.Columns, Baseline(flow, field));
            var children = new Dictionary<string, CanopyFlowRecordIdentity>(StringComparer.Ordinal);
            foreach (var column in field.Columns) {
                if (column.Kind != CanopyFlowRecordColumnKind.Records || !HasSecrets(column.Columns)) continue;
                for (var i = 0; i < rows.Count; i++)
                    children.Add(RowPath(field.Id, i) + "/" + column.Id, new CanopyFlowRecordIdentity(column.Columns, rows.Cell(i, column.Id) as IList));
            }

            foreach (var marker in markers[field.Id]) {
                var columns = field.Columns;
                var prefix = field.Id;
                var list = rows;
                if (marker.ParentColumnId != null) {
                    prefix = RowPath(prefix, rows.Find(marker.ParentRow!)) + "/" + marker.ParentColumnId;
                    if (!children.TryGetValue(prefix, out list)) throw new InvalidOperationException("A stored record secret names an unknown nested records column.");
                    columns = columns.First(column => column.Id == marker.ParentColumnId).Columns;
                }

                if (!columns.Any(column => column.Id == marker.ColumnId && column.Kind == CanopyFlowRecordColumnKind.Secret))
                    throw new InvalidOperationException("A stored record secret must name a secret column.");
                if (!stored.Add(RowPath(prefix, list.Find(marker.Row)) + "/" + marker.ColumnId))
                    throw new InvalidOperationException("A stored record secret is listed twice.");
            }
        }

        if (stored.Count != flow.StoredRecordSecrets.Count) throw new InvalidOperationException("A stored record secret must name a records field with secrets.");
        return stored;
    }

    internal static IList? Baseline(CanopyFlow flow, CanopyFlowField field) =>
        flow.Initial.TryGetValue(field.Id, out var initial) ? CanopyFlowStoredValues.Canonical(field, initial, "The initial value", out _) as IList : null;
}
