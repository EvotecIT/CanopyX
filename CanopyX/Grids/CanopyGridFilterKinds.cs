using System;

namespace CanopyX;

internal static class CanopyGridFilterKinds {
    internal static bool IsTextMatch(this CanopyGridFilterOperator op) =>
        op is CanopyGridFilterOperator.Contains or CanopyGridFilterOperator.NotContains or
            CanopyGridFilterOperator.StartsWith or CanopyGridFilterOperator.EndsWith;

    internal static bool IsMembership(this CanopyGridFilterOperator op) =>
        op is CanopyGridFilterOperator.In or CanopyGridFilterOperator.NotIn;

    internal static bool IsRelativeDate(this CanopyGridFilterOperator op) =>
        op is CanopyGridFilterOperator.OlderThan or CanopyGridFilterOperator.WithinLast or CanopyGridFilterOperator.WithinNext;

    internal static bool IsDayCount(double days) => days >= 0 && days <= 36500;

    internal static bool TryDayCount(object? value, out double days) {
        days = value is long or double or decimal ? Convert.ToDouble(value, System.Globalization.CultureInfo.InvariantCulture) : double.NaN;
        return IsDayCount(days);
    }

    internal static long Milliseconds(DateTime instant) => instant.Ticks / TimeSpan.TicksPerMillisecond;

    internal static long DurationMilliseconds(double days) => (long)(days * 86400000);

    internal static bool MatchesDate(CanopyGridFilterOperator op, double value, double days, DateTime reference) {
        var now = Milliseconds(reference);
        var duration = DurationMilliseconds(days);
        return op switch {
            CanopyGridFilterOperator.OlderThan => value < now - duration,
            CanopyGridFilterOperator.WithinLast => value >= now - duration && value <= now,
            _ => value >= now && value <= now + duration
        };
    }
}
