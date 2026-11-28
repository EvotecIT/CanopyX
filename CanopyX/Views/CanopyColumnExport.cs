namespace CanopyX;

/// <summary>What a flat-grid column writes into exports.</summary>
public enum CanopyColumnExport {
    /// <summary>Follow the export: raw values for XLSX, PDF and raw CSV, display text for the rest.</summary>
    Default,
    /// <summary>Always write the cell's display text, as the grid shows it, while sort and filter keep the value.</summary>
    Text
}
