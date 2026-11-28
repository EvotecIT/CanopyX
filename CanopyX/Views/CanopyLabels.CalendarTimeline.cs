namespace CanopyX;

public sealed partial class CanopyLabels {
    /// <summary>Gets or sets the announcement after the timeline zooms, with <c>{zoom}</c> (the zoom step's name) and <c>{range}</c> (the time across the lanes). Default "{zoom}, {range}".</summary>
    public string CalendarZoomed { get => Get(); set => Set(value); }

    /// <summary>Gets or sets the accessible name of a timeline lane's "+N more" button, with <c>{count}</c>, <c>{resource}</c> and <c>{date}</c> (the unit).</summary>
    public string CalendarLaneMore { get => Get(); set => Set(value); }

    /// <summary>Gets or sets the heading of the list a timeline lane's "+N more" opens, with <c>{resource}</c> and <c>{date}</c> (the unit). Default "{resource}, {date}".</summary>
    public string CalendarLaneEvents { get => Get(); set => Set(value); }
}
