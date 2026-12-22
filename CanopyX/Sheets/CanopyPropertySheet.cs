using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace CanopyX;

/// <summary>
/// A read-only list of settings in named sections: each value in use, its default and where it came from.
/// <see cref="ToView"/> maps it to an ordinary flat grid, and <see cref="ToRecords"/> to a value of a record panel. docs/property-sheet.md
/// describes it.
/// </summary>
/// <remarks>The host supplies the effective values, their state and their source. CanopyX does not evaluate precedence.</remarks>
public sealed partial class CanopyPropertySheet {
    /// <summary>The id of the hidden column that groups rows by section.</summary>
    public const string SectionColumn = "section";
    /// <summary>The id of the column with the property's name.</summary>
    public const string SettingColumn = "setting";
    /// <summary>The id of the column with the value in use.</summary>
    public const string ValueColumn = "value";
    /// <summary>The id of the column with the default. Present when at least one property has a default.</summary>
    public const string DefaultColumn = "default";
    /// <summary>The id of the column with the source. Present when at least one property has a source or a known state.</summary>
    public const string SourceColumn = "source";
    /// <summary>The id of the hidden column with the state token: set, default or inherited. Present when at least one state is known.</summary>
    public const string StateColumn = "state";
    /// <summary>The most sections with properties one sheet can hold.</summary>
    public const int MaxSections = 512;

    private const string SetToken = "set", DefaultToken = "default", InheritedToken = "inherited";
    private const string DescriptionField = "description", DetailsField = "details";
    private CanopyLabels _labels = new CanopyLabels();

    /// <summary>Creates a sheet.</summary>
    /// <param name="id">The identity of the grid the sheet becomes.</param>
    /// <param name="label">The accessible name of that grid.</param>
    /// <exception cref="ArgumentException">The id is empty or malformed, or the label is blank.</exception>
    public CanopyPropertySheet(string id, string label) {
        CanopyIdentifiers.Require(id, nameof(id));
        if (string.IsNullOrWhiteSpace(label)) throw new ArgumentException("A property sheet needs a label.", nameof(label));
        Id = id;
        Label = label;
    }

    /// <summary>Gets the grid identity.</summary>
    public string Id { get; }

    /// <summary>Gets the accessible name.</summary>
    public string Label { get; }

    /// <summary>Gets the sections in display order.</summary>
    public IList<CanopySheetSection> Sections { get; } = new List<CanopySheetSection>();

    /// <summary>Gets or sets the texts of the sheet and its grid. Set them before <see cref="ToView"/>, which writes them into columns and cells.</summary>
    /// <exception cref="ArgumentNullException">The value is null.</exception>
    public CanopyLabels Labels { get => _labels; set => _labels = value ?? throw new ArgumentNullException(nameof(value)); }

    /// <summary>Maps the sheet to a new inline, read-only grid grouped by section, in the order of the model.</summary>
    /// <returns>A grid the host can adjust further. The sheet and its cells are not changed.</returns>
    /// <exception cref="InvalidOperationException">Sections or properties repeat an id or are null, a state is unknown to CanopyX, or there are too many sections.</exception>
    public CanopyDataGridView ToView() {
        var sections = Check();
        var properties = sections.SelectMany(section => section.Properties).ToList();
        var hasDefaults = properties.Any(property => property.Default != null);
        var hasStates = properties.Any(property => property.State != CanopySheetState.Unknown);
        var hasSources = hasStates || properties.Any(property => property.Source != null);

        var view = new CanopyDataGridView(Id, Label) {
            Labels = Labels,
            RowIdentity = CanopyGridRowIdentity.StableKey,
            RowOrder = CanopyGridRowOrder.Supplied,
            AutoRowHeight = true,
            // A file without headings still says which section and state a setting has.
            ExportHiddenColumns = CanopyExportHiddenColumns.Declared,
            Record = new CanopyRecordPanel(),
            Reporting = new CanopyGridReporting { Grouping = new CanopyGridGrouping(SectionColumn), Responsive = true }
        };
        view.Columns.Add(new CanopyColumn(SettingColumn, Labels.SheetSetting) {
            RowHeader = true, Wrap = true, MaxLines = 12, Sortable = true, AlwaysVisible = true, ResponsivePriority = 0,
            Sizing = CanopyColumnSizing.Flex(3, 140, preferredWidth: 280)
        });
        view.Columns.Add(new CanopyColumn(ValueColumn, Labels.SheetValue) {
            Wrap = true, MaxLines = 12, Sortable = true, AlwaysVisible = true, ResponsivePriority = 0, CellLinks = Links(properties, property => property.Value),
            Sizing = CanopyColumnSizing.Flex(3, 120, preferredWidth: 240)
        });
        if (hasDefaults) view.Columns.Add(new CanopyColumn(DefaultColumn, Labels.SheetDefault) {
            Wrap = true, MaxLines = 12, Sortable = true, ResponsivePriority = 2, CellLinks = Links(properties, property => property.Default),
            Sizing = CanopyColumnSizing.Flex(2, 120, preferredWidth: 180)
        });
        if (hasSources) view.Columns.Add(new CanopyColumn(SourceColumn, Labels.SheetSource) {
            Wrap = true, MaxLines = 12, Sortable = true, ResponsivePriority = 1, CellLinks = Links(properties, property => property.Source),
            Sizing = CanopyColumnSizing.Flex(2, 140, preferredWidth: 220)
        });

        var grouping = new CanopyColumn(SectionColumn, Labels.SheetSection) { Hidden = true, Sortable = true };
        foreach (var section in sections) {
            grouping.ValueOrder.Add(section.Id);
            grouping.ValueLabels.Add(section.Id, section.Label);
        }
        view.Columns.Add(grouping);
        if (hasStates) {
            var state = new CanopyColumn(StateColumn, Labels.SheetState) { Hidden = true, Sortable = true };
            foreach (var known in new[] { CanopySheetState.Set, CanopySheetState.Inherited, CanopySheetState.Default }) {
                state.ValueOrder.Add(Token(known)!);
                state.ValueLabels.Add(Token(known)!, StateLabel(known));
            }
            view.Columns.Add(state);
            if (properties.Any(property => property.State == CanopySheetState.Set))
                view.QuickFilters.Add(new CanopyGridQuickFilter("set-here", Labels.SheetSetHere,
                    new CanopyGridFilter(StateColumn, CanopyGridFilterOperator.Equal, SetToken)) { ShowCount = true });
        }
        if (properties.Any(property => !string.IsNullOrWhiteSpace(property.Description)))
            view.Record.Fields.Add(new CanopyColumn(DescriptionField, Labels.SheetDescription) { Wrap = true, MaxLines = 12 });
        if (properties.Any(property => property.Fields.Count > 0))
            view.Record.Fields.Add(new CanopyColumn(DetailsField, Labels.SheetDetails) { Wrap = true, MaxLines = 12 });

        foreach (var section in sections) foreach (var property in section.Properties) view.Rows.Add(Row(section, property));
        view.Validate();
        return view;
    }

    private List<CanopySheetSection> Check() {
        var sectionIds = new HashSet<string>(StringComparer.Ordinal);
        var propertyIds = new HashSet<string>(StringComparer.Ordinal);
        foreach (var section in Sections) {
            if (section == null) throw new InvalidOperationException("A property sheet cannot contain a null section.");
            if (!sectionIds.Add(section.Id)) throw new InvalidOperationException("Section ids must be unique in a property sheet: " + section.Id + ".");
            foreach (var property in section.Properties) {
                if (property == null) throw new InvalidOperationException("Section '" + section.Id + "' contains a null property.");
                if (!propertyIds.Add(property.Id)) throw new InvalidOperationException("Property ids must be unique in a property sheet: " + property.Id + ".");
                if (property.State < CanopySheetState.Unknown || property.State > CanopySheetState.Set)
                    throw new InvalidOperationException("Property '" + property.Id + "' has an undefined state.");
            }
        }
        var shown = Sections.Where(section => section.Properties.Count > 0).ToList();
        if (shown.Count > MaxSections) throw new InvalidOperationException("A property sheet supports at most 512 sections with properties.");
        return shown;
    }

    private CanopyGridRow Row(CanopySheetSection section, CanopySheetProperty property) {
        var row = new CanopyGridRow(property.Id);
        row.Cells.Add(SectionColumn, section.Id);
        row.Cells.Add(SettingColumn, property.Label);
        var value = property.SecretStored is bool stored
            ? new CanopyCell(stored ? Labels.SheetStored : Labels.SheetNotStored) { Tone = Tone.Muted } : Text(property.Value);
        if (value != null) {
            row.Cells.Add(ValueColumn, property.State == CanopySheetState.Default ? Quiet(value) : value);
        }
        if (Text(property.Default) is CanopyCell fallback) row.Cells.Add(DefaultColumn, Quiet(fallback));
        if (Source(property) is CanopyCell source) row.Cells.Add(SourceColumn, source);
        if (Token(property.State) is string token) row.Cells.Add(StateColumn, token);
        if (!string.IsNullOrWhiteSpace(property.Description)) row.Fields.Add(DescriptionField, property.Description!);
        if (property.Fields.Count > 0) row.Fields.Add(DetailsField, CanopyCell.Object(property.Fields.ToArray()));
        return row;
    }

    /// <summary>Defaults step back, so the values someone chose stand out; a tone from the host stays.</summary>
    private static CanopyCell Quiet(CanopyCell cell) {
        if (cell.IsStructured || cell.Tone != Tone.None) return cell;
        var quiet = cell.Copy();
        quiet.Tone = Tone.Muted;
        return quiet;
    }

    /// <summary>The state is always a word: a badge beside a named source, or the source's own text when the host names none.</summary>
    private CanopyCell? Source(CanopySheetProperty property) {
        var known = property.State != CanopySheetState.Unknown;
        if (property.Source == null) return known ? new CanopyCell(StateLabel(property.State)) { Tone = Tone.Muted } : null;
        var source = Text(property.Source)!;
        if (!known) return source;
        source = source.Copy();
        source.Badges.Add(new CanopyBadge(StateLabel(property.State), property.State == CanopySheetState.Set ? Tone.Info : Tone.Neutral));
        return source;
    }

    /// <summary>
    /// A sheet mixes types in one text column, so numbers and dates become text; the raw text stays invariant beside a host's
    /// own display text. Null and empty text stay distinguishable, as in dataset comparison.
    /// </summary>
    private CanopyCell? Text(CanopyCell? source) {
        if (source == null) return null;
        var raw = CanopyGridValues.Normalize(source.Value);
        if (raw is bool || raw is string text && text.Length != 0) return source;
        if (raw == null || raw is string) {
            if (source.IsStructured || !string.IsNullOrEmpty(source.Text)) return source;
            var blank = source.Copy();
            blank.Text = raw == null ? "null" : "\"\"";
            return blank;
        }
        var cell = source.CopyAsText(raw is DateTime date ? CanopyCell.FormatIso(date) : raw is double real ? NumberText(real) : Convert.ToString(raw, CultureInfo.InvariantCulture));
        if (raw is DateTime) cell.Text ??= source.DisplayText(CanopyColumnKind.DateTime, Labels);
        return cell;
    }

    /// <summary>The shortest text that reads back as the same number; .NET Framework's default keeps only 15 digits.</summary>
    private static string NumberText(double value) {
        var text = value.ToString(CultureInfo.InvariantCulture);
        return double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var read) && read.Equals(value)
            ? text : value.ToString("G17", CultureInfo.InvariantCulture);
    }

    private static bool Links(IEnumerable<CanopySheetProperty> properties, Func<CanopySheetProperty, CanopyCell?> cell) =>
        properties.Any(property => cell(property)?.Href != null);

    private string StateLabel(CanopySheetState state) => state switch {
        CanopySheetState.Set => Labels.SheetSet, CanopySheetState.Inherited => Labels.SheetInherited, _ => Labels.SheetDefault
    };

    private static string? Token(CanopySheetState state) => state switch {
        CanopySheetState.Set => SetToken, CanopySheetState.Inherited => InheritedToken, CanopySheetState.Default => DefaultToken, _ => null
    };
}
