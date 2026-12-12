namespace CanopyX;

/// <summary>How a grid's rows follow each other when no sort applies, and within equal sort keys.</summary>
public enum CanopyGridRowOrder {
    /// <summary>By row identity, as <see cref="CanopyRowIdentity.Compare"/> orders it.</summary>
    Identity,

    /// <summary>In the order the rows were supplied, such as a ranking. Rows added by a live update follow the existing ones.</summary>
    Supplied
}
