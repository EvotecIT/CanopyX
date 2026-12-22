using System.Collections.Generic;

namespace CanopyX;

public sealed partial class CanopyLabels {
    private static void AddDetailsDefaults(Dictionary<string, string> defaults) {
        defaults[nameof(DetailsLabel)] = "Details";
        defaults[nameof(DetailsEmpty)] = "Select a row to see its details.";
        defaults[nameof(DetailsNone)] = "There are no details to show.";
        defaults[nameof(DetailsResize)] = "Resize details";
        defaults[nameof(DetailsShow)] = "Show details";
        defaults[nameof(DetailsHide)] = "Hide details";
    }
}
