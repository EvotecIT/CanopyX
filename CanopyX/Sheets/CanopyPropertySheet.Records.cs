using System;
using System.Linq;

namespace CanopyX;

public sealed partial class CanopyPropertySheet {
    /// <summary>The id of the column with the description in <see cref="ToRecords"/>. Present when at least one property has one.</summary>
    public const string DescriptionColumn = DescriptionField;
    /// <summary>The id of the column with the further facts in <see cref="ToRecords"/>. Present when at least one property has them.</summary>
    public const string DetailsColumn = DetailsField;

    /// <summary>
    /// Maps the sheet to a collection that a record panel, and so a tree's details pane, draws as settings under section headings.
    /// Put it in a record field with <see cref="CanopyCell.Sheet"/>.
    /// </summary>
    /// <returns>A collection the host can adjust further. The sheet and its cells are not changed.</returns>
    /// <exception cref="InvalidOperationException">Sections or properties repeat an id or are null, a state is unknown to CanopyX, or there are too many sections.</exception>
    public CanopyRecordList ToRecords() {
        var sections = Check();
        var properties = sections.SelectMany(section => section.Properties).ToList();
        var list = new CanopyRecordList { Display = CanopyRecordListDisplay.Sheet };
        void Add(string id, string title, Func<CanopySheetProperty, CanopyCell?>? links = null) =>
            list.Columns.Add(new CanopyColumn(id, title) { Wrap = true, MaxLines = 12, Sortable = true, CellLinks = links != null && Links(properties, links) });

        Add(SettingColumn, Labels.SheetSetting);
        Add(ValueColumn, Labels.SheetValue, property => property.Value);
        if (properties.Any(property => property.Default != null)) Add(DefaultColumn, Labels.SheetDefault, property => property.Default);
        if (properties.Any(property => property.Source != null || property.State != CanopySheetState.Unknown)) Add(SourceColumn, Labels.SheetSource, property => property.Source);
        if (properties.Any(property => !string.IsNullOrWhiteSpace(property.Description))) Add(DescriptionColumn, Labels.SheetDescription);
        if (properties.Any(property => property.Fields.Count > 0)) Add(DetailsColumn, Labels.SheetDetails);
        var grouping = new CanopyColumn(SectionColumn, Labels.SheetSection) { Hidden = true, Sortable = true };
        foreach (var section in sections) {
            grouping.ValueOrder.Add(section.Id);
            grouping.ValueLabels.Add(section.Id, section.Label);
        }
        list.Columns.Add(grouping);
        foreach (var section in sections) foreach (var property in section.Properties) {
            var source = Row(section, property);
            var row = new CanopyGridRow(source.Id);
            foreach (var cell in source.Cells) if (cell.Key != StateColumn) row.Cells.Add(cell.Key, cell.Value);
            if (source.HasFields) foreach (var field in source.Fields) row.Cells.Add(field.Key, field.Value);
            list.Rows.Add(row);
        }
        list.Validate();
        return list;
    }
}
