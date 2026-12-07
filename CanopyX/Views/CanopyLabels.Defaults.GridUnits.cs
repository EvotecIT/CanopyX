using System.Collections.Generic;

namespace CanopyX;

public sealed partial class CanopyLabels {
    private static void AddGridUnitsDefaults(Dictionary<string, string> defaults) {
        defaults[nameof(GridSizeBytes)] = "{value} B";
        defaults[nameof(GridSizeKilobytes)] = "{value} KB";
        defaults[nameof(GridSizeMegabytes)] = "{value} MB";
        defaults[nameof(GridSizeGigabytes)] = "{value} GB";
        defaults[nameof(GridSizeTerabytes)] = "{value} TB";
        defaults[nameof(GridDurationDays)] = "{value} d";
        defaults[nameof(GridDurationHours)] = "{value} h";
        defaults[nameof(GridDurationMinutes)] = "{value} m";
        defaults[nameof(GridDurationSeconds)] = "{value} s";
        defaults[nameof(GridDurationMilliseconds)] = "{value} ms";
        defaults[nameof(GridZoneTime)] = "{time} {zone}";
    }
}
