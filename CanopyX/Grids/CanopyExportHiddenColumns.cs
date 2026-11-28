namespace CanopyX;

/// <summary>Chooses which hidden columns grid exports include.</summary>
/// <remarks>
/// A column is hidden when its definition starts it hidden (<see cref="CanopyColumn.Hidden"/>), when a declared view leaves it
/// out, or when the reader hides it in the column chooser. A column hidden only to fit a narrow screen is not hidden here: it
/// always exports. Columns with <see cref="CanopyColumn.Exportable"/> set to false never export, whichever choice applies.
/// </remarks>
public enum CanopyExportHiddenColumns {
    /// <summary>Exports follow the column chooser and leave every hidden column out. This is the default.</summary>
    Never,
    /// <summary>Exports include the columns the definition starts hidden (<see cref="CanopyColumn.Hidden"/>), even after the
    /// reader shows and hides them again; columns the reader or a declared view hid from a visible start stay out.</summary>
    Declared,
    /// <summary>The Export menu shows an Include hidden columns checkbox, off at first; while it is on, the menu's exports
    /// include every hidden column. Other exports follow <see cref="Never"/>.</summary>
    Ask,
    /// <summary>Exports include every hidden column, whoever hid it, in its place among the shown ones.</summary>
    Always
}
