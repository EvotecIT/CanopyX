namespace CanopyX;

/// <summary>How the record panel draws a collection of records.</summary>
public enum CanopyRecordListDisplay {
    /// <summary>A nested grid or tree, cards in a narrow panel, and a table in print.</summary>
    Auto,
    /// <summary>A list of settings under section headings, as <see cref="CanopyPropertySheet.ToRecords"/> writes them.</summary>
    Sheet
}
