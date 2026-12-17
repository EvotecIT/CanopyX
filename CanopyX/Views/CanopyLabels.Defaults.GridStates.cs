using System.Collections.Generic;

namespace CanopyX;

public sealed partial class CanopyLabels {
    private static void AddGridStatesDefaults(Dictionary<string, string> defaults) {
        defaults[nameof(GridNoMatchesSearch)] = "No {noun} match “{search}”.";
        defaults[nameof(GridNoMatchesSearchFilters)] = "[one]No {noun} match “{search}” with {count} filter.[other]No {noun} match “{search}” with {count} filters.";
        defaults[nameof(GridNoMatchesFilters)] = "[one]No {noun} match the {count} active filter.[other]No {noun} match the {count} active filters.";
        defaults[nameof(GridClearSearch)] = "Clear search";
        defaults[nameof(GridTimedOut)] = "Records took too long to load";
        defaults[nameof(GridTimedOutReason)] = "The source did not answer in time. Try again, or narrow the search or filters.";
        defaults[nameof(GridChanged)] = "Records changed while loading";
        defaults[nameof(GridChangedReason)] = "The source has newer data. Reload to show the current records.";
        defaults[nameof(GridReload)] = "Reload";
        defaults[nameof(GridOffline)] = "Could not reach the source";
        defaults[nameof(GridOfflineReason)] = "Check the network connection, then try again.";
    }
}
