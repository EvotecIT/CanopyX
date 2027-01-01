using System;
using System.Collections.Generic;
using CanopyX.Json;

namespace CanopyX;

/// <summary>
/// A column of a records field (<see cref="CanopyFlowField.Columns"/>): a typed cell per row, edited with the same editor and checks
/// as a grid cell of that type.
/// </summary>
public sealed class CanopyFlowRecordColumn {
    private int? _width;
    private int? _maxItems;

    internal const int DefaultMaxItems = 100;

    /// <summary>Creates a column.</summary>
    /// <param name="id">The id, unique in the field, which keys the cell in each row: a letter, then up to 63 letters, digits, hyphens and underscores.</param>
    /// <param name="header">The header: plain text of at most 200 characters.</param>
    /// <param name="kind">The cell type.</param>
    /// <exception cref="ArgumentException"><paramref name="id"/> is not a valid id.</exception>
    public CanopyFlowRecordColumn(string id, string header, CanopyFlowRecordColumnKind kind = CanopyFlowRecordColumnKind.Text) {
        Id = CanopyFlowValues.RequireIdentifier(id, nameof(id), "A column id");
        Header = header;
        Kind = kind;
    }

    /// <summary>Gets the column's id.</summary>
    public string Id { get; }

    /// <summary>Gets or sets the header. Plain text of at most 200 characters.</summary>
    public string Header { get; set; }

    /// <summary>Gets or sets the cell type.</summary>
    public CanopyFlowRecordColumnKind Kind { get; set; }

    /// <summary>Gets or sets whether an empty cell is an error (<see cref="CanopyCellValidation.Required"/> of <see cref="Validation"/>).</summary>
    public bool IsRequired {
        get => Validation.Required;
        set => Validation.Required = value;
    }

    /// <summary>
    /// Gets or sets whether the column shows only in a row's details dialog, not in the table. Records whose rows have more fields
    /// than fit across the page keep the few that identify a row in the table and the rest here; when any column is a detail, each
    /// row has an Edit button that opens every field of the row.
    /// </summary>
    public bool IsDetail { get; set; }

    /// <summary>Gets or sets whether this scalar column names the row and identifies it in review. At most one column per list may be the key.</summary>
    public bool IsKey { get; set; }

    /// <summary>
    /// Gets or sets whether the column is never shown. Its cell holds any JSON value, which travels with its row as the reader
    /// edits, moves or re-keys the row, so a host can keep what the form doesn't edit on the row it belongs to. A new row's
    /// cell is null. A hidden column has no type, checks or options, is never a key, detail or sub-column, and the review
    /// doesn't list it.
    /// </summary>
    public bool IsHidden { get; set; }

    /// <summary>Gets the cell's checks: a range for number and byte-size columns (in bytes), lengths and a pattern for text columns, and one message.</summary>
    public CanopyCellValidation Validation { get; } = new CanopyCellValidation();

    /// <summary>Gets or sets whether leaving the input blank keeps a stored secret. Null uses the default of true.</summary>
    public bool? KeepWhenBlank { get; set; }

    /// <summary>Gets or sets whether the secret can be revealed. Null uses the default of true.</summary>
    public bool? Reveal { get; set; }

    /// <summary>
    /// Gets the options of a select column, which needs them, or of a list column, whose texts are then chosen with check boxes
    /// instead of typed one per line.
    /// </summary>
    public IList<CanopyFlowOption> Options { get; } = new List<CanopyFlowOption>();

    /// <summary>Gets the scalar sub-columns of a records column (1 to 16, in display order).</summary>
    public IList<CanopyFlowRecordColumn> Columns { get; } = new List<CanopyFlowRecordColumn>();

    /// <summary>Gets or sets the item limit of a records column, 1 to 1,000. Null uses the default of 100.</summary>
    /// <exception cref="ArgumentOutOfRangeException">The limit is outside 1 to 1,000.</exception>
    public int? MaxItems {
        get => _maxItems;
        set => _maxItems = value < 1 || value > CanopyFlowValues.MaxItems
            ? throw new ArgumentOutOfRangeException(nameof(value), value, "A records column holds 1 to 1,000 items.")
            : value;
    }

    /// <summary>Gets or sets the column's minimum width in pixels, 60 to 480; null fits the editor.</summary>
    /// <exception cref="ArgumentOutOfRangeException">The width is outside 60 to 480.</exception>
    public int? Width {
        get => _width;
        set => _width = value < 60 || value > 480 ? throw new ArgumentOutOfRangeException(nameof(value), value, "A column is 60 to 480 pixels wide.") : value;
    }

    // Every option of a list column is drawn as a check box, so it takes as many as a multiple choice.
    private int OptionLimit => Kind == CanopyFlowRecordColumnKind.List ? CanopyFlowValues.MaxOptions : CanopyFlowValues.MaxSearchedOptions;

    /// <summary>Adds an option of a select or list column.</summary>
    /// <param name="value">The value: text, a number or true or false; text for a list column.</param>
    /// <param name="label">The text the reader sees, or null to show the value.</param>
    /// <returns>The column.</returns>
    public CanopyFlowRecordColumn Option(object value, string? label = null) { Options.Add(new CanopyFlowOption(value, label)); return this; }

    private static readonly (string Wire, CanopyFlowRecordColumnKind Value)[] KindNames = {
        ("text", CanopyFlowRecordColumnKind.Text), ("number", CanopyFlowRecordColumnKind.Number), ("date", CanopyFlowRecordColumnKind.Date),
        ("time", CanopyFlowRecordColumnKind.Time), ("select", CanopyFlowRecordColumnKind.Select), ("toggle", CanopyFlowRecordColumnKind.Toggle),
        ("list", CanopyFlowRecordColumnKind.List), ("duration", CanopyFlowRecordColumnKind.Duration), ("byteSize", CanopyFlowRecordColumnKind.ByteSize),
        ("records", CanopyFlowRecordColumnKind.Records), ("secret", CanopyFlowRecordColumnKind.Secret)
    };

    /// <summary>The flow field kind whose value rules a cell of this column follows.</summary>
    internal CanopyFlowFieldKind FieldKind => Kind switch {
        CanopyFlowRecordColumnKind.Number => CanopyFlowFieldKind.Number,
        CanopyFlowRecordColumnKind.Date => CanopyFlowFieldKind.Date,
        CanopyFlowRecordColumnKind.Time => CanopyFlowFieldKind.Time,
        CanopyFlowRecordColumnKind.Select => CanopyFlowFieldKind.Select,
        CanopyFlowRecordColumnKind.Toggle => CanopyFlowFieldKind.Toggle,
        CanopyFlowRecordColumnKind.List => CanopyFlowFieldKind.List,
        CanopyFlowRecordColumnKind.Duration => CanopyFlowFieldKind.Duration,
        CanopyFlowRecordColumnKind.ByteSize => CanopyFlowFieldKind.Number,
        CanopyFlowRecordColumnKind.Records => CanopyFlowFieldKind.Records,
        CanopyFlowRecordColumnKind.Secret => CanopyFlowFieldKind.Secret,
        _ => CanopyFlowFieldKind.Text
    };

    /// <summary>A stand-in field for the value rules of one cell (CanopyFlowValues and the submission's checks).</summary>
    internal CanopyFlowField CellField() {
        var field = new CanopyFlowField(Id, FieldKind, Header);
        foreach (var option in Options) field.Options.Add(option);
        if (Kind == CanopyFlowRecordColumnKind.Records) {
            field.MaxItems = MaxItems ?? DefaultMaxItems;
            foreach (var column in Columns) field.Columns.Add(column);
        }
        field.Validation.Required = Validation.Required;
        field.Validation.Minimum = Validation.Minimum; field.Validation.Maximum = Validation.Maximum;
        field.Validation.MinLength = Validation.MinLength; field.Validation.MaxLength = Validation.MaxLength;
        field.Validation.Pattern = Validation.Pattern; field.Validation.Message = Validation.Message;
        return field;
    }

    internal void Validate(string field, bool nested = false) {
        var what = "Column " + Id + " of field " + field;
        CanopyFlowValues.CheckShort(Header, what + " (title)", required: true);
        if (!Enum.IsDefined(typeof(CanopyFlowRecordColumnKind), Kind)) throw new InvalidOperationException(what + " has an unknown type.");
        if (IsKey && (Kind == CanopyFlowRecordColumnKind.List || Kind == CanopyFlowRecordColumnKind.Records))
            throw new InvalidOperationException(what + ": a row key must be a scalar column.");
        if (IsKey && Kind == CanopyFlowRecordColumnKind.Secret)
            throw new InvalidOperationException(what + ": a secret column cannot be a row key.");
        if (Kind != CanopyFlowRecordColumnKind.Secret && (KeepWhenBlank.HasValue || Reveal.HasValue))
            throw new InvalidOperationException(what + ": only a secret column takes secret options.");
        if (IsHidden) {
            var rules = Validation;
            if (nested || Kind != CanopyFlowRecordColumnKind.Text || IsKey || IsDetail || rules.Required || Width.HasValue || Options.Count > 0 ||
                rules.Minimum.HasValue || rules.Maximum.HasValue || rules.MinLength.HasValue || rules.MaxLength.HasValue || rules.Pattern != null || rules.Message != null)
                throw new InvalidOperationException(what + ": a hidden column only carries its value: no type, checks, options or width, never a key, detail or sub-column.");
        }
        ValidateSubColumns(what, nested);
        if (Validation.Earliest.HasValue || Validation.Latest.HasValue) throw new InvalidOperationException(what + ": records columns have no date-and-time range.");
        Validation.Validate(FieldKind, field + "." + Id);
        if (Kind == CanopyFlowRecordColumnKind.ByteSize && (Validation.Minimum < 0 || Validation.Maximum < 0)) throw new InvalidOperationException(what + ": a byte-size range is zero or more bytes.");
        if (Kind == CanopyFlowRecordColumnKind.Select ? Options.Count == 0 : Kind != CanopyFlowRecordColumnKind.List && Options.Count > 0)
            throw new InvalidOperationException(what + ": a select column needs options, and only a select or list column has them.");
        if (Options.Count > OptionLimit) throw new InvalidOperationException(what + " has more than " + OptionLimit + " options.");
        var values = new HashSet<object>();
        for (var index = 0; index < Options.Count; index++) {
            var option = Options[index] ?? throw new InvalidOperationException(what + " has a null option.");
            option.Validate(field + "." + Id);
            if (Kind == CanopyFlowRecordColumnKind.List && (!(option.Value is string text) || text.Length == 0 || option.DisabledReason != null))
                throw new InvalidOperationException(what + ": the options of a list column are texts the reader can choose.");
            if (!values.Add(option.Value)) throw new InvalidOperationException(what + " has two options with the same value.");
        }
    }

    private void ValidateSubColumns(string what, bool nested) {
        if (Kind != CanopyFlowRecordColumnKind.Records) {
            if (Columns.Count > 0 || MaxItems.HasValue) throw new InvalidOperationException(what + ": only a records column has sub-columns or an item limit.");
            if (nested && IsDetail) throw new InvalidOperationException(what + ": sub-columns cannot be details.");
            return;
        }

        if (nested || !IsDetail) throw new InvalidOperationException(what + ": a records column must be a detail column and cannot be nested again.");
        if (Columns.Count == 0 || Columns.Count > CanopyFlowField.MaxRecordColumns) throw new InvalidOperationException(what + " needs 1 to 16 sub-columns.");
        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var column in Columns) {
            if (column == null || !ids.Add(column.Id)) throw new InvalidOperationException(what + " has a null sub-column or two sub-columns with the same id.");
            column.Validate(Id, nested: true);
        }
        ValidateKeys(Columns, what);
    }

    internal static void ValidateKeys(IEnumerable<CanopyFlowRecordColumn> columns, string what) {
        var hasKey = false;
        foreach (var column in columns) {
            if (!column.IsKey) continue;
            if (hasKey) throw new InvalidOperationException(what + " has more than one row key column.");
            hasKey = true;
        }
    }

    internal void WriteJson(CanopyJsonWriter writer) {
        writer.BeginObject().Property("id", Id).Property("title", Header);
        if (Kind != CanopyFlowRecordColumnKind.Text) writer.Property("type", KindNames[(int)Kind].Wire);
        if (IsRequired) writer.Property("required", true);
        if (IsDetail) writer.Property("detail", true);
        if (IsKey) writer.Property("key", true);
        if (IsHidden) writer.Property("hidden", true);
        if (KeepWhenBlank.HasValue) writer.Property("keepWhenBlank", KeepWhenBlank.Value);
        if (Reveal.HasValue) writer.Property("reveal", Reveal.Value);
        writer.OptionalProperty("width", Width).OptionalProperty("maxItems", MaxItems);
        if (Columns.Count > 0) {
            writer.Name("columns").BeginArray();
            foreach (var column in Columns) column.WriteJson(writer);
            writer.EndArray();
        }
        if (Options.Count > 0) {
            writer.Name("options").BeginArray();
            foreach (var option in Options) option.WriteJson(writer);
            writer.EndArray();
        }

        var rules = Validation;
        if (rules.Minimum.HasValue || rules.Maximum.HasValue || rules.MinLength.HasValue || rules.MaxLength.HasValue || rules.Pattern != null || rules.Message != null) {
            writer.Name("validation").BeginObject();
            if (rules.Minimum.HasValue) writer.Name("min").Number(rules.Minimum.Value);
            if (rules.Maximum.HasValue) writer.Name("max").Number(rules.Maximum.Value);
            writer.OptionalProperty("minLength", rules.MinLength).OptionalProperty("maxLength", rules.MaxLength).OptionalProperty("pattern", rules.Pattern).OptionalProperty("message", rules.Message);
            writer.EndObject();
        }

        writer.EndObject();
    }

    internal static CanopyFlowRecordColumn Read(object? node, string what, bool nested = false) {
        var map = CanopyFlowContract.Object(node, what + " (column)", "id", "title", "type", "required", "detail", "key", "options", "validation", "width", "columns", "maxItems", "keepWhenBlank", "reveal", "hidden");
        var id = CanopyFlowContract.RequiredText(map, "id", what);
        if (!CanopyFlowValues.IsIdentifier(id)) throw new InvalidOperationException(what + " has a column with an invalid id.");
        var type = CanopyFlowContract.Text(map, "type", what);
        var column = new CanopyFlowRecordColumn(id, CanopyFlowContract.RequiredText(map, "title", what), type == null ? CanopyFlowRecordColumnKind.Text : CanopyFlowContract.Choose(type, what, "type", KindNames)) {
            IsRequired = CanopyFlowContract.Boolean(map, "required", what) ?? false,
            IsDetail = CanopyFlowContract.Boolean(map, "detail", what) ?? false,
            IsKey = CanopyFlowContract.Boolean(map, "key", what) ?? false,
            IsHidden = CanopyFlowContract.Boolean(map, "hidden", what) ?? false,
            KeepWhenBlank = CanopyFlowContract.Boolean(map, "keepWhenBlank", what),
            Reveal = CanopyFlowContract.Boolean(map, "reveal", what)
        };
        try {
            column.MaxItems = CanopyFlowContract.Integer(map, "maxItems", what);
            column.Width = CanopyFlowContract.Integer(map, "width", what);
        } catch (ArgumentException error) {
            throw new InvalidOperationException(what + ": " + error.Message, error);
        }

        if (nested && (map.ContainsKey("columns") || column.Kind == CanopyFlowRecordColumnKind.Records))
            throw new InvalidOperationException(what + ": a records column cannot be nested again.");
        if (column.Kind != CanopyFlowRecordColumnKind.Records && (map.ContainsKey("columns") || map.ContainsKey("maxItems")))
            throw new InvalidOperationException(what + ": only a records column has sub-columns or an item limit.");
        foreach (var item in CanopyFlowContract.Items(map, "columns", what, CanopyFlowField.MaxRecordColumns)) column.Columns.Add(Read(item, what, nested: true));

        foreach (var item in CanopyFlowContract.Items(map, "options", what, column.OptionLimit)) column.Options.Add(CanopyFlowField.ReadOption(item, what));
        if (map.TryGetValue("validation", out var validation)) {
            var rules = CanopyFlowContract.Object(validation, what + " (column validation)", "min", "max", "minLength", "maxLength", "pattern", "message");
            try {
                column.Validation.Minimum = CanopyFlowContract.Number(rules, "min", what);
                column.Validation.Maximum = CanopyFlowContract.Number(rules, "max", what);
                column.Validation.MinLength = CanopyFlowContract.Integer(rules, "minLength", what);
                column.Validation.MaxLength = CanopyFlowContract.Integer(rules, "maxLength", what);
            } catch (ArgumentException error) {
                throw new InvalidOperationException(what + ": " + error.Message, error);
            }

            column.Validation.Pattern = CanopyFlowContract.Text(rules, "pattern", what);
            column.Validation.Message = CanopyFlowContract.Text(rules, "message", what);
        }

        return column;
    }
}