using System;
using CanopyX.Json;

namespace CanopyX;

/// <summary>
/// A details pane beside a tree: the reader selects a row and sees its record panel next to it, for example its settings in a
/// property sheet. docs/tree-details.md describes it.
/// </summary>
/// <remarks>
/// The pane shows what the tree's record drawer would: the columns, the fields of <see cref="CanopyTreeView.Record"/>, and details the
/// record's <see cref="CanopyRecordPanel.Source"/> loads. In a host up to 640 pixels wide the details open over the tree instead.
/// </remarks>
public sealed class CanopyTreeDetails {
    /// <summary>The smallest <see cref="Size"/>.</summary>
    public const int MinimumSize = 20;
    /// <summary>The largest <see cref="Size"/>.</summary>
    public const int MaximumSize = 80;

    private string? _label;
    private int _size = 45;

    /// <summary>Gets or sets the accessible name of the pane. Null uses <see cref="CanopyLabels.DetailsLabel"/>, "Details" in English.</summary>
    /// <exception cref="ArgumentException">The value is blank or longer than 256 characters.</exception>
    public string? Label {
        get => _label;
        set => _label = value != null && (string.IsNullOrWhiteSpace(value) || value.Length > 256)
            ? throw new ArgumentException("A details pane's label has 1 to 256 visible characters.", nameof(value)) : value;
    }

    /// <summary>Gets or sets the pane's share of the width in percent, 20 to 80, until the reader moves the divider. Default 45.</summary>
    /// <exception cref="ArgumentOutOfRangeException">The value is outside 20 to 80.</exception>
    public int Size {
        get => _size;
        set => _size = value < MinimumSize || value > MaximumSize ? throw new ArgumentOutOfRangeException(nameof(value)) : value;
    }

    /// <summary>Gets or sets whether the pane is open at first. Default true. The reader opens and closes it from the toolbar.</summary>
    public bool Open { get; set; } = true;

    internal void WriteJson(CanopyJsonWriter writer) {
        writer.BeginObject().OptionalProperty("label", _label);
        if (_size != 45) writer.Property("size", _size);
        if (!Open) writer.Property("open", false);
        writer.EndObject();
    }
}
