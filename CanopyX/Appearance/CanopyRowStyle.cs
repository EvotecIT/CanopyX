namespace CanopyX;

/// <summary>How rows are separated (<see cref="CanopyAppearance.Rows"/>).</summary>
public enum CanopyRowStyle {
    /// <summary>A line under every row. This is the standard look.</summary>
    Lines,

    /// <summary>No lines; spacing alone separates the rows.</summary>
    Open,

    /// <summary>Lines between rows and between columns, as in a spreadsheet.</summary>
    Grid,

    /// <summary>No lines; every second row is tinted.</summary>
    Striped,

    /// <summary>Each row is a framed card with a gap around it.</summary>
    Cards
}
