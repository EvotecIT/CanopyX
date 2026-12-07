using System;
using System.Globalization;
using CanopyX.Json;

namespace CanopyX;

public sealed partial class CanopyGridNumberFormat {
    private static readonly CanopyLabels DefaultLabels = new CanopyLabels();

    private CanopyGridNumberFormat(CanopyGridNumberStyle style, int fractionDigits, bool binary, CanopyDurationUnit unit)
        : this(fractionDigits, fractionDigits) {
        Style = style; Binary = binary; DurationUnit = unit;
    }

    /// <summary>
    /// Creates a byte-size display: the raw number of bytes shown in B, KB, MB, GB or TB, whichever keeps the number under one
    /// unit step, such as <c>1.5 MB</c>. Whole bytes show without fraction digits.
    /// </summary>
    /// <param name="binary">True steps by 1,024 (1 KB is 1,024 bytes, as Windows reports sizes); false steps by 1,000 (SI, as drives are sold).</param>
    /// <param name="fractionDigits">Fraction digits of KB and larger units, from 0 to 3. Values are rounded half away from zero.</param>
    /// <returns>The immutable format. Unit names come from the grid's labels (<c>GridSizeBytes</c> to <c>GridSizeTerabytes</c>).</returns>
    /// <exception cref="ArgumentOutOfRangeException"><paramref name="fractionDigits"/> is outside 0 to 3.</exception>
    public static CanopyGridNumberFormat Bytes(bool binary, int fractionDigits = 1) {
        if (fractionDigits < 0 || fractionDigits > 3) throw new ArgumentOutOfRangeException(nameof(fractionDigits));
        return new CanopyGridNumberFormat(CanopyGridNumberStyle.Bytes, fractionDigits, binary, CanopyDurationUnit.Seconds);
    }

    /// <summary>
    /// Creates a duration display from a number of seconds or milliseconds: <c>27 ms</c> or <c>0.8 ms</c> under a second,
    /// <c>45 s</c> or <c>1.5 s</c> under a minute, and the two largest units above that, such as <c>3 d 4 h</c>, <c>2 h 05 m</c>
    /// or <c>4 m 07 s</c>. Smaller units and decimals are cut off, not rounded, and minutes and seconds after a larger unit take
    /// two digits.
    /// </summary>
    /// <param name="unit">What the raw number counts; seconds by default.</param>
    /// <returns>The immutable format. Unit names come from the grid's labels (<c>GridDurationDays</c> to <c>GridDurationMilliseconds</c>).</returns>
    /// <exception cref="ArgumentOutOfRangeException"><paramref name="unit"/> is not a defined unit.</exception>
    public static CanopyGridNumberFormat Duration(CanopyDurationUnit unit = CanopyDurationUnit.Seconds) {
        if (unit != CanopyDurationUnit.Seconds && unit != CanopyDurationUnit.Milliseconds) throw new ArgumentOutOfRangeException(nameof(unit));
        return new CanopyGridNumberFormat(CanopyGridNumberStyle.Duration, 0, false, unit);
    }

    /// <summary>Gets what the format shows: digits with affixes, a byte size or a duration.</summary>
    public CanopyGridNumberStyle Style { get; }

    /// <summary>Gets whether a byte size steps by 1,024 rather than 1,000. False for other styles.</summary>
    public bool Binary { get; }

    /// <summary>Gets what the raw number of a duration counts. Seconds for other styles.</summary>
    public CanopyDurationUnit DurationUnit { get; }

    private string FormatUnits(double value, CultureInfo culture, CanopyLabels labels) {
        var sign = value < 0 ? culture.NumberFormat.NegativeSign : string.Empty;
        var magnitude = Math.Abs(value);
        if (Style == CanopyGridNumberStyle.Bytes) {
            string[] units = { labels.GridSizeBytes, labels.GridSizeKilobytes, labels.GridSizeMegabytes, labels.GridSizeGigabytes, labels.GridSizeTerabytes };
            double step = Binary ? 1024 : 1000;
            var whole = Math.Floor(magnitude);
            if (whole < step) return whole == 0 ? Unit(units[0], "0") : sign + Unit(units[0], whole.ToString("N0", culture));
            var index = 0;
            while (magnitude >= step && index < units.Length - 1) { magnitude /= step; index++; }
            // Rounding can reach the next step (1023.96 KB at one digit); that shows as 1.0 MB instead.
            if (index < units.Length - 1 && CanopyNumericValues.RoundFractionMagnitude(magnitude, MaximumFractionDigits) >= new System.Numerics.BigInteger(step) * System.Numerics.BigInteger.Pow(10, MaximumFractionDigits)) {
                magnitude /= step; index++;
            }
            return sign + Unit(units[index], FormatDigits(magnitude, culture));
        }
        var ms = DurationUnit == CanopyDurationUnit.Milliseconds;
        // Compared in seconds first, so a huge second count never overflows when multiplied into milliseconds.
        if ((ms ? magnitude / 1000 : magnitude) < 60) {
            // Under a second in milliseconds (one decimal below 10 ms), under a minute in seconds with one decimal; cut, not rounded.
            // 15 significant digits drop float noise (0.0276 * 1000 is 27.599999999999998) without rounding real values up.
            var milliseconds = ms ? magnitude : Significant(magnitude * 1000);
            var small = milliseconds > 0 && milliseconds < 1000;
            var count = small ? milliseconds : milliseconds / 1000;
            var tenths = small && count >= 10 ? 1 : 10;
            var cut = Math.Floor(Significant(count * tenths)) / tenths;
            var digits = cut.ToString(tenths == 1 ? "0" : "0.#", culture);
            return (cut > 0 ? sign : string.Empty) + Unit(small ? labels.GridDurationMilliseconds : labels.GridDurationSeconds, digits);
        }
        var seconds = Math.Floor(ms ? magnitude / 1000 : magnitude);
        var days = Math.Floor(seconds / 86400); var hours = Math.Floor(seconds % 86400 / 3600);
        var minutes = Math.Floor(seconds % 3600 / 60); var rest = seconds % 60;
        string Count(double count, bool pad) => pad ? count.ToString("00", culture) : count.ToString("N0", culture);
        var text = days > 0 ? Unit(labels.GridDurationDays, Count(days, false)) + " " + Unit(labels.GridDurationHours, Count(hours, false))
            : hours > 0 ? Unit(labels.GridDurationHours, Count(hours, false)) + " " + Unit(labels.GridDurationMinutes, Count(minutes, true))
            : minutes > 0 ? Unit(labels.GridDurationMinutes, Count(minutes, false)) + " " + Unit(labels.GridDurationSeconds, Count(rest, true))
            : Unit(labels.GridDurationSeconds, Count(rest, false));
        return sign + text;
    }

    /// <summary>The value to 15 significant digits, as JavaScript's <c>toPrecision(15)</c> gives it.</summary>
    private static double Significant(double value) => double.Parse(value.ToString("G15", CultureInfo.InvariantCulture), CultureInfo.InvariantCulture);

    private static string Unit(string label, string value) {
        var at = label.IndexOf("{value}", StringComparison.Ordinal);
        return at < 0 ? value + " " + label : label.Substring(0, at) + value + label.Substring(at + 7);
    }

    private void WriteStyleJson(CanopyJsonWriter writer) {
        if (Style == CanopyGridNumberStyle.Bytes) writer.Property("style", "bytes").Property("base", Binary ? 1024 : 1000);
        else if (Style == CanopyGridNumberStyle.Duration) writer.Property("style", "duration").Property("unit", DurationUnit == CanopyDurationUnit.Milliseconds ? "milliseconds" : "seconds");
    }
}
