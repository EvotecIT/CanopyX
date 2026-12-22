using System;
using System.Collections.Generic;

namespace CanopyX;

/// <summary>A named group of properties in a <see cref="CanopyPropertySheet"/>.</summary>
public sealed class CanopySheetSection {
    /// <summary>Creates a section.</summary>
    /// <param name="id">A stable identity, unique within the sheet.</param>
    /// <param name="label">The visible heading, 1 to 256 characters. Two sections may share a label.</param>
    /// <exception cref="ArgumentException">The id is empty or malformed, or the label is blank or too long.</exception>
    public CanopySheetSection(string id, string label) {
        CanopyIdentifiers.Require(id, nameof(id));
        if (string.IsNullOrWhiteSpace(label) || label.Length > 256)
            throw new ArgumentException("A section label has 1 to 256 visible characters.", nameof(label));
        Id = id;
        Label = label;
    }

    /// <summary>Gets the section identity.</summary>
    public string Id { get; }

    /// <summary>Gets the visible heading.</summary>
    public string Label { get; }

    /// <summary>Gets the properties in display order. A section without properties is not shown.</summary>
    public IList<CanopySheetProperty> Properties { get; } = new List<CanopySheetProperty>();
}
