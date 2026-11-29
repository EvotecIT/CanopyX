using System;

namespace CanopyX.Data;

/// <summary>A labelled value: a detail of a check result (<see cref="CanopyFlowCheckResult.Details"/>).</summary>
public sealed class CanopyFlowDetail {
    /// <summary>Creates a detail.</summary>
    /// <param name="label">The label: visible text.</param>
    /// <param name="value">The value, shown as text (at most 1,000 characters show).</param>
    /// <exception cref="ArgumentException"><paramref name="label"/> has no visible text.</exception>
    /// <exception cref="ArgumentNullException"><paramref name="value"/> is null.</exception>
    public CanopyFlowDetail(string label, string value) : this(label, value, default) { }

    /// <summary>Creates a detail with optional tone and previous value.</summary>
    /// <param name="label">The label: visible text.</param>
    /// <param name="value">The current value, shown as text (at most 1,000 characters show).</param>
    /// <param name="tone">Neutral (the default), <see cref="Tone.Info"/>, <see cref="Tone.Success"/>,
    /// <see cref="Tone.Warning"/> or <see cref="Tone.Danger"/>.</param>
    /// <param name="was">The previous value, at most 1,000 characters, or null to omit it.</param>
    /// <exception cref="ArgumentException"><paramref name="label"/> has no visible text or <paramref name="tone"/> is unsupported.</exception>
    /// <exception cref="ArgumentNullException"><paramref name="value"/> is null.</exception>
    /// <exception cref="ArgumentOutOfRangeException"><paramref name="was"/> is longer than 1,000 characters.</exception>
    public CanopyFlowDetail(string label, string value, Tone tone = default, string? was = null) {
        Label = CanopyFlowText.Require(label, nameof(label));
        Value = value ?? throw new ArgumentNullException(nameof(value));
        if (!CanopyFlowText.IsDisplayTone(tone))
            throw new ArgumentException("A check detail's tone is neutral, info, success, warning or danger.", nameof(tone));
        if (was != null && !FitsPreviousValue(was))
            throw new ArgumentOutOfRangeException(nameof(was), "A check detail's previous value can have at most 1,000 characters.");
        Tone = tone;
        Was = was;
    }

    private static bool FitsPreviousValue(string value) {
        if (value.Length <= 1000) return true;
        var offset = 0;
        for (var count = 0; count < 1000 && offset < value.Length; count++)
            offset += char.IsSurrogatePair(value, offset) ? 2 : 1;
        return offset == value.Length;
    }

    /// <summary>Gets the label.</summary>
    public string Label { get; }

    /// <summary>Gets the value.</summary>
    public string Value { get; }

    /// <summary>Gets how the value reads. <see cref="Tone.None"/> reads as neutral.</summary>
    public Tone Tone { get; }

    /// <summary>Gets the previous value, or null when omitted.</summary>
    public string? Was { get; }
}