namespace CanopyX;

/// <summary>Where a <see cref="CanopySheetProperty"/> value stands relative to its default. The host decides; CanopyX never infers it.</summary>
public enum CanopySheetState {
    /// <summary>The host makes no claim about the origin. The sheet shows the value without a state.</summary>
    Unknown,

    /// <summary>Nothing sets the value, so the default applies.</summary>
    Default,

    /// <summary>A parent or a broader scope supplies the value.</summary>
    Inherited,

    /// <summary>The value is set explicitly here, even when it equals the default.</summary>
    Set
}
