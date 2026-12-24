namespace CanopyX;

/// <summary>How a grid's rows follow each other when no sort applies, and within equal sort keys.</summary>
public enum CanopyGridRowOrder {
    /// <summary>By row identity, as <see cref="CanopyRowIdentity.Compare"/> orders it.</summary>
    Identity,

    /// <summary>In the order the rows were supplied, such as a ranking. Rows a live update adds follow the existing ones, and
    /// a live update that sends every row, or an order, puts the rows in the new order.</summary>
    Supplied
}
