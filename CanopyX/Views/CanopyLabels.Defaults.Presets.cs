using System.Collections.Generic;

namespace CanopyX;

public sealed partial class CanopyLabels {
    private static void AddPresetsDefaults(Dictionary<string, string> defaults) {
        defaults[nameof(PresetQuickFilters)] = "Quick filters";
        defaults[nameof(PresetQuickFilterCount)] = "{label} ({count})";
        defaults[nameof(PresetDeclaredViews)] = "Suggested views";
        defaults[nameof(PresetReaderViews)] = "My views";
        defaults[nameof(PresetDeclaredViewFixed)] = "This view comes with the grid. Save it under a new name to change it.";
        defaults[nameof(PresetScope)] = "View scope";
        defaults[nameof(PresetScopeNamed)] = "View scope: {label}";
    }
}
