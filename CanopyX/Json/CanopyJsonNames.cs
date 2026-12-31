using System;

namespace CanopyX.Json;

/// <summary>
/// Maps CanopyX enums to their <c>canopyx/2</c> wire names. Keep in step with <c>docs/schema/canopyx-2.schema.json</c>.
/// </summary>
internal static class CanopyJsonNames {

    internal static string ColumnKind(CanopyColumnKind kind) => kind switch {
        CanopyColumnKind.Text => "text",
        CanopyColumnKind.Number => "number",
        CanopyColumnKind.DateTime => "datetime",
        _ => throw new ArgumentOutOfRangeException(nameof(kind), kind, "Unknown column kind.")
    };

    /// <summary>The wire <c>timeZone</c>; null for UTC, which is what a view without the field means, and for a named zone, which has its own field.</summary>
    internal static string? TimeZone(CanopyTimeZone zone) => zone == CanopyTimeZone.Local ? "local" : null;

    internal static string Selection(CanopySelectionMode mode) => mode switch {
        CanopySelectionMode.Single => "single",
        CanopySelectionMode.Multiple => "multiple",
        CanopySelectionMode.None => "none",
        _ => throw new ArgumentOutOfRangeException(nameof(mode), mode, "Unknown selection mode.")
    };

    internal static string SourceKind(CanopySourceKind kind) => kind switch {
        CanopySourceKind.Inline => "inline",
        CanopySourceKind.Sidecar => "sidecar",
        CanopySourceKind.Remote => "remote",
        _ => throw new ArgumentOutOfRangeException(nameof(kind), kind, "Unknown source kind.")
    };

    internal static string? Checkboxes(CanopyCheckboxMode mode) => mode switch {
        CanopyCheckboxMode.None => null,
        CanopyCheckboxMode.Independent => "independent",
        CanopyCheckboxMode.Hierarchical => "hierarchical",
        _ => throw new ArgumentOutOfRangeException(nameof(mode), mode, "Unknown checkbox mode.")
    };
}
