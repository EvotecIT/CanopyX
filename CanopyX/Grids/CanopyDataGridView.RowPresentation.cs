using System;
using CanopyX.Json;

namespace CanopyX;

public sealed partial class CanopyDataGridView {
    /// <summary>Gets or sets what a plain row click does. A plain click never selects. Defaults to <see cref="CanopyGridRowAction.None"/>.</summary>
    public CanopyGridRowAction RowAction { get; set; }

    /// <summary>Gets or sets whether a grid whose rows all fit is exactly as tall as its chrome, header and rows. The host height
    /// remains the bound for longer results. Defaults to true; set false for a fixed-height panel.</summary>
    public bool AutoHeight { get; set; } = true;

    /// <summary>Gets or sets whether a row tone also draws a coloured bar at the row's start. Defaults to false, which leaves the
    /// coloured bar to the selected row and leaves colour to the cells that carry their own tone.</summary>
    public bool RowAccents { get; set; }

    /// <summary>Gets or sets whether the record drawer opens as a full-height sheet over a scrim that closes it at every width.
    /// Defaults to false: a full-height side panel beside the live view on wide screens, and a full-screen sheet on narrow ones.</summary>
    public bool RecordDrawerModal { get; set; }

    /// <summary>Gets or sets how many rows a grid in a host with <c>height: auto</c> and no maximum height grows to before it
    /// scrolls inside, from 1 to 1000. Unset, 50. The grid draws every row it shows, so a large value makes a long list slow.</summary>
    public int? AutoHeightRows {
        get => _autoHeightRows;
        set => _autoHeightRows = value is < 1 or > 1000 ? throw new ArgumentOutOfRangeException(nameof(value), value, "Between 1 and 1000 rows.") : value;
    }
    private int? _autoHeightRows;

    private void ValidateRowPresentation() {
        if (!Enum.IsDefined(typeof(CanopyGridRowAction), RowAction)) throw new ArgumentOutOfRangeException(nameof(RowAction), RowAction, "Unknown row action.");
        ValidateViewModes();
    }

    private void WriteRowPresentationJson(CanopyJsonWriter writer) {
        if (RowAction != CanopyGridRowAction.None) writer.Property("rowAction", RowAction == CanopyGridRowAction.Details ? "details" : "link");
        if (!AutoHeight) writer.Property("autoHeight", false);
        if (AutoHeightRows is int rows) writer.Property("autoHeightRows", rows);
        if (RowAccents) writer.Property("rowAccents", true);
        if (RecordDrawerModal) writer.Property("recordDrawerModal", true);
        WriteViewModesJson(writer);
    }
}
