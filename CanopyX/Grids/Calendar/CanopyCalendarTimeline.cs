using System;
using CanopyX.Json;

namespace CanopyX;

/// <summary>
/// How readers zoom and pan a <see cref="CanopyCalendar"/>'s resource timeline, and how many sub-rows overlapping events stack in.
/// Every setting is off by default, so a new instance changes nothing: the keyboard zoom (+, - and 0) and Shift with the wheel
/// work without it.
/// </summary>
public sealed class CanopyCalendarTimeline {
    /// <summary>The longest span the bounds accept: 3,660 days.</summary>
    private static readonly TimeSpan LongestSpan = TimeSpan.FromDays(3660);
    private TimeSpan? _minSpan, _maxSpan;
    private int? _stack;

    /// <summary>
    /// Gets or sets whether Ctrl or Command with the mouse wheel, and pinching on a trackpad, zoom the time axis around the pointer.
    /// Defaults to false, which leaves those gestures to the browser's page zoom.
    /// </summary>
    public bool WheelZoom { get; set; }

    /// <summary>Gets or sets whether dragging empty lane space with a mouse or pen pans the time axis and the rows. Defaults to false.</summary>
    public bool Pan { get; set; }

    /// <summary>Gets or sets the shortest time the lanes may show across their width when zooming in, in whole minutes up to 3,660 days; null for the finest zoom's limit.</summary>
    /// <exception cref="ArgumentOutOfRangeException">The value is not whole minutes from one minute to 3,660 days.</exception>
    public TimeSpan? MinSpan { get => _minSpan; set => _minSpan = Span(value); }

    /// <summary>Gets or sets the longest time the lanes may show across their width when zooming out, in whole minutes up to 3,660 days; null for the coarsest zoom's limit.</summary>
    /// <exception cref="ArgumentOutOfRangeException">The value is not whole minutes from one minute to 3,660 days.</exception>
    public TimeSpan? MaxSpan { get => _maxSpan; set => _maxSpan = Span(value); }

    /// <summary>
    /// Gets or sets the most sub-rows overlapping events of a resource stack in, 2 to 20. A lane that needs more shows one row fewer of
    /// events and a "+N more" button in each unit with hidden events, which lists that unit's events. Null (the default) keeps the
    /// earlier layout: up to four sub-rows, with further overlaps drawn in the fourth. Short rows show fewer sub-rows when a limit
    /// is set. Give the resource tree a taller row height for deeper stacks.
    /// </summary>
    /// <exception cref="ArgumentOutOfRangeException">The value is outside 2 to 20.</exception>
    public int? Stack {
        get => _stack;
        set => _stack = value < 2 || value > 20 ? throw new ArgumentOutOfRangeException(nameof(value), value, "A timeline stacks 2 to 20 sub-rows.") : value;
    }

    /// <summary>Whether every setting is at its default, so the calendar writes nothing for it.</summary>
    internal bool IsDefault => !WheelZoom && !Pan && _minSpan == null && _maxSpan == null && _stack == null;

    internal void Validate() {
        if (_minSpan.HasValue && _maxSpan.HasValue && _minSpan.Value >= _maxSpan.Value)
            throw new InvalidOperationException("The timeline's shortest zoom span must be shorter than its longest.");
    }

    internal void WriteJson(CanopyJsonWriter writer) {
        writer.BeginObject();
        if (WheelZoom) writer.Property("wheelZoom", true);
        if (Pan) writer.Property("pan", true);
        if (_minSpan.HasValue) writer.Property("minSpan", (int)_minSpan.Value.TotalMinutes);
        if (_maxSpan.HasValue) writer.Property("maxSpan", (int)_maxSpan.Value.TotalMinutes);
        writer.OptionalProperty("stack", _stack);
        writer.EndObject();
    }

    private static TimeSpan? Span(TimeSpan? value) {
        if (value == null) return null;
        var span = value.Value;
        if (span < TimeSpan.FromMinutes(1) || span > LongestSpan || span.Ticks % TimeSpan.TicksPerMinute != 0)
            throw new ArgumentOutOfRangeException(nameof(value), span, "A timeline zoom span is whole minutes from one minute to 3,660 days.");
        return span;
    }
}
