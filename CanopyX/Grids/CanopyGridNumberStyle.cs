namespace CanopyX;

/// <summary>What a <see cref="CanopyGridNumberFormat"/> shows for a raw number. Every style keeps the raw value for sorting, filtering and raw exports.</summary>
public enum CanopyGridNumberStyle {
    /// <summary>Digits in the reader's language with optional literal text around them.</summary>
    Number,
    /// <summary>A byte size in B, KB, MB, GB or TB.</summary>
    Bytes,
    /// <summary>A duration in its two largest units of days, hours, minutes and seconds.</summary>
    Duration
}
