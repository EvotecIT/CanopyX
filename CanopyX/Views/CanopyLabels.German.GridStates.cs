// Generated from CanopyX/Views/Locales/labels.json by Build/Sync-Assets.ps1.
namespace CanopyX;

public sealed partial class CanopyLabels {
    private static CanopyLabels WithGermanGridStates(CanopyLabels labels) {
        labels.GridNoMatchesSearch = "Keine {noun} passen zu „{search}“.";
        labels.GridNoMatchesSearchFilters = "[one]Keine {noun} passen zu „{search}“ und {count} aktivem Filter.[other]Keine {noun} passen zu „{search}“ und {count} aktiven Filtern.";
        labels.GridNoMatchesFilters = "[one]Keine {noun} passen zu {count} aktivem Filter.[other]Keine {noun} passen zu den {count} aktiven Filtern.";
        labels.GridClearSearch = "Suche löschen";
        labels.GridTimedOut = "Das Laden der Datensätze hat zu lange gedauert";
        labels.GridTimedOutReason = "Die Quelle hat nicht rechtzeitig geantwortet. Versuchen Sie es erneut oder grenzen Sie Suche oder Filter ein.";
        labels.GridChanged = "Die Datensätze haben sich beim Laden geändert";
        labels.GridChangedReason = "Die Quelle hat neuere Daten. Laden Sie neu, um die aktuellen Datensätze zu sehen.";
        labels.GridReload = "Neu laden";
        labels.GridOffline = "Die Quelle ist nicht erreichbar";
        labels.GridOfflineReason = "Prüfen Sie die Netzwerkverbindung und versuchen Sie es erneut.";
        return labels;
    }
}
