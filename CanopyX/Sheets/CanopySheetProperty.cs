using System;
using System.Collections.Generic;

namespace CanopyX;

/// <summary>One setting of a <see cref="CanopyPropertySheet"/>: its value in use, its default and where the value came from.</summary>
public sealed class CanopySheetProperty {
    private CanopyCell? _default;

    /// <summary>Creates a property.</summary>
    /// <param name="id">A stable identity, unique within the sheet. It becomes the row identity.</param>
    /// <param name="label">The visible name.</param>
    /// <param name="value">The value in use. Null means the host has no value; a cell holding null or empty text says so.</param>
    /// <exception cref="ArgumentException">The id is empty or malformed, or the label is blank.</exception>
    public CanopySheetProperty(string id, string label, CanopyCell? value) : this(id, label, value, null) { }

    private CanopySheetProperty(string id, string label, CanopyCell? value, bool? stored) {
        CanopyIdentifiers.Require(id, nameof(id));
        if (string.IsNullOrWhiteSpace(label)) throw new ArgumentException("A property needs a visible label.", nameof(label));
        Id = id;
        Label = label;
        Value = value;
        SecretStored = stored;
    }

    /// <summary>Creates a property whose value is never given to CanopyX, such as a password.</summary>
    /// <param name="id">A stable identity, unique within the sheet.</param>
    /// <param name="label">The visible name.</param>
    /// <param name="stored">Whether the host holds a value.</param>
    /// <returns>A property that shows only whether a value is stored.</returns>
    /// <remarks>The host remains responsible for the text it puts in <see cref="Description"/>, <see cref="Source"/> and <see cref="Fields"/>.</remarks>
    public static CanopySheetProperty Secret(string id, string label, bool stored) => new CanopySheetProperty(id, label, null, stored);

    /// <summary>Gets the property identity.</summary>
    public string Id { get; }

    /// <summary>Gets the visible name.</summary>
    public string Label { get; }

    /// <summary>Gets the value in use, or null when the host has none. Always null for a secret.</summary>
    public CanopyCell? Value { get; }

    /// <summary>Gets whether a secret's value is stored; null when the property is not a secret.</summary>
    public bool? SecretStored { get; }

    /// <summary>Gets or sets the default value, or null when it is not known.</summary>
    /// <exception cref="InvalidOperationException">The property is a secret, whose default would disclose a value.</exception>
    public CanopyCell? Default {
        get => _default;
        set => _default = value != null && SecretStored.HasValue
            ? throw new InvalidOperationException("A secret property cannot carry a default value.") : value;
    }

    /// <summary>Gets or sets where the value stands relative to its default. Default <see cref="CanopySheetState.Unknown"/>.</summary>
    public CanopySheetState State { get; set; }

    /// <summary>Gets or sets where the value came from, such as a file or a policy. <see cref="CanopyCell.Href"/> links it.</summary>
    public CanopyCell? Source { get; set; }

    /// <summary>Gets or sets a longer explanation, shown in the record panel.</summary>
    public string? Description { get; set; }

    /// <summary>Gets further facts for the record panel, such as a registry path or what a change restarts.</summary>
    public IList<CanopyCellField> Fields { get; } = new List<CanopyCellField>();
}
