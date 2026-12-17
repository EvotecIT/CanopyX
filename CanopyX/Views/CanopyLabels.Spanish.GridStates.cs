// Generated from CanopyX/Views/Locales/labels.json by Build/Sync-Assets.ps1.
namespace CanopyX;

public sealed partial class CanopyLabels {
    private static CanopyLabels WithSpanishGridStates(CanopyLabels labels) {
        labels.GridNoMatchesSearch = "Sin {noun} que coincidan con «{search}».";
        labels.GridNoMatchesSearchFilters = "[one]Sin {noun} que coincidan con «{search}» y {count} filtro activo.[other]Sin {noun} que coincidan con «{search}» y {count} filtros activos.";
        labels.GridNoMatchesFilters = "[one]Sin {noun} que coincidan con {count} filtro activo.[other]Sin {noun} que coincidan con los {count} filtros activos.";
        labels.GridClearSearch = "Borrar búsqueda";
        labels.GridTimedOut = "La carga de los registros tardó demasiado";
        labels.GridTimedOutReason = "El origen no respondió a tiempo. Vuelva a intentarlo o acote la búsqueda o los filtros.";
        labels.GridChanged = "Los registros cambiaron durante la carga";
        labels.GridChangedReason = "El origen tiene datos más recientes. Recargue para ver los registros actuales.";
        labels.GridReload = "Recargar";
        labels.GridOffline = "No se pudo conectar con el origen";
        labels.GridOfflineReason = "Compruebe la conexión de red y vuelva a intentarlo.";
        return labels;
    }
}
