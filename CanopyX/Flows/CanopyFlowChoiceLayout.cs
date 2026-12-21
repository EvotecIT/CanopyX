namespace CanopyX;

/// <summary>How a choice field arranges its cards (<see cref="CanopyFlowField.Layout"/>).</summary>
public enum CanopyFlowChoiceLayout {
    /// <summary>
    /// As many columns as fit, with the rows balanced: four cards sit in one row or two rows of two, never three and one, and
    /// five sit in one row or in rows of three and two. One column on a narrow host. The default.
    /// </summary>
    Auto,

    /// <summary>Every card in one row; one column on a host too narrow for two cards side by side.</summary>
    Row,

    /// <summary>
    /// A fixed number of columns (<see cref="CanopyFlowField.LayoutColumns"/>, two unless set), fewer when they don't fit and
    /// one on a narrow host.
    /// </summary>
    Grid,

    /// <summary>One card under another.</summary>
    Stack
}
