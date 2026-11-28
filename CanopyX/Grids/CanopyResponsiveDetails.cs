namespace CanopyX;

/// <summary>Where a responsive grid shows the fields it hid to fit the width, behind each record's "+N" control.</summary>
public enum CanopyResponsiveDetails {
    /// <summary>"+N" opens the record drawer (or the host's <c>onDetails</c>). This is the default.</summary>
    Drawer,
    /// <summary>"+N" expands a child row directly under the record that lists the hidden fields as label and value pairs.</summary>
    /// <remarks>The child row uses the detail-row part, so it cannot be combined with <see cref="CanopyGridReporting.Detail"/>.</remarks>
    Inline
}
