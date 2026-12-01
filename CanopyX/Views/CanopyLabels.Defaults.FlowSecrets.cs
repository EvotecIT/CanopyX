using System;
using System.Collections.Generic;

namespace CanopyX;

public sealed partial class CanopyLabels {
    private static void AddFlowSecretDefaults(Dictionary<string, string> defaults) {
        foreach (var entry in new Dictionary<string, string>(StringComparer.Ordinal) {
        [nameof(FlowSecretSet)] = "Set",
        [nameof(FlowSecretKept)] = "Unchanged",
        [nameof(FlowSecretNotSet)] = "Not set",
        [nameof(FlowSecretHint)] = "A value is saved. Leave blank to keep it.",
        [nameof(FlowSecretClear)] = "Clear the saved value",
        [nameof(FlowSecretRestore)] = "Keep the saved value",
        [nameof(FlowSecretCleared)] = "Cleared",
        [nameof(FlowSecretClearedHint)] = "The saved value is removed when you submit.",
        [nameof(FlowSecretShow)] = "Show",
        [nameof(FlowSecretHide)] = "Hide",
        [nameof(FlowSecretReveal)] = "Show {field}",
        [nameof(FlowSecretConceal)] = "{action} {field}",
        [nameof(FlowSecretContext)] = "{name} ({context})",
        }) defaults.Add(entry.Key, entry.Value);
    }
}
