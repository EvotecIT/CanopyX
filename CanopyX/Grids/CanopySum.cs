using System;

namespace CanopyX;

/// <summary>A running sum with its rounding error (Neumaier), so large operands that cancel leave the small ones behind.</summary>
/// <remarks>Every in-process sum and average uses it, as the browser runtime does: aggregates over records, sums combined from
/// groups, and pivot totals.</remarks>
internal struct CanopySum {
    private double _sum;
    private double _error;

    /// <summary>The sum, corrected once.</summary>
    internal readonly double Value => _sum + _error;

    internal void Add(double number) {
        var total = _sum + number;
        _error += Math.Abs(_sum) >= Math.Abs(number) ? _sum - total + number : number - total + _sum;
        _sum = total;
    }

    /// <summary>Adds another sum without rounding it first.</summary>
    internal void Add(CanopySum other) {
        Add(other._sum);
        _error += other._error;
    }
}
