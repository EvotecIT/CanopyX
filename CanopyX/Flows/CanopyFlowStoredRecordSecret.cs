using System;
using System.Collections.Generic;
using CanopyX.Json;

namespace CanopyX;

/// <summary>Marks an original records cell whose secret is already stored by the host.</summary>
public sealed class CanopyFlowStoredRecordSecret {
    /// <summary>Marks a secret in a row at the top level of a records field.</summary>
    public CanopyFlowStoredRecordSecret(string fieldId, CanopyFlowRecordRow row, string columnId)
        : this(fieldId, row, columnId, null, null) { }

    /// <summary>Marks a secret in a sub-record under the given parent row and records column.</summary>
    public CanopyFlowStoredRecordSecret(string fieldId, CanopyFlowRecordRow row, string columnId, CanopyFlowRecordRow? parentRow, string? parentColumnId) {
        FieldId = CanopyFlowValues.RequireIdentifier(fieldId, nameof(fieldId), "A records field id");
        Row = row ?? throw new ArgumentNullException(nameof(row));
        ColumnId = CanopyFlowValues.RequireIdentifier(columnId, nameof(columnId), "A secret column id");
        if ((parentRow == null) != (parentColumnId == null)) throw new ArgumentException("A nested secret needs both a parent row and a parent column.");
        ParentRow = parentRow;
        ParentColumnId = parentColumnId == null ? null : CanopyFlowValues.RequireIdentifier(parentColumnId, nameof(parentColumnId), "A records column id");
    }

    /// <summary>Gets the records field id.</summary>
    public string FieldId { get; }

    /// <summary>Gets the original row address.</summary>
    public CanopyFlowRecordRow Row { get; }

    /// <summary>Gets the secret column id.</summary>
    public string ColumnId { get; }

    /// <summary>Gets the original address of the parent row for a nested secret.</summary>
    public CanopyFlowRecordRow? ParentRow { get; }

    /// <summary>Gets the nested records column id for a nested secret.</summary>
    public string? ParentColumnId { get; }

    internal void Write(CanopyJsonWriter writer) {
        writer.BeginObject().Property("field", FieldId).Name("row");
        Row.Write(writer);
        writer.Property("column", ColumnId);
        if (ParentRow != null) {
            writer.Name("parent").BeginObject().Name("row");
            ParentRow.Write(writer);
            writer.Property("column", ParentColumnId!).EndObject();
        }
        writer.EndObject();
    }

    internal static CanopyFlowStoredRecordSecret Read(object? node) {
        const string what = "A stored record secret";
        var map = CanopyFlowContract.Object(node, what, "field", "row", "column", "parent");
        var field = CanopyFlowContract.RequiredText(map, "field", what);
        var column = CanopyFlowContract.RequiredText(map, "column", what);
        var row = ReadRow(map);
        if (!map.TryGetValue("parent", out var rawParent)) return new CanopyFlowStoredRecordSecret(field, row, column);
        var parent = CanopyFlowContract.Object(rawParent, what, "row", "column");
        return new CanopyFlowStoredRecordSecret(field, row, column, ReadRow(parent), CanopyFlowContract.RequiredText(parent, "column", what));
    }

    private static CanopyFlowRecordRow ReadRow(Dictionary<string, object?> map) =>
        CanopyFlowRecordRow.Read(map.TryGetValue("row", out var row) ? row : null);
}
