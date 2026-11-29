namespace CanopyX;

/// <summary>Controls how a flat grid presents its enabled toolbar controls.</summary>
public enum CanopyGridToolbarMode {
    /// <summary>Show the standard toolbar and its responsive overflow.</summary>
    Full,
    /// <summary>Place toolbar controls in a single Grid tools menu.</summary>
    Compact,
    /// <summary>Use the compact menu when the first accepted query matches at most ten rows and the grid is at most 640 CSS pixels wide.</summary>
    Auto
}
