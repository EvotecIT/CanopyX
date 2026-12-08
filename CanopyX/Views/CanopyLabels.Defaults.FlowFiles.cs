using System;
using System.Collections.Generic;

namespace CanopyX;

public sealed partial class CanopyLabels {
    private static void AddFlowFileDefaults(Dictionary<string, string> defaults) {
        foreach (var entry in new Dictionary<string, string>(StringComparer.Ordinal) {
        [nameof(FlowFileChoose)] = "Choose a file",
        [nameof(FlowFileChooseMany)] = "Choose files",
        [nameof(FlowFileDrop)] = "or drop it here",
        [nameof(FlowFileDropMany)] = "or drop them here",
        [nameof(FlowFileRemove)] = "Remove {file}",
        [nameof(FlowFileEntry)] = "{file} ({size})",
        [nameof(FlowFileReading)] = "Reading {file}…",
        [nameof(FlowFileTooLarge)] = "{file} is larger than {max}.",
        [nameof(FlowFileNotAccepted)] = "{file} is not a type this field accepts.",
        [nameof(FlowFileUnreadable)] = "{file} could not be read.",
        }) defaults.Add(entry.Key, entry.Value);
    }
}
