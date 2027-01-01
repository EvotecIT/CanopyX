using System;

namespace CanopyX;

public sealed partial class CanopyDataGridView {
    private TimeZoneInfo? _namedZone;
    private CanopyTimeZone _namedZoneFor;

    /// <summary>
    /// Gets or sets the time zone <see cref="CanopyColumnKind.DateTime"/> cells show: UTC (the default), the reader's own, or a
    /// named zone such as <c>CanopyTimeZone.Named("Europe/Warsaw")</c>. In a named zone the grid shows dates as
    /// <c>yyyy-MM-dd HH:mm</c> followed by the zone's UTC offset, the tooltip gives the time in UTC, and the static renderer writes
    /// the same text. Date values stay UTC; sorting, filtering and raw exports do not change.
    /// </summary>
    /// <remarks>
    /// The reader can still switch the grid with <c>setTimeZone("utc" | "local")</c> and back with the zone's name, which the
    /// browser returns from <c>getTimeZoneName()</c>. Date filter inputs and the time zone of export requests stay UTC while a
    /// named zone is shown. See docs/data-protocol.md, "Default Formatting and Sorting".
    /// </remarks>
    public CanopyTimeZone TimeZone { get; set; }

    /// <summary>The system rules of a named <see cref="TimeZone"/>, or null for the other zones and one the system does not know.</summary>
    internal TimeZoneInfo? NamedZone {
        get {
            if (_namedZoneFor != TimeZone) { _namedZone = TimeZone.Rules; _namedZoneFor = TimeZone; }
            return _namedZone;
        }
    }
}
