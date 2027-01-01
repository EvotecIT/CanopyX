using System;

namespace CanopyX;

/// <summary>
/// The time zone a view shows dates in: <see cref="Utc"/> (the default), the reader's own (<see cref="Local"/>), or an IANA zone
/// such as <c>Europe/Warsaw</c> (<see cref="Named"/>). Date values stay UTC in the data; only their display text changes.
/// </summary>
/// <remarks>
/// <para>Flat grids, calendars and calendar buckets take a named zone. Trees, flows and change views show UTC or the reader's own
/// time and refuse a named zone when it is set. A bucket is counted on the server, so it refuses <see cref="Local"/>.</para>
/// <para><see cref="Parse"/> reads the same names as text, which also lets PowerShell convert a string to this type.</para>
/// </remarks>
public readonly struct CanopyTimeZone : IEquatable<CanopyTimeZone> {
    private const string UtcName = "utc";
    private const string LocalName = "local";
    // Null is UTC, so that the default value is the default zone.
    private readonly string? _name;

    private CanopyTimeZone(string? name) => _name = name;

    /// <summary>Gets Coordinated Universal Time, the default.</summary>
    public static CanopyTimeZone Utc => default;

    /// <summary>Gets the time zone of each reader's browser. The static renderer has no reader and writes UTC.</summary>
    public static CanopyTimeZone Local => new CanopyTimeZone(LocalName);

    /// <summary>Gets <c>utc</c>, <c>local</c> or the IANA name.</summary>
    public string Name => _name ?? UtcName;

    /// <summary>Gets whether this is an IANA zone rather than <see cref="Utc"/> or <see cref="Local"/>.</summary>
    public bool IsNamed => _name != null && _name != LocalName;

    /// <summary>Returns an IANA zone.</summary>
    /// <param name="name">The zone's name, such as <c>Europe/Warsaw</c> or <c>America/New_York</c>. <c>UTC</c> is <see cref="Utc"/>.</param>
    /// <returns>The zone.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="name"/> is null.</exception>
    /// <exception cref="ArgumentException">The value is not shaped like an IANA name or, on .NET 6 and later, names no zone the system knows.</exception>
    /// <remarks>Older frameworks on Windows know only Windows names, so the shape decides there and the static renderer writes UTC for a zone it cannot find.</remarks>
    public static CanopyTimeZone Named(string name) {
        if (name == null) throw new ArgumentNullException(nameof(name));
        if (string.Equals(name, UtcName, StringComparison.OrdinalIgnoreCase)) return Utc;
        if (!IsZoneName(name)) throw new ArgumentException("'" + (name.Length > 64 ? name.Substring(0, 64) + "…" : name) + "' is not a time zone name. Use an IANA zone such as Europe/Warsaw.", nameof(name));
#if NET6_0_OR_GREATER
        if (CanopyICalendar.CalendarSystemZone(name) == null) throw new ArgumentException("The time zone '" + name + "' is unknown on this system. Use an IANA zone such as Europe/Warsaw.", nameof(name));
#endif
        return new CanopyTimeZone(name);
    }

    /// <summary>Reads <c>utc</c>, <c>local</c> (in any case) or an IANA name.</summary>
    /// <param name="value">The text.</param>
    /// <returns>The zone.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="value"/> is null.</exception>
    /// <exception cref="ArgumentException">The value is none of these.</exception>
    public static CanopyTimeZone Parse(string value) => string.Equals(value, LocalName, StringComparison.OrdinalIgnoreCase) ? Local : Named(value);

    /// <summary>The system's rules for a named zone, or null for the other two and for a zone the system does not know.</summary>
    internal TimeZoneInfo? Rules => IsNamed ? CanopyICalendar.CalendarSystemZone(_name) : null;

    /// <summary>Refuses a named zone for a view whose runtime formats only UTC and local time.</summary>
    internal static CanopyTimeZone RequireUtcOrLocal(CanopyTimeZone value, string view) => value.IsNamed
        ? throw new ArgumentException(view + " shows dates in UTC or the reader's own time zone; flat grids and calendars also take a named zone.", nameof(value))
        : value;

    private static bool IsZoneName(string value) {
        if (value.Length == 0 || value.Length > 64 || !(value[0] >= 'A' && value[0] <= 'Z' || value[0] >= 'a' && value[0] <= 'z')) return false;
        if (string.Equals(value, LocalName, StringComparison.OrdinalIgnoreCase)) return false;
        var previous = '/';
        foreach (var character in value) {
            var allowed = character >= 'A' && character <= 'Z' || character >= 'a' && character <= 'z' || character >= '0' && character <= '9' || character == '_' || character == '-' || character == '+' || character == '/';
            if (!allowed || character == '/' && previous == '/') return false;
            previous = character;
        }
        return previous != '/';
    }

    /// <summary>Returns whether two values are the same zone.</summary>
    /// <param name="other">The other zone.</param>
    /// <returns>True when both have the same name.</returns>
    public bool Equals(CanopyTimeZone other) => string.Equals(_name, other._name, StringComparison.Ordinal);

    /// <inheritdoc />
    public override bool Equals(object? obj) => obj is CanopyTimeZone other && Equals(other);

    /// <inheritdoc />
    public override int GetHashCode() => StringComparer.Ordinal.GetHashCode(Name);

    /// <summary>Returns <see cref="Name"/>.</summary>
    /// <returns>The name <see cref="Parse"/> reads back.</returns>
    public override string ToString() => Name;

    /// <summary>Returns whether two values are the same zone.</summary>
    /// <param name="left">One zone.</param>
    /// <param name="right">The other zone.</param>
    /// <returns>True when both have the same name.</returns>
    public static bool operator ==(CanopyTimeZone left, CanopyTimeZone right) => left.Equals(right);

    /// <summary>Returns whether two values are different zones.</summary>
    /// <param name="left">One zone.</param>
    /// <param name="right">The other zone.</param>
    /// <returns>True when their names differ.</returns>
    public static bool operator !=(CanopyTimeZone left, CanopyTimeZone right) => !left.Equals(right);
}
