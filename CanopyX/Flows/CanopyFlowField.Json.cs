using System;
using System.Collections.Generic;
using System.Linq;
using CanopyX.Json;

namespace CanopyX;

// The checks of a field and its contract JSON: writing and reading.
public sealed partial class CanopyFlowField {
    /// <summary>The most table columns of a records field.</summary>
    internal const int MaxRecordColumns = 16;

    /// <summary>The most detail columns of a records field, besides its table columns.</summary>
    internal const int MaxRecordDetailColumns = 32;

    /// <summary>The most hidden columns of a records field, besides its table and detail columns.</summary>
    internal const int MaxRecordHiddenColumns = 32;

    private static readonly (string Wire, CanopyFlowFieldKind Value)[] KindNames = {
        ("text", CanopyFlowFieldKind.Text), ("number", CanopyFlowFieldKind.Number), ("date", CanopyFlowFieldKind.Date),
        ("datetime", CanopyFlowFieldKind.DateTime), ("time", CanopyFlowFieldKind.Time), ("select", CanopyFlowFieldKind.Select),
        ("toggle", CanopyFlowFieldKind.Toggle), ("lookup", CanopyFlowFieldKind.Lookup), ("choice", CanopyFlowFieldKind.Choice),
        ("multiChoice", CanopyFlowFieldKind.MultiChoice), ("textarea", CanopyFlowFieldKind.TextArea), ("list", CanopyFlowFieldKind.List),
        ("secret", CanopyFlowFieldKind.Secret), ("duration", CanopyFlowFieldKind.Duration), ("custom", CanopyFlowFieldKind.Custom),
        ("records", CanopyFlowFieldKind.Records), ("pick", CanopyFlowFieldKind.Pick), ("rating", CanopyFlowFieldKind.Rating), ("signature", CanopyFlowFieldKind.Signature),
        ("file", CanopyFlowFieldKind.File)
    };

    private static readonly (string Wire, CanopyFlowItemRule Value)[] RuleNames = {
        ("email", CanopyFlowItemRule.Email), ("host", CanopyFlowItemRule.Host), ("ip", CanopyFlowItemRule.IpAddress),
        ("cidr", CanopyFlowItemRule.Cidr), ("url", CanopyFlowItemRule.Url)
    };

    private static readonly (string Wire, CanopyFlowDurationUnit Value)[] UnitNames = {
        ("seconds", CanopyFlowDurationUnit.Seconds), ("minutes", CanopyFlowDurationUnit.Minutes),
        ("hours", CanopyFlowDurationUnit.Hours), ("days", CanopyFlowDurationUnit.Days)
    };

    private static readonly string[] Properties = {
        "id", "type", "editor", "label", "help", "placeholder", "emptyText", "required", "readOnly", "sensitive", "default", "width", "parameter",
        "path", "when", "options", "display", "layout", "layoutColumns", "onText", "offText", "rows", "step", "seconds", "keepWhenBlank", "clearable", "reveal", "units", "validation", "source", "dependsOn", "columns", "scale", "mask",
        "accept", "maxBytes", "multiple"
    };

    private static readonly string[] ValidationProperties = { "min", "max", "minLength", "maxLength", "pattern", "message", "minItems", "maxItems", "item", "itemPattern", "format" };

    internal string WireType => Name(KindNames, Kind);

    private static string Name<T>((string Wire, T Value)[] names, T value) {
        foreach (var name in names) if (EqualityComparer<T>.Default.Equals(name.Value, value)) return name.Wire;
        throw new InvalidOperationException("Unknown flow value '" + value + "'.");
    }

    private bool Is(params CanopyFlowFieldKind[] kinds) => Array.IndexOf(kinds, Kind) >= 0;

    /// <summary>Checks the field on its own: texts, the settings that fit its kind, its options and its starting value.</summary>
    internal void Validate() {
        var what = "Field " + Id;
        if (!Enum.IsDefined(typeof(CanopyFlowFieldKind), Kind)) throw new InvalidOperationException(what + " has an unknown type.");
        if (Width != CanopyFlowFieldWidth.Full && Width != CanopyFlowFieldWidth.Half) throw new InvalidOperationException(what + " has an unknown width.");
        CanopyFlowValues.CheckShort(Label, what + " (label)", required: true);
        CanopyFlowValues.CheckLong(Help, what + " (help)");
        if (Placeholder != null) {
            if (!Is(CanopyFlowFieldKind.Text, CanopyFlowFieldKind.Number, CanopyFlowFieldKind.Select, CanopyFlowFieldKind.Lookup, CanopyFlowFieldKind.TextArea, CanopyFlowFieldKind.List))
                throw new InvalidOperationException(what + ": placeholders apply to text, number, select, lookup, text area and list fields.");
            if (!CanopyFlowValues.HasVisibleText(Placeholder) || Placeholder.Length > CanopyFlowValues.MaxPlaceholder)
                throw new InvalidOperationException(what + " needs a placeholder with visible text of at most 256 characters.");
        }
        if (EmptyText != null && (!CanopyFlowValues.HasVisibleText(EmptyText) || EmptyText.Length > 200))
            throw new InvalidOperationException(what + " needs an empty text with visible text of at most 200 characters.");

        if (Parameter != null && !CanopyFlowValues.IsIdentifier(Parameter)) throw new InvalidOperationException(what + " has a parameter name that is not an id-like name.");
        if (Path != null && !CanopyFlowValues.IsPath(Path)) throw new InvalidOperationException(what + " has a path that is not dot-separated names of letters, digits, hyphens and underscores.");
        Validation.Validate(Kind, Id);
        ValidateOptions(what);
        if (Display != CanopyFlowChoiceDisplay.Auto && Kind != CanopyFlowFieldKind.Choice) throw new InvalidOperationException(what + ": Display applies to choice fields.");
        if (!Enum.IsDefined(typeof(CanopyFlowChoiceDisplay), Display)) throw new InvalidOperationException(what + " has an unknown display.");
        if (!Enum.IsDefined(typeof(CanopyFlowChoiceLayout), Layout)) throw new InvalidOperationException(what + " has an unknown layout.");
        if (Layout != CanopyFlowChoiceLayout.Auto && (Kind != CanopyFlowFieldKind.Choice || Display == CanopyFlowChoiceDisplay.List))
            throw new InvalidOperationException(what + ": a layout arranges the cards of a choice field.");
        if (LayoutColumns.HasValue && (Layout != CanopyFlowChoiceLayout.Grid || LayoutColumns < 2 || LayoutColumns > 6))
            throw new InvalidOperationException(what + ": layout columns apply to a grid layout, from 2 to 6.");
        if ((OnText != null || OffText != null) && Kind != CanopyFlowFieldKind.Toggle) throw new InvalidOperationException(what + ": state texts apply to toggle fields.");
        CanopyFlowValues.CheckText(OnText, what + " (on text)", 60);
        CanopyFlowValues.CheckText(OffText, what + " (off text)", 60);
        if (Rows.HasValue && Kind != CanopyFlowFieldKind.TextArea) throw new InvalidOperationException(what + ": rows apply to text area fields.");
        if (Step.HasValue && Kind != CanopyFlowFieldKind.Number) throw new InvalidOperationException(what + ": a step applies to number fields.");
        if (ShowSeconds && Kind != CanopyFlowFieldKind.DateTime) throw new InvalidOperationException(what + ": seconds apply to date and time fields.");
        if (Scale.HasValue && Kind != CanopyFlowFieldKind.Rating) throw new InvalidOperationException(what + ": a scale applies to rating fields.");
        if (!Enum.IsDefined(typeof(CanopyFlowTextFormat), Format)) throw new InvalidOperationException(what + " has an unknown format.");
        if ((Format != CanopyFlowTextFormat.None || Mask != null) && Kind != CanopyFlowFieldKind.Text) throw new InvalidOperationException(what + ": a format and a mask apply to text fields.");
        CanopyFlowValues.CheckText(Mask, what + " (mask)", 64);
        if (Kind == CanopyFlowFieldKind.Signature && (Parameter != null || Default != null)) throw new InvalidOperationException(what + ": a signature field has no parameter and no default.");
        CanopyFlowFileValues.ValidateField(this, what);
        if ((KeepWhenBlank.HasValue || Reveal.HasValue) && Kind != CanopyFlowFieldKind.Secret) throw new InvalidOperationException(what + ": keep-when-blank and reveal apply to secret fields.");
        if (IsClearable && (Kind != CanopyFlowFieldKind.Secret || IsRequired || KeepWhenBlank == false))
            throw new InvalidOperationException(what + ": only an optional secret that keeps a blank value can be cleared.");
        ValidateDuration(what);
        if (Kind == CanopyFlowFieldKind.Custom) {
            if (!CanopyFlowValues.IsIdentifier(EditorName)) throw new InvalidOperationException(what + " needs an editor name: a letter, then up to 63 letters, digits, hyphens or underscores.");
        } else if (EditorName != null) {
            throw new InvalidOperationException(what + ": an editor name applies to custom fields.");
        }

        if ((MinItems.HasValue || MaxItems.HasValue) && !Is(CanopyFlowFieldKind.MultiChoice, CanopyFlowFieldKind.List, CanopyFlowFieldKind.Records, CanopyFlowFieldKind.Pick) && !(Kind == CanopyFlowFieldKind.File && Multiple))
            throw new InvalidOperationException(what + ": item counts apply to multiple-choice, list, records, pick and multiple-file fields.");
        ValidateHostSettings(what);
        if (MinItems > MaxItems) throw new InvalidOperationException(what + ": the fewest items cannot exceed the most.");
        if ((ItemRule != CanopyFlowItemRule.None || ItemPattern != null) && Kind != CanopyFlowFieldKind.List) throw new InvalidOperationException(what + ": item checks apply to list fields.");
        if (!Enum.IsDefined(typeof(CanopyFlowItemRule), ItemRule)) throw new InvalidOperationException(what + " has an unknown item rule.");
        if (ItemPattern != null) CanopyCellValidation.CheckWholePattern(ItemPattern, what + " has an invalid item pattern.");
        if (Default != null && Kind == CanopyFlowFieldKind.Secret) throw new InvalidOperationException(what + ": a secret field has no default; stored secrets are listed in StoredSecrets.");
        CanopyFlowValues.Canonical(this, Default, "The default");
    }

    /// <summary>The most options the field takes: a select and a lookup search a long list, the other kinds draw every option.</summary>
    internal int OptionLimit => Is(CanopyFlowFieldKind.Select, CanopyFlowFieldKind.Lookup) ? CanopyFlowValues.MaxSearchedOptions : CanopyFlowValues.MaxOptions;

    private void ValidateOptions(string what) {
        var takesOptions = Is(CanopyFlowFieldKind.Select, CanopyFlowFieldKind.Choice, CanopyFlowFieldKind.MultiChoice, CanopyFlowFieldKind.Lookup);
        if (!takesOptions && Options.Count > 0) throw new InvalidOperationException(what + ": options apply to select, choice, multiple-choice and lookup fields.");
        if (!Enum.IsDefined(typeof(CanopyFlowOptionsSource), OptionsSource)) throw new InvalidOperationException(what + " has an unknown options source.");
        if (OptionsSource == CanopyFlowOptionsSource.Search && !Is(CanopyFlowFieldKind.Lookup, CanopyFlowFieldKind.MultiChoice)) throw new InvalidOperationException(what + ": options found by searching apply to lookup and multiple-choice fields.");
        if (OptionsSource == CanopyFlowOptionsSource.Host && !takesOptions) throw new InvalidOperationException(what + ": options from the host apply to select, choice, multiple-choice and lookup fields.");
        if (takesOptions && Options.Count == 0 && OptionsSource == CanopyFlowOptionsSource.Document) throw new InvalidOperationException(what + " needs at least one option: a flow's lookup suggests from its options.");
        if (Options.Count > OptionLimit) throw new InvalidOperationException(what + " has more than " + OptionLimit + " options.");
        var values = new HashSet<object>();
        for (var index = 0; index < Options.Count; index++) {
            var option = Options[index] ?? throw new InvalidOperationException(what + " has a null option.");
            option.Validate(Id);
            if (!values.Add(option.Value)) throw new InvalidOperationException(what + " has two options with the same value.");
        }
    }

    private void ValidateDuration(string what) {
        var duration = Kind == CanopyFlowFieldKind.Duration;
        if (!duration && (Units.Count > 0 || MinimumDuration.HasValue || MaximumDuration.HasValue)) throw new InvalidOperationException(what + ": units and duration limits apply to duration fields.");
        for (var index = 0; index < Units.Count; index++) {
            if (!Enum.IsDefined(typeof(CanopyFlowDurationUnit), Units[index])) throw new InvalidOperationException(what + " has an unknown unit.");
            if (Units.IndexOf(Units[index]) != index) throw new InvalidOperationException(what + " lists a unit twice.");
        }

        foreach (var limit in new[] { MinimumDuration, MaximumDuration }) {
            if (limit.HasValue && limit.Value < TimeSpan.Zero) throw new InvalidOperationException(what + ": duration limits are non-negative.");
        }

        if (MinimumDuration > MaximumDuration) throw new InvalidOperationException(what + ": the shortest duration cannot exceed the longest.");
    }

    /// <summary>Checks the settings host-connected flows add: dependencies, records columns and a pick field's limits.</summary>
    private void ValidateHostSettings(string what) {
        if (DependsOnIds.Count > 16) throw new InvalidOperationException(what + " depends on at most 16 fields.");
        var depends = new HashSet<string>(StringComparer.Ordinal);
        foreach (var id in DependsOnIds) {
            if (id == null || id == Id || !depends.Add(id)) throw new InvalidOperationException(what + " depends on a field twice, on itself or on none.");
        }

        if ((Kind == CanopyFlowFieldKind.Records) != (Columns.Count > 0)) throw new InvalidOperationException(what + ": a records field needs columns, and only a records field has them.");
        var columns = new HashSet<string>(StringComparer.Ordinal);
        foreach (var column in Columns) {
            if (column == null || !columns.Add(column.Id)) throw new InvalidOperationException(what + " has a null column or two columns with the same id.");
            column.Validate(Id);
        }

        // The table takes up to 16 columns; detail and hidden columns have an allowance of their own each.
        CanopyFlowRecordColumn.ValidateKeys(Columns, what);
        var details = Columns.Count(column => column.IsDetail);
        var hidden = Columns.Count(column => column.IsHidden);
        if (Columns.Count - details - hidden > MaxRecordColumns) throw new InvalidOperationException(what + " has more than 16 table columns.");
        if (details > MaxRecordDetailColumns) throw new InvalidOperationException(what + " has more than 32 detail columns.");
        if (hidden > MaxRecordHiddenColumns) throw new InvalidOperationException(what + " has more than 32 hidden columns.");
        if (Columns.Count > 0 && details + hidden == Columns.Count) throw new InvalidOperationException(what + " needs at least one column in the table: every column is a detail or hidden.");

        if (Kind == CanopyFlowFieldKind.Pick && (Placeholder != null || IsReadOnly)) throw new InvalidOperationException(what + ": a pick field has no placeholder and is never read-only.");
    }

    private bool HasValidation => Validation.Minimum.HasValue || Validation.Maximum.HasValue || Validation.Earliest.HasValue || Validation.Latest.HasValue ||
        Validation.MinLength.HasValue || Validation.MaxLength.HasValue || Validation.Pattern != null || Validation.Message != null || MinItems.HasValue ||
        MaxItems.HasValue || ItemRule != CanopyFlowItemRule.None || ItemPattern != null || MinimumDuration.HasValue || MaximumDuration.HasValue || Format != CanopyFlowTextFormat.None;

    /// <summary>Writes the field; a pick step's field leaves out its type, which the step gives.</summary>
    internal void WriteJson(CanopyJsonWriter writer, bool pick = false) {
        writer.BeginObject().Property("id", Id);
        if (!pick) writer.Property("type", WireType);
        writer.OptionalProperty("editor", EditorName).Property("label", Label).OptionalProperty("help", Help).OptionalProperty("placeholder", Placeholder).OptionalProperty("emptyText", EmptyText);
        if (IsRequired) writer.Property("required", true);
        if (IsReadOnly) writer.Property("readOnly", true);
        if (IsSensitive) writer.Property("sensitive", true);
        if (Default != null) {
            writer.Name("default");
            CanopyFlowValues.Write(writer, CanopyFlowValues.Canonical(this, Default, "The default"));
        }

        if (Width == CanopyFlowFieldWidth.Half) writer.Property("width", "half");
        writer.OptionalProperty("parameter", Parameter).OptionalProperty("path", Path);
        if (When != null) {
            writer.Name("when");
            When.WriteJson(writer);
        }

        if (Options.Count > 0) {
            writer.Name("options").BeginArray();
            foreach (var option in Options) option.WriteJson(writer);
            writer.EndArray();
        }

        if (OptionsSource != CanopyFlowOptionsSource.Document) writer.Property("source", OptionsSource == CanopyFlowOptionsSource.Host ? "host" : "search");
        if (DependsOnIds.Count > 0) writer.StringArray("dependsOn", DependsOnIds);
        if (Columns.Count > 0) {
            writer.Name("columns").BeginArray();
            foreach (var column in Columns) column.WriteJson(writer);
            writer.EndArray();
        }

        if (Display != CanopyFlowChoiceDisplay.Auto) writer.Property("display", Display == CanopyFlowChoiceDisplay.Cards ? "cards" : "list");
        if (Layout != CanopyFlowChoiceLayout.Auto) writer.Property("layout", Layout switch {
            CanopyFlowChoiceLayout.Row => "row", CanopyFlowChoiceLayout.Grid => "grid", _ => "stack" });
        writer.OptionalProperty("layoutColumns", LayoutColumns);
        writer.OptionalProperty("onText", OnText).OptionalProperty("offText", OffText).OptionalProperty("rows", Rows);
        if (Step.HasValue) writer.Name("step").Number(Step.Value);
        if (ShowSeconds) writer.Property("seconds", true);
        writer.OptionalProperty("scale", Scale).OptionalProperty("mask", Mask);
        if (KeepWhenBlank.HasValue) writer.Property("keepWhenBlank", KeepWhenBlank.Value);
        if (IsClearable) writer.Property("clearable", true);
        if (Reveal.HasValue) writer.Property("reveal", Reveal.Value);
        if (Accept.Count > 0) writer.StringArray("accept", Accept);
        if (MaxBytes.HasValue) writer.Name("maxBytes").Number(MaxBytes.Value);
        if (Multiple) writer.Property("multiple", true);
        if (Units.Count > 0) {
            writer.Name("units").BeginArray();
            foreach (var unit in Units) writer.String(Name(UnitNames, unit));
            writer.EndArray();
        }

        if (HasValidation) WriteValidation(writer);
        writer.EndObject();
    }

    private void WriteValidation(CanopyJsonWriter writer) {
        writer.Name("validation").BeginObject();
        if (Validation.Minimum.HasValue) writer.Name("min").Number(Validation.Minimum.Value);
        else if (Validation.Earliest.HasValue) writer.Property("min", CanopyFlowValues.FormatMoment(Validation.Earliest.Value));
        else if (MinimumDuration.HasValue) writer.Property("min", CanopyFlowValues.FormatDuration(MinimumDuration.Value));
        if (Validation.Maximum.HasValue) writer.Name("max").Number(Validation.Maximum.Value);
        else if (Validation.Latest.HasValue) writer.Property("max", CanopyFlowValues.FormatMoment(Validation.Latest.Value));
        else if (MaximumDuration.HasValue) writer.Property("max", CanopyFlowValues.FormatDuration(MaximumDuration.Value));
        writer.OptionalProperty("minLength", Validation.MinLength).OptionalProperty("maxLength", Validation.MaxLength).OptionalProperty("pattern", Validation.Pattern)
            .OptionalProperty("message", Validation.Message).OptionalProperty("minItems", MinItems).OptionalProperty("maxItems", MaxItems);
        if (ItemRule != CanopyFlowItemRule.None) writer.Property("item", Name(RuleNames, ItemRule));
        if (Format != CanopyFlowTextFormat.None) writer.Property("format", CanopyFlowTextFormats.Wire(Format));
        writer.OptionalProperty("itemPattern", ItemPattern);
        writer.EndObject();
    }

    /// <summary>Reads a field from parsed contract JSON. The flow validates it afterwards.</summary>
    internal static CanopyFlowField Read(object? node) {
        var map = CanopyFlowContract.Object(node, "A field", Properties);
        var id = CanopyFlowContract.RequiredText(map, "id", "A field");
        if (!CanopyFlowValues.IsIdentifier(id)) throw new InvalidOperationException("A field has an invalid id.");
        var what = "Field " + id;
        var kind = CanopyFlowContract.Choose(CanopyFlowContract.RequiredText(map, "type", what), what, "type", KindNames);
        if (map.ContainsKey("seconds") && kind != CanopyFlowFieldKind.DateTime) throw new InvalidOperationException(what + ": seconds apply to date and time fields.");
        var field = new CanopyFlowField(id, kind, CanopyFlowContract.RequiredText(map, "label", what)) {
            EditorName = CanopyFlowContract.Text(map, "editor", what),
            Help = CanopyFlowContract.Text(map, "help", what),
            Placeholder = CanopyFlowContract.Text(map, "placeholder", what),
            EmptyText = CanopyFlowContract.Text(map, "emptyText", what),
            IsRequired = CanopyFlowContract.Boolean(map, "required", what) ?? false,
            IsReadOnly = CanopyFlowContract.Boolean(map, "readOnly", what) ?? false,
            IsSensitive = CanopyFlowContract.Boolean(map, "sensitive", what) ?? false,
            Parameter = CanopyFlowContract.Text(map, "parameter", what),
            Path = CanopyFlowContract.Text(map, "path", what),
            OnText = CanopyFlowContract.Text(map, "onText", what),
            OffText = CanopyFlowContract.Text(map, "offText", what),
            KeepWhenBlank = CanopyFlowContract.Boolean(map, "keepWhenBlank", what),
            IsClearable = CanopyFlowContract.Boolean(map, "clearable", what) ?? false,
            Reveal = CanopyFlowContract.Boolean(map, "reveal", what),
            ShowSeconds = CanopyFlowContract.Boolean(map, "seconds", what) ?? false,
            Mask = CanopyFlowContract.Text(map, "mask", what),
            Multiple = CanopyFlowContract.Boolean(map, "multiple", what) ?? false
        };
        if (map.TryGetValue("default", out var value)) {
            if (value == null && (kind == CanopyFlowFieldKind.List || kind == CanopyFlowFieldKind.MultiChoice || kind == CanopyFlowFieldKind.Records || kind == CanopyFlowFieldKind.Pick))
                throw new InvalidOperationException(what + ": a collection default must be an array; omit 'default' for no starting value.");
            field.Default = value;
        }
        var width = CanopyFlowContract.Text(map, "width", what);
        if (width != null) field.Width = CanopyFlowContract.Choose(width, what, "width", ("full", CanopyFlowFieldWidth.Full), ("half", CanopyFlowFieldWidth.Half));
        if (map.TryGetValue("when", out var when)) field.When = CanopyFlowCondition.Read(when, what + " (when)");
        foreach (var item in CanopyFlowContract.Items(map, "options", what, field.OptionLimit)) field.Options.Add(ReadOption(item, what));
        var display = CanopyFlowContract.Text(map, "display", what);
        if (display != null) field.Display = CanopyFlowContract.Choose(display, what, "display", ("cards", CanopyFlowChoiceDisplay.Cards), ("list", CanopyFlowChoiceDisplay.List));
        var layout = CanopyFlowContract.Text(map, "layout", what);
        if (layout != null) field.Layout = CanopyFlowContract.Choose(layout, what, "layout", ("auto", CanopyFlowChoiceLayout.Auto),
            ("row", CanopyFlowChoiceLayout.Row), ("grid", CanopyFlowChoiceLayout.Grid), ("stack", CanopyFlowChoiceLayout.Stack));
        // A written "auto" reads as no layout, so where layouts don't apply, its presence is what the schema refuses.
        if (layout != null && (field.Kind != CanopyFlowFieldKind.Choice || field.Display == CanopyFlowChoiceDisplay.List))
            throw new InvalidOperationException(what + ": a layout arranges the cards of a choice field.");
        Guard(what, () => {
            field.Rows = CanopyFlowContract.Integer(map, "rows", what);
            field.LayoutColumns = CanopyFlowContract.Integer(map, "layoutColumns", what);
            field.Step = CanopyFlowContract.Number(map, "step", what);
            field.Scale = CanopyFlowContract.Integer(map, "scale", what);
            field.MaxBytes = CanopyFlowContract.Integer(map, "maxBytes", what);
        });
        foreach (var item in CanopyFlowContract.Items(map, "accept", what, CanopyFlowFileValues.MaxAccept)) field.Accept.Add(item as string ?? throw new InvalidOperationException(what + " accepts a type that is not text."));
        if (map.ContainsKey("accept") && field.Accept.Count == 0) throw new InvalidOperationException(what + " needs at least one accepted type in 'accept'; omit it to accept any file.");
        foreach (var unit in CanopyFlowContract.Items(map, "units", what, 4)) field.Units.Add(CanopyFlowContract.Choose(unit as string, what, "units", UnitNames));
        if (map.TryGetValue("validation", out var validation)) field.ReadValidation(validation, what);
        var source = CanopyFlowContract.Text(map, "source", what);
        if (source != null) field.OptionsSource = CanopyFlowContract.Choose(source, what, "source", ("document", CanopyFlowOptionsSource.Document), ("host", CanopyFlowOptionsSource.Host), ("search", CanopyFlowOptionsSource.Search));
        foreach (var item in CanopyFlowContract.Items(map, "dependsOn", what, 16)) field.DependsOnIds.Add(item as string ?? throw new InvalidOperationException(what + " depends on a field id that is not text."));
        foreach (var item in CanopyFlowContract.Items(map, "columns", what, MaxRecordColumns + MaxRecordDetailColumns + MaxRecordHiddenColumns)) field.Columns.Add(CanopyFlowRecordColumn.Read(item, what));
        return field;
    }

    internal static CanopyFlowOption ReadOption(object? node, string what) {
        var map = CanopyFlowContract.Object(node, what + " (option)", "value", "label", "description", "badge", "disabledReason", "group");
        if (!map.TryGetValue("value", out var value) || !CanopyFlowValues.TryScalar(value, out var scalar)) throw new InvalidOperationException(what + " has an option without a text, number or boolean value.");
        return new CanopyFlowOption(scalar, CanopyFlowContract.Text(map, "label", what)) {
            Description = CanopyFlowContract.Text(map, "description", what),
            Badge = CanopyFlowContract.Text(map, "badge", what),
            DisabledReason = CanopyFlowContract.Text(map, "disabledReason", what),
            Group = CanopyFlowContract.Text(map, "group", what)
        };
    }

    private void ReadValidation(object? node, string what) {
        var map = CanopyFlowContract.Object(node, what + " (validation)", ValidationProperties);
        foreach (var bound in new[] { "min", "max" }) {
            if (!map.TryGetValue(bound, out var limit)) continue;
            var max = bound == "max";
            if (Kind == CanopyFlowFieldKind.Number) {
                var number = CanopyFlowContract.Number(map, bound, what);
                if (max) Validation.Maximum = number; else Validation.Minimum = number;
            } else if (Kind == CanopyFlowFieldKind.DateTime && CanopyFlowValues.TryParseMoment(limit as string, out var moment)) {
                if (max) Validation.Latest = moment; else Validation.Earliest = moment;
            } else if (Kind == CanopyFlowFieldKind.Duration && CanopyFlowValues.TryParseDuration(limit as string, out var span)) {
                if (max) MaximumDuration = span; else MinimumDuration = span;
            } else {
                throw new InvalidOperationException(what + " has a '" + bound + "' that does not fit its type.");
            }
        }

        Guard(what, () => {
            Validation.MinLength = CanopyFlowContract.Integer(map, "minLength", what);
            Validation.MaxLength = CanopyFlowContract.Integer(map, "maxLength", what);
            MinItems = CanopyFlowContract.Integer(map, "minItems", what);
            MaxItems = CanopyFlowContract.Integer(map, "maxItems", what);
        });
        Validation.Pattern = CanopyFlowContract.Text(map, "pattern", what);
        Validation.Message = CanopyFlowContract.Text(map, "message", what);
        var rule = CanopyFlowContract.Text(map, "item", what);
        if (rule != null) ItemRule = CanopyFlowContract.Choose(rule, what, "item", RuleNames);
        ItemPattern = CanopyFlowContract.Text(map, "itemPattern", what);
        var format = CanopyFlowContract.Text(map, "format", what);
        if (format != null) Format = CanopyFlowContract.Choose(format, what, "format", CanopyFlowTextFormats.Names);
    }

    /// <summary>Runs setters that check their ranges, turning their argument errors into contract errors.</summary>
    private static void Guard(string what, Action set) {
        try {
            set();
        } catch (ArgumentException error) {
            throw new InvalidOperationException(what + ": " + error.Message, error);
        }
    }
}
