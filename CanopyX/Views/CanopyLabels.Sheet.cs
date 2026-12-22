namespace CanopyX;

// The texts CanopyPropertySheet writes into the columns and cells of its grid (docs/property-sheet.md). The browser reads none of them.
public sealed partial class CanopyLabels {
    /// <summary>Gets or sets the title of the section column. Default "Section".</summary>
    public string SheetSection { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the title of the setting column. Default "Setting".</summary>
    public string SheetSetting { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the title of the value column. Default "Value".</summary>
    public string SheetValue { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the title of the default column and the word for a value left at its default. Default "Default".</summary>
    public string SheetDefault { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the title of the source column. Default "Source".</summary>
    public string SheetSource { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the title of the state column. Default "State".</summary>
    public string SheetState { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the word for a value set explicitly. Default "Set".</summary>
    public string SheetSet { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the word for a value a parent supplies. Default "Inherited".</summary>
    public string SheetInherited { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the quick filter that keeps the values set explicitly. Default "Set here".</summary>
    public string SheetSetHere { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the text of a secret whose value is stored. Default "Stored".</summary>
    public string SheetStored { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the text of a secret without a stored value. Default "Not stored".</summary>
    public string SheetNotStored { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the title of the description in the record panel. Default "Description".</summary>
    public string SheetDescription { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the title of the further facts in the record panel. Default "Details".</summary>
    public string SheetDetails { get => Get(); set => Set(value); }
}
