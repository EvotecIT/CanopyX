namespace CanopyX;

/// <summary>The cell type of a records field's column (<see cref="CanopyFlowRecordColumn.Kind"/>).</summary>
public enum CanopyFlowRecordColumnKind {
    /// <summary>Text. The default.</summary>
    Text,

    /// <summary>A finite number.</summary>
    Number,

    /// <summary>A date written <c>yyyy-MM-dd</c>.</summary>
    Date,

    /// <summary>A time of day written <c>HH:mm</c>.</summary>
    Time,

    /// <summary>One of the column's options.</summary>
    Select,

    /// <summary>True or false.</summary>
    Toggle,

    /// <summary>A list of texts, edited one per line.</summary>
    List,

    /// <summary>A time span written as an ISO 8601 duration (<c>PT1.5S</c>, <c>PT15M</c>), edited as a number and a unit.</summary>
    Duration,

    /// <summary>A whole number of bytes, edited and shown in binary units (1 KB = 1,024 bytes): B, KB, MB, GB or TB.</summary>
    ByteSize,

    /// <summary>An ordered list of records, edited in a detail column.</summary>
    Records,

    /// <summary>A secret managed separately from ordinary record cells.</summary>
    Secret
}