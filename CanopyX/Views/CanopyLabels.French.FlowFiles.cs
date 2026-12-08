// Generated from CanopyX/Views/Locales/labels.json by Build/Sync-Assets.ps1.
namespace CanopyX;

public sealed partial class CanopyLabels {
    private static CanopyLabels WithFrenchFlowFiles(CanopyLabels labels) {
        labels.FlowFileChoose = "Choisir un fichier";
        labels.FlowFileChooseMany = "Choisir des fichiers";
        labels.FlowFileDrop = "ou déposez-le ici";
        labels.FlowFileDropMany = "ou déposez-les ici";
        labels.FlowFileRemove = "Retirer {file}";
        labels.FlowFileEntry = "{file} ({size})";
        labels.FlowFileReading = "Lecture de {file}…";
        labels.FlowFileTooLarge = "{file} dépasse {max}.";
        labels.FlowFileNotAccepted = "{file} n'est pas d'un type accepté par ce champ.";
        labels.FlowFileUnreadable = "Impossible de lire {file}.";
        return labels;
    }
}
