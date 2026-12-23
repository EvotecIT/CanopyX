namespace CanopyX;

/// <summary>Where a flat grid column shows on a phone, where each row becomes a card under its identity column.</summary>
public enum CanopyPhoneCardPlace {
    /// <summary>The grid decides: the first essential columns show with their titles, the rest behind the hidden-fields button.</summary>
    Auto = 0,

    /// <summary>The column shows on the card with its title, before the columns the grid picks.</summary>
    Shown,

    /// <summary>The column's value leads the card across its width; its title is read out but not shown.</summary>
    Lead
}
