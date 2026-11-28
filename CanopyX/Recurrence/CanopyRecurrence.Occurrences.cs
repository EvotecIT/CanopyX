using System;
using System.Collections.Generic;
using System.Linq;

namespace CanopyX;

public sealed partial class CanopyRecurrence {
    /// <summary>
    /// Expands the series that starts at <paramref name="start"/>: its occurrences in order, as moments with the series' time zone
    /// offset, from the series start (which always counts first) to the end of the rule, or within a range.
    /// </summary>
    /// <param name="start">The series start: an unspecified time is a wall time in <paramref name="zone"/>; a UTC or local time is a moment whose exact instant is kept.</param>
    /// <param name="zone">The series' time zone, whose wall-clock time the occurrences keep; UTC for all-day series.</param>
    /// <param name="from">The first moment of the range: occurrences that start earlier are left out (they still count toward <see cref="Count"/>);
    /// to keep occurrences that are still running at a range's start, as the browser shows them, pass that start minus the occurrences' duration. Null for none.</param>
    /// <param name="to">The end of the range, exclusive: occurrences that start at or after it are left out. Null for none.</param>
    /// <param name="exceptions">Excluded occurrences (<c>EXDATE</c>), as a calendar's <c>exceptions</c> column holds them: ISO instants
    /// (an instant without an offset is a wall time in <paramref name="zone"/>) remove the occurrence that starts then, and
    /// <c>yyyy-MM-dd</c> dates remove every occurrence that starts on that day; separated by commas, semicolons or white space, at most 1000. Null for none.</param>
    /// <returns>The occurrences, lazily. A series without an end and without <paramref name="to"/> runs until the walk stops after
    /// 60,000 periods (days, weeks, months or years), as the browser's does, or until the caller stops reading.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="zone"/> is null.</exception>
    /// <exception cref="ArgumentException"><paramref name="to"/> is before <paramref name="from"/>.</exception>
    /// <exception cref="FormatException"><paramref name="exceptions"/> holds something that is neither an ISO instant nor a date.</exception>
    public IEnumerable<DateTimeOffset> Occurrences(DateTime start, TimeZoneInfo zone, DateTimeOffset? from = null, DateTimeOffset? to = null, string? exceptions = null) {
        if (zone == null) throw new ArgumentNullException(nameof(zone));
        return Occurrences(Wall(start, zone), Moment(start, zone), zone, from, to, exceptions, nameof(to));
    }

    /// <summary>Expands the series that starts at a moment, as <see cref="Occurrences(DateTime, TimeZoneInfo, DateTimeOffset?, DateTimeOffset?, string?)"/> does.</summary>
    /// <param name="start">The series start, whose exact instant is kept; its wall-clock time in <paramref name="zone"/> is the time later occurrences keep.</param>
    /// <param name="zone">The series' time zone; UTC for all-day series.</param>
    /// <param name="from">The first moment of the range, or null.</param>
    /// <param name="to">The end of the range, exclusive, or null.</param>
    /// <param name="exceptions">Excluded occurrences, as a calendar's <c>exceptions</c> column holds them, or null.</param>
    /// <returns>The occurrences, lazily.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="zone"/> is null.</exception>
    /// <exception cref="ArgumentException"><paramref name="to"/> is before <paramref name="from"/>.</exception>
    /// <exception cref="FormatException"><paramref name="exceptions"/> holds something that is neither an ISO instant nor a date.</exception>
    public IEnumerable<DateTimeOffset> Occurrences(DateTimeOffset start, TimeZoneInfo zone, DateTimeOffset? from = null, DateTimeOffset? to = null, string? exceptions = null) {
        if (zone == null) throw new ArgumentNullException(nameof(zone));
        var first = TimeZoneInfo.ConvertTime(start, zone);
        return Occurrences(first.DateTime, first, zone, from, to, exceptions, nameof(to));
    }

    /// <summary>
    /// Returns the end of the series' last occurrence (its start plus <paramref name="duration"/>), for a host's <c>seriesEnd</c>
    /// column, which lets a server find the series that reach into a range; null for a series without an end.
    /// </summary>
    /// <param name="start">The series start: an unspecified time is a wall time in <paramref name="zone"/>; a UTC or local time is a moment whose exact instant is kept.</param>
    /// <param name="duration">How long each occurrence lasts; zero for markers.</param>
    /// <param name="zone">The series' time zone; UTC for all-day series.</param>
    /// <param name="exceptions">Excluded occurrences, as a calendar's <c>exceptions</c> column holds them, or null.</param>
    /// <returns>The end of the last occurrence, with the zone's offset; the end of the first when exceptions remove every occurrence; null when the rule has neither <see cref="Count"/> nor an until bound.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="zone"/> is null.</exception>
    /// <exception cref="ArgumentOutOfRangeException"><paramref name="duration"/> is negative.</exception>
    /// <exception cref="FormatException"><paramref name="exceptions"/> holds something that is neither an ISO instant nor a date.</exception>
    public DateTimeOffset? SeriesEnd(DateTime start, TimeSpan duration, TimeZoneInfo zone, string? exceptions = null) {
        if (zone == null) throw new ArgumentNullException(nameof(zone));
        return LastEnd(Wall(start, zone), Moment(start, zone), duration, zone, exceptions);
    }

    /// <summary>Returns the end of the last occurrence of the series that starts at a moment, as <see cref="SeriesEnd(DateTime, TimeSpan, TimeZoneInfo, string?)"/> does.</summary>
    /// <param name="start">The series start.</param>
    /// <param name="duration">How long each occurrence lasts; zero for markers.</param>
    /// <param name="zone">The series' time zone; UTC for all-day series.</param>
    /// <param name="exceptions">Excluded occurrences, as a calendar's <c>exceptions</c> column holds them, or null.</param>
    /// <returns>The end of the last occurrence, or null for a series without an end.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="zone"/> is null.</exception>
    /// <exception cref="ArgumentOutOfRangeException"><paramref name="duration"/> is negative.</exception>
    /// <exception cref="FormatException"><paramref name="exceptions"/> holds something that is neither an ISO instant nor a date.</exception>
    public DateTimeOffset? SeriesEnd(DateTimeOffset start, TimeSpan duration, TimeZoneInfo zone, string? exceptions = null) {
        if (zone == null) throw new ArgumentNullException(nameof(zone));
        var first = TimeZoneInfo.ConvertTime(start, zone);
        return LastEnd(first.DateTime, first, duration, zone, exceptions);
    }

    private DateTimeOffset? LastEnd(DateTime wallStart, DateTimeOffset? first, TimeSpan duration, TimeZoneInfo zone, string? exceptions) {
        if (duration < TimeSpan.Zero) throw new ArgumentOutOfRangeException(nameof(duration), duration, "A duration cannot be negative.");
        if (!_count.HasValue && !_until.HasValue) return null;
        DateTimeOffset? last = null;
        foreach (var occurrence in Occurrences(wallStart, first, zone, null, null, exceptions, nameof(exceptions))) last = occurrence;
        var end = (last ?? first ?? CanopyRecurrenceZone.Resolve(wallStart, zone)).Add(duration);
        return TimeZoneInfo.ConvertTime(end, zone);
    }

    private IEnumerable<DateTimeOffset> Occurrences(DateTime wallStart, DateTimeOffset? first, TimeZoneInfo zone, DateTimeOffset? from, DateTimeOffset? to, string? exceptions, string parameter) {
        if (from.HasValue && to.HasValue && to.Value < from.Value) throw new ArgumentException("The end of the range is before its start.", parameter);
        return Expand(DateTime.SpecifyKind(wallStart, DateTimeKind.Unspecified), first, zone, from, to, CanopyRecurrenceExclusions.Parse(exceptions, zone));
    }

    private static DateTime Wall(DateTime start, TimeZoneInfo zone) => start.Kind switch {
        DateTimeKind.Utc => TimeZoneInfo.ConvertTimeFromUtc(start, zone),
        DateTimeKind.Local => TimeZoneInfo.ConvertTime(start, zone),
        _ => start
    };

    /// <summary>An explicitly supplied moment keeps its identity, including the second occurrence of a repeated wall time.</summary>
    private static DateTimeOffset? Moment(DateTime start, TimeZoneInfo zone) => start.Kind == DateTimeKind.Unspecified
        ? (DateTimeOffset?)null : TimeZoneInfo.ConvertTime(new DateTimeOffset(start), zone);

    private IEnumerable<DateTimeOffset> Expand(DateTime wallStart, DateTimeOffset? first, TimeZoneInfo zone, DateTimeOffset? from, DateTimeOffset? to, CanopyRecurrenceExclusions exclusions) {
        // No period after this wall date can hold an occurrence that is still returned; bounds near the end of the calendar clamp.
        DateTime? lastDate = to.HasValue && to.Value < Far ? NextDay(TimeZoneInfo.ConvertTime(to.Value, zone).Date) : (DateTime?)null;
        // Dates more than a day before the range are counted (for COUNT) without resolving their moment.
        DateTime? firstDate = from.HasValue && from.Value > Near ? TimeZoneInfo.ConvertTime(from.Value, zone).Date.AddDays(-1) : (DateTime?)null;
        DateTime? untilDate = null;
        DateTimeOffset? untilInstant = null;
        if (_until.HasValue) {
            if (_untilIsDate) untilDate = _until.Value.Date;
            else untilInstant = _until.Value.Kind == DateTimeKind.Utc ? new DateTimeOffset(_until.Value, TimeSpan.Zero) : CanopyRecurrenceZone.Resolve(_until.Value, zone);
            var bound = NextDay(untilDate ?? TimeZoneInfo.ConvertTime(untilInstant!.Value, zone).Date);
            if (!lastDate.HasValue || bound < lastDate.Value) lastDate = bound;
        }
        var generated = 0;
        var clock = _hours.Count > 0 || _minutes.Count > 0 || _seconds.Count > 0;
        var walls = Walls(wallStart, clock && !_count.HasValue ? firstDate : null, lastDate);
        DateTimeOffset? previous = null;
        foreach (var start in Starts(walls, first, zone, clock, firstDate, untilDate, untilInstant.HasValue)) {
            if (clock && untilDate.HasValue && start.Date > untilDate.Value) yield break;
            if (start.Time is DateTimeOffset occurrence) {
                if (previous.HasValue && occurrence <= previous.Value) continue;
                previous = occurrence;
                if (untilInstant.HasValue && occurrence > untilInstant.Value || to.HasValue && occurrence >= to.Value) yield break;
                if (!(from.HasValue && occurrence < from.Value || exclusions.Removes(occurrence, start.Date))) yield return occurrence;
            }
            // The last occurrence COUNT allows ends the walk at once, so a rule that matches rarely is not scanned to the year 9999.
            if (_count.HasValue && ++generated >= _count.Value) yield break;
        }
    }

    private static IEnumerable<(DateTime Date, DateTimeOffset? Time)> Starts(IEnumerable<DateTime> walls, DateTimeOffset? first, TimeZoneInfo zone,
        bool clock, DateTime? firstDate, DateTime? untilDate, bool hasInstantCutoff) {
        var isFirst = true;
        List<DateTimeOffset>? gap = null;
        var latest = DateTimeOffset.MinValue;
        foreach (var wall in walls) {
            var date = wall.Date;
            if (untilDate.HasValue && date > untilDate.Value) break;
            if (firstDate.HasValue && date < firstDate.Value && !hasInstantCutoff && !clock) {
                isFirst = false;
                yield return (date, null); // Only COUNT needs these starts.
                continue;
            }
            var time = isFirst && first.HasValue ? first.Value : CanopyRecurrenceZone.Resolve(wall, zone);
            // A skipped clock time moves forward and can overtake a valid start later in wall-clock order.
            // Buffer only while the shifted starts are beyond the next valid one.
            var shifted = clock && !isFirst && time.DateTime > wall;
            isFirst = false;
            if (gap is { Count: > 0 } && !shifted && time >= latest) {
                gap.Sort();
                foreach (var shiftedStart in gap) yield return (shiftedStart.Date, shiftedStart);
                gap.Clear();
            }
            if (shifted || gap is { Count: > 0 }) {
                gap ??= new List<DateTimeOffset>();
                latest = gap.Count == 0 || time > latest ? time : latest;
                gap.Add(time);
            } else {
                yield return (clock ? time.Date : date, time);
            }
        }
        if (gap == null) yield break;
        gap.Sort();
        foreach (var shiftedStart in gap) yield return (shiftedStart.Date, shiftedStart);
    }

    private static readonly DateTimeOffset Far = DateTimeOffset.MaxValue.AddDays(-2);
    private static readonly DateTimeOffset Near = DateTimeOffset.MinValue.AddDays(2);
    private static DateTime NextDay(DateTime date) => date >= DateTime.MaxValue.Date ? date : date.AddDays(1);

    /// <summary>The most periods one expansion walks, as in the browser (60,000 days, weeks, months or years).</summary>
    private const int MaxPeriods = 60000;

    /// <summary>The series' start times as wall times, in order: the start, then every later one the rule makes, period by period.</summary>
    private IEnumerable<DateTime> Walls(DateTime start, DateTime? firstDate, DateTime? lastDate) {
        yield return start;
        var days = new List<CanopyRecurrenceDay>(_days);
        var monthDays = new List<int>(_monthDays);
        var months = new List<int>(_months);
        var date = start.Date;
        // Without days the rule repeats on the start's weekday, day of the month, or date.
        if (Frequency == CanopyRecurrenceFrequency.Weekly && days.Count == 0) days.Add(new CanopyRecurrenceDay(date.DayOfWeek));
        if ((Frequency == CanopyRecurrenceFrequency.Monthly || Frequency == CanopyRecurrenceFrequency.Yearly) && days.Count == 0 && monthDays.Count == 0) {
            monthDays.Add(date.Day);
            if (Frequency == CanopyRecurrenceFrequency.Yearly && months.Count == 0) months.Add(date.Month);
        }
        var times = Times(start.TimeOfDay);
        var period = Frequency switch {
            CanopyRecurrenceFrequency.Daily => date,
            CanopyRecurrenceFrequency.Weekly => date.AddDays(-((7 + (int)date.DayOfWeek - (int)WeekStart) % 7)),
            CanopyRecurrenceFrequency.Monthly => new DateTime(date.Year, date.Month, 1),
            _ => new DateTime(date.Year, 1, 1)
        };
        var earlierPeriods = firstDate.HasValue ? PeriodSteps(period, firstDate.Value) : 0;
        if (earlierPeriods >= MaxPeriods) yield break;
        if (earlierPeriods > 0) period = Advance(period, earlierPeriods);
        var monthScope = Frequency == CanopyRecurrenceFrequency.Monthly || months.Count > 0;
        var candidates = new List<DateTime>();
        var chosen = new List<long>();
        for (var periods = earlierPeriods; periods < MaxPeriods && (!lastDate.HasValue || period <= lastDate.Value); periods++) {
            candidates.Clear();
            var length = Frequency switch {
                CanopyRecurrenceFrequency.Daily => 1,
                CanopyRecurrenceFrequency.Weekly => 7,
                CanopyRecurrenceFrequency.Monthly => DateTime.DaysInMonth(period.Year, period.Month),
                _ => DateTime.IsLeapYear(period.Year) ? 366 : 365
            };
            for (var offset = 0; offset < length; offset++) {
                if (DateTime.MaxValue.Date.Subtract(period).Days < offset) break;
                var day = period.AddDays(offset);
                // For BYSETPOS, earlier days still participate in the period's position calculation.
                if ((_positions.Count != 0 || !firstDate.HasValue || day >= firstDate.Value) && Matches(day, days, monthDays, months, monthScope)) candidates.Add(day);
            }
            // The period's start times are its days, each at every time, in order; BYSETPOS picks among them by index.
            if (_positions.Count == 0) {
                foreach (var day in candidates) foreach (var time in times) if (day + time > start) yield return day + time;
            } else {
                Choose((long)candidates.Count * times.Count, chosen);
                foreach (var index in chosen) {
                    var wall = candidates[(int)(index / times.Count)] + times[(int)(index % times.Count)];
                    if (wall > start && (!firstDate.HasValue || wall.Date >= firstDate.Value)) yield return wall;
                }
            }
            if (!TryAdvance(ref period)) yield break;
        }
    }

    /// <summary>
    /// The times of day each matching day starts an occurrence at, in order: the start's own time, or every combination of
    /// <c>BYHOUR</c>, <c>BYMINUTE</c> and <c>BYSECOND</c>, a part left out keeping the start's hour, minute or second.
    /// </summary>
    private List<TimeSpan> Times(TimeSpan start) {
        if (_hours.Count == 0 && _minutes.Count == 0 && _seconds.Count == 0) return new List<TimeSpan> { start };
        var hours = ClockValues(_hours, start.Hours);
        var minutes = ClockValues(_minutes, start.Minutes);
        var seconds = ClockValues(_seconds, start.Seconds);
        var times = new List<TimeSpan>(hours.Length * minutes.Length * seconds.Length);
        foreach (var hour in hours)
            foreach (var minute in minutes)
                foreach (var second in seconds)
                    times.Add(new TimeSpan(hour, minute, second));
        return times;
    }

    private static int[] ClockValues(List<int> values, int fallback) => values.Count == 0
        ? new[] { fallback }
        : values.Distinct().OrderBy(value => value).ToArray();

    private static bool Matches(DateTime day, List<CanopyRecurrenceDay> days, List<int> monthDays, List<int> months, bool monthScope) {
        if (months.Count > 0 && !months.Contains(day.Month)) return false;
        var monthLength = DateTime.DaysInMonth(day.Year, day.Month);
        if (monthDays.Count > 0) {
            var hit = false;
            foreach (var monthDay in monthDays) if (monthDay == day.Day || monthDay < 0 && monthLength + 1 + monthDay == day.Day) { hit = true; break; }
            if (!hit) return false;
        }
        if (days.Count == 0) return true;
        foreach (var entry in days) {
            if (entry.Day != day.DayOfWeek) continue;
            if (entry.Ordinal == 0) return true;
            // A numbered weekday counts within the month, or within the year for a yearly rule without months.
            var index = monthScope ? day.Day : day.DayOfYear;
            var length = monthScope ? monthLength : DateTime.IsLeapYear(day.Year) ? 366 : 365;
            if (entry.Ordinal == (index - 1) / 7 + 1 || entry.Ordinal == -((length - index) / 7 + 1)) return true;
        }
        return false;
    }

    /// <summary>The indexes (<c>BYSETPOS</c>) of a period's start times that count, in order, among <paramref name="size"/> of them.</summary>
    private void Choose(long size, List<long> chosen) {
        chosen.Clear();
        foreach (var position in _positions) {
            var index = position > 0 ? position - 1 : size + position;
            if (index >= 0 && index < size && !chosen.Contains(index)) chosen.Add(index);
        }
        chosen.Sort();
    }

    private int PeriodSteps(DateTime period, DateTime date) {
        var distance = Frequency switch {
            CanopyRecurrenceFrequency.Daily => (date - period).Days,
            CanopyRecurrenceFrequency.Weekly => (date - period).Days / 7,
            CanopyRecurrenceFrequency.Monthly => (date.Year - period.Year) * 12 + date.Month - period.Month,
            _ => date.Year - period.Year
        };
        return Math.Max(0, distance / _interval);
    }

    private DateTime Advance(DateTime period, int steps) {
        var distance = _interval * steps;
        return Frequency switch {
            CanopyRecurrenceFrequency.Daily => period.AddDays(distance),
            CanopyRecurrenceFrequency.Weekly => period.AddDays(7.0 * distance),
            CanopyRecurrenceFrequency.Monthly => period.AddMonths(distance),
            _ => period.AddYears(distance)
        };
    }

    private bool TryAdvance(ref DateTime period) {
        try {
            period = Advance(period, 1);
            return true;
        } catch (ArgumentOutOfRangeException) {
            return false;
        }
    }
}
