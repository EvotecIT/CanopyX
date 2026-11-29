using CanopyX;

namespace CanopyX.Data;

/// <summary>A validated secret cell in a submitted or checked records answer.</summary>
public sealed class CanopyFlowRecordSecret {
    internal CanopyFlowRecordSecret(string id, string fieldId, string columnId, int rowIndex, CanopyFlowRecordRow? originalRow,
        string? parentColumnId, int? parentRowIndex, CanopyFlowRecordRow? originalParentRow, CanopyFlowSecretState state) {
        Id = id;
        FieldId = fieldId;
        ColumnId = columnId;
        RowIndex = rowIndex;
        OriginalRow = originalRow;
        ParentColumnId = parentColumnId;
        ParentRowIndex = parentRowIndex;
        OriginalParentRow = originalParentRow;
        State = state;
    }

    /// <summary>Gets the id to pass to the submission or request's one-read secret accessor.</summary>
    public string Id { get; }

    /// <summary>Gets the records field id.</summary>
    public string FieldId { get; }

    /// <summary>Gets the secret column id.</summary>
    public string ColumnId { get; }

    /// <summary>Gets the zero-based row position in the current answer.</summary>
    public int RowIndex { get; }

    /// <summary>Gets the original row address, or null for a new row.</summary>
    public CanopyFlowRecordRow? OriginalRow { get; }

    /// <summary>Gets the records column containing the row for a nested secret.</summary>
    public string? ParentColumnId { get; }

    /// <summary>Gets the zero-based parent position in the current answer for a nested secret.</summary>
    public int? ParentRowIndex { get; }

    /// <summary>Gets the original address of the parent if it existed in the baseline.</summary>
    public CanopyFlowRecordRow? OriginalParentRow { get; }

    /// <summary>Gets the secret's state.</summary>
    public CanopyFlowSecretState State { get; }
}
