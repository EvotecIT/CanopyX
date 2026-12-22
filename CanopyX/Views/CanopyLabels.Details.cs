namespace CanopyX;

public sealed partial class CanopyLabels {
    /// <summary>Gets or sets the accessible name of a tree's details pane. Default "Details".</summary>
    public string DetailsLabel { get => Get(); set => Set(value); }

    /// <summary>Gets or sets what the details pane says before a row is selected. Default "Select a row to see its details.".</summary>
    public string DetailsEmpty { get => Get(); set => Set(value); }

    /// <summary>Gets or sets what the details pane says about a row without details. Default "There are no details to show.".</summary>
    public string DetailsNone { get => Get(); set => Set(value); }

    /// <summary>Gets or sets the accessible name of the divider between a tree and its details. Default "Resize details".</summary>
    public string DetailsResize { get => Get(); set => Set(value); }

    /// <summary>Gets or sets the name of the button that opens the details pane. Default "Show details".</summary>
    public string DetailsShow { get => Get(); set => Set(value); }

    /// <summary>Gets or sets the name of the button that closes the details pane. Default "Hide details".</summary>
    public string DetailsHide { get => Get(); set => Set(value); }
}
