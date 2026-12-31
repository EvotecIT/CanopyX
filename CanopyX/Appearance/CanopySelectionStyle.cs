namespace CanopyX;

/// <summary>How a selected row is marked (<see cref="CanopyAppearance.Selection"/>).</summary>
public enum CanopySelectionStyle {
    /// <summary>An accent tint and an accent bar at the row's start. This is the standard look.</summary>
    Marker,

    /// <summary>The accent tint alone.</summary>
    Tint,

    /// <summary>An accent frame around the row, with a faint tint.</summary>
    Outline
}
