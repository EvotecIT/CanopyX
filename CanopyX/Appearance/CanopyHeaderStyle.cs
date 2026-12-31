namespace CanopyX;

/// <summary>How column headers are drawn (<see cref="CanopyAppearance.Header"/>).</summary>
public enum CanopyHeaderStyle {
    /// <summary>A sunken band with dividers between the columns. This is the standard look.</summary>
    Band,

    /// <summary>No band: strong header text over a thick rule.</summary>
    Rule,

    /// <summary>No band and no weight: muted labels over a thin line.</summary>
    Quiet,

    /// <summary>An inverted band in the text colour.</summary>
    Solid
}
