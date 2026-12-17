// Generated from CanopyX/Views/Locales/labels.json by Build/Sync-Assets.ps1.
namespace CanopyX;

public sealed partial class CanopyLabels {
    private static CanopyLabels WithFrenchGridStates(CanopyLabels labels) {
        labels.GridNoMatchesSearch = "Aucune correspondance pour « {search} » : {noun}.";
        labels.GridNoMatchesSearchFilters = "[one]Aucune correspondance pour « {search} » avec {count} filtre : {noun}.[other]Aucune correspondance pour « {search} » avec {count} filtres : {noun}.";
        labels.GridNoMatchesFilters = "[one]Aucune correspondance avec {count} filtre actif : {noun}.[other]Aucune correspondance avec les {count} filtres actifs : {noun}.";
        labels.GridClearSearch = "Effacer la recherche";
        labels.GridTimedOut = "Le chargement des enregistrements a pris trop de temps";
        labels.GridTimedOutReason = "La source n’a pas répondu à temps. Réessayez ou affinez la recherche ou les filtres.";
        labels.GridChanged = "Les enregistrements ont changé pendant le chargement";
        labels.GridChangedReason = "La source contient des données plus récentes. Rechargez pour afficher les enregistrements actuels.";
        labels.GridReload = "Recharger";
        labels.GridOffline = "Impossible de joindre la source";
        labels.GridOfflineReason = "Vérifiez la connexion réseau, puis réessayez.";
        return labels;
    }
}
