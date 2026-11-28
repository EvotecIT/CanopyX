using System;

namespace CanopyX;

/// <summary>
/// The duration values of flows (duration fields and duration columns of records fields): ISO 8601 durations of days, hours,
/// minutes and seconds with up to seven decimal places of a second, so a stored <see cref="TimeSpan"/> such as
/// <c>00:00:01.5</c> (<c>PT1.5S</c>) goes out and comes back unchanged.
/// </summary>
public static class CanopyFlowDurations {
    /// <summary>Writes a time span as the flow writes it: <c>PT1.5S</c>, <c>PT15M</c>, <c>P1DT2H</c>; zero is <c>PT0S</c>.</summary>
    /// <param name="value">A time span of zero or more.</param>
    /// <returns>The canonical ISO 8601 duration.</returns>
    /// <exception cref="ArgumentOutOfRangeException"><paramref name="value"/> is negative.</exception>
    public static string Format(TimeSpan value) =>
        value < TimeSpan.Zero ? throw new ArgumentOutOfRangeException(nameof(value), value, "A duration cannot be negative.") : CanopyFlowValues.FormatDuration(value);

    /// <summary>
    /// Reads a duration answer: an ISO 8601 duration as the browser and <see cref="Format"/> write it, or a non-negative time span
    /// in .NET's constant form (<c>00:00:01.5</c>).
    /// </summary>
    /// <param name="text">The text, or null.</param>
    /// <param name="value">The time span, or zero when the text is not a duration.</param>
    /// <returns>Whether the text is a duration.</returns>
    public static bool TryParse(string? text, out TimeSpan value) {
        if (CanopyFlowValues.TryParseDuration(text, out value)) return true;
        return text != null && CanopyFlowValues.TryParseTimeSpan(text, out value);
    }
}
