using System.Collections.Generic;

namespace CanopyX;

public sealed partial class CanopyLabels {
    // The labels each view and lazy part declares in its own Defaults file.
    private static void AddPartDefaults(Dictionary<string, string> defaults) {
        AddCalendarDefaults(defaults);
        AddChangesDefaults(defaults);
        AddUiDefaults(defaults);
        AddAnalysisDefaults(defaults);
        AddFlowSecretDefaults(defaults);
        AddFlowFileDefaults(defaults);
        AddDataViewsDefaults(defaults);
        AddRowActionsDefaults(defaults);
        AddGridStatesDefaults(defaults);
        AddPresetsDefaults(defaults);
        AddSheetDefaults(defaults);
        AddDetailsDefaults(defaults);
        AddGridUnitsDefaults(defaults);
    }
}
