namespace CanopyX;

/// <remarks>The unit labels (GridSize*, GridDuration*) are read by byte-size and duration number formats of flat grids, and
/// GridZoneTime by a grid with a named time zone; the static renderer reads the same labels.</remarks>
public sealed partial class CanopyLabels {
    /// <summary>Gets or sets a byte count, with {value}. Default "{value} B".</summary>
    public string GridSizeBytes { get => Get(); set => Set(value); }
    /// <summary>Gets or sets a size in kilobytes, with {value}. Default "{value} KB".</summary>
    public string GridSizeKilobytes { get => Get(); set => Set(value); }
    /// <summary>Gets or sets a size in megabytes, with {value}. Default "{value} MB".</summary>
    public string GridSizeMegabytes { get => Get(); set => Set(value); }
    /// <summary>Gets or sets a size in gigabytes, with {value}. Default "{value} GB".</summary>
    public string GridSizeGigabytes { get => Get(); set => Set(value); }
    /// <summary>Gets or sets a size in terabytes, with {value}. Default "{value} TB".</summary>
    public string GridSizeTerabytes { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the days of a duration, with {value}. Default "{value} d".</summary>
    public string GridDurationDays { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the hours of a duration, with {value}. Default "{value} h".</summary>
    public string GridDurationHours { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the minutes of a duration, with {value}. Default "{value} m".</summary>
    public string GridDurationMinutes { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the seconds of a duration, with {value}. Default "{value} s".</summary>
    public string GridDurationSeconds { get => Get(); set => Set(value); }
    /// <summary>Gets or sets a duration under a second, in milliseconds, with {value}. Default "{value} ms".</summary>
    public string GridDurationMilliseconds { get => Get(); set => Set(value); }
    /// <summary>Gets or sets a date shown in a grid's named time zone, with {time} and {zone} (its UTC offset, such as UTC+1). Default "{time} {zone}".</summary>
    public string GridZoneTime { get => Get(); set => Set(value); }
}
