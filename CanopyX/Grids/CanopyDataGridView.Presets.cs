using System;
using System.Collections.Generic;
using CanopyX.Json;

namespace CanopyX;

public sealed partial class CanopyDataGridView {
    /// <summary>Gets the named views the author ships with this grid, listed in the Views menu above the reader's own.</summary>
    /// <remarks>Declared views load the <c>presets</c> part. At most 32, with unique identities; one may be the default.</remarks>
    public IList<CanopyGridViewPreset> ViewPresets { get; } = new List<CanopyGridViewPreset>();

    /// <summary>Gets the one-click filter chips shown above this grid.</summary>
    /// <remarks>Quick filters load the <c>presets</c> part. At most 32, with unique identities.</remarks>
    public IList<CanopyGridQuickFilter> QuickFilters { get; } = new List<CanopyGridQuickFilter>();

    internal static CanopyColumn? FindColumn(CanopyDataGridView view, string id) {
        foreach (var column in view.Columns) if (column != null && column.Id == id) return column;
        return null;
    }

    private void ValidatePresets() {
        if (ViewPresets.Count > 32 || QuickFilters.Count > 32) throw new InvalidOperationException("A grid declares at most 32 views and 32 quick filters.");
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var defaults = 0;
        foreach (var preset in ViewPresets) {
            if (preset == null || !ids.Add(preset.Id)) throw new InvalidOperationException("Declared views need unique identities.");
            preset.Validate(this);
            if (preset.IsDefault) defaults++;
        }
        if (defaults > 1) throw new InvalidOperationException("At most one declared view is the default.");
        if (defaults == 1 && Query != null) throw new InvalidOperationException("A default declared view replaces the initial query; set one of them.");
        ids.Clear();
        foreach (var quick in QuickFilters) {
            if (quick == null || !ids.Add(quick.Id)) throw new InvalidOperationException("Quick filters need unique identities.");
            quick.Validate(this);
        }
    }

    private void WritePresetsJson(CanopyJsonWriter writer) {
        if (ViewPresets.Count > 0) {
            writer.Name("viewPresets").BeginArray();
            foreach (var preset in ViewPresets) preset.WriteJson(writer);
            writer.EndArray();
        }
        if (QuickFilters.Count > 0) {
            writer.Name("quickFilters").BeginArray();
            foreach (var quick in QuickFilters) quick.WriteJson(writer);
            writer.EndArray();
        }
    }
}
