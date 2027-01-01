using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;

namespace CanopyX.Data;

public sealed partial class CanopyInMemoryProvider<T> {
    private CanopyCalculationSet? _calculations;
    private readonly Dictionary<string, Func<T, object?>> _calculationInputs = new Dictionary<string, Func<T, object?>>(StringComparer.Ordinal);

    private void InitializeCalculations(IReadOnlyDictionary<string, Func<T, object?>> accessors) {
        var columns = Schema.ProtocolView.Columns;
        if (!columns.Any(column => column.Calculation != null)) return;
        _calculations = new CanopyCalculationSet(columns);
        var required = new HashSet<string>(StringComparer.Ordinal);
        void Require(string id) {
            if (!required.Add(id)) return;
            var column = Schema.ProtocolView.GetColumn(id);
            if (column.Calculation != null) foreach (var dependency in column.Calculation.Dependencies) Require(dependency);
            else {
                if (!accessors.TryGetValue(id, out var accessor) || accessor == null)
                    throw new ArgumentException("Column '" + id + "' needs a value accessor for in-memory calculations.", nameof(accessors));
                _calculationInputs.Add(id, accessor);
            }
        }
        foreach (var column in Schema.Columns) Require(column.Id);
    }

    private bool IsCalculated(int ordinal) => _calculations != null && Schema.ProtocolView.GetColumn(Schema.Columns[ordinal].Id).Calculation != null;

    /// <summary>Calculates on the raw values of a record's input cells, once per record and only when a calculated value is read.</summary>
    private CanopyGridRow Calculate(Record record, T item, CancellationToken cancellationToken) {
        var input = new CanopyGridRow("calculation-input");
        foreach (var pair in _calculationInputs) {
            cancellationToken.ThrowIfCancellationRequested();
            if (Schema.TryGetColumn(pair.Key, out var column)) {
                input.Cells[pair.Key] = record.Cell(column.Ordinal)!;
                continue;
            }
            // An input outside the allowed output columns belongs to the calculation alone.
            var value = pair.Value(item);
            cancellationToken.ThrowIfCancellationRequested();
            input.Cells[pair.Key] = (value as CanopyCell ?? CanopyDataValues.ToCell(value))!;
        }
        var calculated = _calculations!.Apply(input, Schema.ProtocolView.Labels);
        cancellationToken.ThrowIfCancellationRequested();
        return calculated;
    }
}
