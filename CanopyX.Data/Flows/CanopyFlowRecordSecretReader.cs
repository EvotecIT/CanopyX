using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace CanopyX.Data;

/// <summary>Verifies the row mapping and binds secret states to columns in the current and original answers.</summary>
internal sealed class CanopyFlowRecordSecretReader {
    private readonly CanopyFlow _flow;
    private readonly CanopyLabels _labels;
    private readonly Dictionary<string, object?> _states;
    private readonly Dictionary<string, string> _values;
    private readonly bool _check;
    private readonly bool _draft;
    private readonly HashSet<string> _stored;
    private readonly HashSet<string> _seen = new HashSet<string>(StringComparer.Ordinal);
    private readonly Dictionary<CanopyFlowRecordColumn, CanopyFlowField> _rules = new Dictionary<CanopyFlowRecordColumn, CanopyFlowField>();

    internal List<CanopyFlowRecordSecret> Targets { get; } = new List<CanopyFlowRecordSecret>();
    internal Dictionary<string, string> Errors { get; } = new Dictionary<string, string>(StringComparer.Ordinal);

    private CanopyFlowRecordSecretReader(CanopyFlow flow, Dictionary<string, object?> states, Dictionary<string, string> values, bool check, bool draft) {
        _flow = flow;
        _labels = flow.Labels ?? new CanopyLabels();
        _states = states;
        _values = values;
        _check = check;
        _draft = draft;
        _stored = draft ? new HashSet<string>() : CanopyFlowRecordIdentity.StoredPaths(flow, CanopyFlowValidator.Fields(flow));
    }

    internal static CanopyFlowRecordSecretReader Read(CanopyFlow flow, object? rawRows, IReadOnlyDictionary<string, object?> answers,
        IEnumerable<string> visible, Dictionary<string, object?> states, Dictionary<string, string> values, bool check = false, bool draft = false) {
        var reader = new CanopyFlowRecordSecretReader(flow, states, values, check, draft);
        var fields = new HashSet<string>(visible, StringComparer.Ordinal);
        var mapping = Object(rawRows);
        foreach (var field in CanopyFlowValidator.Fields(flow)) {
            if (field.Kind != CanopyFlowFieldKind.Records || !fields.Contains(field.Id) || !CanopyFlowRecordIdentity.HasSecrets(field.Columns)) continue;
            answers.TryGetValue(field.Id, out var answer);
            mapping.TryGetValue(field.Id, out var rows);
            if ((!check && !draft) || rows != null)
                reader.ReadField(field, answer as IList, rows);
            mapping.Remove(field.Id);
        }

        if (mapping.Count > 0 || states.Keys.Any(id => id.Contains("/") && !reader._seen.Contains(id)) ||
            values.Keys.Any(id => id.Contains("/") && !reader._seen.Contains(id)))
            throw CanopyRequestException.Document("A record secret names an unknown or hidden row, field or column.");
        return reader;
    }

    private void ReadField(CanopyFlowField field, IList? answer, object? mapping) {
        try {
            var current = new CanopyFlowRecordIdentity(field.Columns, answer, validateKeys: !_draft);
            var baseline = new CanopyFlowRecordIdentity(field.Columns, CanopyFlowRecordIdentity.Baseline(_flow, field));
            ReadRows(field.Id, field.Columns, current, baseline, mapping, field.Id, field.Id, null);
        } catch (InvalidOperationException error) {
            throw CanopyRequestException.Document(error.Message);
        }
    }

    private sealed class Parent {
        internal Parent(CanopyFlowRecordColumn column, int index, CanopyFlowRecordRow? original) { Column = column; Index = index; Original = original; }
        internal CanopyFlowRecordColumn Column { get; }
        internal int Index { get; }
        internal CanopyFlowRecordRow? Original { get; }
    }

    private void ReadRows(string fieldId, IList<CanopyFlowRecordColumn> columns, CanopyFlowRecordIdentity current, CanopyFlowRecordIdentity baseline,
        object? raw, string prefix, string? originalPrefix, Parent? parent) {
        var mapping = raw as List<object?>;
        if (mapping == null ? raw != null || current.Count != 0 : mapping.Count != current.Count)
            throw CanopyRequestException.Document("Record row mappings must match the current records lists.");
        var claimed = new HashSet<int>();
        var secretColumns = columns.Where(column => column.Kind == CanopyFlowRecordColumnKind.Secret).ToArray();
        var nested = columns.Where(column => column.Kind == CanopyFlowRecordColumnKind.Records &&
            CanopyFlowRecordIdentity.HasSecrets(column.Columns)).ToArray();
        for (var i = 0; i < current.Count; i++) {
            if (!(mapping![i] is Dictionary<string, object?> row) || row.Keys.Any(key => key != "from" && key != "children"))
                throw CanopyRequestException.Document("Each record row mapping is an object with an optional original row and child mappings.");
            var from = row.TryGetValue("from", out var address) ? baseline.CanonicalAddress(CanopyFlowRecordRow.Read(address)) : null;
            var original = from == null ? -1 : baseline.Find(from);
            if (original >= 0 && !claimed.Add(original))
                throw CanopyRequestException.Document("Two record rows claim the same original row.");
            var rowPath = CanopyFlowRecordIdentity.RowPath(prefix, i);
            var storedPath = original < 0 ? null : CanopyFlowRecordIdentity.RowPath(originalPrefix!, original);
            if (!_draft) foreach (var column in secretColumns)
                ReadCell(fieldId, column, i, from, rowPath, storedPath, parent);

            var children = Object(row.TryGetValue("children", out var child) ? child : null);
            foreach (var column in nested) {
                var childValues = new CanopyFlowRecordIdentity(column.Columns, current.Cell(i, column.Id) as IList, validateKeys: !_draft);
                var childBaseline = new CanopyFlowRecordIdentity(column.Columns, baseline.Cell(original, column.Id) as IList);
                children.TryGetValue(column.Id, out var childMapping);
                ReadRows(fieldId, column.Columns, childValues, childBaseline, childMapping, rowPath + "/" + column.Id,
                    storedPath == null ? null : storedPath + "/" + column.Id, new Parent(column, i, from));
                children.Remove(column.Id);
            }
            if (children.Count > 0) throw CanopyRequestException.Document("A record row mapping names an unknown nested records column.");
        }
    }

    private void ReadCell(string field, CanopyFlowRecordColumn column, int index, CanopyFlowRecordRow? from, string prefix, string? stored, Parent? parent) {
        var id = prefix + "/" + column.Id;
        if (_values.TryGetValue(id, out var value) && (string.IsNullOrEmpty(value) || value!.Length > CanopyFlowRequest.MaxSecretLength))
            throw CanopyRequestException.Document("Record secret values are non-empty texts of at most 65536 characters.");
        var hasStored = stored != null && _stored.Contains(stored + "/" + column.Id);
        CanopyFlowSecretState? state = null;
        if (_states.TryGetValue(id, out var raw)) {
            var name = raw is Dictionary<string, object?> body && body.Count == 1 && body.TryGetValue("state", out var item) ? item as string : null;
            state = name switch {
                "set" => CanopyFlowSecretState.Set,
                "keep" when hasStored => CanopyFlowSecretState.Keep,
                "clear" when hasStored => CanopyFlowSecretState.Clear,
                _ => throw CanopyRequestException.Document("A record secret must set a value or keep or clear a stored value.")
            };
        } else if (_check && value != null) {
            state = CanopyFlowSecretState.Set;
        } else if (hasStored) {
            throw CanopyRequestException.Document("A stored record secret needs a keep, set or clear state.");
        }

        if (_check && (state == CanopyFlowSecretState.Set) != (value != null))
            throw CanopyRequestException.Document("A checked record secret carries a value only when its state is set.");
        if (state != null) {
            _seen.Add(id);
            Targets.Add(new CanopyFlowRecordSecret(id, field, column.Id, index, from, parent?.Column.Id, parent?.Index, parent?.Original, state.Value));
        }
        if (_check && value == null) return;
        if (!_rules.TryGetValue(column, out var rules)) _rules[column] = rules = column.CellField();
        var problem = CanopyFlowFieldRules.SecretProblem(rules, value, state == CanopyFlowSecretState.Keep || state == CanopyFlowSecretState.Set, _labels);
        if (problem == null || Errors.ContainsKey(field)) return;
        var row = RowMessage(index, problem);
        if (parent != null)
            row = RowMessage(parent.Index, CanopyFlowFieldRules.Fill(_labels.FlowRecordNestedProblem, ("column", parent.Column.Header), ("message", row)));
        Errors[field] = row;
    }

    private string RowMessage(int index, string message) =>
        CanopyFlowFieldRules.Fill(_labels.FlowRecordProblem, ("row", (index + 1).ToString(CultureInfo.InvariantCulture)), ("message", message));

    private static Dictionary<string, object?> Object(object? raw) => raw switch {
        null => new Dictionary<string, object?>(StringComparer.Ordinal),
        Dictionary<string, object?> map => new Dictionary<string, object?>(map, StringComparer.Ordinal),
        _ => throw CanopyRequestException.Document("Record row mappings must be objects keyed by field or nested column.")
    };
}
