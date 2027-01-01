namespace CanopyX;

/// <summary>How the row that holds keyboard focus is marked (<see cref="CanopyAppearance.CurrentRow"/>). The focus ring is always drawn.</summary>
public enum CanopyCurrentRowStyle {
    /// <summary>The focus ring alone. This is the standard look.</summary>
    Ring,

    /// <summary>The focus ring and an accent tint across the row.</summary>
    Highlight
}
