// Generated from CanopyX/Views/Locales/labels.json by Build/Sync-Assets.ps1.
namespace CanopyX;

public sealed partial class CanopyLabels {
    private static CanopyLabels WithItalianGridStates(CanopyLabels labels) {
        labels.GridNoMatchesSearch = "Nessuna corrispondenza per «{search}»: {noun}.";
        labels.GridNoMatchesSearchFilters = "[one]Nessuna corrispondenza per «{search}» con {count} filtro: {noun}.[other]Nessuna corrispondenza per «{search}» con {count} filtri: {noun}.";
        labels.GridNoMatchesFilters = "[one]Nessuna corrispondenza con {count} filtro attivo: {noun}.[other]Nessuna corrispondenza con i {count} filtri attivi: {noun}.";
        labels.GridClearSearch = "Cancella ricerca";
        labels.GridTimedOut = "Il caricamento dei record ha richiesto troppo tempo";
        labels.GridTimedOutReason = "L’origine non ha risposto in tempo. Riprova oppure restringi la ricerca o i filtri.";
        labels.GridChanged = "I record sono cambiati durante il caricamento";
        labels.GridChangedReason = "L’origine ha dati più recenti. Ricarica per vedere i record attuali.";
        labels.GridReload = "Ricarica";
        labels.GridOffline = "Impossibile raggiungere l’origine";
        labels.GridOfflineReason = "Controlla la connessione di rete, poi riprova.";
        return labels;
    }
}
