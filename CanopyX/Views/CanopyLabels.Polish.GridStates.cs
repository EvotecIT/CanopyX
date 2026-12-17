// Generated from CanopyX/Views/Locales/labels.json by Build/Sync-Assets.ps1.
namespace CanopyX;

public sealed partial class CanopyLabels {
    private static CanopyLabels WithPolishGridStates(CanopyLabels labels) {
        labels.GridNoMatchesSearch = "Brak {noun} pasujących do „{search}”.";
        labels.GridNoMatchesSearchFilters = "[one]Brak {noun} pasujących do „{search}” przy {count} filtrze.[other]Brak {noun} pasujących do „{search}” przy {count} filtrach.";
        labels.GridNoMatchesFilters = "[one]Brak {noun} pasujących do {count} aktywnego filtra.[other]Brak {noun} pasujących do {count} aktywnych filtrów.";
        labels.GridClearSearch = "Wyczyść wyszukiwanie";
        labels.GridTimedOut = "Wczytywanie rekordów trwało zbyt długo";
        labels.GridTimedOutReason = "Źródło nie odpowiedziało na czas. Spróbuj ponownie albo zawęź wyszukiwanie lub filtry.";
        labels.GridChanged = "Rekordy zmieniły się podczas wczytywania";
        labels.GridChangedReason = "Źródło ma nowsze dane. Wczytaj ponownie, aby zobaczyć aktualne rekordy.";
        labels.GridReload = "Wczytaj ponownie";
        labels.GridOffline = "Nie można połączyć się ze źródłem";
        labels.GridOfflineReason = "Sprawdź połączenie sieciowe i spróbuj ponownie.";
        return labels;
    }
}
