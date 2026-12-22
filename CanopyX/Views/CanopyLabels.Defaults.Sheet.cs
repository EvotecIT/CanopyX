using System.Collections.Generic;

namespace CanopyX;

public sealed partial class CanopyLabels {
    private static void AddSheetDefaults(Dictionary<string, string> defaults) {
        defaults[nameof(SheetSection)] = "Section";
        defaults[nameof(SheetSetting)] = "Setting";
        defaults[nameof(SheetValue)] = "Value";
        defaults[nameof(SheetDefault)] = "Default";
        defaults[nameof(SheetSource)] = "Source";
        defaults[nameof(SheetState)] = "State";
        defaults[nameof(SheetSet)] = "Set";
        defaults[nameof(SheetInherited)] = "Inherited";
        defaults[nameof(SheetSetHere)] = "Set here";
        defaults[nameof(SheetStored)] = "Stored";
        defaults[nameof(SheetNotStored)] = "Not stored";
        defaults[nameof(SheetDescription)] = "Description";
        defaults[nameof(SheetDetails)] = "Details";
    }
}
