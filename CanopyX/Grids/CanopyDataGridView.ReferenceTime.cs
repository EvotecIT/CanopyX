using System;

namespace CanopyX;

public sealed partial class CanopyDataGridView {
    /// <summary>Gets or sets the UTC reference instant for relative date filters. Null uses the current time when a query runs.</summary>
    public DateTimeOffset? ReferenceTime { get; set; }
}
