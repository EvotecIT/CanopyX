namespace CanopyX;

/// <summary>How a date column of a flat grid writes its raw dates. Sorting, filters and raw exports keep the value.</summary>
public enum CanopyDateFormat {
    /// <summary><c>yyyy-MM-dd HH:mm</c> in the grid's time zone, marked as UTC when it is UTC.</summary>
    DateTime = 0,

    /// <summary><c>yyyy-MM-dd</c>: a day without a time, such as a due date. It is the same day in every time zone.</summary>
    Date,

    /// <summary>The date and time the way the page's language writes them, such as Mar 20, 2026, 2:05 PM, in the grid's time zone.</summary>
    ReaderDateTime,

    /// <summary>A day the way the page's language writes it, such as Mar 20, 2026 or 20.03.2026. It is the same day in every time zone.</summary>
    ReaderDate
}
