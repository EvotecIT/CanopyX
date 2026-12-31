using System;

namespace CanopyX;

public sealed partial class CanopyDataGridView {
    private string? _timeZoneName;

    /// <summary>
    /// Gets or sets a named display time zone for <see cref="CanopyColumnKind.DateTime"/> cells, an IANA name such as
    /// <c>Europe/Warsaw</c> or <c>America/New_York</c>. When set it takes precedence over <see cref="TimeZone"/>: the grid shows
    /// dates as <c>yyyy-MM-dd HH:mm</c> in that zone followed by its UTC offset, the tooltip gives the time in UTC, and the
    /// static renderer writes the same text. Null (the default) keeps <see cref="TimeZone"/>. Date values stay UTC; sorting,
    /// filtering and raw exports do not change.
    /// </summary>
    /// <remarks>
    /// The reader can still switch the grid to UTC or local time with <c>setTimeZone("utc" | "local")</c> and back with the
    /// zone's name. The browser returns the selected name from <c>getTimeZoneName()</c>. Date filter inputs and the time zone of export requests stay UTC while a named zone is shown. See
    /// docs/data-protocol.md, "Default Formatting and Sorting".
    /// </remarks>
    /// <exception cref="ArgumentException">The value is not shaped like an IANA zone name, or, where the system resolves IANA names, names no known zone.</exception>
    public string? TimeZoneName {
        get => _timeZoneName;
        set {
            if (value != null && !IsZoneName(value)) throw new ArgumentException("A grid time zone name is an IANA zone such as Europe/Warsaw.", nameof(value));
            _timeZoneName = value;
        }
    }

    /// <summary>The system rules of <see cref="TimeZoneName"/>, or null when it is unset or the system does not know the zone.</summary>
    internal TimeZoneInfo? NamedZone {
        get {
            if (_timeZoneName == null) return null;
            if (_namedZoneFor != _timeZoneName) { _namedZone = CanopyICalendar.CalendarSystemZone(_timeZoneName); _namedZoneFor = _timeZoneName; }
            return _namedZone;
        }
    }

    private TimeZoneInfo? _namedZone;
    private string? _namedZoneFor;

    /// <summary>
    /// Whether a value is shaped like an IANA name (<c>Area/Location</c>, <c>UTC</c>) and, on .NET 6 and later, which resolve IANA
    /// names on every platform, names a zone the system knows. Older frameworks on Windows know only Windows names, so the shape
    /// decides there and the static renderer falls back to UTC for a zone it cannot find.
    /// </summary>
    private static bool IsZoneName(string value) {
        if (value.Length == 0 || value.Length > 64 || !(value[0] >= 'A' && value[0] <= 'Z' || value[0] >= 'a' && value[0] <= 'z')) return false;
        if (value == "utc" || value == "local") return false;
        var previous = '/';
        foreach (var character in value) {
            var allowed = character >= 'A' && character <= 'Z' || character >= 'a' && character <= 'z' || character >= '0' && character <= '9' || character == '_' || character == '-' || character == '+' || character == '/';
            if (!allowed || character == '/' && previous == '/') return false;
            previous = character;
        }
        if (previous == '/') return false;
#if NET6_0_OR_GREATER
        return CanopyICalendar.CalendarSystemZone(value) != null;
#else
        return true;
#endif
    }
}
