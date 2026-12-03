namespace CanopyX.Html;

/// <summary>A CanopyX UI component used in markup or opened by host code.</summary>
public enum CanopyUiKind {
    /// <summary>A tab set.</summary>
    Tabs,
    /// <summary>An accordion.</summary>
    Accordion,
    /// <summary>A stepper.</summary>
    Stepper,
    /// <summary>A menu or a context menu opened by script.</summary>
    Menu,
    /// <summary>A dialog, including a confirmation dialog opened by script.</summary>
    Dialog,
    /// <summary>A drawer rendered in markup or opened by script.</summary>
    Drawer,
    /// <summary>A popover.</summary>
    Popover,
    /// <summary>A tooltip.</summary>
    Tooltip,
    /// <summary>A toast region or notifications shown with <c>CanopyX.notify</c>.</summary>
    Toasts,
    /// <summary>A select control.</summary>
    Select,
    /// <summary>A carousel.</summary>
    Carousel,
    /// <summary>A gallery or its lightbox.</summary>
    Gallery,
    /// <summary>A masked input.</summary>
    MaskedInput,
    /// <summary>A rating control.</summary>
    Rating,
    /// <summary>A signature control.</summary>
    Signature,
    /// <summary>A command palette.</summary>
    Palette
}
