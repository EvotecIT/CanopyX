namespace CanopyX;

public sealed partial class CanopyLabels {
    /// <summary>Gets or sets the accessible name of a grid's quick filter chips.</summary>
    public string PresetQuickFilters { get => Get(); set => Set(value); }
    /// <summary>Gets or sets a quick filter chip's text with its count, including <c>{label}</c> and <c>{count}</c>.</summary>
    public string PresetQuickFilterCount { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the Views menu heading of the views declared with the grid.</summary>
    public string PresetDeclaredViews { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the Views menu heading of the views a reader saved.</summary>
    public string PresetReaderViews { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the message shown when a reader tries to rename, remove or set a declared view as default.</summary>
    public string PresetDeclaredViewFixed { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the fallback label for a declared view's scope.</summary>
    public string PresetScope { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the accessible name of a described scope, including <c>{label}</c>.</summary>
    public string PresetScopeNamed { get => Get(); set => Set(value); }
}
